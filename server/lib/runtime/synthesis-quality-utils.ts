/**
 * Task #1398 — Synthesis Quality Gate Utilities
 *
 * Deterministic BOTTOM LINE sentence-quality helpers used by:
 *   - `final-answer-synthesizer.ts` (Steps 1 & 2 quality gate)
 *   - `finalization-gate.ts`         (Step 3 safety-net guard)
 *   - Unit tests                     (import real production logic, no copies)
 *
 * All exported symbols are pure functions with no side-effects or I/O.
 * They must not import any runtime or database dependencies.
 */

/**
 * Compound structural markers that make a single-sentence BOTTOM LINE
 * "rich" enough to pass the sentence-count spec without a 2-sentence minimum.
 *
 * Covers: semicolon, colon, spaced em-dash, unspaced em-dash,
 * and comma followed by a coordinating conjunction.
 */
export const COMPOUND_MARKERS_RE = /[;:]| — |—|,\s*(and|but|or|yet|so|nor)\b/i;

/**
 * Required canonical section headings that must appear in every synthesized
 * output. Used by the Step 3 finalization-gate guard to confirm the
 * synthesized text is genuine structured output, not just a long string.
 */
export const REQUIRED_CANONICAL_SECTIONS = [
  "BOTTOM LINE",
  "WHAT MATTERS MOST",
  "WHERE THIS GETS UNSTABLE",
  "WHEN THE ANSWER CHANGES",
] as const;

/** Count the number of terminal sentences in `text`. */
export function countBottomLineSentences(text: string): number {
  return (text.match(/[^.!?]+[.!?]+/g) ?? []).length;
}

/**
 * A "rich single" BOTTOM LINE passes the sentence-count spec without needing
 * the 2-sentence minimum: exactly 1 sentence, >80 chars, AND ≥1 compound marker.
 *
 * Step 1 in the synthesizer accepts these as structurally valid (no failure added).
 */
export function isBottomLineRichSingle(text: string): boolean {
  const sentences = countBottomLineSentences(text);
  return sentences === 1 && text.length > 80 && COMPOUND_MARKERS_RE.test(text);
}

/**
 * A "near-miss rich" BOTTOM LINE fails Step 1 but is substantive enough to
 * qualify for advisory degradation in Step 2 (rather than a hard quality fail):
 * exactly 1 sentence, >80 chars, but NO compound markers.
 *
 * Thin sentences (≤80 chars) are NOT near-miss rich — they must hard-fail.
 */
export function isBottomLineNearMissRich(text: string): boolean {
  const sentences = countBottomLineSentences(text);
  return sentences === 1 && text.length > 80 && !COMPOUND_MARKERS_RE.test(text);
}

/**
 * A "thin" BOTTOM LINE: exactly 1 sentence AND ≤80 chars.
 * These always hard-fail quality regardless of how large the synthesized output is.
 * The Step 2 advisory degradation must never fire for thin BOTTOM LINEs.
 */
export function isBottomLineThin(text: string): boolean {
  const sentences = countBottomLineSentences(text);
  return sentences === 1 && text.length <= 80;
}

/**
 * Returns true when the synthesized output contains all four required canonical
 * section headings. Used by the Step 3 finalization-gate guard as an additional
 * structural check: the override only fires if the output is genuine structured
 * content, not just a long unformatted blob.
 */
export function hasAllRequiredSections(synthesizedText: string): boolean {
  return REQUIRED_CANONICAL_SECTIONS.every((section) =>
    synthesizedText.includes(section),
  );
}
