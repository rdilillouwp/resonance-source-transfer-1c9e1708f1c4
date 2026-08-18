// Public answer reads are projections of one immutable active publication.
// This module deliberately contains no feature-flag, synthesis, repair,
// confidence-rewrite, or assembler fallback in the public response path.

import { storage } from "../../../storage";
import type { PublicResponse } from "@shared/canonical-types";
import type { SynthesisArbitrationTrace } from "@shared/truth-integrity";
import { coerceTerminalState } from "@shared/terminal-state";
import { isCannedNoUsableAnswerEnvelope } from "@shared/source-precedence";
import { shouldEmitReadTimeDiagnostic } from "../read-time-diagnostic-dedupe";
import {
  resolveCanonicalPublicDelivery,
  type CanonicalPublicDeliveryResult,
} from "../canonical-public-delivery";

// ── Task #1769: Synthesis-loss accounting trace ───────────────────────────────
// Fire-and-forget emit after every truth-integrity gate run. Zero latency
// impact; all fields are already computed by the time this is called.

/** Exported for unit testing. Writes a synthesis-loss accounting trace to
 *  audit_logs. The action name is the stable contract: "synthesis_arbitration_trace".
 *  Fire-and-forget — must never throw; must never add latency to the critical path. */
export async function emitSynthesisArbitrationTrace(trace: SynthesisArbitrationTrace): Promise<void> {
  const fingerprint = JSON.stringify({
    lockedRouteFamily: trace.lockedRouteFamily,
    synthCandidatePresent: trace.synthCandidatePresent,
    synthCandidateLength: trace.synthCandidateLength,
    selectedCandidateType: trace.selectedCandidateType,
    publicState: trace.publicState,
    withholdReasonCode: trace.withholdReasonCode,
    synthRejected: trace.synthRejected,
    synthRejectionReason: trace.synthRejectionReason,
    recoverySelectedReason: trace.recoverySelectedReason,
    humanEvaluationRequired: trace.humanEvaluationRequired,
  });
  if (!shouldEmitReadTimeDiagnostic("synthesis_arbitration_trace", trace.sessionId, fingerprint)) return;
  try {
    await storage.createAuditLog({
      sessionId: trace.sessionId,
      action: "synthesis_arbitration_trace",
      details: trace as unknown as Record<string, unknown>,
    });
  } catch (err: unknown) {
    console.warn('[PUBLIC-RESPONSE-FOR-SESSION] operation failed (non-fatal):', err instanceof Error ? err.message : String(err));
    // Fire-and-forget — diagnostic infrastructure must never throw
  }
}

/**
 * Task #2307 — Gate input selector (exported for unit testing).
 *
 * Returns the string that should be passed to `truthIntegrityGate` as the
 * `synth` slot.  When the `session.synthesizedOutput` column is stale (the
 * `synthesized_output_stale` DB flag is true) or is the canned
 * "no-usable-answer" envelope, the canonical V2 finalAnswer is preferred so
 * the gate evaluates the real published body rather than an obsolete or
 * placeholder column value.
 *
 * This is the general replacement for the prior Task P0 narrow heuristic.
 * The P0 heuristic only substituted when the column held the canned envelope —
 * it missed the pi-eth-01 class of bug where the repair pass succeeded,
 * wrote a corrected body into `terminalOutcome.finalAnswer`, set
 * `synthesized_output_stale=true` on the row, but left the column holding a
 * stale pre-repair body (real text, not the canned envelope).  The stale real
 * body coherence-floors the gate and the user receives a withheld response
 * even though the repair committed a valid answer.
 *
 * The 300-char heuristic from Task P0 is intentionally absent: once a V2
 * terminalOutcome envelope is present, `getCanonicalFinalAnswer` is the sole
 * authority; body length is not a reliable proxy for "substantive" — that
 * judgment belongs to the gate's own `isSubstantiveSafeBody` check.
 *
 * Pure function — no DB reads, no side effects.
 */
export function _selectSynthForGate(args: {
  synthesized: string | null;
  synthesizedOutputStale: boolean;
  canonicalFinalAnswer: string | null;
}): { synth: string | null; usedCanonical: boolean } {
  const { synthesized, synthesizedOutputStale, canonicalFinalAnswer } = args;
  const hasCanonical =
    typeof canonicalFinalAnswer === "string" && canonicalFinalAnswer.length > 0;
  if (!hasCanonical) return { synth: synthesized, usedCanonical: false };

  const isCanned =
    typeof synthesized === "string" && isCannedNoUsableAnswerEnvelope(synthesized);

  if (synthesizedOutputStale || isCanned) {
    return { synth: canonicalFinalAnswer, usedCanonical: true };
  }
  return { synth: synthesized, usedCanonical: false };
}

/**
 * Extract the canonical publication state from a persisted session row.
 *
 * Order of precedence:
 *   1. `session.finalStatus` — the durable column written by the
 *      orchestrator at terminal close. Coerced through
 *      `coerceTerminalState` so legacy upper-case values
 *      ("CERTIFIED" / "PROVISIONAL" / "FAILED") still map to the
 *      canonical lowercase set.
 *   2. `session.terminalAssessment.delivery_tier` — the embedded
 *      assessment payload, used as a fallback when the column is null
 *      (some legacy rows persist the canonical state only there).
 *
 * Returns `null` when neither source carries a recognizable canonical
 * state — in which case the assembler falls back to the answerability-
 * driven posture mapping. Exported for testability.
 */
export function extractCanonicalPublicationState(
  session: { finalStatus?: unknown; terminalAssessment?: unknown },
): import("@shared/terminal-state").TerminalState | null {
  const fromFinalStatus = coerceTerminalState(session.finalStatus);
  if (fromFinalStatus) return fromFinalStatus;
  const ta = session.terminalAssessment as { delivery_tier?: unknown } | null | undefined;
  return coerceTerminalState(ta?.delivery_tier);
}

export async function buildPublicResponseForSession(
  sessionId: number,
): Promise<PublicResponse | null> {
  if (!Number.isFinite(sessionId)) return null;

  // PublicResponse is a read-only projection of the single active
  // publication record. It does not run synthesis, recovery, truth gates,
  // confidence rewriting, or any other answer-selection logic at read time.
  const [session, activePublication] = await Promise.all([
    storage.getSession(sessionId),
    storage.getActivePublicationRecord(sessionId),
  ]);
  if (!session) return null;

  const delivery = resolveCanonicalPublicDelivery(session, activePublication);
  return projectCanonicalPublicResponse(delivery);
}

/**
 * Pure public-response projection. No field sourced from AI mirrors, audit
 * logs, phase output, snapshot recovery, or caller-provided candidate text
 * crosses this boundary.
 */
export function projectCanonicalPublicResponse(
  delivery: CanonicalPublicDeliveryResult,
): PublicResponse | null {
  if (delivery.kind !== "deliverable") return null;
  return {
    answer: delivery.body,
    confidencePosture: delivery.publicationState === "certified"
      ? "strongly_supported"
      : "useful_but_conditional",
    confidenceReason: delivery.publicationState === "certified"
      ? "This is the active certified publication."
      : "This is the active advisory publication.",
  };
}

/**
 * Substring used to detect whether the uncertainty block is already present
 * in the answer.  Must match the text produced by `formatExpoUncertaintiesForAnswer`
 * in expo-manager.ts. Exported for producer-side formatting tests only. The
 * PublicResponse read boundary never appends this block after publication;
 * disclosures must be present in the sealed publication bytes to be served.
 */
export const EXPO_UNCERTS_MARKER = "A note on what could not be fully resolved during this session:";
