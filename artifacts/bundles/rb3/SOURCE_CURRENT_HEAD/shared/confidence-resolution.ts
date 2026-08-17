// ═══════════════════════════════════════════════════════════════════════════
// CONFIDENCE-ALIGNED RESOLUTION LAYER — Task #1253
//
// Shared, pure type contract for the post-finalization, NON-AUTHORITATIVE
// presentation layer that produces `resolvedPublicAnswer` from the
// canonical answer the protocol already earned.
//
// Hard rules (master spec / Task #1253):
//   • The resolution layer is presentation-only. It MUST NOT change
//     routing, synthesis, validation, publication eligibility,
//     truth-integrity, finalization, source precedence, or audit.
//   • `resolvedPublicAnswerSource` is the dedicated label
//     `confidence_resolution_layer`. It is ALWAYS distinct from
//     canonical `finalPublicAnswerSource`.
//   • `standardOutput` (baseline) is never an input. F-002 baseline
//     authority lock is reinforced by structural omission.
//   • When `resolutionApplied=false`, the public viewer renders the
//     canonical answer exactly as today.
//
// Decision (Step 1 of Task #1253): the new fields hang under a
// `presentation` sub-object on `PublicResponse` rather than as flat
// siblings of `answer`. Rationale: `resolvedPublicAnswer` is an
// alternate body, not a new tail block, so co-locating it next to
// `answer` would invite confusion and risk a renderer accidentally
// surfacing both. A nested object also makes admin telemetry trivial:
// the entire layer payload is a single field to attach / strip.
// ═══════════════════════════════════════════════════════════════════════════

export const RESOLVED_PUBLIC_ANSWER_SOURCE = "confidence_resolution_layer" as const;
export type ResolvedPublicAnswerSource = typeof RESOLVED_PUBLIC_ANSWER_SOURCE;

export const RESOLUTION_MODES = [
  "none",
  "certified_final_answer",
  "advisory_best_supported_answer",
] as const;
export type ResolutionMode = (typeof RESOLUTION_MODES)[number];

export interface ConfidenceResolutionResult {
  /** The body to surface to the user when `resolutionApplied=true`.
   *  Equals `canonicalFinalAnswer` verbatim when the layer did not
   *  apply (withheld / failed / claim-safety reject). */
  resolvedPublicAnswer: string;
  /** Always the canonical layer label. Distinct from
   *  `finalPublicAnswerSource`. */
  resolvedPublicAnswerSource: ResolvedPublicAnswerSource;
  /** True only when a resolution template was applied AND the
   *  claim-safety guard accepted the result. */
  resolutionApplied: boolean;
  /** none / certified_final_answer / advisory_best_supported_answer. */
  resolutionMode: ResolutionMode;
  /** Public-safe reason codes describing why the layer applied or
   *  abstained. Never includes raw model jargon. */
  resolutionReasons: string[];
  /** SHA-256 of the canonical final answer (post-trim, NFC). Lets
   *  every downstream surface verify the layer ran on the same body
   *  the protocol blessed. */
  canonicalFinalAnswerHash: string;
  /** Admin-only. Populated only when the claim-safety guard rejected
   *  a candidate resolution. MUST NOT leak to public viewers / PDF. */
  resolutionRejectedReason?: string;
}

/** Set of admin-only field keys on a `ConfidenceResolutionResult` that
 *  MUST be stripped before any public-export surface (PDF, share-link,
 *  certificate-verify). */
export const CONFIDENCE_RESOLUTION_ADMIN_ONLY_KEYS: readonly (keyof ConfidenceResolutionResult)[] = [
  "resolutionRejectedReason",
] as const;

/** Build the public-safe projection of a resolution result. Strips
 *  admin-only fields. Pure. */
export function toPublicConfidenceResolution(
  r: ConfidenceResolutionResult,
): Omit<ConfidenceResolutionResult, "resolutionRejectedReason"> {
  const { resolutionRejectedReason: _omit, ...rest } = r;
  void _omit;
  return rest;
}
