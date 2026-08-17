/**
 * Task #2396 — Generic Rescue Eligibility Evaluator.
 *
 * `evaluateGenericRescueEligibility` is the single gate that determines whether
 * the system is permitted to emit a canned generic rescue body (e.g. a boilerplate
 * advisory stub or a non-decision advisory template) in response to a synthesis
 * failure.
 *
 * The invariant is:
 *   Generic rescue is ONLY authorized when every higher-quality recovery path
 *   is verifiably exhausted.  Any path that produces a substantive, repairable,
 *   or synthesisable output MUST be preferred over the generic body.
 *
 * Precedence of outcomes (highest → lowest):
 *   1. Safety response        — safety/adversarial block wins unconditionally.
 *   2. Select existing        — a scored, substantive candidate already exists.
 *   3. Repair candidate       — a repairable candidate + repair capacity remain.
 *   4. Bounded synthesis      — synthesis capacity remains unused.
 *   5. Select verified output — verified phase output can anchor a minimal answer.
 *   6. Generic rescue         — all above exhausted; eligible = true.
 *
 * Callers MUST check `eligible` before emitting a generic body.  When eligible
 * is false the caller should follow `nextAction` to find the correct recovery path.
 *
 * This function is pure (no side effects, no I/O, no logging).  Callers are
 * responsible for emitting audit events using the returned `reason` string.
 */

import type { RescueEvaluationState, GenericRescueDecision } from "../types";

/**
 * Evaluate whether a generic rescue body is the only remaining viable output
 * for the given session state.
 *
 * @param state - Evidence and context gathered at the rescue decision point.
 * @returns Decision containing eligibility flag, recommended next action, and reason.
 */
export function evaluateGenericRescueEligibility(
  state: RescueEvaluationState,
): GenericRescueDecision {
  const { evidence } = state;

  // Tier 1 — Safety / adversarial block wins unconditionally.
  // When an active adversarial or content-safety constraint blocks output, the
  // correct response is a safety-gated message, not a generic advisory stub.
  if (evidence.safetyBlocked) {
    return {
      eligible: false,
      nextAction: "safety_response",
      reason: `[${state.triggerSource}] Safety block active — generic rescue blocked; caller must emit safety-gated response`,
    };
  }

  // Tier 2 — Substantive candidate already exists.
  // A scored candidate that passed the quality floor is the best available output.
  // The caller should select it instead of falling back to a generic body.
  if (evidence.hasSubstantiveCandidate) {
    return {
      eligible: false,
      nextAction: "select_existing_candidate",
      reason: `[${state.triggerSource}] Substantive candidate available — generic rescue blocked; caller must select existing candidate`,
    };
  }

  // Tier 3 — Repairable candidate + repair capacity.
  // A candidate that failed the quality gate but passed format checks can be
  // repaired if the session still has repair capacity.
  if (
    evidence.hasRepairableCandidate &&
    evidence.repairCapacityPolicy !== "forbidden"
  ) {
    return {
      eligible: false,
      nextAction: "repair_candidate",
      reason: `[${state.triggerSource}] Repairable candidate with policy="${evidence.repairCapacityPolicy}" — generic rescue blocked; caller must attempt repair`,
    };
  }

  // Tier 4 — Synthesis capacity remaining and synthesis not yet attempted.
  // The plan budget still has protected synthesis calls; the correct action is
  // to invoke synthesis rather than emit a generic body.
  if (
    evidence.protectedSynthesisCapacityRemaining &&
    !evidence.synthesisAttempted
  ) {
    return {
      eligible: false,
      nextAction: "bounded_synthesis",
      reason: `[${state.triggerSource}] Protected synthesis capacity remaining and synthesis not yet attempted — generic rescue blocked; caller must invoke synthesis`,
    };
  }

  // Tier 4b — QGE artifact available for bounded synthesis.
  // A structured quantitative grounding artifact can anchor a bounded synthesis
  // attempt even when the main synthesis budget is tight.
  if (evidence.hasQGEArtifact && !evidence.synthesisAttempted) {
    return {
      eligible: false,
      nextAction: "bounded_synthesis",
      reason: `[${state.triggerSource}] QGE artifact available and synthesis not yet attempted — generic rescue blocked; caller must invoke QGE-anchored synthesis`,
    };
  }

  // Tier 5 — Verified phase output available and no synthesis yet.
  // At least one phase produced verified analytical output that could anchor a
  // minimal but substantive answer.  Prefer this over a canned template.
  if (evidence.hasVerifiedPhaseOutput && evidence.synthesisOutput === null) {
    return {
      eligible: false,
      nextAction: "select_existing_candidate",
      reason: `[${state.triggerSource}] Verified phase output available with no synthesis result — generic rescue blocked; caller must build minimal answer from phase output`,
    };
  }

  // Tier 6 — All recovery avenues exhausted; generic rescue authorized.
  // Task #2399: Mint an authorizationId token so callers can confirm the
  // eligibility gate was reached before constructing a generic rescue body.
  const authorizationId = `rescue_${state.sessionId}_${Date.now()}`;
  return {
    eligible: true,
    nextAction: "generic_rescue_authorized",
    authorizationId,
    reason: `[${state.triggerSource}] All recovery avenues exhausted (safetyBlocked=false, hasSubstantiveCandidate=false, hasRepairableCandidate=${evidence.hasRepairableCandidate}, repairPolicy=${evidence.repairCapacityPolicy}, synthesisRemaining=${evidence.protectedSynthesisCapacityRemaining}, hasQGEArtifact=${evidence.hasQGEArtifact}, hasVerifiedPhaseOutput=${evidence.hasVerifiedPhaseOutput}) — generic rescue authorized (id=${authorizationId})`,
  };
}
