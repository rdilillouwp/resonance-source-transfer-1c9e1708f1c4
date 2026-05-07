// ═══════════════════════════════════════════════════════════════════════════
// SYNTHESIS RECOVERY LADDER — Task #1358
//
// When the OUTPUT INTEGRITY GATE detects BREACH_OUTPUT_COLLAPSE, this
// module attempts to recover a usable output body from alternative
// content sources BEFORE downgrading the session to withheld/failed.
//
// Recovery ladder (content-based, no AI calls required):
//   Step 1 — try sanitized synthesizedOutput (already done; breach means it
//             failed, so this step is a no-op guard).
//   Step 2 — try standardOutput (may be larger than synthesizedOutput when
//             the gate selected synth as the primary body).
//   Step 3 — try publicDecisionOutput (for decision-route sessions).
//   Step 4 — exhausted: no alternative body passes the gate.
//
// On success, the caller MUST persist the recovered body to the DB via
// updateSessionSynthesizedOutput so the resolver sees clean content.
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
