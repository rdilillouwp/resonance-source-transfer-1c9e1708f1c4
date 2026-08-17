// ═══════════════════════════════════════════════════════════════════════════
// RUNTIME OUTPUT SANITIZER — Task #2455 (Final public-answer boundary)
//
// Provides `stripPublicBodyScaffold`: applies the full public-answer boundary,
// then removes additional marker classes not handled by the base sanitizer
// (**Phase X** headings, evaluator-instruction lines, plain BLOCK_* marker
// names), then rejects the body if any residual scaffold markers remain.
//
// Two call sites:
//   1. finalization-gate.ts rescue-body assembly (minLength = 200):
//      ensures no scaffold-containing or sub-200-char body is promoted to
//      advisory publication via the failed→advisory rescue path.
//   2. decision-recovery.ts sanitize() (minLength = 0):
//      strips scaffold markers from short advisory-body fragments without
//      applying a length floor (fragments are short by design).
// ═══════════════════════════════════════════════════════════════════════════

import { finalizePublicAnswerCandidate } from "../output-sanitizer";

// ── Additional marker patterns not covered by finalizePublicAnswerCandidate ─

// Plain BLOCK_* marker name on its own line (not wrapped in HTML comments —
// those are already handled by finalizePublicAnswerCandidate Category A).
// Matches lines that ARE the marker name, possibly with whitespace.
const _PLAIN_BLOCK_MARKER_RE = /^\s*BLOCK_[A-Z0-9_]+\s*$/;

// Phase heading emitted by the synthesis shell: **Phase N** or
// **Phase N: Title text**. The bold syntax is unambiguous enough to match
// on its own line without false-positive risk in normal advisory prose.
const _PHASE_HEADING_RE = /^\s*\*\*Phase\s+\d+[^*]*\*\*\s*$/i;

// Evaluator / judge instruction lines emitted by QA / scoring scaffolds.
const _EVALUATOR_INSTRUCTION_PATTERNS: RegExp[] = [
  /^\s*Evaluator\s+instructions?:/i,
  /^\s*For\s+the\s+(?:judge|evaluator):/i,
  /^\s*Judge\s+notes?:/i,
  /^\s*Evaluation\s+criteria:/i,
  /^[-\s]*EVALUATION\s+CRITERIA\b/i,
  /^\s*Scoring\s+instructions?:/i,
  /^\s*Scoring\s+guidance:/i,
  /^\s*Annotator\s+notes?:/i,
];

// ── Residual-scaffold detector ───────────────────────────────────────────────
// After all stripping passes, if ANY of these patterns remain in the text,
// the body is scaffold-contaminated and must be rejected rather than published.
const _RESIDUAL_SCAFFOLD_PATTERNS: RegExp[] = [
  // Bare BLOCK_* identifiers (HTML-comment-wrapped ones are already gone)
  /BLOCK_[A-Z0-9_]+/,
  // Internal critique section headers
  /GPT\s+FAILURE\b/i,
  /WHAT\s+NORMAL\s+AI\s+WOULD\s+DO\b/i,
  /WHAT\s+THIS\s+SYSTEM\s+DID\s+DIFFERENTLY\b/i,
  // Terminal archive / diagnostic markers
  /SESSION\s+ARCHIVE\b/i,
  /RUNTIME\s+TERMINATION\s+LOG\b/i,
  /DIAGNOSTIC\s+REPORT\b/i,
  // Phase headings
  /\*\*Phase\s+\d+/i,
  // Evaluator instructions (high-confidence patterns only — no false positives)
  /Evaluator\s+instructions?:/i,
  /For\s+the\s+(?:judge|evaluator):/i,
];

// ── Strip pass for additional marker classes ─────────────────────────────────

function _stripAdditionalMarkers(text: string): string {
  const lines = text.split("\n");
  const result: string[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (_PLAIN_BLOCK_MARKER_RE.test(trimmed)) continue;
    if (_PHASE_HEADING_RE.test(trimmed)) continue;
    if (_EVALUATOR_INSTRUCTION_PATTERNS.some(p => p.test(trimmed))) continue;
    result.push(line);
  }
  return result.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

// ── Residual check ───────────────────────────────────────────────────────────

function _hasResidualScaffold(text: string): boolean {
  return _RESIDUAL_SCAFFOLD_PATTERNS.some(p => p.test(text));
}

/**
 * Apply the complete public-answer boundary to a candidate rescue body.
 *
 * Processing pipeline:
 *   Step 1 — Call `finalizePublicAnswerCandidate` for the three standard
 *             marker categories:
 *               A. HTML comment block wrappers (<!-- BLOCK_* -->) — stripped,
 *                  interior content preserved.
 *               B. Conservative internal scaffold section headers (WHAT NORMAL
 *                  AI WOULD DO, WHAT THIS SYSTEM DID DIFFERENTLY, GPT FAILURE,
 *                  SESSION ARCHIVE, RUNTIME TERMINATION LOG, etc.) — header +
 *                  section body removed through next public heading.
 *               C. Terminal section breaks (SESSION ARCHIVE, RUNTIME
 *                  TERMINATION LOG, ════ + DIAGNOSTIC REPORT) — everything
 *                  from the first marker onward removed.
 *   Step 2 — Strip additional marker classes not handled by step 1:
 *               • Plain BLOCK_* lines (not HTML-comment-wrapped)
 *               • **Phase X** / **Phase X: Title** headings
 *               • Evaluator / judge instruction lines
 *   Step 3 — Reject (`null`) if any residual scaffold markers remain.
 *   Step 4 — Reject (`null`) if the result is shorter than `minLength`.
 *
 * Returns null when:
 *   • the input is empty or not a string
 *   • step 1 classifies the body as "rejected" (scaffold-only or too short)
 *   • step 2 reduces content to empty string
 *   • step 3 detects residual scaffold markers after cleaning
 *   • step 4: the cleaned text length is below `minLength`
 *
 * @param text      Candidate body to sanitize.
 * @param minLength Minimum character length required for a non-null return.
 *                  Defaults to 200 (rescue-body floor for finalization-gate).
 *                  Pass 0 to disable the length check for short fragments
 *                  (decision-recovery.ts sanitize() use case).
 */
export function stripPublicBodyScaffold(text: string, minLength = 200): string | null {
  if (!text || typeof text !== "string") return null;

  // Step 1: base public-answer boundary (Categories A, B, C)
  const baseResult = finalizePublicAnswerCandidate(text);
  if (baseResult.status === "rejected") return null;

  // Step 2: strip additional marker classes not in the base boundary
  const afterAdditional = _stripAdditionalMarkers(baseResult.publicText);
  if (!afterAdditional) return null;

  // Step 3: reject on any residual scaffold markers
  if (_hasResidualScaffold(afterAdditional)) return null;

  // Step 4: minimum length floor
  if (afterAdditional.length < minLength) return null;

  return afterAdditional;
}
