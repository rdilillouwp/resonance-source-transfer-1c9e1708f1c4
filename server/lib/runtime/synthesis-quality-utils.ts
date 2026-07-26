import { getCoreFieldLabels } from "../../../shared/route-shell-labels";
import { ADVISORY_FALLBACK_FORBIDDEN_APPENDS } from "./output/advisory-vocabulary";

/**
 * Task #1398 — Synthesis Quality Gate Utilities
 *
 * Deterministic field1 sentence-quality helpers used by:
 *   - `final-answer-synthesizer.ts` (Steps 1 & 2 quality gate)
 *   - `finalization-gate.ts`         (Step 3 safety-net guard)
 *   - Unit tests                     (import real production logic, no copies)
 *
 * All exported symbols are pure functions with no side-effects or I/O.
 * They must not import any runtime or database dependencies.
 */

/**
 * Compound structural markers that make a single-sentence field1
 * "rich" enough to pass the sentence-count spec without a 2-sentence minimum.
 *
 * Covers: semicolon, colon, spaced em-dash, unspaced em-dash,
 * and comma followed by a coordinating conjunction.
 */
export const COMPOUND_MARKERS_RE = /[;:]| — |—|,\s*(and|but|or|yet|so|nor)\b/i;

/**
 * Decision-route Core Read section headings used by the Step 3 finalization-gate
 * guard to score phase outputs and confirm structural presence.
 * These are the decision_ethics_tradeoff field labels (Task #1775) — used here
 * as a generic scoring heuristic because the phase-scoring path has no route
 * context. Non-decision routes will not match these headings; their outputs
 * are scored by length only (no +1000 bonus), which is acceptable.
 * Task #1775: do NOT expand this list with other route's labels — keep it
 * scoped to the decision shell as an explicit generic-fallback heuristic.
 */
const _decisionLabels = getCoreFieldLabels("decision_ethics_tradeoff");
export const REQUIRED_CANONICAL_SECTIONS = [
  _decisionLabels.field1,
  _decisionLabels.field2,
  _decisionLabels.field3,
  _decisionLabels.field4,
] as const;

/** Count the number of terminal sentences in `text`. */
export function countBottomLineSentences(text: string): number {
  return (text.match(/[^.!?]+[.!?]+/g) ?? []).length;
}

/**
 * A "rich single" field1 passes the sentence-count spec without needing
 * the 2-sentence minimum: exactly 1 sentence, >80 chars, AND ≥1 compound marker.
 * Named "BottomLine" for historical reasons; applies positionally to field1 of
 * any route (Task #1775).
 *
 * Step 1 in the synthesizer accepts these as structurally valid (no failure added).
 */
export function isBottomLineRichSingle(text: string): boolean {
  const sentences = countBottomLineSentences(text);
  return sentences === 1 && text.length > 80 && COMPOUND_MARKERS_RE.test(text);
}

/**
 * A "near-miss rich" field1 fails Step 1 but is substantive enough to
 * qualify for advisory degradation in Step 2 (rather than a hard quality fail):
 * exactly 1 sentence, >80 chars, but NO compound markers.
 * Named "BottomLine" for historical reasons; applies positionally to field1 of
 * any route (Task #1775).
 *
 * Thin sentences (≤80 chars) are NOT near-miss rich — they must hard-fail.
 */
export function isBottomLineNearMissRich(text: string): boolean {
  const sentences = countBottomLineSentences(text);
  return sentences === 1 && text.length > 80 && !COMPOUND_MARKERS_RE.test(text);
}

/**
 * A "thin" field1: exactly 1 sentence AND ≤80 chars.
 * Named "BottomLine" for historical reasons; applies positionally to field1 of
 * any route (Task #1775). Always hard-fails quality regardless of synthesized output size.
 */
export function isBottomLineThin(text: string): boolean {
  const sentences = countBottomLineSentences(text);
  return sentences === 1 && text.length <= 80;
}

/**
 * Returns true when the synthesized output contains all four decision-route Core Read
 * headings. Used by the Step 3 finalization-gate guard as a structural heuristic:
 * the override only fires if the output is genuine structured content (not a blob).
 * Non-decision routes will not match; their outputs are accepted on length alone.
 * Task #1775: headings sourced from getCoreFieldLabels("decision_ethics_tradeoff") —
 * see REQUIRED_CANONICAL_SECTIONS above.
 */
export function hasAllRequiredSections(synthesizedText: string): boolean {
  return REQUIRED_CANONICAL_SECTIONS.every((section) =>
    synthesizedText.includes(section),
  );
}

/**
 * Count bullet items in a field2 (WHAT MATTERS MOST) section text block.
 * Lines matching "- ", "• ", or "* " at the start (optionally indented) are counted.
 * Falls back to counting non-empty lines when no bullet markers exist.
 * Mirrors the inline logic previously in final-answer-synthesizer.ts — exported
 * here for testability and single-source-of-truth use in the synthesizer (Task #1401).
 */
export function countWmmBullets(text: string): number {
  const bulletLines = text.match(/^\s*[-•*]\s+/gm);
  if (bulletLines) return bulletLines.length;
  return text.split("\n").filter(l => l.trim().length > 0).length;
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

  // 1b. Advisory fallback boilerplate — phrases that were historically appended
  // by buildDeterministicAdvisoryFallback. Imported from advisory-vocabulary.ts
  // so both the gate and the resolver share the same phrase list without drift.
  if (!codes.has("TEMPLATE_RESIDUE_IN_PUBLIC_OUTPUT")) {
    for (const phrase of ADVISORY_FALLBACK_FORBIDDEN_APPENDS) {
      if (text.includes(phrase)) {
        codes.add("TEMPLATE_RESIDUE_IN_PUBLIC_OUTPUT");
        break;
      }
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
