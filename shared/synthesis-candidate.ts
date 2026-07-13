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
  };
}
