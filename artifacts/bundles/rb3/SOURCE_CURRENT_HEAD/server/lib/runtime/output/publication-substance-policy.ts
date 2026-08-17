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

// ─────────────────────────────────────────────────────────────────────────────
// Task #2229 (WS2): Truncated body detection and partial-document disclosure.
//
// A synthesized body can be technically above the substance floor while still
// being incomplete — e.g. the model was cut off mid-sentence, or only part of
// an uploaded document was analysed. Callers should use these helpers to gate
// and label such outputs rather than presenting them as fully-reasoned answers.
// ─────────────────────────────────────────────────────────────────────────────

/** Sentence-ending punctuation that indicates a complete thought. */
const SENTENCE_END_RX = /[.!?…]["')\]]*\s*$/;

/**
 * Returns true when `text` appears truncated — i.e. it does not end with
 * recognisable sentence-closing punctuation. A block-delimiter like
 * `<!-- /BLOCK_... -->` is also treated as a valid terminator.
 *
 * This is a heuristic: it will miss multi-sentence truncations that happen to
 * end on a punctuation boundary, but it reliably catches the most common
 * mid-sentence cut-offs produced when synthesis was interrupted.
 */
export function isBodyTruncated(text: string | null | undefined): boolean {
  if (!text || text.trim().length === 0) return false;
  const trimmed = text.trimEnd();
  if (SENTENCE_END_RX.test(trimmed)) return false;
  // Block-delimiter terminus counts as a clean ending.
  if (trimmed.endsWith("-->")) return false;
  return true;
}

/**
 * Returns a disclosure sentence to append when document analysis was partial
 * (i.e. the source document exceeded the analysis window and only a subset
 * was processed). Callers should include this in the response metadata or
 * the BLOCK_CONFIDENCE section rather than silently omitting the limitation.
 *
 * @param coveredChars  — number of characters from the document that were
 *                        actually processed.
 * @param totalChars    — total character length of the uploaded document.
 */
export function buildPartialDocDisclosure(
  coveredChars: number,
  totalChars: number,
): string {
  if (totalChars <= 0 || coveredChars >= totalChars) return "";
  const pct = Math.round((coveredChars / totalChars) * 100);
  return (
    `Note: this analysis covered approximately ${pct}% of the submitted document` +
    ` (${coveredChars.toLocaleString()} of ${totalChars.toLocaleString()} characters).` +
    ` Conclusions are limited to the analysed portion.`
  );
}
