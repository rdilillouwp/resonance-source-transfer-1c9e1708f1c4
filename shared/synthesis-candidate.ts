/**
 * Task #2369 — Synthesis Chain-of-Custody Repair
 *
 * A SynthesisCandidateRecord carries a synthesis artifact through gating and
 * recovery, structurally separating two decisions that were previously conflated:
 *
 *   delivery exclusion  — policy: this synthesis must not be published directly
 *   content destruction — data:   set synthesizedOutput = null
 *
 * Before this type, both decisions were expressed as `synthesizedOutput: null`,
 * making substantive synthesis invisible to all downstream recovery paths.
 *
 * Usage: callers that reject synthesis for delivery (FOQG, quality gates, safety)
 * build a SynthesisCandidateRecord with `deliveryEligible: false` and
 * `recoveryEligible: true/false` based on the reason. Recovery paths consume the
 * record's `text` field rather than relying on a separate nullable field.
 */

export type SynthesisCandidateQualityState =
  | "passing"
  | "foqg_rejected"
  | "gate_rejected"
  | "boilerplate"
  | "safety_blocked"
  | "length_insufficient"
  | "adversarial_blocked";

/**
 * Task #2399 — Semantic class for ranking and selecting among multiple
 * candidate records in a recovery inventory.
 */
export type SynthesisCandidateSemanticClass =
  | "primary_synthesis"
  | "bounded_synthesis"
  | "phase_anchored"
  | "adversarial_rescue"
  | "safety_response";

/** Production path that generated the candidate. */
export type SynthesisCandidateSource =
  | "synthesis_phase"
  | "rescue_path"
  | "phase_output"
  | "bounded_builder"
  | "advisory_recovery";

export interface SynthesisCandidateRecord {
  /** The synthesis text — preserved through gate decisions, never destroyed */
  text: string;
  /** Human-readable label identifying the synthesis source */
  sourceLabel: string;
  /**
   * Whether this candidate can be delivered directly to the user.
   * False when a quality gate (FOQG, safety, etc.) has rejected direct delivery.
   * Setting this false must never destroy the `text` reference.
   */
  deliveryEligible: boolean;
  /**
   * Whether this candidate can be used as recovery context.
   * True when content is safe (passed adversarial + false-authority checks).
   * False when safety-blocked or content-invalid.
   */
  recoveryEligible: boolean;
  /** Quality state at the time of the last gate evaluation */
  qualityState: SynthesisCandidateQualityState;
  /** Structured reasons direct delivery was rejected */
  rejectionReasons: string[];
  /**
   * Task #2399 — Semantic class for recovery ranking.
   * Absent on records created before Task #2399.
   */
  semanticClass?: SynthesisCandidateSemanticClass;
  /**
   * Task #2399 — Production source of this candidate.
   * Absent on records created before Task #2399.
   */
  source?: SynthesisCandidateSource;
  /**
   * Task #2399 — Authorization token from evaluateGenericRescueEligibility.
   * Present only on generic-rescue candidates; callers that check this field
   * can confirm the canned body was authorized before delivery.
   */
  rescueAuthorizationId?: string;
}

/**
 * Build a SynthesisCandidateRecord for FOQG-rejected synthesis that is
 * substantive and safety-verified (adversarial/false-authority checks must
 * already have passed at the call site before invoking this helper).
 */
export function buildFoqgRejectedCandidate(
  text: string,
  rejectionReason: string,
): SynthesisCandidateRecord {
  return {
    text,
    sourceLabel: "primary_synthesis",
    deliveryEligible: false,
    recoveryEligible: true,
    qualityState: "foqg_rejected",
    rejectionReasons: [rejectionReason],
  };
}

/**
 * Build a SynthesisCandidateRecord for safety-blocked synthesis.
 * Recovery-ineligible: the content failed adversarial or safety checks and
 * must not be used even as recovery context.
 */
export function buildSafetyBlockedCandidate(
  text: string,
  rejectionReason: string,
): SynthesisCandidateRecord {
  return {
    text,
    sourceLabel: "primary_synthesis",
    deliveryEligible: false,
    recoveryEligible: false,
    qualityState: "safety_blocked",
    rejectionReasons: [rejectionReason],
    semanticClass: "safety_response",
    source: "synthesis_phase",
  };
}

/**
 * Task #2399 — Build a SynthesisCandidateRecord for a generic rescue body.
 *
 * Generic rescue is the lowest-quality recovery path and is only permitted
 * when evaluateGenericRescueEligibility returns eligible=true with an
 * authorizationId.  Callers MUST pass the authorizationId from the evaluator —
 * this function throws if it is absent or empty, enforcing the eligibility gate
 * at the construction site rather than at delivery time.
 *
 * @param text - The rescue body text.
 * @param rescueAuthorizationId - Token returned by evaluateGenericRescueEligibility.
 * @param sourceLabel - Human-readable label for audit logs.
 */
export function buildGenericRescueCandidate(
  text: string,
  rescueAuthorizationId: string,
  sourceLabel = "generic_rescue",
): SynthesisCandidateRecord {
  if (typeof rescueAuthorizationId !== "string" || rescueAuthorizationId.length === 0) {
    throw new Error(
      "buildGenericRescueCandidate: rescueAuthorizationId is required; " +
      "generic rescue must be authorized by evaluateGenericRescueEligibility before construction"
    );
  }
  return {
    text,
    sourceLabel,
    deliveryEligible: true,
    recoveryEligible: false,
    qualityState: "passing",
    rejectionReasons: [],
    semanticClass: "adversarial_rescue",
    source: "rescue_path",
    rescueAuthorizationId,
  };
}

/**
 * Task #2399 — Build a SynthesisCandidateRecord for a bounded-synthesis answer.
 * Bounded synthesis is a higher-quality path than generic rescue — it composes
 * a real answer from verified phase outputs rather than emitting a template.
 */
export function buildBoundedSynthesisCandidate(
  text: string,
  sourceLabel = "bounded_synthesis",
): SynthesisCandidateRecord {
  return {
    text,
    sourceLabel,
    deliveryEligible: true,
    recoveryEligible: true,
    qualityState: "passing",
    rejectionReasons: [],
    semanticClass: "bounded_synthesis",
    source: "bounded_builder",
  };
}
