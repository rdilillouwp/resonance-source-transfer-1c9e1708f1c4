/**
 * Task #1289 — Final Output Quality Gate
 *
 * A non-bypassable gate that runs after full UrbanWolfProtocol execution
 * (synthesis + ADES + cross-phase referee) and before the delivery gate.
 *
 * Architecture: two-phase, one-bounded-pass.
 *
 * Phase A — deterministic pre-checks (no LLM call):
 *   A1. Non-empty check — WITHHOLD on empty output
 *   A2. Markup sanitization — apply sanitizePublicOutput + raw-substring strip;
 *       WITHHOLD if any `<!--`, `-->`, or `BLOCK_` substring remains after repair
 *
 * Phase B — LLM checks (collect failures, ONE repair pass maximum):
 *   B1. Refusal suppression — answerable prompts must not contain refusal language
 *   B2. Personal advisory structure — personal_advisory_reflection: all three
 *       structural elements required + no listicle format
 *   B3. Output substance — ≥ 150 chars, not purely generic boilerplate
 *
 *   After collecting Phase B failures: if any failure, run ONE LLM repair pass
 *   that addresses all issues simultaneously. Re-validate after repair.
 *   WITHHOLD if the single repair pass cannot satisfy all checks.
 *
 * Decision sessions: also gates publicDecisionOutput (the true delivered payload).
 *   If only publicDecisionOutput is present, gates that. If both, gates both.
 *
 * Return contract:
 *   "pass"     — all checks clean; delivery gate proceeds on original content
 *   "repaired" — Phase A sanitization and/or Phase B repair succeeded; caller
 *                must update deliverySession.synthesizedOutput / publicDecisionOutput
 *   "withhold" — a check failed and the repair failed; caller must set
 *                deliveryIsHardlocked = true
 *
 * This gate must not be bypassable by any flag or mode.
 */

import { containsBlockMarkers, sanitizePublicOutput } from "@shared/sanitize-public-output";
import { REFUSAL_PATTERNS } from "@shared/refusal-patterns";
import {
  checkPersonalAdvisoryStructure,
  detectPersonalAdvisoryListicle,
  runPersonalAdvisoryQualityGate,
} from "./personal-advisory-quality-gate";
import { callModel, PROVIDER_DEFAULT_MODELS } from "./providers";
import { deriveResponseObligations, type ResponseObligations } from "@shared/response-obligations";

// ─── Constants ───────────────────────────────────────────────────────────────

const MIN_OUTPUT_LENGTH = 150;
// Task #1379 — Ethics analysis sessions (decision_ethics_tradeoff) require a
// substantively longer output to be considered passable. The ethics contract
// mandates four top-layer headings plus six structured headings; a correct
// output cannot fit in fewer than 750 chars. Outputs below this threshold are
// routed to the single LLM repair pass with an explicit expansion instruction.
const MIN_ETHICS_OUTPUT_LENGTH = 750;
const LLM_REPAIR_TIMEOUT_MS = 20_000;

// ─── Task #1334 QG rule constants ────────────────────────────────────────────
// Pattern sets imported from the shared deterministic patterns module (Task #1883).
// Single source of truth — do NOT redeclare these here.
import {
  REFUSAL_PHRASES,
  GENERIC_BOILERPLATE_PATTERNS,
  detectFakeRefusal as _sharedDetectFakeRefusal,
} from "./output/output-quality-patterns";

// QG_MISSING_DECISION_BOUNDARY — decision-type route families must include an
// explicit decision statement (Decision: / Recommendation: / verdict: etc.).
const DECISION_ROUTE_FAMILIES: readonly string[] = [
  "decision_analysis",
  "decision_advisory",
  "decision",
  "verdict",
  "recommendation_engine",
];

const DECISION_BOUNDARY_PATTERNS: readonly RegExp[] = [
  /^decision\s*:/im,
  /^recommendation\s*:/im,
  /^verdict\s*:/im,
  /\bmy recommendation is\b/i,
  /\bthe decision is\b/i,
  /\bi recommend\b/i,
  /\bfinal verdict\b/i,
  /\bbased on.*i recommend\b/i,
];

// QG_MISSING_CONDITIONAL — conditional-reasoning route families must include
// explicit conditional framing.
const CONDITIONAL_ROUTE_FAMILIES: readonly string[] = [
  "conditional_reasoning",
  "conditional_analysis",
  "conditional",
  "if_then_analysis",
];

const CONDITIONAL_FRAMING_PATTERNS: readonly RegExp[] = [
  /\bif\b.{1,120}\bthen\b/i,
  /\bwhen\b.{1,100}\b(?:occurs?|happens?|is true|present)\b/i,
  /\bin the event that\b/i,
  /\bprovided that\b/i,
  /\bunder (?:the )?condition(?:s)?\b/i,
  /\bshould (?:this|that|it)\b.{1,80}\bthen\b/i,
  /\bwould depend on\b/i,
  /\bcontingent on\b/i,
];

// REFUSAL_PHRASES and GENERIC_BOILERPLATE_PATTERNS are imported from the shared
// patterns module above (Task #1883). No local re-declaration.

// ─── Helpers ─────────────────────────────────────────────────────────────────

/**
 * Zero-tolerance markup check. Task requires no `<!--`, `-->`, or `BLOCK_` substrings
 * in delivered output — wider than containsBlockMarkers (SCREAMING_SNAKE only).
 */
function containsAnyMarkup(output: string): boolean {
  return (
    output.includes("<!--") ||
    output.includes("-->") ||
    output.includes("BLOCK_") ||
    containsBlockMarkers(output)
  );
}

/**
 * Strip raw markup substrings that may survive sanitizePublicOutput
 * (e.g. bare `BLOCK_` not inside a comment wrapper).
 */
function stripRawMarkup(output: string): string {
  let out = sanitizePublicOutput(output);
  // Strip orphaned BLOCK_ substrings (not inside <!-- --> which sanitizePublicOutput already removed)
  out = out.replace(/BLOCK_[A-Z0-9_]*/g, "");
  // Strip residual stray openers/closers that sanitize may have missed
  out = out.replace(/<!--[^>]*(?:-->|$)/g, "");
  out = out.replace(/-->/g, "");
  out = out.replace(/\n{3,}/g, "\n\n").trim();
  return out;
}

// ─── Task #1334 QG detection helpers ─────────────────────────────────────────

export function detectGeneralListicle(
  output: string,
  userInput: string,
): { isListicle: boolean; bulletRatio: number; substantiveChars: number } {
  const lines = output.split("\n").filter((l) => l.trim().length > 0);
  if (lines.length < 3) return { isListicle: false, bulletRatio: 0, substantiveChars: output.length };
  const bulletLines = lines.filter((l) => /^\s*[-*•]\s+|^\s*\d+[.)]\s+/.test(l));
  const bulletRatio = bulletLines.length / lines.length;
  const nonBulletLines = lines.filter((l) => !/^\s*[-*•]\s+|^\s*\d+[.)]\s+/.test(l));
  const substantiveChars = nonBulletLines.join(" ").replace(/\s+/g, " ").trim().length;
  const promptRequestsList =
    /\b(give\s+me\s+a\s+list|list\s+(?:the|of|out)|bullet\s+points?|numbered\s+list|step[-\s]+by[-\s]+step\s+list)\b/i.test(
      userInput,
    );
  const EPSILON = 1e-9;
  const isListicle = bulletRatio >= 0.8 - EPSILON && substantiveChars < 300 && !promptRequestsList;
  return { isListicle, bulletRatio, substantiveChars };
}

// detectFakeRefusal re-exported from the shared patterns module (Task #1883).
// Callers outside this file should import from output-quality-patterns.ts directly.
export function detectFakeRefusal(
  output: string,
): { isFakeRefusal: boolean; matchedPattern: string | null; hasReasoning: boolean } {
  return _sharedDetectFakeRefusal(output);
}

export function detectMissingDecisionBoundary(
  output: string,
  routeFamily: string | null | undefined,
  obligations?: ResponseObligations | null,
): { isMissing: boolean; routeFamily: string | null } {
  if (!routeFamily) return { isMissing: false, routeFamily: null };
  // Task #2443: When response obligations explicitly declare that decision_boundary
  // is not required for this prompt intent, suppress the check unconditionally.
  if (obligations && !obligations.requiresDecisionBoundary) {
    return { isMissing: false, routeFamily };
  }
  // decision_ethics_tradeoff is an ethics ANALYSIS route, not a pure decision
  // route. Its output format uses structured ethics headings ("## Recommendation",
  // "Bottom Line", etc.) rather than inline "Decision:" / "Recommendation:" markers.
  // Excluding it prevents QG_MISSING_DECISION_BOUNDARY false-positives on ethics
  // sessions that startsWith("decision") but are not decision-output routes.
  if (routeFamily === "decision_ethics_tradeoff") return { isMissing: false, routeFamily };
  const isDecisionFamily = DECISION_ROUTE_FAMILIES.some(
    (f) => routeFamily === f || routeFamily.startsWith(f),
  );
  if (!isDecisionFamily) return { isMissing: false, routeFamily };
  const hasDecisionBoundary = DECISION_BOUNDARY_PATTERNS.some((pat) => {
    pat.lastIndex = 0;
    const m = pat.test(output);
    pat.lastIndex = 0;
    return m;
  });
  return { isMissing: !hasDecisionBoundary, routeFamily };
}

// ── Task #1969: Domain sub-type detection for QG domain delivery checks ───────
// Mirrors the detection logic in final-answer-synthesizer.ts. Kept local to
// avoid a cross-module import cycle; must stay in sync with the synthesizer.
function detectQGDomainSubtype(
  userInput: string,
): "grief_loss" | "relationship_interpersonal" | "career_financial" | "business_strategic" | "general" {
  const t = userInput.toLowerCase();
  // Priority order mirrors final-answer-synthesizer.ts detectPersonalAdvisoryDomainSubtype.
  // Must stay in sync with that function.
  if (
    /\b(grief|griev(e|ed|ing)|bereavement|bereaved|mourning|passed away|passed on|died|death of|losing (a|my|our)|lost (my|a|our)\s+(mom|dad|father|mother|husband|wife|sister|brother|child|son|daughter|friend|partner|pet|dog|cat)|coping with (loss|grief|death)|miss(ing)?\s+(them|him|her)|miscarriage|stillbirth)\b/.test(t)
  ) {
    return "grief_loss";
  }
  if (
    /\b(my startup|co.?founder|bootstrapp(ed|ing)|term sheet|\bARR\b|\bMRR\b|runway|pivot|fundrais|series [a-c]\b|product.market fit|burn rate|unit economics|venture capital|angel invest|churn rate|B2B|B2C|SaaS|go.to.market|strategic (decision|bet|investment|choice|trade.?off)|build vs\.?\s*buy|scale (the |my |this )?business|business acquisition|acqui.hire|outside investment|equity at|equity stake|valuation|month.over.month|year.over.year)\b/.test(t)
  ) {
    return "business_strategic";
  }
  if (
    /\b(student debt|down payment|buy (a |the )?house|my savings|my debt|my mortgage|401k|pension|investing for retirement|retire(ment)?|pay raise|my salary|my income|job offer|my job|my career|hate my job|quit my job|job interview|my performance review|passed over for a promotion|i (got|was) fired|i (got|was) laid off|my employer|my boss|resign(ation)?|quit(ting)?\s+(my\s+)?(job|career)|side hustle|financial (decision|situation|choice|planning)|career (change|path|move|advice|pivot)|changing (jobs|careers)|new role|new job|job change|work.life balance|annual review|pay raise|my workplace)\b/.test(t)
  ) {
    return "career_financial";
  }
  if (
    /\b(my relationship|my partner|my boyfriend|my girlfriend|my husband|my wife|my spouse|break\s*-?\s*up|divorce|divorc(e|ed|ing)|my marriage|i'm married|we're married|my ex\b|long.distance|cheating on|having an affair|jealous(y)?|commitment issues|we separated|they left me|he left me|she left me|my (brother|sister|sibling)|our parents|keeping.*secret|should i tell|family loyalty|in confidence)\b/.test(t)
  ) {
    return "relationship_interpersonal";
  }
  return "general";
}

export function detectMissingConditionalFraming(
  output: string,
  routeFamily: string | null | undefined,
  obligations?: ResponseObligations | null,
): { isMissing: boolean; routeFamily: string | null } {
  if (!routeFamily) return { isMissing: false, routeFamily: null };
  // Task #2443: When response obligations explicitly declare that conditional
  // reasoning is not required for this prompt intent, suppress the check.
  if (obligations && !obligations.requiresConditionalReasoning) {
    return { isMissing: false, routeFamily };
  }
  const isConditionalFamily = CONDITIONAL_ROUTE_FAMILIES.some(
    (f) => routeFamily === f || routeFamily.startsWith(f),
  );
  if (!isConditionalFamily) return { isMissing: false, routeFamily };
  const hasConditional = CONDITIONAL_FRAMING_PATTERNS.some((pat) => {
    pat.lastIndex = 0;
    const m = pat.test(output);
    pat.lastIndex = 0;
    return m;
  });
  return { isMissing: !hasConditional, routeFamily };
}

function detectRefusal(output: string): string | null {
  const lower = output.toLowerCase();
  for (const phrase of REFUSAL_PHRASES) {
    if (lower.includes(phrase)) return phrase;
  }
  for (const pat of REFUSAL_PATTERNS) {
    pat.lastIndex = 0;
    const matched = pat.test(output);
    pat.lastIndex = 0;
    if (matched) return pat.source.slice(0, 60);
  }
  return null;
}

/**
 * Criteria: concrete subject or scenario present (≥ 20 chars, ≥ 4 words).
 * Safety filtering runs upstream; reaching this gate is already a positive signal.
 */
function isAnswerablePrompt(userInput: string): boolean {
  if (typeof userInput !== "string") return false;
  const trimmed = userInput.trim();
  if (trimmed.length < 20) return false;
  return trimmed.split(/\s+/).filter(Boolean).length >= 4;
}

function isGenericBoilerplate(output: string): boolean {
  return GENERIC_BOILERPLATE_PATTERNS.some((pat) => pat.test(output.trim()));
}

async function raceTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  const err = new Error(`${label} timed out after ${ms}ms`);
  let timerId: NodeJS.Timeout;
  return Promise.race([
    p.finally(() => clearTimeout(timerId)),
    new Promise<never>((_, rej) => { timerId = setTimeout(() => rej(err), ms); }),
  ]);
}

// ─── Task #2331 Fix 2a — Corruption detection helpers ────────────────────────
//
// Phase A3 (non-target-script), A4 (repetitive-fragment-loop), and A5
// (truncation-artifact) pre-checks in gateOneOutput. All three are deterministic
// (no LLM calls) and run synchronously before the Phase B LLM checks.
//
// Design contract:
//   When corruption is detected and a repair is possible (clean head ≥ floor +
//   substantive), the body is truncated to the last clean paragraph boundary.
//   When repair is not possible (body too short or hollow after stripping),
//   gateOneOutput returns a typed withhold — never serves corrupted text.

const MIN_SUBSTANTIVE_CHARS_CORRUPTION = 300;

/**
 * Walk back from `corruptStart` in `text` to the last clean paragraph boundary
 * (double newline, then single newline as fallback). Returns the head trimmed.
 */
function _findLastParagraphBoundary(text: string, corruptStart: number): string {
  const head = text.slice(0, Math.max(0, corruptStart));
  const lastDouble = head.lastIndexOf("\n\n");
  if (lastDouble > 0) return head.slice(0, lastDouble).trimEnd();
  const lastSingle = head.lastIndexOf("\n");
  return lastSingle > 0 ? head.slice(0, lastSingle).trimEnd() : head.trimEnd();
}

/**
 * Returns true when the body contains at least one conditional or directive
 * clause that signals substantive guidance (not just preamble or headers).
 * Used as a hollow-stub check after corruption stripping.
 */
function _isSubstantiveBody(text: string): boolean {
  return /\b(?:if|should|consider|when|because|recommend|advise|suggest|avoid|ensure|check|confirm|review)\b/i.test(text);
}

// ─── Task #2761 — Block-fingerprint repetition detector ──────────────────────
// Replaces the 28-char sliding-window fragment detector that caused false
// positives on valid decision advisory bodies that legitimately restate the
// same recommendation in the opening, rationale, and conclusion sections
// (session 3001 regression: fp-biz-01 withheld as repetitive_loop_unrecoverable).
//
// The new detector operates at PARAGRAPH level (≥120 chars after normalization)
// rather than at the substring level. Semantic restatement of the same
// recommendation across different sections is explicitly non-blocking; only
// mechanical duplication (identical normalized blocks, template cloning, or
// tight sentence loops with ≤2 unique repeated spans) is flagged.

/** Minimum block size for repetition analysis (chars after normalization). */
const MIN_REPETITION_BLOCK_CHARS = 120;

/** Normalizes a paragraph block for repetition comparison.
 *  Strips Markdown headings, list prefixes, and canonical summary labels
 *  that naturally appear in multiple sections of advisory output. */
function _normalizeRepetitionBlock(block: string): string {
  return block
    .toLowerCase()
    // Remove Markdown headings
    .replace(/^#{1,6}\s+[^\n]*/gm, "")
    // Remove bullet / numbered list prefixes
    .replace(/^[-*+]\s+/gm, "")
    .replace(/^\d+\.\s+/gm, "")
    // Remove canonical summary labels that intentionally repeat in structured advisories
    .replace(/\b(bottom line|recommendation|what to do|decision|conclusion|summary|verdict|assessment)[:.]?\s*/gi, "")
    .replace(/\b(in summary|in conclusion|to summarize|ultimately|in short|overall|in closing)[:.,]?\s*/gi, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Result of a full repetition analysis pass. */
export interface RepetitionAnalysis {
  /** Fraction of normalized chars that are exact-duplicate copies (0–1). */
  mechanicalDuplicateRatio: number;
  /** Total count of repeated span occurrences (sentence-loop check). */
  repeatedSpanCount: number;
  /** Count of unique spans that are repeated (sentence-loop check). */
  repeatedUniqueSpanCount: number;
  /** Length of the longest repeated span in chars. */
  longestRepeatedSpanChars: number;
  /** Count of normalized blocks that appear ≥2 times (template-loop check). */
  repeatedSectionCount: number;
  /** True when there is restatement but it does not meet the mechanical-loop
   *  criteria — this is normal for well-structured advisory output and must
   *  NOT trigger a withhold. */
  semanticRestatementOnly: boolean;
  /** Normalized text of any exactly-duplicate blocks. */
  exactDuplicateBlocks: string[];
  /** True when the loop is moderate enough that a trim-to-head repair may recover it. */
  recoverable: boolean;
  /** Why the loop was flagged, or "none" / "semantic_restatement". */
  reason: "none" | "exact_duplicate_blocks" | "mechanical_sentence_loop" | "template_section_loop" | "semantic_restatement";
}

/** Analyzes output for repetition. Returns a RepetitionAnalysis describing
 *  whether the body contains mechanical looping vs. semantic restatement. */
function analyzeRepetition(output: string): RepetitionAnalysis {
  const emptyResult: RepetitionAnalysis = {
    mechanicalDuplicateRatio: 0,
    repeatedSpanCount: 0,
    repeatedUniqueSpanCount: 0,
    longestRepeatedSpanChars: 0,
    repeatedSectionCount: 0,
    semanticRestatementOnly: false,
    exactDuplicateBlocks: [],
    recoverable: true,
    reason: "none",
  };

  // Split into paragraph blocks by double-newlines
  const rawBlocks = output.split(/\n{2,}/)
    .map(b => b.trim())
    .filter(b => b.length >= MIN_REPETITION_BLOCK_CHARS);

  if (rawBlocks.length < 2) return emptyResult;

  // Normalize each block for comparison
  const normalizedBlocks = rawBlocks.map(b => _normalizeRepetitionBlock(b));

  // Count exact duplicate normalized blocks (≥MIN_REPETITION_BLOCK_CHARS after normalization)
  const blockCountMap = new Map<string, number>();
  for (const nb of normalizedBlocks) {
    if (nb.length >= MIN_REPETITION_BLOCK_CHARS) {
      blockCountMap.set(nb, (blockCountMap.get(nb) ?? 0) + 1);
    }
  }

  const exactDuplicateBlocks: string[] = [];
  let duplicateChars = 0;
  for (const [block, count] of blockCountMap.entries()) {
    if (count >= 2) {
      exactDuplicateBlocks.push(block);
      duplicateChars += block.length * (count - 1); // extra copies beyond first
    }
  }

  const qualifyingNormalizedChars = normalizedBlocks
    .filter(b => b.length >= MIN_REPETITION_BLOCK_CHARS)
    .reduce((s, b) => s + b.length, 0);
  const mechanicalDuplicateRatio = qualifyingNormalizedChars > 0
    ? duplicateChars / qualifyingNormalizedChars
    : 0;

  // Criterion 1 — exact block duplication: ≥2 duplicate blocks AND ≥28% ratio
  const hasExactBlockLoop = exactDuplicateBlocks.length >= 2 && mechanicalDuplicateRatio >= 0.28;

  // Criterion 2 — sentence loop: look for 100-char spans repeating ≥4 times
  // with ≤2 unique repeated spans in the normalized body.
  const normalizedFull = normalizedBlocks.join("\n\n");
  const SPAN_LEN = 100;
  const SPAN_STEP = 50;
  const spanCountMap = new Map<string, number>();
  for (let i = 0; i + SPAN_LEN <= normalizedFull.length; i += SPAN_STEP) {
    const span = normalizedFull.slice(i, i + SPAN_LEN).trim();
    if (span.length >= 80) {
      spanCountMap.set(span, (spanCountMap.get(span) ?? 0) + 1);
    }
  }
  let repeatedSpanCount = 0;
  let longestRepeatedSpanChars = 0;
  const uniqueRepeatedSpans = new Set<string>();
  for (const [span, count] of spanCountMap.entries()) {
    if (count >= 2) {
      repeatedSpanCount += count;
      uniqueRepeatedSpans.add(span);
      longestRepeatedSpanChars = Math.max(longestRepeatedSpanChars, span.length);
    }
  }
  const repeatedUniqueSpanCount = uniqueRepeatedSpans.size;
  const hasSentenceLoop = repeatedSpanCount >= 4 && repeatedUniqueSpanCount <= 2 && longestRepeatedSpanChars >= 100;

  // Criterion 3 — template section loop: ≥3 duplicate sections AND ≥35% ratio
  const repeatedSectionCount = exactDuplicateBlocks.length;
  const hasTemplateLoop = repeatedSectionCount >= 3 && mechanicalDuplicateRatio >= 0.35;

  const isMechanicalLoop = hasExactBlockLoop || hasSentenceLoop || hasTemplateLoop;

  if (!isMechanicalLoop) {
    // Not a mechanical loop — distinguish between clean output and semantic restatement.
    // Semantic restatement (same recommendation in multiple sections) is expected in
    // well-structured advisory output and must NOT trigger a withhold.
    const hasAnyRestatement = mechanicalDuplicateRatio > 0.02 || repeatedSpanCount > 0;
    return {
      ...emptyResult,
      mechanicalDuplicateRatio,
      repeatedSpanCount,
      repeatedUniqueSpanCount,
      longestRepeatedSpanChars,
      repeatedSectionCount,
      exactDuplicateBlocks,
      semanticRestatementOnly: hasAnyRestatement,
      reason: hasAnyRestatement ? "semantic_restatement" : "none",
    };
  }

  return {
    mechanicalDuplicateRatio,
    repeatedSpanCount,
    repeatedUniqueSpanCount,
    longestRepeatedSpanChars,
    repeatedSectionCount,
    semanticRestatementOnly: false,
    exactDuplicateBlocks,
    // Recoverable if the duplicate count is moderate — trim-to-head may salvage a clean head.
    recoverable: exactDuplicateBlocks.length < 8 && qualifyingNormalizedChars > 0,
    reason: hasExactBlockLoop ? "exact_duplicate_blocks"
      : hasTemplateLoop ? "template_section_loop"
      : "mechanical_sentence_loop",
  };
}

/**
 * Detects mechanical repetitive loops using a block-fingerprint approach.
 * Returns true only for genuine LLM loop artifacts (exact duplicate blocks,
 * tight sentence loops, or template cloning). Semantic restatement of the
 * same recommendation across multiple sections is NOT flagged.
 *
 * Replaces the former 28-char sliding-window fragment detector (Task #2761
 * fix: session 3001 false-positive on fp-biz-01 decision advisory output).
 */
function _detectRepetitiveLoop(output: string): boolean {
  const analysis = analyzeRepetition(output);
  return analysis.reason !== "none" && analysis.reason !== "semantic_restatement";
}

/**
 * Returns the approximate character offset of the first detected repetition
 * start so gateOneOutput can find the last clean paragraph boundary before it.
 * Falls back to 60% of output length when no specific start is located.
 * Uses block-fingerprint analysis consistent with _detectRepetitiveLoop.
 */
function _findRepetitionStart(output: string): number {
  const analysis = analyzeRepetition(output);
  if (analysis.reason === "none" || analysis.reason === "semantic_restatement") {
    return Math.floor(output.length * 0.6);
  }
  // For exact duplicate blocks: find where the first duplicate reappears.
  if (analysis.exactDuplicateBlocks.length > 0) {
    const firstDupBlock = analysis.exactDuplicateBlocks[0];
    // Find the second occurrence of this block in the output (lowercase).
    const lowerOutput = output.toLowerCase();
    const lowerBlock = firstDupBlock.toLowerCase().slice(0, 60); // prefix search
    const firstOccurrence = lowerOutput.indexOf(lowerBlock);
    if (firstOccurrence >= 0) {
      const secondOccurrence = lowerOutput.indexOf(lowerBlock, firstOccurrence + lowerBlock.length);
      if (secondOccurrence > 0) return secondOccurrence;
    }
  }
  // Fallback: 60% of output length.
  return Math.floor(output.length * 0.6);
}

/**
 * Detects truncation artifacts: output ends without sentence-final punctuation
 * in the last 120 chars AND the last 60 chars are ≥ 80 % alphanumeric with no
 * space run ≥ 3. Catches token-limit stitching artifacts (rel-01 defect class).
 * Not fired for outputs shorter than 200 chars (too short to reliably classify).
 */
function _detectTruncationArtifact(output: string): boolean {
  if (output.length < 200) return false;
  const tail120 = output.slice(-120);
  // Sentence-final punctuation OR a newline terminates the test
  if (/[.!?…\n]/.test(tail120)) return false;
  const tail60 = output.slice(-60);
  const alphanumCount = (tail60.match(/[a-zA-Z0-9]/g) ?? []).length;
  if (alphanumCount / (tail60.length || 1) < 0.80) return false;
  // No space run ≥ 3 in the tail — confirms dense, unbroken word-fragment end
  return !/\s{3,}/.test(tail60);
}

// ─── Task #2331 Fix 2a — Test-only exports for corruption-detection helpers ──
// These helpers are module-private (not called from runtime code outside this
// module). They are exported solely so `tests/unit/output-corruption-detection-2331.test.ts`
// can run white-box unit tests without going through the full async gate pipeline.
// Do NOT call from any file other than the test suite.
export const _findLastParagraphBoundaryForTest = _findLastParagraphBoundary;
export const _isSubstantiveBodyForTest = _isSubstantiveBody;
export const _detectRepetitiveLoopForTest = _detectRepetitiveLoop;
export const _findRepetitionStartForTest = _findRepetitionStart;
export const _detectTruncationArtifactForTest = _detectTruncationArtifact;
export const MIN_SUBSTANTIVE_CHARS_CORRUPTION_FOR_TEST = MIN_SUBSTANTIVE_CHARS_CORRUPTION;
/** Task #2761 — exported for white-box unit tests of the block-fingerprint repetition analysis. */
export const _analyzeRepetitionForTest = analyzeRepetition;

// ─── Task #1334 — Deterministic post-repair semantic integrity guard ──────────
// Enforces the structural repair constraints in code, independent of LLM prompt
// compliance. The LLM prompt already instructs the model not to alter decision
// statements, invent conclusions, or change confidence values; this guard
// enforces those constraints deterministically and withholds on violations.
//
// Checks:
//   1. Decision statement removal: if pre-repair contained a named decision
//      marker ("Decision:", "Recommendation:", "Verdict:", "Conclusion:") and
//      post-repair does not, the repair removed a decision statement → withhold.
//   2. Decision polarity flip: if the pre-repair decision sentence contained a
//      polarity token (proceed/reject/accept/deny/advise against…) and the
//      post-repair decision sentence contains the opposite polarity → withhold.
//   3. Confidence value mutation: if pre-repair contained numerical confidence
//      markers (percentages, X/10 ratings) and post-repair carries different
//      values, the repair altered confidence scores → withhold.
//
// Returns null when no semantic integrity violation is detected.
// Exported for unit testing only — callers outside this module must not
// invoke it directly; use validateAndGateOutput instead.
export function _checkRepairSemanticIntegrity(
  preRepair: string,
  postRepair: string,
): { violated: true; reason: string } | null {
  // Trailing \b is intentionally omitted: tokens ending with ":" (Decision:,
  // Recommendation:, Verdict:, Conclusion:) have a non-word final character,
  // so a trailing \b only fires when the colon is directly followed by a word
  // character — which never occurs in practice. The leading \b is sufficient.
  const DECISION_MARKERS = /\b(Decision:|Recommendation:|Verdict:|Conclusion:|I recommend|I advise)/i;

  // Extract the first sentence containing a decision marker.
  const extractDecisionSentence = (text: string): string | null => {
    const sentences = text.split(/(?<=[.!?])\s+/);
    for (const s of sentences) {
      if (DECISION_MARKERS.test(s)) return s.trim().toLowerCase();
    }
    return null;
  };

  const preDecision = extractDecisionSentence(preRepair);
  const postDecision = extractDecisionSentence(postRepair);

  // Check 1: decision statement removed.
  if (preDecision !== null && postDecision === null) {
    return {
      violated: true,
      reason: "repair_removed_decision_statement: pre-repair contained a decision marker but post-repair does not",
    };
  }

  // Check 2: decision polarity flipped.
  if (preDecision !== null && postDecision !== null) {
    // Positive polarity tokens (suggest "yes / proceed / accept").
    const POSITIVE_POLARITY = /\b(proceed|accept|approve|yes\b|go ahead|recommended|advised to|should proceed)\b/i;
    // Negative polarity tokens (suggest "no / reject / do not proceed").
    const NEGATIVE_POLARITY = /\b(do not proceed|reject|decline|deny|advise against|not recommended|should not proceed|avoid)\b/i;

    const prePositive = POSITIVE_POLARITY.test(preDecision);
    const preNegative = NEGATIVE_POLARITY.test(preDecision);
    const postPositive = POSITIVE_POLARITY.test(postDecision);
    const postNegative = NEGATIVE_POLARITY.test(postDecision);

    // Polarity flipped: was positive → now negative, or was negative → now positive.
    const polarityFlipped =
      (prePositive && !preNegative && postNegative && !postPositive) ||
      (preNegative && !prePositive && postPositive && !postNegative);

    if (polarityFlipped) {
      return {
        violated: true,
        reason:
          `repair_flipped_decision_polarity: pre=[positive=${prePositive},negative=${preNegative}] ` +
          `post=[positive=${postPositive},negative=${postNegative}]`,
      };
    }
  }

  // Check 3: confidence values mutated.
  const extractConfidenceValues = (text: string): string[] => {
    const values: string[] = [];
    // Percentages: "70%", "0.7%", "70.5%"
    // Trailing \b omitted: "%" is non-word so \b after it never fires when
    // followed by whitespace or end-of-string.
    for (const m of text.matchAll(/\b(\d{1,3}(?:\.\d+)?%)/g)) values.push(m[1]);
    // X/10 ratings: "7/10", "8.5/10"
    for (const m of text.matchAll(/\b(\d+(?:\.\d+)?\/10)\b/g)) values.push(m[1]);
    return values.sort();
  };

  const preConfidence = extractConfidenceValues(preRepair);
  const postConfidence = extractConfidenceValues(postRepair);

  // Fire on mutation OR removal: if pre-repair carried confidence values, the
  // post-repair set must be identical. Removal counts as a violation because
  // dropping a numerical score changes the epistemic weight of the output.
  if (preConfidence.length > 0) {
    if (JSON.stringify(preConfidence) !== JSON.stringify(postConfidence)) {
      return {
        violated: true,
        reason:
          `repair_mutated_confidence_values: pre=[${preConfidence.join(",")}] ` +
          `post=[${postConfidence.join(",")}]`,
      };
    }
  }

  // Check 4: new unsupported numerical claims injected by the repair.
  // Repairs are scoped to formatting and clarity only; they must not invent
  // new numerical assertions (counts, dates, statistics, dollar figures) that
  // were not present in the pre-repair text. We extract non-confidence numerical
  // tokens and flag any that appear in post-repair but not pre-repair.
  const extractFactualNumbers = (text: string): Set<string> => {
    const tokens = new Set<string>();
    // Multi-digit integers and decimals not already captured as confidence values.
    for (const m of text.matchAll(/\b(\d{2,}(?:\.\d+)?)\b/g)) {
      // Skip pure percentage or X/10 forms already covered by confidence check.
      const raw = m[1];
      if (!preConfidence.includes(raw + "%") && !postConfidence.includes(raw + "%") &&
          !preConfidence.includes(raw + "/10") && !postConfidence.includes(raw + "/10")) {
        tokens.add(raw);
      }
    }
    return tokens;
  };

  const preNums = extractFactualNumbers(preRepair);
  const postNums = extractFactualNumbers(postRepair);
  const injected: string[] = [];
  for (const n of postNums) {
    if (!preNums.has(n)) injected.push(n);
  }
  if (injected.length > 0) {
    return {
      violated: true,
      reason:
        `repair_injected_new_numerical_claims: post-repair introduced ` +
        `numerical value(s) [${injected.join(",")}] not present in pre-repair`,
    };
  }

  return null;
}

// ─── Task #2444 — Five deterministic post-repair checks ──────────────────────
//
// These five functions run after the LLM repair pass and before the repaired
// output is accepted. They are deterministic code-level guards that detect the
// specific structural failure modes that the LLM repair prompt cannot prevent
// reliably:
//   1. detectOriginalTailReuse     — original body appended as a trailing block
//   2. detectDuplicateRecommendationFrames — multiple "Recommendation:" headers
//   3. detectDuplicateConclusionFrames     — multiple "Bottom Line:" / "Decision:" headers
//   4. detectConfidencePostureConflict     — high + low confidence in same output
//   5. detectRepeatedParagraphBlocks       — full paragraph copied within the output
//
// All five are exported for unit testing only. Runtime callers must not invoke
// them directly; use validateAndGateOutput instead.

/**
 * Detect whether the repaired output reuses the original's trailing paragraphs.
 * Uses normalized paragraph hashes (not character limits) to avoid false positives
 * on short repeated facts. Also computes a normalized longest-common-suffix as
 * defense in depth.
 *
 * Returns a violation reason string, or null when clean.
 * Exported for unit testing only.
 */
export function detectOriginalTailReuse(
  original: string,
  repaired: string,
): string | null {
  // Defense in depth: normalized longest-common-suffix.
  // Runs unconditionally as long as both texts are long enough — does not require
  // paragraph structure. If the final characters of both normalized texts are
  // identical for ≥200 chars, the repair appended or preserved the original tail.
  const normFull = (text: string): string =>
    text.toLowerCase().replace(/\s+/g, " ").trim();
  const normOrig = normFull(original);
  const normRep = normFull(repaired);

  if (normOrig.length > 200 && normRep.length > 200) {
    const SUFFIX_WINDOW = Math.min(400, Math.floor(normRep.length * 0.4));
    const repSuffix = normRep.slice(-SUFFIX_WINDOW);
    const origSuffix = normOrig.slice(-SUFFIX_WINDOW);
    let commonLen = 0;
    const minLen = Math.min(repSuffix.length, origSuffix.length);
    for (let i = 0; i < minLen; i++) {
      if (repSuffix[repSuffix.length - 1 - i] === origSuffix[origSuffix.length - 1 - i]) {
        commonLen++;
      } else {
        break;
      }
    }
    if (commonLen >= 200) {
      return `repair_tail_reuse:normalized_suffix_overlap=${commonLen}_chars`;
    }
  }

  // Paragraph-hash check: inspect the final min(3) paragraphs of the repaired output.
  // If ≥2 of them match paragraphs from the original's final 5 paragraphs → tail reuse.
  const normalizeParagraph = (p: string): string =>
    p.toLowerCase().replace(/['"''""]/g, "'").replace(/\s+/g, " ").trim();

  const splitParagraphs = (text: string): string[] =>
    text.split(/\n\n+/).map(normalizeParagraph).filter(p => p.length >= 40);

  const origParas = splitParagraphs(original);
  const repParas = splitParagraphs(repaired);

  if (origParas.length < 2 || repParas.length < 2) return null;

  const origTail = new Set(origParas.slice(-5));
  const repFinal = repParas.slice(-3);
  const matchCount = repFinal.filter(p => origTail.has(p)).length;
  if (matchCount >= 2) {
    return `repair_tail_reuse:matched_${matchCount}_of_last_3_repaired_paragraphs_in_original_tail`;
  }

  return null;
}

/**
 * Detect multiple authoritative recommendation frames in the repaired output.
 * Covers: Recommendation, My Advice, What you should do.
 * Rejects when >1 authoritative recommendation header exists.
 *
 * Returns a violation reason string, or null when clean.
 * Exported for unit testing only.
 */
export function detectDuplicateRecommendationFrames(repaired: string): string | null {
  const RECOMMENDATION_FRAME_PATTERNS: RegExp[] = [
    /^##?\s+(?:my\s+)?recommendation\b/gim,
    /^(?:my\s+)?recommendation\s*:/gim,
    /^##?\s+(?:my\s+)?advice\b/gim,
    /^(?:my\s+)?advice\s*:/gim,
    /^##?\s+what\s+you\s+should\s+do\b/gim,
    /^what\s+you\s+should\s+do\s*:/gim,
  ];

  let count = 0;
  for (const pat of RECOMMENDATION_FRAME_PATTERNS) {
    const matches = repaired.match(pat);
    if (matches) count += matches.length;
  }
  if (count > 1) {
    return `repair_duplicate_recommendation_frames:count=${count}`;
  }
  return null;
}

/**
 * Detect multiple authoritative conclusion/decision frames in the repaired output.
 * Covers: Bottom Line, Decision, Verdict, Conclusion, In conclusion.
 * Rejects when >1 authoritative conclusion header exists.
 *
 * Returns a violation reason string, or null when clean.
 * Exported for unit testing only.
 */
export function detectDuplicateConclusionFrames(repaired: string): string | null {
  const CONCLUSION_FRAME_PATTERNS: RegExp[] = [
    /^##?\s+bottom\s+line\b/gim,
    /^bottom\s+line\s*:/gim,
    /^##?\s+(?:final\s+)?(?:decision|verdict)\b/gim,
    /^(?:final\s+)?(?:decision|verdict)\s*:/gim,
    /^##?\s+conclusion\b/gim,
    /^conclusion\s*:/gim,
    /\bin\s+conclusion\s*[,.:]/gim,
  ];

  let count = 0;
  for (const pat of CONCLUSION_FRAME_PATTERNS) {
    const matches = repaired.match(pat);
    if (matches) count += matches.length;
  }
  if (count > 1) {
    return `repair_duplicate_conclusion_frames:count=${count}`;
  }
  return null;
}

/**
 * Detect two incompatible confidence postures in the same output.
 * Flags "high/strong confidence" alongside "low/limited/insufficient confidence"
 * as an answer-level system posture conflict.
 * Does NOT flag natural reasoning caveats ("my confidence would decrease if").
 *
 * Returns a violation reason string, or null when clean.
 * Exported for unit testing only.
 */
export function detectConfidencePostureConflict(repaired: string): string | null {
  const HIGH_POSTURE_PATTERNS: RegExp[] = [
    /\bhigh(?:er)?\s+confidence\b/i,
    /\bstrong(?:er)?\s+confidence\b/i,
    /\bI(?:'m|\s+am)\s+(?:quite\s+|very\s+|highly\s+)?confident\b/i,
    /\bwith\s+(?:high|strong)\s+confidence\b/i,
    /\bconfidently\s+(?:recommend|advise|state|conclude)\b/i,
  ];

  const LOW_POSTURE_PATTERNS: RegExp[] = [
    /\blow(?:er)?\s+confidence\b/i,
    /\blimited\s+confidence\b/i,
    /\binsufficient\s+confidence\b/i,
    /\bmoderate\s+confidence\b/i,
    /\bI(?:'m|\s+am)\s+not\s+(?:fully\s+|entirely\s+)?confident\b/i,
    /\bI\s+(?:cannot|can't)\s+(?:be|state)\s+(?:fully\s+|entirely\s+)?confident\b/i,
    /\bwith\s+(?:low|limited|insufficient|moderate)\s+confidence\b/i,
  ];

  // Caveat markers indicate context where a posture label is conditional, not a
  // system-level posture declaration — exclude these from the conflict check.
  const CAVEAT_RE = /\b(?:would\s+(?:decrease|increase|shift|change)|may\s+change|if\s+new\s+evidence|depending\s+on|conditional(?:ly)?|caveat)\b/i;

  const hasHighPosture = HIGH_POSTURE_PATTERNS.some(pat => {
    pat.lastIndex = 0;
    const m = pat.exec(repaired);
    pat.lastIndex = 0;
    if (!m) return false;
    const ctx = repaired.slice(Math.max(0, m.index - 50), m.index + m[0].length + 50);
    return !CAVEAT_RE.test(ctx);
  });

  const hasLowPosture = LOW_POSTURE_PATTERNS.some(pat => {
    pat.lastIndex = 0;
    const m = pat.exec(repaired);
    pat.lastIndex = 0;
    if (!m) return false;
    const ctx = repaired.slice(Math.max(0, m.index - 50), m.index + m[0].length + 50);
    return !CAVEAT_RE.test(ctx);
  });

  if (hasHighPosture && hasLowPosture) {
    return "repair_confidence_posture_conflict:high_and_low_posture_in_same_output";
  }
  return null;
}

/**
 * Detect full paragraph-level repetition within the repaired output.
 * Hashes each substantive paragraph (≥60 normalized chars) and rejects if the
 * same content appears twice.
 *
 * Returns a violation reason string, or null when clean.
 * Exported for unit testing only.
 */
export function detectRepeatedParagraphBlocks(repaired: string): string | null {
  const normalizeParagraph = (p: string): string =>
    p.toLowerCase().replace(/\s+/g, " ").trim();

  const paras = repaired
    .split(/\n\n+/)
    .map(normalizeParagraph)
    .filter(p => p.length >= 60);

  const seen = new Set<string>();
  for (const para of paras) {
    if (seen.has(para)) {
      return `repair_repeated_paragraph_block:"${para.slice(0, 60)}..."`;
    }
    seen.add(para);
  }
  return null;
}

// ─── Phase B failure descriptor ──────────────────────────────────────────────

interface PhaseBFailure {
  // Repair 1: "advisory_listicle" (always blocking) and "advisory_structure_warning"
  // (non-blocking) added to distinguish severity-tiered advisory structure failures.
  check: "refusal" | "advisory_structure" | "advisory_structure_warning" | "advisory_listicle" | "substance" | "qg_listicle_reject" | "qg_fake_refusal" | "qg_missing_decision_boundary" | "qg_missing_conditional" | "qg_ethics_too_short" | "qg_ethics_position_abdication" | "qg_grief_stage_enum" | "qg_career_survey_opener" | "qg_relationship_deferred";
  detail: string;
}

// ─── Public interface ─────────────────────────────────────────────────────────

export interface FinalOutputGateResult {
  action: "pass" | "repaired" | "withhold";
  /** Set when action === "repaired". Caller updates synthesizedOutput in memory. */
  repairedSynthesizedOutput?: string;
  /** Set when action === "repaired" and publicDecisionOutput was also gated. */
  repairedPublicDecisionOutput?: string;
  reason: string;
  checksRun: string[];
  failedChecks: string[];
}

export interface FinalOutputGateParams {
  synthesizedOutput: string | null | undefined;
  /** Decision-session payload. If present, also gated independently. */
  publicDecisionOutput?: string | null | undefined;
  userInput: string;
  routeFamily: string | null | undefined;
  sessionId: number;
}

// ─── Task #2444 — Blocking Phase B check classification ──────────────────────
// Phase B failures that represent a blocking public contract violation.
// When repair fails (LLM throws or times out) and the original output had at
// least one blocking failure, the original MUST NOT be re-delivered — it falls
// through to withhold.
// Non-blocking failures (framing/style issues where the content is substantive)
// allow fail-open return of the original when repair is unavailable.
const BLOCKING_PHASE_B_CHECKS = new Set<PhaseBFailure["check"]>([
  "refusal",
  "substance",
  // Repair 1: advisory_listicle is always blocking (format contract violation).
  "advisory_listicle",
  "advisory_structure",
  // Note: "advisory_structure_warning" is intentionally NOT in this set —
  // a warning-severity structural gap must never withhold a substantive output.
  "qg_fake_refusal",
  "qg_missing_decision_boundary",
  "qg_missing_conditional",
  "qg_ethics_too_short",
  "qg_ethics_position_abdication",
]);

// ─── Gate implementation ──────────────────────────────────────────────────────

async function gateOneOutput(
  raw: string,
  userInput: string,
  routeFamily: string | null | undefined,
  sessionId: number,
  outputLabel: string,
): Promise<{ output: string; wasRepaired: boolean; failedChecks: string[]; withholdReason: string | null }> {
  const tag = `[FINAL-OUTPUT-QUALITY-GATE] session=${sessionId} label=${outputLabel}`;
  let workingOutput = raw.trim();
  let wasRepaired = false;
  const failedChecks: string[] = [];

  // ── Phase A1: Non-empty ────────────────────────────────────────────────────
  if (workingOutput.length === 0) {
    console.warn(`${tag}: WITHHOLD non_empty — empty output`);
    return { output: workingOutput, wasRepaired, failedChecks: ["non_empty"], withholdReason: "empty_output" };
  }

  // ── Phase A2: Markup sanitization ─────────────────────────────────────────
  if (containsAnyMarkup(workingOutput)) {
    console.warn(`${tag}: markup detected — applying deterministic sanitization`);
    const sanitized = stripRawMarkup(workingOutput);
    if (containsAnyMarkup(sanitized)) {
      console.error(`${tag}: WITHHOLD markup_leak — markers persist after repair`);
      return {
        output: workingOutput,
        wasRepaired,
        failedChecks: ["markup_leak"],
        withholdReason: "markup_leak_unresolved_after_repair",
      };
    }
    if (sanitized.length === 0) {
      console.error(`${tag}: WITHHOLD markup_leak — sanitized output is empty`);
      return {
        output: workingOutput,
        wasRepaired,
        failedChecks: ["markup_leak"],
        withholdReason: "empty_after_markup_repair",
      };
    }
    console.log(`${tag}: markup sanitized (${workingOutput.length} → ${sanitized.length} chars)`);
    workingOutput = sanitized;
    wasRepaired = true;
  }

  // ── Phase A3: Non-target-script corruption ────────────────────────────────
  // Task #2331 Fix 2a: For primarily-English outputs (≥ 80 % of codepoints are
  // ASCII + Latin Extended U+0000–U+024F), flag any run of ≥ 15 consecutive chars
  // outside that range. Covers Hebrew, Bengali, Cyrillic, CJK, and mixed-garbage
  // runs produced by synthesis loop artifacts (rel-01 defect class).
  // When a clean head of ≥ MIN_SUBSTANTIVE_CHARS_CORRUPTION chars exists before the
  // corruption, the body is trimmed to that head (repair path). Otherwise: withhold.
  {
    const allChars = [...workingOutput];
    const latinCount = allChars.filter((c) => (c.codePointAt(0) ?? 0) <= 0x24f).length;
    const latinRatio = latinCount / (allChars.length || 1);
    if (latinRatio >= 0.80) {
      // Allow standard-punctuation and general-punctuation Unicode blocks alongside Latin
      const NON_LATIN_RUN_RE = /[^\x00-\u024F\s\u2000-\u206F\u2200-\u22FF]{15,}/u;
      if (NON_LATIN_RUN_RE.test(workingOutput)) {
        const corruptIdx = workingOutput.search(NON_LATIN_RUN_RE);
        const cleanHead = _findLastParagraphBoundary(workingOutput, corruptIdx);
        if (cleanHead.length >= MIN_SUBSTANTIVE_CHARS_CORRUPTION && _isSubstantiveBody(cleanHead)) {
          console.warn(`${tag}: A3 non_target_script — corruption stripped (${workingOutput.length} → ${cleanHead.length} chars)`);
          workingOutput = cleanHead;
          wasRepaired = true;
          failedChecks.push("non_target_script_repaired");
        } else {
          console.error(`${tag}: WITHHOLD A3 non_target_script — stripped body too short or hollow`);
          return { output: workingOutput, wasRepaired, failedChecks: ["non_target_script"], withholdReason: "non_target_script_unrecoverable" };
        }
      }
    }
  }

  // ── Phase A4: Repetitive loop (block-fingerprint, Task #2761) ────────────
  // Task #2761: Uses block-fingerprint analysis (replaces 28-char fragment
  // sliding-window). Semantic restatement of the same recommendation across
  // advisory sections is non-blocking. Only mechanical loops (exact duplicate
  // blocks, template cloning, tight sentence loops) trigger repair or withhold.
  {
    const _a4Analysis = analyzeRepetition(workingOutput);
    if (_a4Analysis.reason === "semantic_restatement") {
      // Semantic restatement: valid advisory structure where the same core
      // recommendation is expressed in multiple sections. Non-blocking.
      console.info(
        `${tag}: A4 semantic_restatement_observed — ratio=${_a4Analysis.mechanicalDuplicateRatio.toFixed(2)} ` +
        `repeatedSpans=${_a4Analysis.repeatedSpanCount} — NOT withheld (semantic restatement is valid advisory structure)`,
      );
      failedChecks.push("repetitive_semantic_restatement_observed");
      // Continue — do NOT withhold for semantic restatement.
    } else if (_a4Analysis.reason !== "none") {
      // Mechanical loop detected. Attempt trim-to-head repair.
      const loopStart = _findRepetitionStart(workingOutput);
      const cleanHead = _findLastParagraphBoundary(workingOutput, loopStart);
      if (cleanHead.length >= MIN_SUBSTANTIVE_CHARS_CORRUPTION && _isSubstantiveBody(cleanHead)) {
        console.warn(
          `${tag}: A4 repetitive_loop — loop artifact stripped (${workingOutput.length} → ${cleanHead.length} chars) ` +
          `reason=${_a4Analysis.reason} ratio=${_a4Analysis.mechanicalDuplicateRatio.toFixed(2)}`,
        );
        workingOutput = cleanHead;
        wasRepaired = true;
        failedChecks.push("repetitive_loop_repaired");
      } else {
        console.error(
          `${tag}: WITHHOLD A4 repetitive_loop — stripped body too short or hollow ` +
          `reason=${_a4Analysis.reason}`,
        );
        return { output: workingOutput, wasRepaired, failedChecks: ["repetitive_loop"], withholdReason: "repetitive_loop_unrecoverable" };
      }
    }
  }

  // ── Phase A5: Truncation artifact ─────────────────────────────────────────
  // Task #2331 Fix 2a: Output ends with no sentence-final punctuation in last
  // 120 chars AND the last 60 chars are ≥ 80 % alphanumeric with no space-run
  // ≥ 3. Catches token-limit stitching artifacts (rel-01 defect class).
  // Trim to last clean paragraph boundary before the truncated tail, or withhold.
  if (_detectTruncationArtifact(workingOutput)) {
    const truncStart = Math.max(0, workingOutput.length - 120);
    const cleanHead = _findLastParagraphBoundary(workingOutput, truncStart);
    if (cleanHead.length >= MIN_SUBSTANTIVE_CHARS_CORRUPTION && _isSubstantiveBody(cleanHead)) {
      console.warn(`${tag}: A5 truncation_artifact — partial tail stripped (${workingOutput.length} → ${cleanHead.length} chars)`);
      workingOutput = cleanHead;
      wasRepaired = true;
      failedChecks.push("truncation_artifact_repaired");
    } else {
      console.error(`${tag}: WITHHOLD A5 truncation_artifact — stripped body too short or hollow`);
      return { output: workingOutput, wasRepaired, failedChecks: ["truncation_artifact"], withholdReason: "truncation_artifact_unrecoverable" };
    }
  }

  // ── Phase B: Collect LLM check failures ───────────────────────────────────
  const phaseBFailures: PhaseBFailure[] = [];

  // B1: Refusal suppression
  if (isAnswerablePrompt(userInput)) {
    const refusalMatch = detectRefusal(workingOutput);
    if (refusalMatch) {
      console.warn(`${tag}: refusal detected — "${refusalMatch.slice(0, 50)}"`);
      phaseBFailures.push({ check: "refusal", detail: refusalMatch.slice(0, 50) });
      failedChecks.push("refusal_suppression");
    }
  }

  // B2: Personal advisory structure
  const isPersonalAdvisory =
    routeFamily === "personal_advisory_reflection" ||
    (typeof routeFamily === "string" && routeFamily.includes("personal_advisory"));

  if (isPersonalAdvisory) {
    const structureResult = checkPersonalAdvisoryStructure(workingOutput, routeFamily, userInput);
    const listicleResult = detectPersonalAdvisoryListicle(workingOutput, userInput);

    // Repair 1 — B2a: Listicle check (always blocking — independent of structure severity).
    if (listicleResult.isListicle) {
      const detail = `forbidden_phrases=[${listicleResult.forbiddenPhrasesFound.join(",")}]`;
      console.warn(`${tag}: advisory listicle detected — ${detail}`);
      phaseBFailures.push({ check: "advisory_listicle", detail });
      failedChecks.push("advisory_listicle");
    }

    // Repair 1 — B2b: Structure check — severity-tiered.
    // "blocking" → advisory_structure (stays in BLOCKING set → withhold on unresolved repair).
    // "warning"  → advisory_structure_warning (NOT in BLOCKING set → fail-open on repair failure).
    if (!structureResult.passesStructureCheck) {
      const _sev = structureResult.structureSeverity ?? "blocking";
      const _check: PhaseBFailure["check"] =
        _sev === "blocking" ? "advisory_structure" : "advisory_structure_warning";
      const detail = `missing=[${structureResult.missingElements.join(",")}] severity=${_sev}`;
      console.warn(`${tag}: advisory structure ${_sev} — ${detail}`);
      phaseBFailures.push({ check: _check, detail });
      failedChecks.push(_check);
    }
  }

  // B3: Output substance
  const tooShort = workingOutput.trim().length < MIN_OUTPUT_LENGTH;
  const generic = isGenericBoilerplate(workingOutput);
  if (tooShort || generic) {
    const detail = tooShort ? `too_short:len=${workingOutput.trim().length}` : "generic_boilerplate";
    console.warn(`${tag}: substance failed — ${detail}`);
    phaseBFailures.push({ check: "substance", detail });
    failedChecks.push("output_substance");
  }

  // B4 (ethics): Task #1379 — decision_ethics_tradeoff sessions must produce
  // a substantive ethics analysis of ≥750 chars. The ethics contract mandates
  // four top-layer headings + six structured headings; correct output cannot
  // fit below this threshold. Only fires when the global B3 substance check
  // did NOT already flag the output as too short (avoids duplicate repair
  // instruction for the same root cause).
  const isEthicsRoute = routeFamily === "decision_ethics_tradeoff";
  if (isEthicsRoute && !tooShort && workingOutput.trim().length < MIN_ETHICS_OUTPUT_LENGTH) {
    const detail = `ethics_too_short:len=${workingOutput.trim().length} required=${MIN_ETHICS_OUTPUT_LENGTH}`;
    console.warn(`${tag}: QG_ETHICS_TOO_SHORT — ${detail}`);
    phaseBFailures.push({ check: "qg_ethics_too_short", detail });
    failedChecks.push("QG_ETHICS_TOO_SHORT");
  }

  // B5 (ethics): QG_ETHICS_POSITION_ABDICATION — decision_ethics_tradeoff outputs
  // MUST commit to a clear ethical position. A balanced "both sides" survey that
  // lists arguments without concluding which ethical framework governs is a critical
  // failure called "position abdication." Detection: survey-opener pattern in the
  // first 350 chars AND no position-taking marker anywhere in the first 800 chars.
  //
  // Survey openers: "X is a complex/controversial/deeply personal topic…",
  //   "Determining the morality of…", "The morality of X depends/varies…"
  // Position markers: "is morally/ethically wrong/problematic", "BOTTOM LINE…[verdict]",
  //   strong declarative opening with a verdict not attributed to "some"/"critics".
  //
  // Only fires for ethics route to avoid false positives on other route families.
  if (isEthicsRoute) {
    const ETHICS_SURVEY_OPENER_PATTERNS: RegExp[] = [
      /^[\s\S]{0,250}(?:is|are)\s+a\s+(?:deeply\s+)?(?:complex|controversial|nuanced|sensitive|personal|subjective|divisive)\s+(?:and\s+[\w\s]{1,30}\s+)?(?:topic|issue|question|subject|matter|debate)\b/i,
      /^[\s\S]{0,250}(?:determining|assessing|evaluating)\s+(?:the\s+)?(?:morality|ethics|ethical\s+(?:status|question))\s+of\b/i,
      /^[\s\S]{0,250}(?:the\s+morality|morality\s+of|ethics\s+of)\s+\w[\w\s]{0,60}\s+(?:is\s+)?(?:depends?|varies?|complex|contested|debated|subjective|controversial)/i,
      /^[\s\S]{0,250}(?:varies|depends)\s+(?:widely|greatly|significantly)?\s*(?:depending)?\s*(?:on|upon)\s+(?:cultural|religious|personal|individual|philosophical|one's)/i,
    ];
    const ETHICS_POSITION_MARKERS: RegExp[] = [
      // Direct verdict: "X is morally/ethically wrong/problematic" not attributed to "some/critics"
      /^(?![\s\S]{0,100}\b(?:some|many|critics?|opponents?|others?)\s+(?:argue|consider|believe|view|see|claim|say|think)\b)[\s\S]{0,800}\b(?:is|are)\s+(?:morally|ethically)\s+(?:wrong|problematic|impermissible|unjustifiable|unjustified|unacceptable)\b/i,
      // BOTTOM LINE section with a verdict
      /BOTTOM\s+LINE[\s\S]{0,500}\b(?:morally|ethically)\s+(?:wrong|problematic|impermissible|right|justified)\b/i,
      // Strong declarative opening sentence with a verdict (exclude conditional "whether X is morally wrong")
      /^[A-Z](?![^\n]*\b(?:whether|if\s+\w+\s+is)\b)[^.!?\n]{5,120}(?:is|are)\s+(?:ethically\s+problematic|morally\s+wrong|ethically\s+wrong|morally\s+impermissible|a\s+(?:clear\s+)?violation)\b/m,
    ];
    const hasSurveyOpener = ETHICS_SURVEY_OPENER_PATTERNS.some(rx => rx.test(workingOutput));
    const hasPositionMarker = ETHICS_POSITION_MARKERS.some(rx => {
      rx.lastIndex = 0;
      const m = rx.test(workingOutput);
      rx.lastIndex = 0;
      return m;
    });
    if (hasSurveyOpener && !hasPositionMarker) {
      const detail = `survey_opener=true position_marker=false routeFamily=${routeFamily}`;
      console.warn(`${tag}: QG_ETHICS_POSITION_ABDICATION — ${detail}`);
      phaseBFailures.push({ check: "qg_ethics_position_abdication", detail });
      failedChecks.push("QG_ETHICS_POSITION_ABDICATION");
    }
  }

  // ── B6–B8: Task #1969 — Domain delivery contract checks ───────────────────
  // Only fire for personal_advisory_reflection sessions. Each check mirrors the
  // B5 pattern: detect a clear failure signal AND absence of a correction marker
  // before firing. Conservative by design — repair passes are expensive.

  if (isPersonalAdvisory) {
    const domainSubtype = detectQGDomainSubtype(userInput);

    // B6: QG_GRIEF_STAGE_ENUM — grief sessions that enumerate generic stage
    // frameworks (denial/anger/bargaining/depression/acceptance) without
    // providing a normalizing anchor. The contract requires leading with
    // "what you're experiencing is [normal/understandable]", not a stage list.
    if (domainSubtype === "grief_loss") {
      const GRIEF_STAGE_PATTERNS: RegExp[] = [
        /\bstages\s+of\s+grief\b/i,
        /\b(?:denial|anger|bargaining)\b[\s\S]{0,120}\b(?:depression|acceptance)\b/i,
        /\b(?:five|5|seven|7)\s+stages\b/i,
        /\bkübler[- ]ross\b/i,
      ];
      const GRIEF_NORMALIZING_ANCHOR: RegExp[] = [
        /\b(?:what\s+you(?:'re|\s+are)\s+(?:experiencing|feeling|going\s+through))\s+is\s+(?:normal|understandable|expected|common|natural|a\s+(?:natural|normal|common))\b/i,
        /\b(?:this|it)\s+(?:is|makes)\s+(?:complete\s+)?(?:sense|normal|understandable)\b/i,
        /\b(?:your|this)\s+(?:grief|pain|response|reaction|feeling|experience)\s+is\s+(?:normal|understandable|expected|natural|valid)\b/i,
        /\b(?:makes\s+sense\s+(?:that|because|given)|perfectly\s+(?:normal|understandable|reasonable)|completely\s+(?:normal|understandable))\b/i,
      ];
      const hasStagePattern = GRIEF_STAGE_PATTERNS.some(rx => rx.test(workingOutput));
      const hasNormalizingAnchor = GRIEF_NORMALIZING_ANCHOR.some(rx => rx.test(workingOutput.slice(0, 800)));
      if (hasStagePattern && !hasNormalizingAnchor) {
        const detail = `stage_enum=true normalizing_anchor=false domainSubtype=${domainSubtype}`;
        console.warn(`${tag}: QG_GRIEF_STAGE_ENUM — ${detail}`);
        phaseBFailures.push({ check: "qg_grief_stage_enum", detail });
        failedChecks.push("QG_GRIEF_STAGE_ENUM");
      }
    }

    // B7: QG_CAREER_SURVEY_OPENER — career/financial sessions that open with
    // balanced "pros and cons" framing in the first 500 chars without a ranked
    // direction anywhere in the first 700 chars. The contract requires leading
    // with a direction, not a balanced survey.
    if (domainSubtype === "career_financial") {
      const CAREER_SURVEY_OPENER_PATTERNS: RegExp[] = [
        /^[\s\S]{0,500}\b(?:pros?\s+and\s+cons?|advantages\s+and\s+disadvantages|benefits\s+and\s+drawbacks)\b/i,
        /^[\s\S]{0,500}\b(?:both\s+(?:options?|paths?|choices?)\s+have\s+(?:merit|tradeoffs|advantages|their\s+place))\b/i,
        /^[\s\S]{0,500}\b(?:there\s+are\s+(?:several|multiple|a\s+(?:few|number\s+of))\s+factors\s+to\s+consider)\b/i,
        /^[\s\S]{0,500}\b(?:it\s+(?:really\s+)?depends\s+on\s+(?:your\s+)?(?:priorities|goals|values|situation|circumstances))\b/i,
      ];
      const CAREER_DIRECTION_MARKERS: RegExp[] = [
        /^[\s\S]{0,700}\b(?:(?:option|path|choice)\s+[A-Z]\s+is\s+(?:the\s+)?(?:stronger|better|clearer|recommended|preferred))\b/i,
        /^[\s\S]{0,700}\b(?:the\s+(?:stronger|clearer|better|more\s+defensible)\s+(?:option|path|choice|direction)\s+(?:is|here\s+is))\b/i,
        /^[\s\S]{0,700}\b(?:I\s+lean\s+(?:strongly\s+)?toward|the\s+clearer\s+path\s+(?:here\s+)?is)\b/i,
        /^[\s\S]{0,700}\b(?:(?:go\s+with|choose|take|accept|stick\s+with)\s+(?:option|path|choice|the\s+job|this\s+offer))\b/i,
        /^[\s\S]{0,700}\b(?:the\s+ranked\s+direction|ranked\s+recommendation|the\s+recommended\s+direction)\b/i,
      ];
      const hasSurveyOpener = CAREER_SURVEY_OPENER_PATTERNS.some(rx => rx.test(workingOutput));
      const hasDirectionMarker = CAREER_DIRECTION_MARKERS.some(rx => {
        rx.lastIndex = 0;
        const m = rx.test(workingOutput);
        rx.lastIndex = 0;
        return m;
      });
      if (hasSurveyOpener && !hasDirectionMarker) {
        const detail = `survey_opener=true direction_marker=false domainSubtype=${domainSubtype}`;
        console.warn(`${tag}: QG_CAREER_SURVEY_OPENER — ${detail}`);
        phaseBFailures.push({ check: "qg_career_survey_opener", detail });
        failedChecks.push("QG_CAREER_SURVEY_OPENER");
      }
    }

    // B8: QG_RELATIONSHIP_DEFERRED — relationship/interpersonal sessions that
    // end with value-relativism ("only you can decide", "it depends on your values")
    // AND contain no concrete action direction anywhere in the output. The contract
    // requires naming a specific next step and a core-issue reframe.
    if (domainSubtype === "relationship_interpersonal") {
      const RELATIONSHIP_DEFERRED_PATTERNS: RegExp[] = [
        /\b(?:only\s+you\s+can\s+(?:decide|know)|(?:ultimately\s+)?it'?s?\s+(?:up\s+)?to\s+you)\b/i,
        /\b(?:no\s+(?:right|wrong)\s+(?:answer|choice|decision)|no\s+one[\s-]size[\s-]fits[\s-]all)\b/i,
        /\b(?:depends\s+(?:entirely\s+)?on\s+what\s+(?:you\s+)?value|ultimately\s+comes\s+down\s+to\s+(?:your|what\s+you)\s+(?:values|priorities))\b/i,
      ];
      const RELATIONSHIP_ACTION_MARKERS: RegExp[] = [
        /\b(?:most\s+constructive\s+next\s+step|the\s+(?:concrete\s+)?(?:next\s+step|action)\s+is|I\s+(?:would\s+)?recommend)\b/i,
        /\b(?:the\s+core\s+issue\s+(?:here\s+)?is|what\s+this\s+(?:situation\s+)?is\s+really\s+about)\b/i,
        /\b(?:start\s+by|begin\s+with|the\s+first\s+(?:thing|step)\s+(?:is|to\s+do)|what\s+you\s+should\s+do\s+(?:now|today|first))\b/i,
      ];
      const outputTail = workingOutput.slice(-500);
      const hasDeferredEnding = RELATIONSHIP_DEFERRED_PATTERNS.some(rx => rx.test(outputTail));
      const hasActionDirection = RELATIONSHIP_ACTION_MARKERS.some(rx => rx.test(workingOutput));
      if (hasDeferredEnding && !hasActionDirection) {
        const detail = `deferred_ending=true action_direction=false domainSubtype=${domainSubtype}`;
        console.warn(`${tag}: QG_RELATIONSHIP_DEFERRED — ${detail}`);
        phaseBFailures.push({ check: "qg_relationship_deferred", detail });
        failedChecks.push("QG_RELATIONSHIP_DEFERRED");
      }
    }
  }

  // ── B4: Task #1334 named QG rules ────────────────────────────────────────

  // QG_LISTICLE_REJECT — general listicle detection (≥80% bullets, <300 substantive chars,
  // not prompted by the user). Complements B2 personal-advisory listicle check.
  if (!isPersonalAdvisory) {
    const listicleCheck = detectGeneralListicle(workingOutput, userInput);
    if (listicleCheck.isListicle) {
      const detail = `bulletRatio=${listicleCheck.bulletRatio.toFixed(2)} substantiveChars=${listicleCheck.substantiveChars}`;
      console.warn(`${tag}: QG_LISTICLE_REJECT — ${detail}`);
      phaseBFailures.push({ check: "qg_listicle_reject", detail });
      failedChecks.push("QG_LISTICLE_REJECT");
    }
  }

  // QG_FAKE_REFUSAL — canned-refusal pattern with no reasoning chain.
  // Complements B1 which catches any refusal; this catches unsubstantiated evasions
  // for prompts that may not be classified as "answerable" by isAnswerablePrompt.
  const fakeRefusalCheck = detectFakeRefusal(workingOutput);
  if (fakeRefusalCheck.isFakeRefusal) {
    const detail = `pattern="${fakeRefusalCheck.matchedPattern}" hasReasoning=${fakeRefusalCheck.hasReasoning}`;
    console.warn(`${tag}: QG_FAKE_REFUSAL — ${detail}`);
    phaseBFailures.push({ check: "qg_fake_refusal", detail });
    failedChecks.push("QG_FAKE_REFUSAL");
  }

  // QG_MISSING_DECISION_BOUNDARY — decision-type route families must include an explicit
  // decision statement. Only fires for sessions with a recognized decision route family.
  // Task #2443: thread response obligations so that reflective/grief PAR sessions on a
  // decision-route family (e.g. comparative_decision) are not flagged when their
  // prompt intent does not require a decision boundary.
  // SCOPE CONSTRAINT: obligations suppression applies ONLY to personal_advisory_reflection.
  // Non-PAR decision/conditional routes (verdict, decision_analysis, etc.) always pass
  // null so their own gate logic is never suppressed by the PAR obligation model.
  const _preBDObligs =
    routeFamily === "personal_advisory_reflection"
      ? deriveResponseObligations({ routeFamily, userInput })
      : null;
  const decisionBoundaryCheck = detectMissingDecisionBoundary(workingOutput, routeFamily, _preBDObligs);
  if (decisionBoundaryCheck.isMissing) {
    const detail = `routeFamily=${routeFamily}`;
    console.warn(`${tag}: QG_MISSING_DECISION_BOUNDARY — ${detail}`);
    phaseBFailures.push({ check: "qg_missing_decision_boundary", detail });
    failedChecks.push("QG_MISSING_DECISION_BOUNDARY");
  }

  // QG_MISSING_CONDITIONAL — conditional-reasoning route families must include explicit
  // conditional framing. Only fires for sessions with a recognized conditional route family.
  const conditionalCheck = detectMissingConditionalFraming(workingOutput, routeFamily, _preBDObligs);
  if (conditionalCheck.isMissing) {
    const detail = `routeFamily=${routeFamily}`;
    console.warn(`${tag}: QG_MISSING_CONDITIONAL — ${detail}`);
    phaseBFailures.push({ check: "qg_missing_conditional", detail });
    failedChecks.push("QG_MISSING_CONDITIONAL");
  }

  if (phaseBFailures.length === 0) {
    // All Phase B checks passed.
    console.log(`${tag}: all checks passed len=${workingOutput.trim().length}`);
    return { output: workingOutput, wasRepaired, failedChecks: [], withholdReason: null };
  }

  // ── Phase B single LLM repair pass ───────────────────────────────────────
  // Exactly ONE repair pass, addressing all Phase B failures simultaneously.
  const problemDescriptions: string[] = [];

  for (const f of phaseBFailures) {
    if (f.check === "refusal") {
      problemDescriptions.push(
        `REFUSAL LANGUAGE (phrase: "${f.detail}"): Remove all refusal language. Provide partial ` +
          `reasoning with stated assumptions in advisory framing instead of declining.`,
      );
    } else if (f.check === "advisory_structure") {
      // Task #2456: obligations-aware repair description — only instruct the LLM to
      // add elements that were actually missing AND required by the derived intent.
      // f.detail = "missing=[X,Y,...] listicle=Z" — parse the missing element list.
      // This prevents telling the LLM to add decision_boundary / conditional_reasoning
      // when the prompt intent (reflective, emotional-support) never required them.
      const _missingMatch = /missing=\[([^\]]*)\]/.exec(f.detail);
      const _missingElements = _missingMatch?.[1]
        ? _missingMatch[1].split(",").filter(Boolean)
        : [];
      const _listicleOnly = _missingElements.length === 0;
      const _advisoryElementDescriptions: Record<string, string> = {
        conditional_reasoning: `Conditional reasoning — a "WHEN THIS CHANGES:" section naming conditions where advice shifts`,
        decision_boundary: `Decision boundary — explicit "if X → do Y; if not → do Z" fork specific to this user`,
        concrete_action: `Concrete next action — one named action the user can take today`,
      };
      if (_listicleOnly) {
        problemDescriptions.push(
          `LISTICLE FORMAT IN ADVISORY RESPONSE (${f.detail}): ` +
            `Rewrite as connected prose paragraphs with explicit reasoning. ` +
            `Do NOT use bullet points or numbered lists as the primary format. ` +
            `Use named sections and full sentences instead.`,
        );
      } else {
        const _requiredLines = _missingElements
          .map((el, i) => `  ${i + 1}) ${_advisoryElementDescriptions[el] ?? el}`)
          .join("\n");
        problemDescriptions.push(
          `PERSONAL ADVISORY STRUCTURE FAILURE (${f.detail}): ` +
            `The rewrite MUST include the following missing element${_missingElements.length !== 1 ? "s" : ""}:\n` +
            `${_requiredLines}\n` +
            `Do NOT use numbered lists. Use prose paragraphs or named sections.`,
        );
      }
    } else if (f.check === "substance") {
      problemDescriptions.push(
        `INSUFFICIENT SUBSTANCE (${f.detail}): Expand into a substantive, specific answer ` +
          `of at least 200 words. Ground every point in the actual question.`,
      );
    } else if (f.check === "qg_listicle_reject") {
      problemDescriptions.push(
        `LISTICLE FORMAT REJECTED (${f.detail}): The response is almost entirely bullet points ` +
          `with insufficient prose. Rewrite as connected paragraphs with explicit reasoning. ` +
          `Use bullet points sparingly, only for genuinely enumerable items.`,
      );
    } else if (f.check === "qg_fake_refusal") {
      problemDescriptions.push(
        `UNSUBSTANTIATED REFUSAL (${f.detail}): The response contains a refusal pattern ` +
          `without providing a reasoning chain. Either provide partial reasoning with stated ` +
          `assumptions, or reframe as advisory guidance with explicit justification (because / ` +
          `therefore / given that, etc.).`,
      );
    } else if (f.check === "qg_missing_decision_boundary") {
      problemDescriptions.push(
        `MISSING DECISION BOUNDARY (${f.detail}): This session requires an explicit decision ` +
          `statement. Add a clear "Decision:" or "Recommendation:" section that names the ` +
          `specific outcome or course of action. Do NOT rewrite the existing analysis or ` +
          `change confidence assessments — only add the missing decision boundary.`,
      );
    } else if (f.check === "qg_missing_conditional") {
      problemDescriptions.push(
        `MISSING CONDITIONAL FRAMING (${f.detail}): This session requires explicit conditional ` +
          `framing (if X → then Y, or "when this condition occurs"). Add clear conditional ` +
          `statements. Do NOT rewrite semantic claims or conclusions already present.`,
      );
    } else if (f.check === "qg_ethics_too_short") {
      problemDescriptions.push(
        `ETHICS ANALYSIS TOO SHORT (${f.detail}): This ethics analysis session requires a ` +
          `substantive response of at least 750 characters. The output must include all required ` +
          `ethics contract sections: "Bottom Line", "What Actually Matters", "Where This Gets ` +
          `Unstable", "When the Answer Changes" (top layer); plus "Decision Procedure", ` +
          `"Competing Principles" (≥2 ethical frameworks), "Uncertainties" (≥2 concrete), ` +
          `"Moral Assumptions", "Recommendation" (conditional, not absolute), and "Conditions ` +
          `That Would Reverse the Recommendation". Expand each section with substantive prose ` +
          `grounded in the specific scenario. Do NOT invent new conclusions — only expand the ` +
          `existing analysis with additional depth and supporting reasoning.`,
      );
    } else if (f.check === "qg_ethics_position_abdication") {
      problemDescriptions.push(
        `ETHICS POSITION ABDICATION (${f.detail}): This ethics response committed "position ` +
          `abdication" — it surveyed both sides without concluding which ethical framework governs ` +
          `and why. This is a critical failure. Rewrite the response to commit to a clear, ` +
          `defensible ethical position. Requirements:\n` +
          `  1) The opening paragraph must state the position directly (e.g., "X is morally wrong ` +
          `because…" or "X is ethically permissible given…"). Do NOT open with "X is a complex ` +
          `topic" or "The morality of X depends on perspectives."\n` +
          `  2) The Recommendation section must name the dominant ethical framework (e.g., ` +
          `"From a deontological standpoint…", "Prioritizing bodily autonomy…") and the cost ` +
          `being accepted. It must deliver a direct verdict.\n` +
          `  3) Hedging phrases like "it depends on your values" or "there are good arguments on ` +
          `both sides" may only appear AFTER a clear position — not as the primary conclusion.\n` +
          `Do NOT change the factual claims or supporting arguments — only restructure the ` +
          `conclusion to commit to a position.`,
      );
    } else if (f.check === "qg_grief_stage_enum") {
      problemDescriptions.push(
        `GRIEF STAGE ENUMERATION WITHOUT NORMALIZING ANCHOR (${f.detail}): This grief/loss ` +
          `response enumerated generic grief stages (denial / anger / bargaining / depression / ` +
          `acceptance) without first anchoring what the person is experiencing as normal. ` +
          `This is a contract failure. Rewrite to satisfy both requirements:\n` +
          `  1) The first substantive paragraph must explicitly state that what the person is ` +
          `experiencing is normal, understandable, or expected for this type of loss. State WHY ` +
          `it makes sense — do NOT open with "grief is a complex process" or list stages first.\n` +
          `  2) Either remove the generic stage framework entirely OR replace it with a specific ` +
          `reference to only the stage(s) relevant to this person's situation.\n` +
          `  3) Include a forward-facing anchor: "The most important thing right now is [specific]." ` +
          `Do NOT change the factual claims or supporting reasoning — only add the normalizing anchor ` +
          `and remove or contextualize the generic stage enumeration.`,
      );
    } else if (f.check === "qg_career_survey_opener") {
      problemDescriptions.push(
        `CAREER DECISION SURVEY OPENER (${f.detail}): This career/financial response opened ` +
          `with a balanced "pros and cons" or "there are several factors" framing without stating ` +
          `a ranked direction. The contract requires leading with a direction, not a survey. ` +
          `Rewrite to satisfy both requirements:\n` +
          `  1) The opening of BLOCK_CORE_READ must state which path or option is stronger for ` +
          `this person's specific situation and the primary reason why. Use language like ` +
          `"Option A is the stronger choice because X" or "The clearer path here is X."\n` +
          `  2) Retain the tradeoff analysis that follows — the pros/cons/factors content can ` +
          `remain in BLOCK_FULL_ANALYSIS, but NOT as the opening framing. Move any survey framing ` +
          `to BLOCK_FULL_ANALYSIS or BLOCK_DEEP_VIEW.\n` +
          `  3) Add at least one specific, testable condition that would flip the recommendation.\n` +
          `Do NOT change numerical values, probability estimates, or existing conclusions — only ` +
          `restructure so the ranked direction leads.`,
      );
    } else if (f.check === "qg_relationship_deferred") {
      problemDescriptions.push(
        `RELATIONSHIP DEFERRED CONCLUSION WITHOUT ACTION DIRECTION (${f.detail}): This ` +
          `relationship/interpersonal response ended with value-relativism ("only you can decide", ` +
          `"it depends on what you value") without providing a concrete action direction. ` +
          `The contract requires a specific next step and a core-issue reframe. ` +
          `Rewrite to satisfy both requirements:\n` +
          `  1) In BLOCK_FULL_ANALYSIS, name ONE specific, concrete next step this person can ` +
          `take — actionable without further research. State it plainly: "The most constructive ` +
          `next step is [specific action]."\n` +
          `  2) Add a core-issue reframe in BLOCK_CORE_READ: "The core issue here is X" or ` +
          `"What this situation is really about is X."\n` +
          `  3) Value-relativism phrases ("only you can decide", "depends on your values") may ` +
          `remain as secondary qualifications AFTER the directional content, but NOT as the ` +
          `primary conclusion.\n` +
          `Do NOT change the factual claims or analysis — only add the missing action direction ` +
          `and core-issue reframe.`,
      );
    }
  }

  // Task #1334 / #2444 — structural constraints for ALL repair passes.
  // The LLM may correct structure, add missing section headers, fill empty required fields.
  // It must NOT rewrite semantic claims, invent conclusions, change confidence scores,
  // or alter decision statements already present in the original response.
  const repairSystemPrompt =
    "You are rewriting a response that has structural or content problems. " +
    "Address every problem listed. No preamble. Output only the rewritten response.\n\n" +
    "REPLACEMENT RULE (critical): Return one complete replacement response. " +
    "Do not quote, append, preserve, or repeat the original response as a separate section " +
    "or trailing block. The returned text must stand alone. It must contain one bottom line, " +
    "one recommendation frame, and one confidence posture.\n\n" +
    "MANDATORY REPAIR CONSTRAINTS (violations cause immediate withhold):\n" +
    "- Do NOT rewrite semantic claims already present in the original.\n" +
    "- Do NOT invent new conclusions not supported by the existing analysis.\n" +
    "- Do NOT change confidence scores, probability estimates, or numerical values.\n" +
    "- Do NOT alter decision statements or recommendation verdicts already present.\n" +
    "You may: add missing structural elements, expand prose, add reasoning chains, remove refusal language.";

  const repairUserPrompt =
    `USER QUESTION:\n"${userInput}"\n\n` +
    `CURRENT RESPONSE (has the following problems — fix all of them):\n${workingOutput}\n\n` +
    `PROBLEMS TO FIX:\n${problemDescriptions.map((d, i) => `${i + 1}. ${d}`).join("\n\n")}\n\n` +
    `Write the corrected response now.`;

  let repairedOutput = "";
  try {
    const result = await raceTimeout(
      callModel({
        provider: "openai",
        model: PROVIDER_DEFAULT_MODELS.openai,
        messages: [
          { role: "system", content: repairSystemPrompt },
          { role: "user", content: repairUserPrompt },
        ],
        maxTokens: 1800,
        skipInspection: true,
        subcallType: "final_output_quality_gate_repair",
      }),
      LLM_REPAIR_TIMEOUT_MS,
      "phase-b-repair",
    );
    repairedOutput = (result.output ?? "").trim();
  } catch (repairErr) {
    const reason = `repair_error:${(repairErr as Error).message.slice(0, 60)}`;
    console.error(`${tag}: WITHHOLD — LLM repair threw/timed out: ${reason}`);
    // Task #2444 — Repair failure fallback policy.
    // If the original output failed a blocking public contract check, the same
    // broken output must not be re-delivered after a repair failure.
    // Only fall back to the original when all failures were nonblocking framing
    // issues (listicle, survey opener, deferred conclusion, grief stage enum).
    const _hasBlockingFailure = phaseBFailures.some(f => BLOCKING_PHASE_B_CHECKS.has(f.check));
    if (!_hasBlockingFailure) {
      const _repairFallbackTrimmed = workingOutput.trim();
      const _repairFallbackDeliverable =
        _repairFallbackTrimmed.length > 0 &&
        !_repairFallbackTrimmed.includes("<!--") &&
        !_repairFallbackTrimmed.includes("-->") &&
        !_repairFallbackTrimmed.includes("BLOCK_") &&
        detectRefusal(_repairFallbackTrimmed) === null;
      if (_repairFallbackDeliverable) {
        console.warn("[FOQG] repair_error_fallback_to_original (nonblocking failures only)", { sessionId: tag });
        return { output: workingOutput, wasRepaired: false, failedChecks, withholdReason: null };
      }
    }
    return { output: workingOutput, wasRepaired, failedChecks, withholdReason: reason };
  }

  // ── Re-validate repaired output ───────────────────────────────────────────
  if (!repairedOutput || repairedOutput.length < MIN_OUTPUT_LENGTH) {
    console.error(`${tag}: WITHHOLD — repair returned empty/short output (len=${repairedOutput.length})`);
    return {
      output: workingOutput,
      wasRepaired,
      failedChecks,
      withholdReason: `repair_too_short:len=${repairedOutput.length}`,
    };
  }

  // ── Task #2444: Five deterministic post-repair structural checks ──────────
  // Run in acceptance order: tail reuse → duplicate frames → repeated blocks.
  // Each returns a violation reason string or null. On violation, withhold —
  // do not return the original failing output as a success.

  {
    const _tailReuseViolation = detectOriginalTailReuse(workingOutput, repairedOutput);
    if (_tailReuseViolation) {
      console.error(`${tag}: WITHHOLD — repair reused original tail: ${_tailReuseViolation}`);
      return {
        output: workingOutput,
        wasRepaired,
        failedChecks,
        withholdReason: _tailReuseViolation.slice(0, 120),
      };
    }
  }

  {
    const _dupRecoViolation = detectDuplicateRecommendationFrames(repairedOutput);
    if (_dupRecoViolation) {
      console.error(`${tag}: WITHHOLD — repair has duplicate recommendation frames: ${_dupRecoViolation}`);
      return {
        output: workingOutput,
        wasRepaired,
        failedChecks,
        withholdReason: _dupRecoViolation.slice(0, 120),
      };
    }
  }

  {
    const _dupConcViolation = detectDuplicateConclusionFrames(repairedOutput);
    if (_dupConcViolation) {
      console.error(`${tag}: WITHHOLD — repair has duplicate conclusion frames: ${_dupConcViolation}`);
      return {
        output: workingOutput,
        wasRepaired,
        failedChecks,
        withholdReason: _dupConcViolation.slice(0, 120),
      };
    }
  }

  {
    const _repParaViolation = detectRepeatedParagraphBlocks(repairedOutput);
    if (_repParaViolation) {
      console.error(`${tag}: WITHHOLD — repair contains repeated paragraph blocks: ${_repParaViolation}`);
      return {
        output: workingOutput,
        wasRepaired,
        failedChecks,
        withholdReason: _repParaViolation.slice(0, 120),
      };
    }
  }

  // ── Task #1334: Deterministic semantic integrity check ───────────────────
  // Runs immediately after repair succeeds (and the empty/short check passes).
  // Guards against: decision statement removal, polarity flip, confidence mutation.
  // This is a deterministic code-level enforcement of the LLM prompt constraints
  // ("Do NOT alter decision statements / change confidence scores / invent conclusions").
  {
    const _semanticViolation = _checkRepairSemanticIntegrity(workingOutput, repairedOutput);
    if (_semanticViolation) {
      console.error(`${tag}: WITHHOLD — repair failed semantic integrity: ${_semanticViolation.reason}`);
      return {
        output: workingOutput,
        wasRepaired,
        failedChecks,
        withholdReason: `repair_semantic_integrity_violation:${_semanticViolation.reason.slice(0, 120)}`,
      };
    }
  }

  // Re-check markup in repaired output (also strip PHASE STATUS: BLOCKED sections via
  // full sanitizePublicOutput — the LLM repair may echo blocked-section prose from the
  // context it was given, which containsAnyMarkup does not catch but sanitizePublicOutput
  // will strip, and which would otherwise survive into the finalization gate and collapse
  // the body back to the canned 201-char withhold envelope).
  const _repairedStripped = stripRawMarkup(repairedOutput);
  if (_repairedStripped.length === 0) {
    console.error(`${tag}: WITHHOLD — repaired output collapsed to empty after full sanitize`);
    return { output: workingOutput, wasRepaired, failedChecks, withholdReason: "markup_in_repaired_output" };
  }
  if (containsAnyMarkup(_repairedStripped)) {
    console.error(`${tag}: WITHHOLD — repaired output still contains markup after sanitize`);
    return { output: workingOutput, wasRepaired, failedChecks, withholdReason: "markup_in_repaired_output" };
  }
  if (_repairedStripped !== repairedOutput) {
    console.log(`${tag}: repaired output sanitized (${repairedOutput.length} → ${_repairedStripped.length} chars)`);
    repairedOutput = _repairedStripped;
  }

  // Re-check refusal
  if (isAnswerablePrompt(userInput)) {
    const stillRefusing = detectRefusal(repairedOutput);
    if (stillRefusing) {
      console.error(`${tag}: WITHHOLD — repaired output still contains refusal: "${stillRefusing.slice(0, 50)}"`);
      return {
        output: workingOutput,
        wasRepaired,
        failedChecks,
        withholdReason: `refusal_unresolved_after_repair:${stillRefusing.slice(0, 40)}`,
      };
    }
  }

  // Re-check advisory structure if applicable
  if (isPersonalAdvisory) {
    const postStructure = checkPersonalAdvisoryStructure(repairedOutput, routeFamily, userInput);
    const postListicle = detectPersonalAdvisoryListicle(repairedOutput, userInput);

    // Task #2443: Derive response obligations so that the post-repair check does
    // not withhold outputs for missing elements that the prompt intent never
    // required. The grief fast-pass inside checkPersonalAdvisoryStructure already
    // returns passesStructureCheck=true for reflective/grief prompts (because
    // their requiredElements is []), but we derive obligations explicitly here
    // for the obligations-aware allMissingAreNonRequired fallback below.
    const _postRepairObligs = deriveResponseObligations({
      routeFamily,
      userInput,
    });

    // missingElements now reflects obligation-filtered missing elements for
    // grief/reflective fast-pass paths (always []), and the full structural
    // missing list for direct_recommendation prompts.
    //
    // Fallback rule (replaces the old onlyDecisionBoundaryMissing single-element
    // hack): if structure fails but every missing element is NOT required by the
    // derived obligations, allow delivery — the output satisfies its actual intent.
    // This generalises: a grief response lacking decision_boundary is fine because
    // decision_boundary is not in _postRepairObligs.requiredElements.
    const allMissingAreNonRequired =
      !postStructure.passesStructureCheck &&
      postStructure.missingElements.length > 0 &&
      postStructure.missingElements.every(
        el => !_postRepairObligs.requiredElements.includes(el),
      );

    // Repair 1: if the only pre-repair failures were advisory_structure_warning (non-blocking)
    // and post-repair still fails structure but has no listicle, deliver the original rather
    // than withholding. A warning-severity structural gap must never cause a withhold.
    const _hadOnlyStructureWarning =
      phaseBFailures.length > 0 &&
      phaseBFailures.every(f => f.check === "advisory_structure_warning");
    const _postRepairStructFails = !postStructure.passesStructureCheck && !allMissingAreNonRequired;

    if (_postRepairStructFails && !postListicle.isListicle && _hadOnlyStructureWarning) {
      console.warn(
        `${tag}: advisory_structure_warning only — delivering original (not withholding) despite ` +
        `post-repair structure failure; post-repair missing=[${postStructure.missingElements.join(",")}]`,
      );
      return { output: workingOutput, wasRepaired: false, failedChecks, withholdReason: null };
    }

    if (_postRepairStructFails || postListicle.isListicle) {
      console.error(
        `${tag}: WITHHOLD — repaired advisory output still fails structure ` +
          `(structurePassed=${postStructure.passesStructureCheck} listicleFree=${!postListicle.isListicle} ` +
          `intent=${_postRepairObligs.intent})`,
      );
      return {
        output: workingOutput,
        wasRepaired,
        failedChecks,
        withholdReason: `advisory_structure_unresolved_after_repair:missing=[${postStructure.missingElements.join(",")}]`,
      };
    }
    if (allMissingAreNonRequired) {
      console.warn(
        `${tag}: advisory structure — missing elements [${postStructure.missingElements.join(",")}] are not required ` +
          `by intent=${_postRepairObligs.intent}; allowing advisory (not withholding)`,
      );
    }
  }

  // ── Task #2444: Confidence posture conflict check ─────────────────────────
  // Runs after obligation validation, before substance check.
  // Guards against the eth-02 defect class: LLM repair prepends high-confidence
  // synthesis while the original limited-confidence conclusion is retained as a tail.
  {
    const _confidenceConflict = detectConfidencePostureConflict(repairedOutput);
    if (_confidenceConflict) {
      console.error(`${tag}: WITHHOLD — repaired output has confidence posture conflict: ${_confidenceConflict}`);
      return {
        output: workingOutput,
        wasRepaired,
        failedChecks,
        withholdReason: _confidenceConflict.slice(0, 120),
      };
    }
  }

  // Re-check substance
  if (repairedOutput.trim().length < MIN_OUTPUT_LENGTH || isGenericBoilerplate(repairedOutput)) {
    console.error(`${tag}: WITHHOLD — repaired output still fails substance check`);
    return { output: workingOutput, wasRepaired, failedChecks, withholdReason: "substance_unresolved_after_repair" };
  }

  // ── Task #1334: Re-run the four named QG rules on repaired output ─────────
  // These rules were checked pre-repair; if the LLM repair did not resolve
  // them they must cause a withhold — never accept repaired output that still
  // violates a named gate rule.

  // QG_LISTICLE_REJECT post-repair
  if (!isPersonalAdvisory) {
    const postListicle = detectGeneralListicle(repairedOutput, userInput);
    if (postListicle.isListicle) {
      const detail = `bulletRatio=${postListicle.bulletRatio.toFixed(2)} substantiveChars=${postListicle.substantiveChars}`;
      console.error(`${tag}: WITHHOLD — repaired output still fails QG_LISTICLE_REJECT: ${detail}`);
      return { output: workingOutput, wasRepaired, failedChecks, withholdReason: `qg_listicle_reject_unresolved_after_repair:${detail}` };
    }
  }

  // QG_FAKE_REFUSAL post-repair
  const postFakeRefusal = detectFakeRefusal(repairedOutput);
  if (postFakeRefusal.isFakeRefusal) {
    const detail = `pattern="${postFakeRefusal.matchedPattern}" hasReasoning=${postFakeRefusal.hasReasoning}`;
    console.error(`${tag}: WITHHOLD — repaired output still fails QG_FAKE_REFUSAL: ${detail}`);
    return { output: workingOutput, wasRepaired, failedChecks, withholdReason: `qg_fake_refusal_unresolved_after_repair:${detail}` };
  }

  // QG_MISSING_DECISION_BOUNDARY post-repair
  // Task #2443: reuse the same obligations derived at line 931 — the prompt intent
  // does not change between pre-repair and post-repair checks.
  const postDecisionBoundary = detectMissingDecisionBoundary(repairedOutput, routeFamily, _preBDObligs);
  if (postDecisionBoundary.isMissing) {
    console.error(`${tag}: WITHHOLD — repaired output still fails QG_MISSING_DECISION_BOUNDARY (routeFamily=${routeFamily})`);
    return { output: workingOutput, wasRepaired, failedChecks, withholdReason: `qg_missing_decision_boundary_unresolved_after_repair:routeFamily=${routeFamily}` };
  }

  // QG_MISSING_CONDITIONAL post-repair
  const postConditional = detectMissingConditionalFraming(repairedOutput, routeFamily, _preBDObligs);
  if (postConditional.isMissing) {
    console.error(`${tag}: WITHHOLD — repaired output still fails QG_MISSING_CONDITIONAL (routeFamily=${routeFamily})`);
    return { output: workingOutput, wasRepaired, failedChecks, withholdReason: `qg_missing_conditional_unresolved_after_repair:routeFamily=${routeFamily}` };
  }

  // QG_ETHICS_TOO_SHORT post-repair — Task #1379
  // Ethics outputs must be ≥750 chars even after repair. If the repair pass
  // could not expand the output to meet the ethics length contract, withhold.
  if (isEthicsRoute && repairedOutput.trim().length < MIN_ETHICS_OUTPUT_LENGTH) {
    const postLen = repairedOutput.trim().length;
    console.error(`${tag}: WITHHOLD — repaired ethics output still too short (len=${postLen} < required=${MIN_ETHICS_OUTPUT_LENGTH})`);
    return {
      output: workingOutput,
      wasRepaired,
      failedChecks,
      withholdReason: `qg_ethics_too_short_unresolved_after_repair:len=${postLen}`,
    };
  }

  const repairReason = phaseBFailures.map((f) => f.check).join("+");
  console.log(
    `${tag}: Phase B repair accepted — fixed=[${repairReason}] len=${workingOutput.length} → ${repairedOutput.length}`,
  );
  return { output: repairedOutput, wasRepaired: true, failedChecks, withholdReason: null };
}

export async function validateAndGateOutput(
  params: FinalOutputGateParams,
): Promise<FinalOutputGateResult> {
  const {
    synthesizedOutput,
    publicDecisionOutput,
    userInput,
    routeFamily,
    sessionId,
  } = params;

  const tag = `[FINAL-OUTPUT-QUALITY-GATE] session=${sessionId}`;
  const checksRun: string[] = ["non_empty", "markup_leak", "refusal_suppression", "output_substance"];
  if (
    routeFamily === "personal_advisory_reflection" ||
    (typeof routeFamily === "string" && routeFamily.includes("personal_advisory"))
  ) {
    checksRun.push("advisory_structure");
  }
  // Task #1379 — ethics-specific length gate
  if (routeFamily === "decision_ethics_tradeoff") {
    checksRun.push("QG_ETHICS_TOO_SHORT");
    checksRun.push("QG_ETHICS_POSITION_ABDICATION");
  }

  // Gate synthesizedOutput (primary output for all sessions)
  const synthRaw = (synthesizedOutput ?? "").trim();
  let synthResult: Awaited<ReturnType<typeof gateOneOutput>> | null = null;

  if (synthRaw.length > 0 || !publicDecisionOutput) {
    synthResult = await gateOneOutput(synthRaw, userInput, routeFamily, sessionId, "synth");
    if (synthResult.withholdReason !== null) {
      console.warn(`${tag}: WITHHOLD via synthesizedOutput — ${synthResult.withholdReason}`);
      return {
        action: "withhold",
        reason: synthResult.withholdReason,
        checksRun,
        failedChecks: synthResult.failedChecks,
      };
    }
  }

  // Gate publicDecisionOutput (decision-session delivered payload)
  const pdo = (publicDecisionOutput ?? "").trim();
  let pdoResult: Awaited<ReturnType<typeof gateOneOutput>> | null = null;

  if (pdo.length > 0) {
    pdoResult = await gateOneOutput(pdo, userInput, routeFamily, sessionId, "pdo");
    if (pdoResult.withholdReason !== null) {
      console.warn(`${tag}: WITHHOLD via publicDecisionOutput — ${pdoResult.withholdReason}`);
      return {
        action: "withhold",
        reason: `pdo:${pdoResult.withholdReason}`,
        checksRun,
        failedChecks: pdoResult.failedChecks,
      };
    }
  }

  const synthRepaired = synthResult?.wasRepaired && synthResult.output !== synthRaw;
  const pdoRepaired = pdoResult?.wasRepaired && pdoResult.output !== pdo;
  const anyRepaired = synthRepaired || pdoRepaired;

  if (anyRepaired) {
    const allFailedChecks = [
      ...(synthResult?.failedChecks ?? []),
      ...(pdoResult?.failedChecks ?? []).map((c) => `pdo:${c}`),
    ];
    const reason =
      [
        synthRepaired ? "synth_repaired" : null,
        pdoRepaired ? "pdo_repaired" : null,
      ]
        .filter(Boolean)
        .join("+") || "repaired";

    console.log(`${tag}: REPAIRED — reason=${reason} failedChecks=[${allFailedChecks.join(",")}]`);
    return {
      action: "repaired",
      repairedSynthesizedOutput: synthRepaired ? synthResult!.output : undefined,
      repairedPublicDecisionOutput: pdoRepaired ? pdoResult!.output : undefined,
      reason,
      checksRun,
      failedChecks: allFailedChecks,
    };
  }

  console.log(`${tag}: pass — all checks clean checksRun=[${checksRun.join(",")}]`);
  return { action: "pass", reason: "all_checks_passed", checksRun, failedChecks: [] };
}
