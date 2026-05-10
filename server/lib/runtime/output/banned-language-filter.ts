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
  /\bguaranteed?\b/i,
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

// Task #1436 Fix B — sentence-level negation guard for the "guarantee" family.
//
// The 60-char look-behind in isNegatedHit correctly handles short negations
// ("not guaranteed", "no guarantee") but can miss indirect or distal negations
// that appear earlier in the same sentence — e.g.:
//   "There's simply no way to guarantee that this relationship advice applies
//    to every reader, but the approach described below is guaranteed to surface
//    your real priorities."
// In that example the second "guaranteed" is a legitimate banned hit, but the
// look-behind for the first would skip it even though "no way to" appears
// further back.  This sentence-level check extracts the full sentence and
// scans for any negation/hedge pattern anywhere within it — a broader guard
// that catches distal negations without widening the look-behind window.
//
// Only applied to GUARANTEE_FAMILY matches (the regex that produced the most
// false-positive advisory-body rejections in QA runs).
const _SENTENCE_BOUNDARY_RX = /[.!?\n]/;
const _SENTENCE_NEGATION_RX =
  /\b(?:not|no|never|without|cannot|can'?t|won'?t|don'?t|doesn'?t|didn'?t|isn'?t|aren'?t|wasn'?t|weren'?t|nothing|none|n'?t|impossible|unlikely|uncertain|unclear)\b/i;
const _GUARANTEE_FAMILY_RX = /^guaranteed?$/i;

function _extractSentenceAround(text: string, matchIndex: number): string {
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
  return text.slice(sentenceStart, sentenceEnd).trim();
}

// Maximum chars to look back for a distal negation — extends the primary
// isNegatedHit window (60 chars) to 90, but caps there to prevent a negation
// from an earlier unrelated clause contaminating a later bare guarantee word.
// Example safe extension: "not guaranteed to work for everyone, [75 chars] ... outcome"
// Example correctly rejected: "no risk here. [>90 chars later] guaranteed to succeed."
const _EXTENDED_LOOKBEHIND_WINDOW = 90;

function _isGuaranteeSafeInContext(haystack: string, matchText: string, matchIndex: number): boolean {
  if (!_GUARANTEE_FAMILY_RX.test(matchText)) return false;
  // Resolve the sentence start so we never cross a sentence boundary, but cap
  // the look-back at _EXTENDED_LOOKBEHIND_WINDOW chars from the match. This
  // avoids false-safe on mixed sentences where a negation from an earlier clause
  // is semantically unrelated to the guarantee word being checked.
  let sentenceStart = 0;
  for (let i = matchIndex - 1; i >= 0; i--) {
    if (_SENTENCE_BOUNDARY_RX.test(haystack[i])) {
      sentenceStart = i + 1;
      break;
    }
  }
  const windowStart = Math.max(sentenceStart, matchIndex - _EXTENDED_LOOKBEHIND_WINDOW);
  const beforeMatchInWindow = haystack.slice(windowStart, matchIndex);
  return _SENTENCE_NEGATION_RX.test(beforeMatchInWindow);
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
      // Task #1436 Fix B — sentence-level second-chance for guarantee family.
      if (_isGuaranteeSafeInContext(s, m[0], m.index)) continue;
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

export function containsNakedEstimate(s: string): UnlabeledEstimateHit | null {
  if (!s) return null;
  for (const rx of [NAKED_PERCENT, NAKED_ODDS, NAKED_PROBABILITY_VERB]) {
    const m = s.match(rx);
    if (m && m.index !== undefined) {
      if (!hasNearbyLabel(s, m.index, m[0].length)) {
        return { field: "", match: m[0] };
      }
    }
  }
  return null;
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

const PERCENT_GLOBAL = /\b\d{1,3}(?:\.\d+)?\s?%/g;
const ODDS_GLOBAL = /\b\d+\s+in\s+\d+\b|\b(?:one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:in|out\s+of)\s+(?:one|two|three|four|five|six|seven|eight|nine|ten|\d+)\b/gi;

export interface NakedEstimateRepairResult {
  text: string;
  repaired: boolean;
  occurrencesRewritten: number;
  /** True when at least one occurrence remains naked because it falls in
   *  an unrepairable category (e.g. probability-verb without a numeric
   *  anchor). The caller can then decide whether to drop the field. */
  unrepairableNakedRemains: boolean;
}

/** Rewrite every naked numeric / odds estimate in `s` to a labeled
 *  form. Already-labeled occurrences and probability-verb phrases pass
 *  through untouched. Pure + idempotent. */
export function repairNakedEstimates(s: string): NakedEstimateRepairResult {
  if (!s || s.length === 0) {
    return { text: s ?? "", repaired: false, occurrencesRewritten: 0, unrepairableNakedRemains: false };
  }
  let rewritten = 0;
  const rewriteIfNaked = (full: string, original: string, offset: number): string => {
    if (hasNearbyLabel(original, offset, full.length)) return full;
    rewritten += 1;
    return `inferred estimate: ${full}`;
  };

  const afterPercent = s.replace(PERCENT_GLOBAL, (full, offset) =>
    rewriteIfNaked(full, s, offset),
  );
  const afterOdds = afterPercent.replace(ODDS_GLOBAL, (full, offset) =>
    rewriteIfNaked(full, afterPercent, offset),
  );

  // Probability-verb leftover detection — these can't be safely numerically
  // labeled, so we just signal the caller that a naked verb-style estimate
  // remains. The caller decides whether to drop the field or keep it.
  const verbLeft = NAKED_PROBABILITY_VERB.test(afterOdds);

  return {
    text: afterOdds,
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
