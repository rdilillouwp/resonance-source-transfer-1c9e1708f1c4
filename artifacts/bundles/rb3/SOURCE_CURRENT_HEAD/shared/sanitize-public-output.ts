// ═══════════════════════════════════════════════════════════════════════════
// SANITIZE PUBLIC OUTPUT — Task #1048 (master spec Part 10, §11)
//
// One sanitizer. Strip all internal `<!-- BLOCK_* -->` markers (open and
// close, with or without whitespace, named or future). Applied at every
// public boundary as defense-in-depth:
//
//   1. Inside persistTerminalOutcome before the DB write.
//   2. Inside the /view projector before the response is shipped.
//   3. At every downloadable artifact / copied text / rendered markdown.
//
// Pure module. No I/O. Safe on the client. Idempotent — running twice
// produces the same output.
//
// ZERO TOLERANCE: master spec Part 10 says "no BLOCK_* markers visible
// anywhere." This module is the sole enforcement point.
// ═══════════════════════════════════════════════════════════════════════════

/** Matches every complete internal HTML-comment marker we emit anywhere in
 *  the pipeline. Historically this was scoped to `<!-- BLOCK_* -->` only,
 *  but Task #1140 widened it to every SCREAMING_SNAKE marker so that
 *  `<!-- DEPTH_PREVIEW -->` (and any future internal token of the same
 *  shape — `<!-- FOO_BAR -->`, `<!-- /FOO_BAR -->`) is stripped before
 *  it can reach the public surface or trip the banned-internal-token
 *  filter. The pattern requires the name to start with an uppercase
 *  letter and contain only `A-Z0-9_` so it never matches user-written
 *  HTML comments (which are typically lowercase prose). Tolerates
 *  arbitrary internal whitespace. Global flag so a single string with
 *  multiple markers is fully stripped in one pass. The body text BETWEEN
 *  paired markers is intentionally preserved — only the comment markers
 *  themselves are removed. */
const BLOCK_MARKER_RE = /<!--\s*\/?[A-Z][A-Z0-9_]*\s*-->/g;

/** Task #1478 — Strip `PHASE STATUS: BLOCKED` diagnostic sections emitted
 *  by the synthesis engine when a provider error (e.g. Anthropic credit
 *  exhaustion) causes synthesis steps to fail mid-run. These sections are
 *  internal diagnostics that must never reach public-facing output.
 *
 *  Format produced by final-answer-synthesizer.ts:
 *    \n\n═{40}\n{STEP NAME}\n═{40}\n\nPHASE STATUS: BLOCKED\nREASON: {msg}\n
 *
 *  The regex matches:
 *    • Optional leading newlines (the "\n\n" preceding the first separator)
 *    • A line of ═ box-drawing characters (U+2550), 20 or more
 *    • A non-empty step-name line
 *    • A second ═ separator line
 *    • A blank line
 *    • The literal "PHASE STATUS: BLOCKED" marker
 *    • The "REASON:" line (full line content)
 *    • Any continuation lines that start with whitespace (indented wrap)
 *
 *  Global flag — a single pass strips all blocked sections at once.
 *  Idempotent — running twice produces the same result. */
const BLOCKED_PHASE_SECTION_RE =
  /\n*\u2550{20,}\n[^\n]+\n\u2550{20,}\n\nPHASE STATUS: BLOCKED\nREASON:[^\n]*(?:\n[ \t]+[^\n]*)*/g;

/** Task #1693 — Defense-in-depth strip of decision-route diagnostic scaffold
 *  blocks. Root cause: P2/SID=2526 leaked `DIAGNOSTIC REPORT / SECTION 0 —
 *  CONSTRAINT CONTEXT CHECK` scaffold into public advisory output because
 *  `sanitizeProtocolOutput` lacked the two-signal (════ + DIAGNOSTIC REPORT)
 *  truncation anchor. This regex is the shared-sanitizer safety net that
 *  catches any scaffold fragments that survive the output-sanitizer layer.
 *
 *  Pattern matches (from the first ═-divider line that is immediately followed
 *  within ≤2 blank/divider lines by a DIAGNOSTIC REPORT header) through the
 *  end of the string. The leading `\n*` absorbs the blank lines before the
 *  divider. The `[\s\S]*` tail grabs all remaining content (scaffold body).
 *
 *  Uses the two-signal idiom: a ═{6,}-only line AND a DIAGNOSTIC REPORT
 *  header within 4 lines. The regex is anchored to eat everything from the
 *  first divider to end-of-string so any trailing scaffold is fully excised.
 *
 *  Global flag ensures multiple occurrences are stripped in one pass.
 *  lastIndex is reset before each use (defensive practice for /g regexes). */
const DIAGNOSTIC_SCAFFOLD_RE =
  /\n*\u2550{6,}(?:\n\u2550{6,}|\n)*\n#{0,6}\s*DIAGNOSTIC\s+REPORT\b[\s\S]*/gi;

/** Matches malformed / partial SCREAMING_SNAKE comment openers that are
 *  missing their closing `-->`. These are left behind when the synthesis
 *  pipeline emits an unclosed opener such as `<!-- BLOCK_` without a
 *  terminating `-->`. The pattern is intentionally narrower than
 *  BLOCK_MARKER_RE — it only activates on the `<!--` prefix followed by
 *  optional whitespace, optional `/`, and a SCREAMING_SNAKE token (at
 *  least one uppercase letter). It does NOT match ordinary lowercase HTML
 *  comments (e.g. `<!-- a user note`). Run as a second pass after
 *  BLOCK_MARKER_RE so that complete markers are already gone and only
 *  orphaned openers remain. Task #1281. */
const PARTIAL_BLOCK_MARKER_RE = /<!--\s*\/?[A-Z][A-Z0-9_]*/g;

/** Strip every BLOCK_* marker from a public-output string and tidy the
 *  whitespace it leaves behind. Returns "" for null/undefined/empty input
 *  (callers always get a string, never undefined).
 *
 *  Task #1281 — two-pass strategy:
 *    Pass 1: remove all well-formed complete markers (`<!-- FOO_BAR -->`).
 *    Pass 1b: remove any malformed/partial openers left over (e.g.
 *             `<!-- BLOCK_` with no closing `-->`). Running this as a
 *             second regex after the first guarantees that complete markers
 *             are gone first, so the partial-match regex cannot
 *             accidentally clip the interior of a complete marker. */
export function sanitizePublicOutput(input: string | null | undefined): string {
  if (input === null || input === undefined) return "";
  if (typeof input !== "string") return "";
  if (input.length === 0) return "";

  let out = input;
  // Pass 1 — strip every complete BLOCK_* marker (open and close).
  out = out.replace(BLOCK_MARKER_RE, "");
  // Pass 1b — strip any malformed/partial openers that have no closing `-->`.
  out = out.replace(PARTIAL_BLOCK_MARKER_RE, "");
  // Pass 1c — Task #1478: strip PHASE STATUS: BLOCKED diagnostic sections
  // emitted by the synthesis engine when provider errors cascade to blocked
  // synthesis steps. These are internal pipeline diagnostics and must never
  // appear in public-facing output.
  BLOCKED_PHASE_SECTION_RE.lastIndex = 0;
  out = out.replace(BLOCKED_PHASE_SECTION_RE, "");
  // Pass 1d — Task #1693: strip decision-route DIAGNOSTIC REPORT scaffold
  // blocks. Defense-in-depth layer — primary enforcement is in output-sanitizer
  // (two-signal truncation anchor), this catches any fragments that survive.
  DIAGNOSTIC_SCAFFOLD_RE.lastIndex = 0;
  out = out.replace(DIAGNOSTIC_SCAFFOLD_RE, "");
  // Pass 2 — collapse the runs of blank lines that the strip leaves behind.
  out = out.replace(/[\t ]+\n/g, "\n");
  out = out.replace(/\n{3,}/g, "\n\n");
  // Pass 3 — trim leading/trailing whitespace introduced by stripped markers
  // at the boundaries of the original string.
  return out.trim();
}

/** Task #1694 — Detects Decision Stability diagnostic scaffold content in a
 *  string. Used by the admin content endpoint and the status-poll fallback to
 *  reject phase_passed audit log candidates that still contain scaffold after
 *  sanitization (defense-in-depth against future sanitizer regressions).
 *
 *  Three signals are checked independently:
 *  1. Two-signal anchor: ═{6,} divider followed within ≤4 lines by a
 *     DIAGNOSTIC REPORT header — the canonical P2/SID=2526 pattern.
 *  2. Explicit "DECISION STABILITY DIAGNOSTIC REPORT" title (no divider needed).
 *  3. Specific scaffold section headers emitted by DECISION_STABILITY_LAYER
 *     (SECTION N — CONSTRAINT CONTEXT CHECK, ASSUMPTION MAPPING, etc.).
 */
export function containsDecisionScaffold(text: string | null | undefined): boolean {
  if (typeof text !== "string" || text.length === 0) return false;
  if (/\u2550{6,}(?:\n[^\n]*){0,4}\n#{0,6}\s*DIAGNOSTIC\s+REPORT\b/i.test(text)) return true;
  if (/DECISION\s+STABILITY\s+DIAGNOSTIC\s+REPORT\b/i.test(text)) return true;
  if (/SECTION\s+\d+[AB]*\s*[—–\-]\s*(CONSTRAINT\s+CONTEXT\s+CHECK|ASSUMPTION\s+MAPPING|FAILURE\s+PROPAGATION|DECISION\s+VOLATILITY|DECISION\s+REVERSAL\s+THRESHOLD|TIME\s+DECAY\s+TEST|DECISION\s+STABILITY\s+VERDICT|OPERATOR\s+SIGNAL|SYSTEM\s+STATE\s+VERDICT|DECISION\s+STATE\s+LOCK)\b/i.test(text)) return true;
  return false;
}

/** True ⇔ the input contains at least one BLOCK_* marker. Used by the
 *  hard-stop verifier and by the build-time uniqueness check to assert
 *  zero leakage on any sampled output. */
export function containsBlockMarkers(input: string | null | undefined): boolean {
  if (typeof input !== "string" || input.length === 0) return false;
  // Reset lastIndex defensively (regex is /g so it would otherwise carry
  // state across calls, even though .test on a fresh string is generally safe).
  BLOCK_MARKER_RE.lastIndex = 0;
  const result = BLOCK_MARKER_RE.test(input);
  BLOCK_MARKER_RE.lastIndex = 0;
  return result;
}

/** Apply the sanitizer to every string field of a record. Used by the
 *  /view projector to defend the entire response payload, not just the
 *  body. Non-string fields pass through untouched. */
export function sanitizeRecordStrings<T extends Record<string, unknown>>(
  record: T,
): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(record)) {
    if (typeof v === "string") {
      out[k] = sanitizePublicOutput(v);
    } else {
      out[k] = v;
    }
  }
  return out as T;
}

// ═══════════════════════════════════════════════════════════════════════════
// CORRUPTION GUARD — defense-in-depth final-answer validator
//
// Catches the specific failure mode where an otherwise-valid answer ends in
// nonsensical / broken text — typically:
//   • leftover model framing tokens (<|endoftext|>, <|im_end|>, etc.)
//   • Unicode replacement characters (\uFFFD) from a botched decode
//   • bare control characters (other than \n \t \r)
//   • long runs of the same character (e.g. "aaaaaaaaaaa" / "##############")
//   • trailing partial markup / JSON fragments after the last sentence
//
// Repair strategy is deliberately conservative:
//   1. Strip unambiguous trailing artifacts (model tokens, replacement chars,
//      stray control bytes) directly — these are never legitimate output.
//   2. If a corruption indicator still sits past the last safe sentence
//      boundary AND the surviving prefix is substantial (>= MIN_KEEP_CHARS),
//      trim the answer back to that boundary.
//   3. If no safe boundary exists OR the surviving prefix is too short to
//      stand on its own, replace the answer with a structured advisory
//      string so the caller can render an honest fallback.
//
// Pure module. No I/O. Idempotent. Never paraphrases — only trims or
// substitutes a fixed advisory string.
// ═══════════════════════════════════════════════════════════════════════════

/** Minimum surviving-prefix length (after a tail trim) required to publish a
 *  trimmed answer. Below this we substitute the advisory message. */
const MIN_KEEP_CHARS = 120;

/** Fixed advisory string substituted when corruption cannot be safely
 *  trimmed. Stable copy so the UI can pattern-match it if needed. */
export const PUBLIC_ANSWER_CORRUPTION_ADVISORY =
  "The system produced an answer but parts of the output appear to have been corrupted in transit. Please re-run this prompt or contact support if the problem persists.";

/** Known model / framing artifacts that should never appear in a published
 *  answer. Matched literally (case-sensitive) — these strings are not
 *  natural-language content. */
const MODEL_ARTIFACT_TOKENS: readonly string[] = [
  "<|endoftext|>",
  "<|eot_id|>",
  "<|im_end|>",
  "<|im_start|>",
  "<|begin_of_text|>",
  "<|end_of_text|>",
  "<|system|>",
  "<|user|>",
  "<|assistant|>",
  "[INST]",
  "[/INST]",
  "<s>",
  "</s>",
  "<unk>",
  "<pad>",
];

/** Unicode replacement character — produced by botched decode. */
const REPLACEMENT_CHAR = "\uFFFD";

/** Control chars excluding \t (0x09), \n (0x0A), \r (0x0D). */
const STRAY_CONTROL_RE = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g;

/** Trailing repeated-character run: 12+ of the same character at end of
 *  string. Excludes whitespace (handled separately). */
const TRAILING_REPEAT_RE = /([^\s])\1{11,}\s*$/;

/** Trailing partial-markup fragment: a "<" with an unmatched word-tag
 *  start at end of string (e.g. "<p", "</di"). */
const TRAILING_OPEN_TAG_RE = /<\/?[a-zA-Z][a-zA-Z0-9-]*\s*$/;

/** Outcome of a single repair pass — surfaced for telemetry + tests. */
export interface PublicAnswerRepairResult {
  text: string;
  repaired: boolean;
  reason:
    | "clean"
    | "stripped_artifacts"
    | "trimmed_tail"
    | "replaced_with_advisory";
  removedChars: number;
  signals: string[];
}

/** True ⇔ `s` ends with one of the known unsafe trailing patterns. Used
 *  both to gate the trimming branch and to populate the `signals` field
 *  on the result for telemetry. */
function detectTailCorruption(s: string): string[] {
  const signals: string[] = [];
  if (s.includes(REPLACEMENT_CHAR)) signals.push("unicode_replacement");
  if (STRAY_CONTROL_RE.test(s)) signals.push("stray_control_char");
  STRAY_CONTROL_RE.lastIndex = 0;
  if (MODEL_ARTIFACT_TOKENS.some((t) => s.includes(t))) {
    signals.push("model_artifact");
  }
  if (TRAILING_REPEAT_RE.test(s)) signals.push("trailing_repeat");
  if (TRAILING_OPEN_TAG_RE.test(s)) signals.push("trailing_open_tag");
  return signals;
}

/** Find the index of the last "safe boundary" in `s` — the position one
 *  past the final sentence-ending punctuation that is followed by
 *  whitespace, a paragraph break, or end-of-string. Returns -1 when no
 *  such boundary exists. We only consider boundaries inside the first
 *  98% of the string so a corrupted tail can actually be trimmed. */
function findLastSafeBoundary(s: string): number {
  if (s.length === 0) return -1;
  const limit = Math.max(0, Math.floor(s.length * 0.98));
  // Walk backwards looking for `. ! ?` followed by whitespace or end.
  for (let i = limit - 1; i >= 0; i--) {
    const c = s[i];
    if (c !== "." && c !== "!" && c !== "?") continue;
    const next = s[i + 1];
    if (next === undefined || /\s/.test(next)) {
      return i + 1;
    }
  }
  return -1;
}

/** Strip every leading occurrence of the unambiguous artifacts (model
 *  framing tokens, replacement chars, stray control bytes). Pure
 *  substitution — never trims natural-language content. Returns
 *  `{ text, removed }` where `removed` is the byte delta. */
function stripUnambiguousArtifacts(s: string): { text: string; removed: number } {
  const before = s.length;
  let out = s;
  for (const token of MODEL_ARTIFACT_TOKENS) {
    if (out.includes(token)) {
      out = out.split(token).join("");
    }
  }
  out = out.replace(new RegExp(REPLACEMENT_CHAR, "g"), "");
  out = out.replace(STRAY_CONTROL_RE, "");
  out = out.replace(/[\t ]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  return { text: out, removed: before - out.length };
}

/** Validate + repair a public-facing answer string. Pipeline:
 *
 *   1. Empty input → returns a clean empty result (caller decides what
 *      to render).
 *   2. Strip unambiguous artifacts (model tokens, replacement chars,
 *      stray controls). If the result is then clean, return.
 *   3. If a corruption indicator still sits in the tail, find the last
 *      safe boundary and trim. The trim is published only when the
 *      surviving prefix is at least MIN_KEEP_CHARS long.
 *   4. Otherwise replace with the fixed advisory message.
 *
 * Idempotent: running twice produces the same output (a clean second
 * pass returns `{ repaired: false, reason: "clean" }`).
 */
export function validateAndRepairPublicAnswer(
  input: string | null | undefined,
): PublicAnswerRepairResult {
  if (input === null || input === undefined || input.length === 0) {
    return { text: "", repaired: false, reason: "clean", removedChars: 0, signals: [] };
  }

  const originalLength = input.length;
  const stripped = stripUnambiguousArtifacts(input);
  const earlySignals = detectTailCorruption(stripped.text);

  if (earlySignals.length === 0 && stripped.removed === 0) {
    return {
      text: stripped.text,
      repaired: false,
      reason: "clean",
      removedChars: 0,
      signals: [],
    };
  }

  if (earlySignals.length === 0 && stripped.removed > 0) {
    return {
      text: stripped.text,
      repaired: true,
      reason: "stripped_artifacts",
      removedChars: stripped.removed,
      signals: [],
    };
  }

  // Tail corruption survived the artifact strip. Try to trim back to the
  // last safe sentence boundary.
  const boundary = findLastSafeBoundary(stripped.text);
  if (boundary >= MIN_KEEP_CHARS) {
    const trimmed = stripped.text.slice(0, boundary).trimEnd();
    const residual = detectTailCorruption(trimmed);
    if (residual.length === 0 && trimmed.length >= MIN_KEEP_CHARS) {
      return {
        text: trimmed,
        repaired: true,
        reason: "trimmed_tail",
        removedChars: originalLength - trimmed.length,
        signals: earlySignals,
      };
    }
  }

  return {
    text: PUBLIC_ANSWER_CORRUPTION_ADVISORY,
    repaired: true,
    reason: "replaced_with_advisory",
    removedChars: originalLength - PUBLIC_ANSWER_CORRUPTION_ADVISORY.length,
    signals: earlySignals,
  };
}
