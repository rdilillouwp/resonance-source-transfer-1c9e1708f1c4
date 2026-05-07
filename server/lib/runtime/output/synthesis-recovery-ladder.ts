// ═══════════════════════════════════════════════════════════════════════════
// SYNTHESIS RECOVERY LADDER — Task #1358 (V1: Content-Substitution Scope)
//
// When the OUTPUT INTEGRITY GATE detects BREACH_OUTPUT_COLLAPSE, this
// module attempts to recover a usable output body BEFORE downgrading the
// session to withheld/failed_terminal.
//
// ── V1 SCOPE (content-substitution, no AI provider calls) ───────────────
// The current implementation performs content-source substitution only:
//   Step 1 — try standardOutput (baseline provider body; may pass gate when
//             synthesizedOutput was collapsed by the synthesis step).
//   Step 2 — try publicDecisionOutput (decision-route sessions only).
//   Step 3 — exhausted: no alternative content passes the gate.
//
// ── V2 INTENT (provider-level retry, not yet implemented) ───────────────
// A fully correct recovery ladder would retry synthesis via the AI provider:
//   Rung 1 — same provider, no-compression retry (full context).
//   Rung 2 — same provider, reduced-context retry (last 2 phases only).
//   Rung 3 — fallback provider (if configured for the session's org).
//   Rung 4 — exhausted: downgrade to failed_terminal.
// The `providerRetryContext` field in SynthesisRecoveryInput is reserved for
// V2 caller-supplied retry context. When null (current default), the ladder
// skips all provider-retry rungs and falls through to content-substitution.
//
// On content-substitution success, the caller MUST persist the recovered
// body via updateSessionSynthesizedOutput so the resolver uses clean content.
// On exhaustion, the caller must downgrade to withheld/failed_terminal.
//
// Pure module — no DB, no I/O. Safe to import from any server module.
// ═══════════════════════════════════════════════════════════════════════════

import { checkOutputIntegrityGate } from "./output-integrity-gate";

export type RecoveredSource =
  | "standard_output"
  | "public_decision_output"
  | "synth_resanitized";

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
   * V2 RESERVED — provider-level retry context.
   *
   * When non-null, the V2 ladder will attempt provider-level synthesis retries
   * (same provider no-compression → reduced context → fallback provider) before
   * falling through to content-substitution. When null (current V1 default),
   * the provider-retry rungs are skipped and only content-substitution applies.
   *
   * Shape (subject to change when V2 is implemented):
   *   { providerId: string; phaseOutputs: string[]; orgId: number; }
   */
  providerRetryContext?: unknown | null;
}

/**
 * Runs the content-based synthesis recovery ladder after a BREACH_OUTPUT_COLLAPSE
 * is detected. Tries alternative content sources in priority order and returns the
 * first one that passes the integrity gate, or `exhausted=true` if none pass.
 */
export function runSynthesisRecoveryLadder(
  input: SynthesisRecoveryInput,
): SynthesisRecoveryResult {
  const {
    sessionId,
    primaryBody,
    synthesizedOutput,
    standardOutput,
    publicDecisionOutput,
    baselineOutput,
    publicationState,
  } = input;

  const stepsAttempted: string[] = [];
  const testedBodies = new Set<string>();
  if (primaryBody != null) testedBodies.add(primaryBody);

  const candidates: Array<{ source: RecoveredSource; body: string | null | undefined }> = [
    { source: "standard_output", body: standardOutput },
    { source: "public_decision_output", body: publicDecisionOutput },
    { source: "synth_resanitized", body: synthesizedOutput !== primaryBody ? synthesizedOutput : null },
  ];

  for (const { source, body } of candidates) {
    if (!body || body.trim().length === 0) continue;
    if (testedBodies.has(body)) continue;
    testedBodies.add(body);

    const stepName = `attempt_${source}`;
    stepsAttempted.push(stepName);

    const result = checkOutputIntegrityGate({
      sessionId,
      synthesizedOutput: body,
      baselineOutput: baselineOutput || null,
      publicationState,
    });

    if (!result.breach) {
      console.info(
        `[SYNTHESIS-RECOVERY] session=${sessionId} step=${stepName} RECOVERED ` +
        `source=${source} bodyLen=${body.length} baselineLen=${result.baselineLen}`,
      );
      return {
        recovered: true,
        recoveredBody: body,
        recoveredSource: source,
        ladderStepsAttempted: stepsAttempted,
        exhausted: false,
        detail: `Recovery succeeded via ${source} (${body.length} chars, gate passed)`,
      };
    }

    console.warn(
      `[SYNTHESIS-RECOVERY] session=${sessionId} step=${stepName} FAILED ` +
      `source=${source} bodyLen=${body.length} baselineLen=${result.baselineLen} ` +
      `reason=${result.breachDetail ?? "gate_breach"}`,
    );
  }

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
