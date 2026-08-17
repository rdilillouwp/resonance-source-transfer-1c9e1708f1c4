// ═══════════════════════════════════════════════════════════════════════════
// SYNTHESIS RECOVERY LADDER — Task #1358 (V2: Provider-Level Retry + Content-Substitution)
//
// When the OUTPUT INTEGRITY GATE detects BREACH_OUTPUT_COLLAPSE, this
// module attempts to recover a usable output body BEFORE downgrading the
// session to withheld/failed_terminal.
//
// ── V2 LADDER (4 provider rungs + 3 content-substitution rungs) ──────────
//
//   Provider rungs (require providerRetrySynthesisFn to be set):
//   Rung P1 — same provider, no-compression retry (full context, 6000 tokens)
//   Rung P2 — same provider, reduced-context retry (2-phase excerpt, 4000 tokens)
//   Rung P3 — fallback provider retry (same reduced context, 3000 tokens)
//
//   Content-substitution rungs (always attempted after provider rungs):
//   Rung C1 — standardOutput (baseline body; may pass gate when synth collapsed)
//   Rung C2 — publicDecisionOutput (decision-route sessions only)
//   Rung C3 — synth_resanitized (synthesizedOutput if different from primaryBody)
//
//   Rung X — exhausted: caller must downgrade to withheld/failed_terminal
//
// On recovery success, the caller MUST persist the recovered body via
// updateSessionSynthesizedOutput so the resolver uses clean content.
// On exhaustion, the caller must downgrade to withheld/failed_terminal.
//
// The function is async because provider rungs make LLM calls.
// Pure caller contract — no DB or I/O in this module beyond calling the
// injected providerRetrySynthesisFn.
// ═══════════════════════════════════════════════════════════════════════════

import { checkOutputIntegrityGate } from "./output-integrity-gate";

export type RecoveredSource =
  | "provider_no_compression"
  | "provider_reduced_context"
  | "provider_fallback"
  | "standard_output"
  | "public_decision_output"
  | "synth_resanitized";

export type ProviderRetryRung = "no_compression" | "reduced_context" | "fallback_provider";

export interface ProviderRetryContext {
  /** Phase outputs available for context construction (ordered, most recent last). */
  phaseOutputs?: Array<{ phaseId: string; output: string }>;
  /** Original user prompt text, for constructing a targeted recovery prompt. */
  originalPrompt?: string;
  /** Session ID, forwarded to the provider call for telemetry. */
  sessionId?: number | null;
}

export interface SynthesisRecoveryResult {
  recovered: boolean;
  recoveredBody: string | null;
  recoveredSource: RecoveredSource | null;
  ladderStepsAttempted: string[];
  exhausted: boolean;
  detail: string;
}

export interface SynthesisRecoveryInput {
  sessionId: number;
  primaryBody: string | null;
  synthesizedOutput: string | null;
  standardOutput: string | null;
  publicDecisionOutput: string | null;
  baselineOutput: string | null;
  publicationState: "certified" | "advisory";
  /**
   * V2: Injected provider retry function. When provided, the ladder will
   * attempt provider-level re-synthesis (Rungs P1–P3) before falling through
   * to content-substitution. When null/undefined, only content-substitution
   * rungs are attempted (V1 behaviour).
   *
   * The function receives the rung tag and a body to expand/re-synthesize,
   * and must return the trimmed output text or null on failure.
   */
  providerRetrySynthesisFn?: ((
    rung: ProviderRetryRung,
    prompt: string,
    maxTokens: number,
    timeoutMs: number,
  ) => Promise<string | null>) | null;
  /**
   * V2: Context forwarded to the provider retry function for building
   * targeted recovery prompts. Safe to omit when providerRetrySynthesisFn
   * is not supplied.
   */
  providerRetryContext?: ProviderRetryContext | null;
  /**
   * BUG-007: The original user input for this session, forwarded to
   * validateAndGateOutput so the quality gate can check refusal language,
   * advisory structure, and substance. When absent, the quality gate step
   * is skipped (integrity gate alone guards the body). Safe to omit in
   * test contexts that do not want LLM calls.
   */
  userInput?: string | null;
  /**
   * BUG-007: The resolved route family for this session, forwarded to
   * validateAndGateOutput so route-specific quality checks (advisory
   * structure, decision boundary, conditional framing) fire correctly.
   */
  routeFamily?: string | null;
}

// ── Prompt builders ───────────────────────────────────────────────────────

const RECOVERY_SYSTEM_PROMPT =
  "You are a synthesis quality-recovery engine. " +
  "Your sole job is to produce a substantive, well-structured analysis that directly addresses " +
  "the user's original question. The previous synthesis was too short or collapsed. " +
  "Write a complete, detailed response of at least 800 words covering: core answer, " +
  "key reasoning, supporting evidence, risks or limitations, and a clear conclusion.";

function _buildNoCompressionPrompt(
  primaryBody: string | null,
  phaseOutputs: Array<{ phaseId: string; output: string }>,
  originalPrompt?: string,
): string {
  const phaseContext = phaseOutputs
    .map(p => `[${p.phaseId}]\n${p.output.slice(0, 1200)}`)
    .join("\n\n");
  const parts: string[] = [];
  if (originalPrompt) parts.push(`ORIGINAL QUESTION:\n${originalPrompt.slice(0, 500)}`);
  if (phaseContext) parts.push(`PHASE ANALYSIS OUTPUT:\n${phaseContext}`);
  if (primaryBody) parts.push(`PRIOR SYNTHESIS (collapsed, needs expansion):\n${primaryBody.slice(0, 600)}`);
  parts.push(
    "TASK: Using ALL of the above phase analysis, produce a complete, detailed synthesis of at least 800 words. " +
    "Do not summarize or truncate. Cover all major findings.",
  );
  return parts.join("\n\n");
}

function _buildReducedContextPrompt(
  primaryBody: string | null,
  phaseOutputs: Array<{ phaseId: string; output: string }>,
  originalPrompt?: string,
): string {
  const lastTwo = phaseOutputs.slice(-2);
  const phaseContext = lastTwo
    .map(p => `[${p.phaseId}]\n${p.output.slice(0, 800)}`)
    .join("\n\n");
  const parts: string[] = [];
  if (originalPrompt) parts.push(`QUESTION:\n${originalPrompt.slice(0, 400)}`);
  if (phaseContext) parts.push(`KEY ANALYSIS (last phases):\n${phaseContext}`);
  if (primaryBody) parts.push(`FAILED SYNTHESIS:\n${primaryBody.slice(0, 400)}`);
  parts.push(
    "TASK: Produce a well-structured analysis of at least 600 words. " +
    "Focus on the most important findings and give a clear, actionable conclusion.",
  );
  return parts.join("\n\n");
}

function _buildFallbackPrompt(
  primaryBody: string | null,
  originalPrompt?: string,
): string {
  const parts: string[] = [];
  if (originalPrompt) parts.push(`QUESTION:\n${originalPrompt.slice(0, 400)}`);
  if (primaryBody) parts.push(`PRIOR ATTEMPT (insufficient):\n${primaryBody.slice(0, 400)}`);
  parts.push(
    "TASK: Write a standalone, comprehensive analysis of at least 500 words that directly addresses " +
    "the question above. Be specific, structured, and complete. Do not truncate your response.",
  );
  return parts.join("\n\n");
}

// ── Main ladder ──────────────────────────────────────────────────────────

/**
 * Runs the V2 synthesis recovery ladder after a BREACH_OUTPUT_COLLAPSE is
 * detected. Tries provider-level re-synthesis first (when providerRetrySynthesisFn
 * is supplied), then falls through to content-source substitution.
 * Returns the first body that passes the integrity gate, or exhausted=true.
 */
export async function runSynthesisRecoveryLadder(
  input: SynthesisRecoveryInput,
): Promise<SynthesisRecoveryResult> {
  const {
    sessionId,
    primaryBody,
    synthesizedOutput,
    standardOutput,
    publicDecisionOutput,
    baselineOutput,
    publicationState,
    providerRetrySynthesisFn,
    providerRetryContext,
  } = input;

  const stepsAttempted: string[] = [];
  const testedBodies = new Set<string>();
  if (primaryBody != null) testedBodies.add(primaryBody);

  const phaseOutputs = providerRetryContext?.phaseOutputs ?? [];
  const originalPrompt = providerRetryContext?.originalPrompt;

  // BUG-007: _checkAndReturn is now async so it can run validateAndGateOutput
  // (the full quality gate with LLM repair) after the structural integrity gate
  // passes. Previously the ladder only checked structural integrity
  // (checkOutputIntegrityGate) — refusal language, advisory structure failures,
  // and substance problems could slip through into published advisory output.
  const _checkAndReturn = async (
    body: string,
    source: RecoveredSource,
    stepName: string,
  ): Promise<SynthesisRecoveryResult | null> => {
    const result = checkOutputIntegrityGate({
      sessionId,
      synthesizedOutput: body,
      baselineOutput: baselineOutput || null,
      publicationState,
    });
    if (result.breach) {
      console.warn(
        `[SYNTHESIS-RECOVERY] session=${sessionId} step=${stepName} FAILED ` +
        `source=${source} bodyLen=${body.length} baselineLen=${result.baselineLen} ` +
        `reason=${result.breachDetail ?? "gate_breach"}`,
      );
      return null;
    }

    // BUG-007: Pass the recovered body through the full quality gate before
    // accepting it. The integrity gate above only checks structural collapse
    // (output length vs baseline); it cannot detect refusal language, missing
    // advisory structure, substance padding, or listicle patterns. The quality
    // gate also applies a single LLM repair pass when those checks fail.
    //
    // Skip when userInput is absent — quality gate requires a prompt to detect
    // refusals and route-specific structural requirements. In that case we
    // fall through to integrity-gate-only acceptance (test / degraded contexts).
    const _userInput = input.userInput ?? "";
    let _effectiveBody = body;
    if (_userInput.trim().length > 0) {
      try {
        const { validateAndGateOutput } = await import("../final-output-quality-gate");
        const _qgResult = await validateAndGateOutput({
          synthesizedOutput: body,
          publicDecisionOutput: null,
          userInput: _userInput,
          routeFamily: input.routeFamily ?? null,
          sessionId,
        });
        if (_qgResult.action === "withhold") {
          console.warn(
            `[SYNTHESIS-RECOVERY][BUG-007] session=${sessionId} step=${stepName} ` +
            `QUALITY-GATE-WITHHELD source=${source} reason=${_qgResult.reason} ` +
            `failedChecks=[${_qgResult.failedChecks.join(",")}]`,
          );
          return null;
        }
        if (_qgResult.action === "repaired" && _qgResult.repairedSynthesizedOutput) {
          console.info(
            `[SYNTHESIS-RECOVERY][BUG-007] session=${sessionId} step=${stepName} ` +
            `QUALITY-GATE-REPAIRED source=${source} failedChecks=[${_qgResult.failedChecks.join(",")}]`,
          );
          _effectiveBody = _qgResult.repairedSynthesizedOutput;
        }
      } catch (_qgErr) {
        // BUG-007: Fail-CLOSED — if validateAndGateOutput throws, reject this rung.
        // An answer that cannot be quality-gated must not be published via the recovery
        // path. Fail-open would allow a substance-free or malformed body to bypass the
        // final quality gate and reach users as advisory output.
        console.error(
          `[SYNTHESIS-RECOVERY][BUG-007] session=${sessionId} step=${stepName} ` +
          `quality gate threw — rung REJECTED (fail-closed):`,
          _qgErr instanceof Error ? _qgErr.message : String(_qgErr),
        );
        return null;
      }
    }

    console.info(
      `[SYNTHESIS-RECOVERY] session=${sessionId} step=${stepName} RECOVERED ` +
      `source=${source} bodyLen=${_effectiveBody.length} baselineLen=${result.baselineLen}`,
    );
    return {
      recovered: true,
      recoveredBody: _effectiveBody,
      recoveredSource: source,
      ladderStepsAttempted: stepsAttempted,
      exhausted: false,
      detail: `Recovery succeeded via ${source} (${_effectiveBody.length} chars, gate passed)`,
    };
  };

  // ── Provider rungs (P1–P3) ────────────────────────────────────────────
  if (providerRetrySynthesisFn) {
    // P1: no-compression retry — full phase context, up to 6000 tokens, 120s
    const p1Step = "provider_no_compression";
    stepsAttempted.push(p1Step);
    try {
      const p1Prompt = _buildNoCompressionPrompt(primaryBody, phaseOutputs, originalPrompt);
      const p1Body = await providerRetrySynthesisFn("no_compression", p1Prompt, 6000, 120_000);
      if (p1Body && p1Body.trim().length > 0 && !testedBodies.has(p1Body)) {
        testedBodies.add(p1Body);
        const hit = await _checkAndReturn(p1Body, "provider_no_compression", p1Step);
        if (hit) return hit;
      }
    } catch (p1Err: unknown) {
      console.warn(
        `[SYNTHESIS-RECOVERY] session=${sessionId} step=${p1Step} provider error: ` +
        `${p1Err instanceof Error ? p1Err.message : String(p1Err)}`,
      );
    }

    // P2: reduced-context retry — last 2 phases only, 4000 tokens, 90s
    const p2Step = "provider_reduced_context";
    stepsAttempted.push(p2Step);
    try {
      const p2Prompt = _buildReducedContextPrompt(primaryBody, phaseOutputs, originalPrompt);
      const p2Body = await providerRetrySynthesisFn("reduced_context", p2Prompt, 4000, 90_000);
      if (p2Body && p2Body.trim().length > 0 && !testedBodies.has(p2Body)) {
        testedBodies.add(p2Body);
        const hit = await _checkAndReturn(p2Body, "provider_reduced_context", p2Step);
        if (hit) return hit;
      }
    } catch (p2Err: unknown) {
      console.warn(
        `[SYNTHESIS-RECOVERY] session=${sessionId} step=${p2Step} provider error: ` +
        `${p2Err instanceof Error ? p2Err.message : String(p2Err)}`,
      );
    }

    // P3: fallback provider — minimal prompt, 3000 tokens, 60s
    const p3Step = "provider_fallback";
    stepsAttempted.push(p3Step);
    try {
      const p3Prompt = _buildFallbackPrompt(primaryBody, originalPrompt);
      const p3Body = await providerRetrySynthesisFn("fallback_provider", p3Prompt, 3000, 60_000);
      if (p3Body && p3Body.trim().length > 0 && !testedBodies.has(p3Body)) {
        testedBodies.add(p3Body);
        const hit = await _checkAndReturn(p3Body, "provider_fallback", p3Step);
        if (hit) return hit;
      }
    } catch (p3Err: unknown) {
      console.warn(
        `[SYNTHESIS-RECOVERY] session=${sessionId} step=${p3Step} provider error: ` +
        `${p3Err instanceof Error ? p3Err.message : String(p3Err)}`,
      );
    }
  }

  // ── Content-substitution rungs (C1–C3) ───────────────────────────────
  const contentCandidates: Array<{ source: RecoveredSource; body: string | null | undefined }> = [
    { source: "standard_output", body: standardOutput },
    { source: "public_decision_output", body: publicDecisionOutput },
    { source: "synth_resanitized", body: synthesizedOutput !== primaryBody ? synthesizedOutput : null },
  ];

  for (const { source, body } of contentCandidates) {
    if (!body || body.trim().length === 0) continue;
    if (testedBodies.has(body)) continue;
    testedBodies.add(body);

    const stepName = `attempt_${source}`;
    stepsAttempted.push(stepName);

    const hit = await _checkAndReturn(body, source, stepName);
    if (hit) return hit;
  }

  // ── Exhausted ─────────────────────────────────────────────────────────
  const detail =
    stepsAttempted.length === 0
      ? "No alternative bodies available — ladder exhausted without any attempts"
      : `All ${stepsAttempted.length} recovery ladder step(s) exhausted: ${stepsAttempted.join(", ")}`;

  console.error(
    `[SYNTHESIS-RECOVERY] session=${sessionId} EXHAUSTED steps=${stepsAttempted.join(",")} — downgrade required`,
  );

  return {
    recovered: false,
    recoveredBody: null,
    recoveredSource: null,
    ladderStepsAttempted: stepsAttempted,
    exhausted: true,
    detail,
  };
}

// Re-export system prompt so callers can use it without duplicating it.
export { RECOVERY_SYSTEM_PROMPT };
