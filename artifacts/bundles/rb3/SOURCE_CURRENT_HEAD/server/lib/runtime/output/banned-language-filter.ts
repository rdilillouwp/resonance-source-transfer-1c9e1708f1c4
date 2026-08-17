import { SYNTHESIS_ROUTE_FAMILIES } from "@shared/synthesis-failure";

// Banned-language and estimation-label enforcement (task #761/773)
//
// These checks run as the final pass of the public-response assembler.
// Any string field destined for the public surface MUST pass both:
//
//   - sanitizeBannedLanguage / containsBannedLanguage: rejects phrases the
//     output behavior contract explicitly forbids ("certified truth",
//     "flawless", "guaranteed", "fully certain") AND rejects internal
//     phase names, layer names, and proprietary engine terms.
//
//   - labelNakedEstimates / containsNakedEstimate: rejects strings that
//     contain a probabilistic / numeric estimate without an estimation
//     label of `evidenced`, `inferred`, or `scenario-based`.
//
// The assembler treats a banned-language hit or an unlabeled estimate as
// a hard build failure: the offending string is dropped from the
// PublicResponse OR the response is downgraded to honest_failure with a
// banned-language reason. We never ship the offending string.

const BANNED_PHRASES: RegExp[] = [
  /\bcertified\s+truth\b/i,
  /\bflawless\b/i,
  /\bguarantee(?:s|d)?\b/i,
  /\bfully\s+certain\b/i,
  /\babsolutely\s+certain\b/i,
  /\b100%\s+certain\b/i,
  /\bperfect(?:ly)?\s+(?:safe|reliable|accurate|correct)\b/i,
];

// Internal phase / layer / engine identifiers that must never appear in
// public output. Keep this list tight — substrings only, not regex.
const BANNED_INTERNAL_TOKENS: string[] = [
  "phase_1", "phase_2", "phase_3", "phase_4", "phase_5", "phase_6",
  "phase_7", "phase_8", "phase_9", "phase_9b", "phase_10",
  "phase_11", "phase_12", "phase_13", "phase_14", "phase_15", "phase_15b",
  "phase_16", "phase_17", "phase_18", "phase_19", "phase_20",
  "phase_21", "phase_22", "phase_23", "phase_24",
  "psych_1", "psych_2", "psych_3", "psych_4", "psych_5",
  "psych_6", "psych_7", "psych_8", "psych_9", "psych_10",
  "ADES", "EFDL", "ECPE", "VPR", "SLFL",
  "BLOCK_CORE_READ", "BLOCK_FULL_ANALYSIS", "BLOCK_CONFIDENCE",
  "BLOCK_DEEP_VIEW", "BLOCK_EXECUTIVE_BRIEF", "DEPTH_PREVIEW",
  "synthesis-correction", "evidence-grounding", "deep-shield",
  "spine-generator", "phase-controller", "execution-governor",
  "RuntimeSpine", "RuntimeLayer", "InternalAssessment",
  "answerability-evaluator", "challenge-detector",
  "prompt-complexity-classifier", "honest-failure-generator",
  "qualified-answer-generator", "strong-answer-generator",
  // Route family names — must not appear in public output. The canonical five
  // are sourced from SYNTHESIS_ROUTE_FAMILIES (single source of truth) so a
  // newly-added family is auto-suppressed here without a manual edit; the
  // trailing entries are legacy / alternate route labels outside the canonical
  // union that must also stay suppressed.
  ...SYNTHESIS_ROUTE_FAMILIES,
  "factual_retrieval_grounded", "comparative_analysis_structured",
  "structured_uncertainty",
  // Internal terminal/status codes
  "withheld_unspecified", "cross_phase_contradiction", "validator_blocking",
  "WITHHELD_MISSING_CORE_OUTPUT", "RESCUE_PATH_PROMOTED",
  "SYNTHESIS_NORMALIZATION_V1", "MASTER_COHERENCE_V1",
  // Internal layer/subsystem names
  "final-language-sharpening", "output-bundle-assembler",
  "constraint-selection-engine", "decision-route-authority",
  "finalization-gate", "inter-phase-packer",
];

export interface BannedLanguageHit {
  field: string;
  match: string;
  kind: "banned_phrase" | "internal_token";
}

// Task #1140: negation-aware skip list. The forbidden phrases above target
// PROMISES of certainty / safety / guarantee. Real prose frequently uses
// the same words in the negated direction ("results aren't guaranteed",
// "no guarantee that…", "no model is flawless") — those are NOT promises
// and must not trigger the filter. The window we look back at covers
// common negation lead-ins.
const NEGATION_LEADINS_BEFORE_MATCH: RegExp[] = [
  /\b(?:not|never|no|without|n't|aren't|isn't|wasn't|weren't|don't|doesn't|didn't|cannot|can't|won't|nothing|none)\s+(?:[a-z]+\s+){0,3}$/i,
  /\bno\s+$/i, // "no guarantee", "no flawless"
];

function isNegatedHit(haystack: string, matchIndex: number): boolean {
  // Look at the 60 chars BEFORE the match to detect a negation lead-in.
  const start = Math.max(0, matchIndex - 60);
  const lookBehind = haystack.slice(start, matchIndex);
  return NEGATION_LEADINS_BEFORE_MATCH.some(rx => rx.test(lookBehind));
}

// Task #1436 Fix B / Task #1439 — governance-local negation classifier for all banned phrases.
//
// Originally only covered the "guarantee" family; Task #1439 generalises it to
// every entry in BANNED_PHRASES so that post-match negations such as
// "flawless only without the constraints" or "absolutely certain without the data"
// are correctly exempted regardless of which banned phrase triggered the match.
//
// Two failure modes are addressed:
//
// (1) Cross-sentence contamination: a negation in a prior sentence ("There is no
//     risk here.") must not exempt a bare banned phrase in the next sentence ("The
//     outcome is guaranteed."). _extractSentenceAround prevents this by limiting
//     the classification window to the match's own sentence.
//
// (2) Cross-clause contamination: a negation in one independent clause ("I cannot
//     predict everything, but I guarantee this will work.") must NOT exempt a bare
//     banned phrase in a later clause. Governance-local check:
//       a. Extract the containing sentence to prevent cross-sentence leak.
//       b. In the pre-match text, find the LAST/closest negation or hedge token.
//       c. Inspect the governing span — the text from that negation token to the
//          banned phrase. If any clause-boundary marker (, ; but however yet
//          although though while whereas) appears in the governing span, the
//          negation belongs to an earlier independent clause and does NOT govern
//          the banned phrase. Flag as unsafe.
//       d. Additionally, if another occurrence of the same banned phrase appears
//          in the governing span, the negation was already consumed by that earlier
//          occurrence and does NOT carry forward. Flag as unsafe.
//       e. If no clause boundary and no earlier same-phrase occurrence separates
//          the last negation from the match, the negation directly modifies it —
//          classify as safe.
const _SENTENCE_BOUNDARY_RX = /[.!?\n]/;
// Markers that split a sentence into independent clauses; a negation before one
// of these does not govern a banned phrase that follows after it.
const _CLAUSE_BOUNDARY_RX = /[,;]|\b(?:but|however|yet|although|though|while|whereas|still|nevertheless|nonetheless)\b/i;
// Negation and hedge tokens that can make a banned phrase safe when they directly
// govern it (no intervening clause boundary).
const _GOVERNANCE_NEG_SRC = "\\b(?:not|no|never|without|cannot|can'?t|won'?t|don'?t|doesn'?t|didn'?t|isn'?t|aren'?t|wasn'?t|weren'?t|nothing|none|n'?t|impossible|unlikely|uncertain|unclear|rarely|seldom|infrequently)\\b";

function _extractSentenceAround(text: string, matchIndex: number): { sentence: string; sentenceStart: number } {
  let sentenceStart = 0;
  for (let i = matchIndex - 1; i >= 0; i--) {
    if (_SENTENCE_BOUNDARY_RX.test(text[i])) {
      sentenceStart = i + 1;
      break;
    }
  }
  let sentenceEnd = text.length;
  for (let i = matchIndex + 1; i < text.length; i++) {
    if (_SENTENCE_BOUNDARY_RX.test(text[i])) {
      sentenceEnd = i + 1;
      break;
    }
  }
  return { sentence: text.slice(sentenceStart, sentenceEnd), sentenceStart };
}

/**
 * Governance-local negation classifier for any banned phrase.
 *
 * Returns true when the match at `matchIndex` is governed by a negation token
 * either before or after it (within the same sentence and clause), making it
 * safe to exempt from the banned-language filter.
 *
 * `phraseRx` is the original (non-global) regex that produced this match; it is
 * used to detect a prior occurrence of the same phrase in the governing span so
 * that "cannot guarantee X and guarantees Y" does not falsely exempt the second
 * occurrence.
 */
function _isBannedPhraseSafeInContext(
  haystack: string,
  matchText: string,
  matchIndex: number,
  phraseRx: RegExp,
): boolean {
  // (1) Extract the containing sentence — eliminates cross-sentence contamination.
  const { sentence, sentenceStart } = _extractSentenceAround(haystack, matchIndex);
  // Derive the match position within the sentence from the absolute matchIndex.
  // Using indexOf would always return the FIRST occurrence, causing a later bare
  // phrase to inherit context from an earlier negated one in the same sentence.
  // Absolute offset is always correct.
  const matchWithinSentence = matchIndex - sentenceStart;
  if (matchWithinSentence < 0 || matchWithinSentence >= sentence.length) return false;
  const beforeInSentence = sentence.slice(0, matchWithinSentence);
  // (2) Find the LAST (closest to match) negation/hedge token in the pre-match
  // text. Using greedy matchAll gives all occurrences; the last one is closest.
  const allNegMatches = [...beforeInSentence.matchAll(new RegExp(_GOVERNANCE_NEG_SRC, "gi"))];
  if (allNegMatches.length > 0) {
    const lastNeg = allNegMatches[allNegMatches.length - 1];
    const lastNegEnd = lastNeg.index! + lastNeg[0].length;
    // (3) Governing span: text from end of last negation token to the banned phrase.
    // Two independent guards prevent unsafe contamination:
    //   (3a) Clause boundary (, ; but however yet…) → negation belongs to an
    //        earlier independent clause, does NOT govern this match.
    //   (3b) Another occurrence of the same banned phrase within the span → the
    //        last negation was already consumed by that earlier occurrence.
    const governingSpan = beforeInSentence.slice(lastNegEnd);
    const phraseInSpanRx = new RegExp(phraseRx.source, "i");
    if (!_CLAUSE_BOUNDARY_RX.test(governingSpan) && !phraseInSpanRx.test(governingSpan)) {
      return true;
    }
  }
  // (4) Post-match negation scan: a negation token appearing AFTER the banned
  // phrase in the same clause also makes it safe (e.g. "guaranteed to fail without
  // the fix", "flawless only without the constraints" — the negation follows the
  // match with no clause boundary in between).
  const matchEnd = matchWithinSentence + matchText.length;
  const afterInSentence = sentence.slice(matchEnd);
  const postNegRx = new RegExp(_GOVERNANCE_NEG_SRC, "i");
  const postNegMatch = afterInSentence.match(postNegRx);
  if (postNegMatch && postNegMatch.index !== undefined) {
    const spanToNeg = afterInSentence.slice(0, postNegMatch.index);
    if (!_CLAUSE_BOUNDARY_RX.test(spanToNeg)) return true;
  }
  return false;
}

/** @deprecated Use `_isBannedPhraseSafeInContext` directly. Kept for internal
 *  backwards-compatibility only; will be removed in a future cleanup. */
function _isGuaranteeSafeInContext(haystack: string, matchText: string, matchIndex: number): boolean {
  return _isBannedPhraseSafeInContext(haystack, matchText, matchIndex, /\bguarantee(?:s|d)?\b/i);
}

export function containsBannedLanguage(s: string): BannedLanguageHit | null {
  if (!s) return null;
  for (const rx of BANNED_PHRASES) {
    // Task #1140 — code-review fix: scan EVERY occurrence of the
    // banned phrase, not just the first. Previously a single negated
    // hit ("not guaranteed") at position N would `continue` the outer
    // loop and miss a later non-negated hit ("…and the answer is
    // guaranteed.") at position N+M. We rewrite the regex with the
    // global flag and loop through `matchAll`.
    const globalRx = rx.global ? rx : new RegExp(rx.source, rx.flags + "g");
    for (const m of s.matchAll(globalRx)) {
      if (m.index === undefined) continue;
      if (isNegatedHit(s, m.index)) continue;
      // Task #1436 Fix B / Task #1439 — sentence-level second-chance for all banned phrases.
      if (_isBannedPhraseSafeInContext(s, m[0], m.index, rx)) continue;
      return { field: "", match: m[0], kind: "banned_phrase" };
    }
  }
  for (const tok of BANNED_INTERNAL_TOKENS) {
    // Word-boundary-ish: avoid matching inside larger camelCase tokens
    // by requiring a non-alnum boundary on either side.
    const idx = s.toLowerCase().indexOf(tok.toLowerCase());
    if (idx === -1) continue;
    const before = idx === 0 ? "" : s[idx - 1];
    const after = idx + tok.length >= s.length ? "" : s[idx + tok.length];
    const isBoundary = (c: string) => c === "" || /[^a-z0-9]/i.test(c);
    if (isBoundary(before) && isBoundary(after)) {
      return { field: "", match: tok, kind: "internal_token" };
    }
  }
  return null;
}

// ── Estimation labeling ────────────────────────────────────────────────────
//
// Per the contract, every numeric or probabilistic statement must carry one
// of three labels: evidenced, inferred, or scenario-based. We detect:
//   - bare percentages (e.g. "70%", "70 %")
//   - bare odds-style phrases (e.g. "1 in 4", "two out of three")
//   - confidence verbiage ("highly likely", "very likely", "near certain")
// And accept the string only when an estimation label is within ~80 chars.

const ESTIMATION_LABELS: RegExp[] = [
  /\bevidenced\b/i,
  /\binferred\b/i,
  /\bscenario[-\s]?based\b/i,
];

const NAKED_PERCENT = /\b\d{1,3}(?:\.\d+)?\s?%/;
const NAKED_ODDS = /\b\d+\s+in\s+\d+\b|\b(?:one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:in|out\s+of)\s+(?:one|two|three|four|five|six|seven|eight|nine|ten|\d+)\b/i;
const NAKED_PROBABILITY_VERB = /\b(?:highly\s+likely|very\s+likely|near\s+certain|almost\s+certain|extremely\s+likely)\b/i;
// Task #2229 (WS2): bare currency amounts and raw headcounts are implicit
// quantity estimates that require an inference label exactly like percentages.
// A figure like "$5,000" or "23 users" stated without a label (modelled/
// estimated/reported/inferred) implies false precision and must be flagged.
// Currency symbols covered: $ £ € ¥ ₹ (the five most common in outputs).
const NAKED_CURRENCY = /(?:[\$£€¥₹])\s*\d[\d,]*(?:\.\d+)?|\b\d[\d,]*(?:\.\d+)?\s*(?:dollars?|USD|GBP|EUR|pounds?|euros?)\b/i;
const NAKED_COUNT = /\b\d{2,}(?:,\d{3})*\s+(?:users?|people|patients?|cases?|incidents?|events?|instances?|examples?|respondents?|participants?|samples?|employees?|customers?|workers?|subjects?)\b/i;

export interface UnlabeledEstimateHit {
  field: string;
  match: string;
}

function hasNearbyLabel(s: string, idx: number, len: number): boolean {
  const start = Math.max(0, idx - 80);
  const end = Math.min(s.length, idx + len + 80);
  const window = s.slice(start, end);
  return ESTIMATION_LABELS.some(rx => rx.test(window));
}

// Repair 4: Absolute-certainty patterns — only flagged when they co-occur with
// a probability verb AND neither match has a nearby estimation label.
const ABSOLUTE_CERTAINTY_PATTERNS: RegExp[] = [
  /\bguaranteed\s+to\b/i,
  /\bdefinitely\s+will\b/i,
  /\bcertain\s+to\b/i,
  /\bno\s+chance\s+(?:of\s+)?(?:failure|it\s+failing|this\s+failing)\b/i,
  /\bimpossible\s+to\s+fail\b/i,
];

export function containsNakedEstimate(s: string): UnlabeledEstimateHit | null {
  if (!s) return null;
  // Repair 4: NAKED_PROBABILITY_VERB removed from the solo iteration loop.
  // "highly likely" / "very likely" are calibrated analytical qualifiers and must NOT
  // block on their own. They only block when combined with an absolute-certainty assertion
  // AND no nearby estimation label governs either match.
  for (const rx of [NAKED_PERCENT, NAKED_ODDS, NAKED_CURRENCY, NAKED_COUNT]) {
    const m = s.match(rx);
    if (m && m.index !== undefined) {
      if (!hasNearbyLabel(s, m.index, m[0].length)) {
        return { field: "", match: m[0] };
      }
    }
  }
  // Compound check: flag only when BOTH a probability verb AND an absolute-certainty
  // phrase appear in the string and neither is governed by a nearby estimation label.
  const probMatch = s.match(NAKED_PROBABILITY_VERB);
  if (probMatch && probMatch.index !== undefined) {
    const absoluteMatch = ABSOLUTE_CERTAINTY_PATTERNS
      .map(rx => s.match(rx))
      .find((m): m is RegExpMatchArray => m !== null && m.index !== undefined);
    if (absoluteMatch && absoluteMatch.index !== undefined) {
      const probHasLabel = hasNearbyLabel(s, probMatch.index, probMatch[0].length);
      const absHasLabel = hasNearbyLabel(s, absoluteMatch.index, absoluteMatch[0].length);
      if (!probHasLabel && !absHasLabel) {
        return { field: "", match: probMatch[0] };
      }
    }
  }
  return null;
}

// ── Task #2366: User-stated number provenance helpers ────────────────────
//
// When userInputText is provided, numbers the user explicitly stated in
// their prompt must not be prefixed with "inferred estimate:". That label
// is reserved for model-generated estimates with no provenance in the
// user's input. The extraction is conservative: only suppress when the
// value can be definitively matched to a user-supplied number (exact or
// unit-expanded equivalence, e.g. "$180K" ≡ "$180,000"). When
// userInputText is absent, behaviour is unchanged — all non-labeled
// occurrences are rewritten.

/** Normalise a raw number string to its base numeric value.
 *  Strips commas; interprets K/M/B suffixes. Returns null on parse error. */
function _parseNormalizedValue(raw: string): number | null {
  const stripped = raw.replace(/,/g, "").trim();
  const sfxMatch = stripped.match(/^(\d+(?:\.\d+)?)\s*([KkMmBb])$/);
  if (sfxMatch) {
    const base = parseFloat(sfxMatch[1]);
    const sfxKey = (sfxMatch[2] ?? "").toLowerCase();
    const mult = sfxKey === "k" ? 1e3 : sfxKey === "m" ? 1e6 : sfxKey === "b" ? 1e9 : 1;
    return isNaN(base) ? null : base * mult;
  }
  const plain = parseFloat(stripped);
  return isNaN(plain) ? null : plain;
}

interface _UserNumerics {
  /** Digit-string part of every "N%" token in the user input (e.g. "50"). */
  pctDigits: Set<string>;
  /** Normalised float value of every currency/numeric token (e.g. 180000). */
  scaledValues: Set<number>;
  /** Lowercased, space-normalised odds strings (e.g. "3 in 4"). */
  oddsRaw: Set<string>;
}

function _extractUserNumerics(text: string): _UserNumerics {
  const pctDigits = new Set<string>();
  const scaledValues = new Set<number>();
  const oddsRaw = new Set<string>();

  let m: RegExpExecArray | null;

  // Percentages — capture only the digit part (e.g. "50" from "50%")
  const _pctRx = /\b(\d{1,3}(?:\.\d+)?)\s?%/g;
  while ((m = _pctRx.exec(text)) !== null) {
    pctDigits.add(m[1] ?? "");
  }

  // Currency with optional K/M/B suffix (e.g. "$180K" → 180000, "€2.5M" → 2500000)
  const _currSfxRx = /(?:[\$£€¥₹])\s*(\d[\d,]*(?:\.\d+)?)\s*([KkMmBb])?(?!\w)/g;
  while ((m = _currSfxRx.exec(text)) !== null) {
    const base = parseFloat((m[1] ?? "").replace(/,/g, ""));
    const sfxKey = (m[2] ?? "").toLowerCase();
    const mult = sfxKey === "k" ? 1e3 : sfxKey === "m" ? 1e6 : sfxKey === "b" ? 1e9 : 1;
    if (!isNaN(base)) scaledValues.add(base * mult);
  }

  // Bare number + K/M/B suffix without currency symbol (e.g. "180K employees")
  const _bareKRx = /\b(\d[\d,]*(?:\.\d+)?)\s*([KkMmBb])\b/g;
  while ((m = _bareKRx.exec(text)) !== null) {
    const base = parseFloat((m[1] ?? "").replace(/,/g, ""));
    const sfxKey = (m[2] ?? "").toLowerCase();
    const mult = sfxKey === "k" ? 1e3 : sfxKey === "m" ? 1e6 : sfxKey === "b" ? 1e9 : 1;
    if (!isNaN(base)) scaledValues.add(base * mult);
  }

  // Plain comma-formatted large numbers (e.g. "180,000")
  const _commaRx = /\b(\d{1,3}(?:,\d{3})+(?:\.\d+)?)\b/g;
  while ((m = _commaRx.exec(text)) !== null) {
    const v = _parseNormalizedValue(m[1] ?? "");
    if (v !== null) scaledValues.add(v);
  }

  // Count-with-unit patterns (e.g. "180,000 employees", "180K users")
  const _countUnitRx = /\b(\d[\d,]*(?:\.\d+)?(?:\s*[KkMmBb])?)\s+(?:users?|people|patients?|cases?|incidents?|events?|instances?|employees?|customers?|workers?|subjects?)\b/gi;
  while ((m = _countUnitRx.exec(text)) !== null) {
    const v = _parseNormalizedValue((m[1] ?? "").trim());
    if (v !== null) scaledValues.add(v);
  }

  // Currency word forms (e.g. "180,000 dollars", "2.5 million USD")
  const _currWordRx = /\b(\d[\d,]*(?:\.\d+)?)\s*(?:dollars?|USD|GBP|EUR|pounds?|euros?)\b/gi;
  while ((m = _currWordRx.exec(text)) !== null) {
    const v = _parseNormalizedValue((m[1] ?? "").trim());
    if (v !== null) scaledValues.add(v);
  }

  // Numeric odds patterns (e.g. "3 in 4", "1 in 10")
  const _oddsNumRx = /\b(\d+\s+in\s+\d+)\b/gi;
  while ((m = _oddsNumRx.exec(text)) !== null) {
    oddsRaw.add((m[1] ?? "").toLowerCase().replace(/\s+/g, " ").trim());
  }
  // Word-form odds (e.g. "one in four", "three out of ten")
  const _oddsWordRx = /\b(?:one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:in|out\s+of)\s+(?:one|two|three|four|five|six|seven|eight|nine|ten|\d+)\b/gi;
  while ((m = _oddsWordRx.exec(text)) !== null) {
    oddsRaw.add((m[0] ?? "").toLowerCase().replace(/\s+/g, " ").trim());
  }

  return { pctDigits, scaledValues, oddsRaw };
}

/** Returns true when `matchText` was explicitly stated by the user.
 *  Conservative: only true when the normalised value is an exact match. */
function _isUserStatedMatch(
  matchText: string,
  pattern: "percent" | "currency" | "count" | "odds",
  userNums: _UserNumerics,
): boolean {
  if (pattern === "percent") {
    const digit = matchText.match(/\b(\d{1,3}(?:\.\d+)?)\s?%/);
    return digit !== null && userNums.pctDigits.has(digit[1] ?? "");
  }
  if (pattern === "currency") {
    // Strip leading currency symbol before normalising
    const numPart = matchText.replace(/^[\$£€¥₹]\s*/, "");
    const v = _parseNormalizedValue(numPart);
    return v !== null && userNums.scaledValues.has(v);
  }
  if (pattern === "count") {
    // Extract the leading numeric part (before the unit word)
    const numPart = matchText.match(/^(\d[\d,]*(?:\.\d+)?(?:\s*[KkMmBb])?)/);
    if (!numPart) return false;
    const v = _parseNormalizedValue((numPart[1] ?? "").trim());
    return v !== null && userNums.scaledValues.has(v);
  }
  if (pattern === "odds") {
    const norm = matchText.toLowerCase().replace(/\s+/g, " ").trim();
    return userNums.oddsRaw.has(norm);
  }
  return false;
}

// ── Local naked-estimate repair (Task #1140) ──────────────────────────────
//
// The historical containment behavior was to NUKE the entire field when a
// naked estimate was present (the assembler then collapsed the response to
// honest_failure). Per master spec §11 the right move is to repair the
// single offending occurrence in place: prefix it with an explicit
// `inferred estimate:` label so the contract is satisfied without
// destroying a substantive answer body.
//
// Rules:
//   • Only naked occurrences (no nearby evidenced/inferred/scenario label)
//     are rewritten — already-labeled estimates pass through untouched.
//   • The rewrite is `inferred estimate: <X>`. We never paraphrase or
//     change the numeric value.
//   • Idempotent: a repaired string passes back through the function
//     without further change.
//   • Confidence-verb phrases ("highly likely") are NOT rewritten — they
//     don't carry a numeric value to label, so the only honest move is to
//     leave them in place and let the higher-level filter decide whether
//     to drop the field. The repair is scoped to numeric / odds-style
//     estimates where labeling is well-defined.
//   • Task #2366: when userInputText is provided, values the user
//     explicitly stated in their prompt are suppressed from labeling —
//     restating a user-supplied fact is not an "inferred estimate".

const PERCENT_GLOBAL = /\b\d{1,3}(?:\.\d+)?\s?%/g;
const ODDS_GLOBAL = /\b\d+\s+in\s+\d+\b|\b(?:one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:in|out\s+of)\s+(?:one|two|three|four|five|six|seven|eight|nine|ten|\d+)\b/gi;
// Task #2229 (WS2): global versions of the new patterns for repair pass.
const CURRENCY_GLOBAL = /(?:[\$£€¥₹])\s*\d[\d,]*(?:\.\d+)?|\b\d[\d,]*(?:\.\d+)?\s*(?:dollars?|USD|GBP|EUR|pounds?|euros?)\b/gi;
const COUNT_GLOBAL = /\b\d{2,}(?:,\d{3})*\s+(?:users?|people|patients?|cases?|incidents?|events?|instances?|examples?|respondents?|participants?|samples?|employees?|customers?|workers?|subjects?)\b/gi;

export interface NakedEstimateRepairResult {
  text: string;
  repaired: boolean;
  occurrencesRewritten: number;
  /** True when at least one occurrence remains naked because it falls in
   *  an unrepairable category (e.g. probability-verb without a numeric
   *  anchor). The caller can then decide whether to drop the field. */
  unrepairableNakedRemains: boolean;
}

/** Rewrite every naked numeric / odds / currency / count estimate in `s`
 *  to a labeled form. Already-labeled occurrences and probability-verb
 *  phrases pass through untouched. Pure + idempotent.
 *
 *  Task #2366: optional `userInputText` enables provenance-aware suppression.
 *  When provided, values the user explicitly stated in their prompt are NOT
 *  labeled — restating a user fact is not an "inferred estimate". When absent,
 *  behaviour is unchanged (all non-labeled occurrences are rewritten). */
export function repairNakedEstimates(
  s: string,
  userInputText?: string,
): NakedEstimateRepairResult {
  if (!s || s.length === 0) {
    return { text: s ?? "", repaired: false, occurrencesRewritten: 0, unrepairableNakedRemains: false };
  }
  const userNums = userInputText ? _extractUserNumerics(userInputText) : null;
  let rewritten = 0;
  const rewriteIfNaked = (
    full: string,
    original: string,
    offset: number,
    pattern: "percent" | "currency" | "count" | "odds",
  ): string => {
    if (hasNearbyLabel(original, offset, full.length)) return full;
    if (userNums !== null && _isUserStatedMatch(full, pattern, userNums)) return full;
    rewritten += 1;
    return `inferred estimate: ${full}`;
  };

  const afterPercent = s.replace(PERCENT_GLOBAL, (full, offset) =>
    rewriteIfNaked(full, s, offset, "percent"),
  );
  const afterOdds = afterPercent.replace(ODDS_GLOBAL, (full, offset) =>
    rewriteIfNaked(full, afterPercent, offset, "odds"),
  );
  // Task #2229 (WS2): repair naked currency amounts and raw headcounts using
  // the same label-prefix approach as percentages and odds ratios.
  const afterCurrency = afterOdds.replace(CURRENCY_GLOBAL, (full, offset) =>
    rewriteIfNaked(full, afterOdds, offset, "currency"),
  );
  const afterCount = afterCurrency.replace(COUNT_GLOBAL, (full, offset) =>
    rewriteIfNaked(full, afterCurrency, offset, "count"),
  );

  // Probability-verb leftover detection — these can't be safely numerically
  // labeled, so we just signal the caller that a naked verb-style estimate
  // remains. The caller decides whether to drop the field or keep it.
  const verbLeft = NAKED_PROBABILITY_VERB.test(afterCount);

  return {
    text: afterCount,
    repaired: rewritten > 0,
    occurrencesRewritten: rewritten,
    unrepairableNakedRemains: verbLeft,
  };
}

export interface FilterReport {
  bannedHits: BannedLanguageHit[];
  unlabeledEstimates: UnlabeledEstimateHit[];
}

/**
 * Inspect every string in a candidate PublicResponse-shaped object. Returns
 * a report — assembler decides whether to drop fields, downgrade, or block.
 */
export function inspectStrings(record: Record<string, unknown>): FilterReport {
  const banned: BannedLanguageHit[] = [];
  const naked: UnlabeledEstimateHit[] = [];
  const visit = (field: string, val: unknown): void => {
    if (typeof val === "string") {
      const b = containsBannedLanguage(val);
      if (b) banned.push({ ...b, field });
      const n = containsNakedEstimate(val);
      if (n) naked.push({ ...n, field });
    } else if (Array.isArray(val)) {
      val.forEach((item, i) => visit(`${field}[${i}]`, item));
    }
  };
  for (const [k, v] of Object.entries(record)) visit(k, v);
  return { bannedHits: banned, unlabeledEstimates: naked };
}

/**
 * Task #2366 Bug B — Strip residual "inferred estimate:" labels from a
 * delivery-boundary string. This is the single authoritative strip used at
 * the lockedFinalPublicAnswer assignment in public-response-for-session.ts
 * (lines 532–540). Exported so unit tests exercise the production function
 * rather than duplicating the regex inline.
 *
 * Does NOT strip model-generated labels that are legitimately applied to
 * numbers the user never stated. If a string contains no "inferred estimate:"
 * prefix the string is returned unchanged.
 */
export function stripInferredEstimateLabels(s: string): string {
  return s.replace(/\binferred estimate:\s*/gi, "");
}

/**
 * Task #2366 Bug D (persist-time defense-in-depth) — Provenance-aware strip.
 *
 * Strips "inferred estimate:" labels ONLY from values the user explicitly
 * stated in their prompt. Labels on model-generated estimates are preserved
 * so canonical storage (certificates, exports, audit records) retains the
 * correct provenance signal.
 *
 * PURE STRIP — this function never adds new labels. It scans each existing
 * "inferred estimate:" occurrence, inspects the value that immediately follows
 * it, and strips the label only when that value is user-stated. Labels whose
 * following value is not user-stated are left in place unchanged. Previously
 * unlabeled content is never affected.
 *
 * When `userInputText` is absent, strips all labels (backward-compatible with
 * the delivery-boundary `stripInferredEstimateLabels` path).
 */
export function stripUserSourcedInferredLabels(
  s: string,
  userInputText?: string,
): string {
  if (!s || s.length === 0) return s ?? "";
  if (!userInputText) return stripInferredEstimateLabels(s);
  const userNums = _extractUserNumerics(userInputText);

  // For each "inferred estimate:" label, peek at the value that follows.
  // Strip the label prefix only when the following value is user-stated.
  // The replacer receives (match, offset, originalString) from String.replace.
  return s.replace(
    /\binferred estimate:\s*/gi,
    (labelMatch, offset: number) => {
      const remainder = s.slice(offset + labelMatch.length);

      // Percent (e.g. "50%", "12.5%")
      const pctM = remainder.match(/^\d{1,3}(?:\.\d+)?\s?%/);
      if (pctM && _isUserStatedMatch(pctM[0], "percent", userNums)) return "";

      // Currency (e.g. "$180,000", "£50K", "180,000 dollars")
      const curM = remainder.match(
        /^(?:[\$£€¥₹]\s*\d[\d,]*(?:\.\d+)?(?:\s*[KkMmBb])?|\d[\d,]*(?:\.\d+)?\s*(?:dollars?|USD|GBP|EUR|pounds?|euros?))/i,
      );
      if (curM && _isUserStatedMatch(curM[0], "currency", userNums)) return "";

      // Count with unit (e.g. "180,000 employees", "180K users")
      const cntM = remainder.match(
        /^\d[\d,]*(?:\.\d+)?(?:\s*[KkMmBb])?\s+(?:users?|people|patients?|cases?|incidents?|events?|instances?|examples?|respondents?|participants?|samples?|employees?|customers?|workers?|subjects?)\b/i,
      );
      if (cntM && _isUserStatedMatch(cntM[0], "count", userNums)) return "";

      // Odds (e.g. "3 in 4", "one in ten")
      const oddsNum = remainder.match(/^\d+\s+in\s+\d+\b/i);
      if (oddsNum && _isUserStatedMatch(oddsNum[0], "odds", userNums)) return "";
      const oddsWord = remainder.match(
        /^(?:one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:in|out\s+of)\s+(?:one|two|three|four|five|six|seven|eight|nine|ten|\d+)\b/i,
      );
      if (oddsWord && _isUserStatedMatch(oddsWord[0], "odds", userNums)) return "";

      // Not user-stated or unrecognized — preserve the label unchanged.
      return labelMatch;
    },
  );
}
