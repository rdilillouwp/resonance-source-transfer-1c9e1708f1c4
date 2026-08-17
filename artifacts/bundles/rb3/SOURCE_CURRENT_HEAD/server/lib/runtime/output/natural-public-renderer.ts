// ═══════════════════════════════════════════════════════════════════════════
// NATURAL PUBLIC RENDERER — Task #2390
//
// Converts the internal BLOCK-marked structured synthesis output into natural
// flowing prose for the public-facing answer. Deterministic. No LLM calls.
// Pure function. Safe to call on any string; falls back to the original body
// on any parse failure or if extraction produces insufficient content.
//
// Architecture contract:
//   structured body → extractBlock() → stripSectionHeaders() → compose → prose
//   prose + structured → validatePublicRenderPreservation() → pass/fail
//
// Caller contract (phase-controller.ts):
//   1. Call renderNaturalPublicAnswer(synthesizedOutput) → rendered
//   2. Call validatePublicRenderPreservation(synthesizedOutput, rendered) → result
//   3. If result.pass: use rendered as the public body (replaces synthesizedOutput)
//   4. If !result.pass OR any exception: keep original synthesizedOutput (fail-open)
// ═══════════════════════════════════════════════════════════════════════════

// ─── Section header labels ────────────────────────────────────────────────────
// These labels appear as visible text inside BLOCK_CORE_READ and sibling blocks.
// Any line that starts with one of these labels (with optional markdown decoration)
// is stripped from the prose output.
const SECTION_HEADER_LABELS: ReadonlyArray<string> = [
  "BOTTOM LINE",
  "WHAT THIS IS REALLY ABOUT",
  "WHAT DESERVES YOUR ATTENTION",
  "WHERE THIS GETS COMPLICATED",
  "WHERE THIS GETS UNSTABLE",
  "WHAT WOULD SHIFT THIS",
  "WHEN THE ANSWER CHANGES",
  "DECISION",
  "PRIMARY RISK",
  "WHY",
  "NEXT MOVE",
  "WHAT MOST PEOPLE MISS",
];

// Pattern matching:
//   - optional markdown heading markers (##, ###, etc.)
//   - optional bold markers (**) before and after the label
//   - the label text (case-insensitive, spaces flexible)
//   - optional trailing punctuation (:, —, -)
//   - optional trailing content (captured as group 1)
const SECTION_HEADER_RE = new RegExp(
  `^(?:#{1,6}\\s+)?(?:\\*{1,2})?` +
  `(${SECTION_HEADER_LABELS.map(h => h.replace(/\s+/g, "\\s+")).join("|")})` +
  `(?:\\*{1,2})?(?:\\s*(?::|—|-{1,3}|\\u2014))?\\s*(.*)$`,
  "i",
);

// ─── Block extraction ─────────────────────────────────────────────────────────

/** Extract the raw text content between <!-- BLOCK_NAME --> and <!-- /BLOCK_NAME --> markers. */
function extractBlock(body: string, blockName: string): string {
  const openTag = `<!-- ${blockName} -->`;
  const closeTag = `<!-- /${blockName} -->`;
  const start = body.indexOf(openTag);
  if (start === -1) return "";
  const contentStart = start + openTag.length;
  const end = body.indexOf(closeTag, contentStart);
  if (end === -1) return body.slice(contentStart).trim();
  return body.slice(contentStart, end).trim();
}

// ─── Section header stripping ─────────────────────────────────────────────────

/**
 * Process a single line from a block's content:
 *   - Returns null   → the line is a pure section header and should be dropped.
 *   - Returns string → either the inline content after a header prefix, or the
 *                      original line when no header was detected.
 */
function processLine(line: string): string | null {
  if (line.trim() === "") return line; // Preserve blank lines for paragraph breaks.
  const m = line.trim().match(SECTION_HEADER_RE);
  if (!m) return line;
  const afterHeader = (m[2] || "").trim();
  if (!afterHeader) return null; // Pure header line — drop it.
  return afterHeader; // Inline content after the header prefix — keep content only.
}

/** Strip section header lines from block content while preserving paragraph breaks. */
function stripSectionHeaders(content: string): string {
  return content
    .split("\n")
    .map(processLine)
    .filter((l): l is string => l !== null)
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Render natural flowing prose from a structured synthesis body.
 *
 * Extracts content from BLOCK_CORE_READ, BLOCK_FULL_ANALYSIS, and optionally
 * BLOCK_CONFIDENCE. Strips all visible section header labels from each block's
 * content and composes a prose answer ordered by reading priority:
 *
 *   1. BLOCK_CORE_READ  — leads with the recommendation / bottom line
 *   2. BLOCK_FULL_ANALYSIS — detailed reasoning
 *   3. BLOCK_CONFIDENCE — risk / uncertainty framing (when substantive)
 *
 * Fall-back conditions (returns the original body unchanged):
 *   - No BLOCK_CORE_READ or BLOCK_FULL_ANALYSIS found in the body.
 *   - The composed prose is shorter than 200 chars.
 *   - The composed prose is shorter than 15% of the original (structural loss guard).
 */
export function renderNaturalPublicAnswer(structuredBody: string): string {
  if (!structuredBody || structuredBody.trim().length < 100) {
    return structuredBody;
  }

  const coreRead = extractBlock(structuredBody, "BLOCK_CORE_READ");
  const fullAnalysis = extractBlock(structuredBody, "BLOCK_FULL_ANALYSIS");
  const confidence = extractBlock(structuredBody, "BLOCK_CONFIDENCE");
  const deepView = extractBlock(structuredBody, "BLOCK_DEEP_VIEW");

  // Fall back immediately if no structured blocks were found.
  if (!coreRead && !fullAnalysis) {
    return structuredBody;
  }

  const parts: string[] = [];

  if (coreRead) {
    const prose = stripSectionHeaders(coreRead);
    if (prose.length > 50) parts.push(prose);
  }

  if (fullAnalysis) {
    const prose = stripSectionHeaders(fullAnalysis);
    if (prose.length > 50) parts.push(prose);
  }

  if (confidence) {
    const prose = stripSectionHeaders(confidence);
    if (prose.length > 50) parts.push(prose);
  } else if (deepView) {
    // Include BLOCK_DEEP_VIEW only when BLOCK_CONFIDENCE was absent or empty.
    const prose = stripSectionHeaders(deepView);
    if (prose.length > 50) parts.push(prose);
  }

  if (parts.length === 0) return structuredBody;

  const rendered = parts.join("\n\n").replace(/\n{3,}/g, "\n\n").trim();

  // Safety: fall back if the rendered body is too short or too sparse.
  if (rendered.length < 200 || rendered.length < structuredBody.length * 0.15) {
    return structuredBody;
  }

  return rendered;
}

// ─── Preservation validator ───────────────────────────────────────────────────

/** Typed result returned by the semantic preservation validator. */
export interface PublicRenderValidationResult {
  pass: boolean;
  /** List of semantic properties that failed to survive the rendering. */
  missing: string[];
}

/**
 * Validate that the rendered prose preserves the semantic content of the
 * structured body. Three checks are applied:
 *
 *   1. recommendation_direction — A key directional phrase from BLOCK_CORE_READ
 *      BOTTOM LINE (or the opening of BLOCK_CORE_READ) appears in the rendered
 *      output. Uses n-gram overlap rather than exact matching.
 *
 *   2. key_fact_phrase — At least one 4-word phrase from BLOCK_FULL_ANALYSIS
 *      appears verbatim (case-insensitive) in the rendered output.
 *
 *   3. risk_framing — If BLOCK_CONFIDENCE has ≥ 100 chars of substantive content,
 *      the rendered output contains at least one risk-framing vocabulary term.
 *
 * This validator is intentionally lenient. Its job is to flag catastrophic
 * semantic loss, not to enforce stylistic quality. A failing result instructs
 * the caller to revert to the canonical body; it must never block delivery.
 */
export function validatePublicRenderPreservation(
  structuredBody: string,
  renderedBody: string,
): PublicRenderValidationResult {
  const missing: string[] = [];
  const renderedLower = renderedBody.toLowerCase();

  // Check 1 — recommendation direction preserved from BLOCK_CORE_READ.
  const coreRead = extractBlock(structuredBody, "BLOCK_CORE_READ");
  if (coreRead) {
    if (!checkRecommendationDirection(coreRead, renderedLower)) {
      missing.push("recommendation_direction");
    }
  }

  // Check 2 — at least one key fact phrase from BLOCK_FULL_ANALYSIS.
  const fullAnalysis = extractBlock(structuredBody, "BLOCK_FULL_ANALYSIS");
  if (fullAnalysis && fullAnalysis.trim().length > 100) {
    if (!checkNGramOverlap(fullAnalysis.toLowerCase(), renderedLower, 4, 1)) {
      missing.push("key_fact_phrase");
    }
  }

  // Check 3 — risk framing when BLOCK_CONFIDENCE has substantive content.
  const confidence = extractBlock(structuredBody, "BLOCK_CONFIDENCE");
  if (confidence && confidence.trim().length >= 100) {
    if (!checkRiskFraming(renderedLower)) {
      missing.push("risk_framing");
    }
  }

  return { pass: missing.length === 0, missing };
}

// ─── Validator helpers ────────────────────────────────────────────────────────

/** Decision-direction signal words that appear near the recommendation. */
const DECISION_DIRECTION_VERBS: ReadonlyArray<string> = [
  "do not", "don't", "should not", "shouldn't",
  "should ", "must ", "need to", "go ahead",
  "recommend", "stay ", "leave ", "wait ", "proceed",
  "yes,", "no,", "the right", "the best",
  "do not", "you should", "you must",
];

function checkRecommendationDirection(
  coreRead: string,
  renderedLower: string,
): boolean {
  const coreReadLower = coreRead.toLowerCase();
  for (const verb of DECISION_DIRECTION_VERBS) {
    const idx = coreReadLower.indexOf(verb);
    if (idx === -1) continue;
    const snippet = extractWordSnippet(coreReadLower, idx, 5);
    if (snippet.length >= 10 && renderedLower.includes(snippet)) return true;
  }
  // Fallback: any 5-word phrase from the first 400 chars of coreRead in rendered.
  const coreHead = coreReadLower.slice(0, 400);
  return checkNGramOverlap(coreHead, renderedLower, 5, 1);
}

/** Risk-framing vocabulary that should appear in any substantive risk section. */
const RISK_VOCABULARY: ReadonlyArray<string> = [
  "risk", "caution", "unless", "however", "if ",
  "before ", "caveat", "concern", "warning", "important",
  "but ", "except", "limitation", "uncertainty",
  "condition", "assume", "depend", "provid",
];

function checkRiskFraming(renderedLower: string): boolean {
  return RISK_VOCABULARY.some(w => renderedLower.includes(w));
}

/** Extract up to `wordCount` space-separated words starting at `startIdx` in `text`. */
function extractWordSnippet(
  text: string,
  startIdx: number,
  wordCount: number,
): string {
  const slice = text.slice(startIdx, startIdx + 120);
  const words = slice.split(/\s+/).slice(0, wordCount);
  return words.join(" ").replace(/[.,;:!?]$/, "").trim();
}

/**
 * Check that at least `minCount` n-grams of length `n` from `source` (already
 * lowercased) appear verbatim in `target` (already lowercased).
 * N-grams shorter than 15 chars are skipped (too short to be meaningful).
 */
function checkNGramOverlap(
  source: string,
  target: string,
  n: number,
  minCount: number,
): boolean {
  const words = source.split(/\s+/).filter(w => w.length > 2);
  if (words.length < n) return true; // Not enough words — trivially pass.
  let found = 0;
  for (let i = 0; i <= words.length - n; i++) {
    const ngram = words.slice(i, i + n).join(" ");
    if (ngram.length >= 15 && target.includes(ngram)) {
      found++;
      if (found >= minCount) return true;
    }
  }
  return false;
}
