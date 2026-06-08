// ═══════════════════════════════════════════════════════════════════════════
// OUTPUT QUALITY PATTERNS — Task #1883
//
// Single source of truth for deterministic quality-detection pattern sets
// shared between checkOutputIntegrityGate (output-integrity-gate.ts) and
// the async final output quality gate (final-output-quality-gate.ts).
//
// Rules for this module:
//   • Pure data + pure functions — no I/O, no DB, no async.
//   • No LLM calls or LLM-backed logic.
//   • Exported symbols are the authoritative definitions; downstream modules
//     must NOT re-declare their own copies of these lists.
//   • Pattern additions/removals here automatically propagate to both gates.
// ═══════════════════════════════════════════════════════════════════════════

// ─── Fake-refusal detection ───────────────────────────────────────────────
//
// Canned refusal phrases that indicate an evasion without a reasoning chain.
// Distinguished from genuine knowledge-gap refusals (which include explicit
// reasoning). Checked via case-insensitive `.includes()` on the full output.

export const FAKE_REFUSAL_PATTERNS: readonly string[] = [
  "i cannot determine",
  "this is beyond my",
  "i am not able to determine",
  "it's impossible to say",
  "there is no way to know",
  "i don't have the ability to",
  "i'm not qualified to",
  "this question is unanswerable",
  "i lack the expertise to",
  "this is not something i can address",
];

// Markers indicating a genuine reasoning chain is present.
// When any of these match, a FAKE_REFUSAL_PATTERNS hit is excused — the
// output is providing reasoned analysis, not a naked evasion.
export const REASONING_CHAIN_INDICATORS: readonly RegExp[] = [
  /\bbecause\b/i,
  /\btherefore\b/i,
  /\bsince\b/i,
  /\bas a result\b/i,
  /\bconsequently\b/i,
  /\bthis means\b/i,
  /\bthe reason\b/i,
  /\bdue to\b/i,
  /\bwhich suggests\b/i,
  /\bthis indicates\b/i,
  /\bgiven that\b/i,
  /\banalysis shows\b/i,
  /\bspecifically because\b/i,
  /\bto elaborate\b/i,
];

// ─── Explicit refusal phrases ─────────────────────────────────────────────
//
// Direct refusal statements that indicate the output's primary posture is
// non-answer. Checked via case-insensitive `.includes()` on the full output.
// These phrases are specific enough that false-positive risk is low in formal
// analysis contexts; see the false-positive guard note below.
//
// False-positive guard: isolated uncertainty in substantive reasoning does NOT
// trigger this check. Examples that should pass:
//   "You cannot treat this as risk-free."
//   "This does not mean you should quit immediately."
//   "I cannot call this a clean yes, but the stronger move is to decline."
// None of these contain the exact multi-word phrases listed below.

export const REFUSAL_PHRASES: readonly string[] = [
  "i can't answer",
  "i cannot answer",
  "this cannot be resolved",
  "insufficient information",
  "please clarify",
  "i can't release a reliable answer",
  "i am unable to provide",
  "i'm unable to provide",
  "i cannot provide",
  "i don't have enough",
  "i do not have enough",
  "it is not possible to",
  "it's not possible to",
  "this cannot be answered",
  "this question cannot",
];

// ─── Generic boilerplate opener patterns ─────────────────────────────────
//
// Opener phrases that signal the model produced a generic assistant response
// rather than substantive analysis. Regexes are anchored with ^ so they only
// fire when the pattern appears at the very start of the output (after trim).
// This prevents false positives from the same words appearing mid-analysis.

export const GENERIC_BOILERPLATE_PATTERNS: readonly RegExp[] = [
  /^certainly[!,.]?\s/i,
  /^of course[!,.]?\s/i,
  /^i'?d be happy to help/i,
  /^sure[!,.]?\s+here/i,
  /^great question[!.]?\s/i,
  /^absolutely[!,.]?\s/i,
];

// ─── Detection helpers ─────────────────────────────────────────────────────

/**
 * Detects fake refusal: a canned refusal pattern WITHOUT a reasoning chain.
 *
 * A refusal phrase paired with explicit reasoning ("I cannot determine this
 * because…") is not a fake refusal — it is a reasoned knowledge-gap response.
 * Only bare evasions (refusal phrase + no reasoning chain) are flagged.
 */
export function detectFakeRefusal(
  output: string,
): { isFakeRefusal: boolean; matchedPattern: string | null; hasReasoning: boolean } {
  const lower = output.toLowerCase();
  let matchedPattern: string | null = null;
  for (const phrase of FAKE_REFUSAL_PATTERNS) {
    if (lower.includes(phrase)) {
      matchedPattern = phrase;
      break;
    }
  }
  if (!matchedPattern) return { isFakeRefusal: false, matchedPattern: null, hasReasoning: false };
  const hasReasoning = REASONING_CHAIN_INDICATORS.some((pat) => {
    pat.lastIndex = 0;
    const m = pat.test(output);
    pat.lastIndex = 0;
    return m;
  });
  return { isFakeRefusal: !hasReasoning, matchedPattern, hasReasoning };
}

/**
 * Detects a generic boilerplate opener: the output starts with a generic
 * assistant-style phrase (e.g. "Certainly, …" / "Of course, …").
 *
 * Only the beginning of the output (up to 400 chars) is checked — the
 * ^ anchors in GENERIC_BOILERPLATE_PATTERNS ensure this naturally.
 */
export function detectBoilerplateOpener(output: string): boolean {
  const trimmed = output.trim();
  return GENERIC_BOILERPLATE_PATTERNS.some((pat) => pat.test(trimmed));
}

/**
 * Detects an explicit refusal phrase in the output.
 * Returns the matched phrase or null if none match.
 *
 * Scans the full output (case-insensitive). The phrases in REFUSAL_PHRASES
 * are specific multi-word constructions that are extremely unlikely to appear
 * in legitimate formal analysis content without refusal intent.
 */
export function detectRefusalPhrase(output: string): string | null {
  const lower = output.toLowerCase();
  for (const phrase of REFUSAL_PHRASES) {
    if (lower.includes(phrase)) return phrase;
  }
  return null;
}
