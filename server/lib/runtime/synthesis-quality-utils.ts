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

// ─── Boilerplate / template-residue detector (Task #1411) ─────────────────

/**
 * The canonical grounding instruction added to CANONICAL_RESPONSE_SHELL in
 * final-answer-synthesizer.ts. Exported as a named constant so tests can
 * assert its exact content and detect regressions without importing the full
 * synthesizer module (which has heavy side-effect imports).
 */
export const SYNTHESIS_GROUNDING_INSTRUCTION =
  "If the available signal is insufficient to make a section specific, say so briefly instead of inventing or using generic filler.";

/** Named rejection/degradation codes produced by the boilerplate detector. */
export const BOILERPLATE_CODES = [
  "GENERIC_FRAMEWORK_BOILERPLATE",
  "UNGROUNDED_DECISION_DRIVERS",
  "UNSPECIFIC_RECOMMENDED_ACTION",
  "TEMPLATE_RESIDUE_IN_PUBLIC_OUTPUT",
] as const;

export type BoilerplateCode = (typeof BOILERPLATE_CODES)[number];

/**
 * Verbatim template-residue phrases that must never appear in public output.
 * Each regex is tested deterministically — no LLM calls required.
 */
export const TEMPLATE_RESIDUE_PHRASES: ReadonlyArray<RegExp> = [
  /\bReversibility of the choice\b/i,
  /\bTime sensitivity and cost of waiting\b/i,
  /\bProceed conditionally,?\s+anchored on\b/i,
  /\banchored on the dominant constraint\b/i,
  /\bdecision tradeoff creates a real constraint\b/i,
  /\bapparently define it outcome\b/i,
  /\bconstraint that must be resolved\b/i,
  /\bThere are several factors to consider\b/i,
  /\bIn today'?s rapidly evolving landscape\b/i,
  /\bAI offers profound enhancements?\b/i,
  /\bPossibly\.\s+Here'?s?\s+a\s+structured\b/i,
  /\bContext and Overview\b/i,
  /\bThis is a complex issue\b/i,
  // Task #1597 — patterns from GENERIC_CONSTRAINT_PATTERNS that can also
  // appear in synthesized output when ASS filtering is bypassed. Added here
  // so all output paths (primary synthesis, advisory recovery, provisional
  // baseline, verified-phase rescue) pass the same residue gate.
  /\btiming and tradeoff misalignment\b/i,
  /\bhigh-stakes governance\b/i,
  /\bkey variables remain unresolved\b/i,
  /\bthe decision tradeoff\b/i,
];

/**
 * Generic decision-theory framework terms that are suspicious when they are
 * the *entire* content of a short section (< 150 chars). Long analytical
 * blocks may legitimately use these terms paired with concrete content.
 */
export const FRAMEWORK_ONLY_TERMS: ReadonlyArray<RegExp> = [
  /\breversibility\b/i,
  /\btime sensitivity\b/i,
  /\bdominant constraint\b/i,
  /\bdecision tradeoff\b/i,
  /\bcost of waiting\b/i,
];

/**
 * Detect generic boilerplate and template residue in a text block.
 *
 * Returns `flagged: true` with named codes when issues are found.
 * The detector is deterministic — no LLM calls, no I/O. All exported symbols
 * are pure functions with no side-effects.
 *
 * The detector MUST NOT reject valid abstract conceptual analysis merely
 * because the prompt is philosophical or abstract (ethics, art theory, etc.).
 * Template-residue phrases are the primary signal; framework-only heuristics
 * fire only on short, sparse text blocks.
 */
export function detectBoilerplate(text: string): { flagged: boolean; codes: BoilerplateCode[] } {
  if (!text || typeof text !== "string") return { flagged: false, codes: [] };
  const codes = new Set<BoilerplateCode>();

  // 1. Verbatim template residue — highest confidence, always flagged.
  for (const rx of TEMPLATE_RESIDUE_PHRASES) {
    rx.lastIndex = 0;
    if (rx.test(text)) {
      codes.add("TEMPLATE_RESIDUE_IN_PUBLIC_OUTPUT");
      break; // one match is sufficient to flag the code
    }
  }

  // 2. Framework-only heuristic — only fires on short isolated text blocks
  //    (< 150 chars). Long blocks may legitimately use framework terms paired
  //    with concrete content (e.g. philosophical or ethics analysis).
  let frameworkHits = 0;
  for (const rx of FRAMEWORK_ONLY_TERMS) {
    rx.lastIndex = 0;
    if (rx.test(text)) frameworkHits++;
  }
  if (frameworkHits >= 2 && text.trim().length < 150) {
    codes.add("UNGROUNDED_DECISION_DRIVERS");
  }
  // GENERIC_FRAMEWORK_BOILERPLATE also requires a short text window so that
  // legitimate ethics / philosophy / art analysis that happens to use
  // decision-theory vocabulary is not incorrectly flagged (Task #1411).
  if (frameworkHits >= 3 && text.trim().length < 200) {
    codes.add("GENERIC_FRAMEWORK_BOILERPLATE");
  }

  // 3. Unspecific recommended action — "Proceed conditionally" is a banned
  //    template phrase regardless of length or surrounding content.
  if (/\bProceed conditionally\b/i.test(text)) {
    codes.add("UNSPECIFIC_RECOMMENDED_ACTION");
  }

  return { flagged: codes.size > 0, codes: [...codes] };
}
