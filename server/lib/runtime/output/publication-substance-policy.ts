/**
 * Publication Substance Policy — shared floor constants and predicate.
 *
 * SINGLE SOURCE OF TRUTH for publication body-length floors.
 *
 * All callers that need to determine whether a synthesized output is
 * substantive enough to publish (advisory) or certify MUST import
 * from this module. No site may hardcode 300 or 750 independently.
 *
 * Floors:
 *   SUBSTANCE_FLOOR_ADVISORY  (300) — minimum for any published body.
 *     Bodies shorter than this are treated as empty/collapsed and must
 *     not be released under any publication state.
 *
 *   SUBSTANCE_FLOOR_CERTIFIED (750) — minimum for a certified or advisory
 *     publication. Bodies between 300–749 chars may represent structural
 *     stubs (e.g. a fixed-length synthesis failure placeholder) and must
 *     not receive a positive publication outcome. This is the
 *     BREACH_OUTPUT_COLLAPSE floor enforced by the invariant checker.
 *
 * Gate and persister agreements:
 *   isSubstantivePublicationOutput(text)          → text.length >= 300
 *   isSubstantivePublicationOutput(text, 750)     → text.length >= 750
 *   Both callers return identical booleans at boundary lengths:
 *     299  → false  (below advisory floor)
 *     300  → true   (at advisory floor)
 *     500  → true   (between floors)
 *     749  → false  with SUBSTANCE_FLOOR_CERTIFIED; true with advisory
 *     750  → true   (at certified floor)
 */

export const SUBSTANCE_FLOOR_ADVISORY = 300;
export const SUBSTANCE_FLOOR_CERTIFIED = 750;

/**
 * Returns true when `text` meets the publication substance floor.
 *
 * @param text  — the synthesized output body (null/undefined treated as empty)
 * @param floor — minimum character count; defaults to SUBSTANCE_FLOOR_ADVISORY (300)
 */
export function isSubstantivePublicationOutput(
  text: string | null | undefined,
  floor: number = SUBSTANCE_FLOOR_ADVISORY,
): boolean {
  if (!text) return false;
  return text.trim().length >= floor;
}
