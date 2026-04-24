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

/** Matches `<!-- BLOCK_NAME -->` and `<!-- /BLOCK_NAME -->` for any name
 *  composed of upper-case letters, digits, and underscores. Tolerates
 *  arbitrary internal whitespace inside the comment. Global so a single
 *  string with multiple markers is fully stripped in one pass. */
const BLOCK_MARKER_RE = /<!--\s*\/?BLOCK_[A-Z0-9_]+\s*-->/g;

/** Strip every BLOCK_* marker from a public-output string and tidy the
 *  whitespace it leaves behind. Returns "" for null/undefined/empty input
 *  (callers always get a string, never undefined). */
export function sanitizePublicOutput(input: string | null | undefined): string {
  if (input === null || input === undefined) return "";
  if (typeof input !== "string") return "";
  if (input.length === 0) return "";

  let out = input;
  // Pass 1 — strip every BLOCK_* marker.
  out = out.replace(BLOCK_MARKER_RE, "");
  // Pass 2 — collapse the runs of blank lines that the strip leaves behind.
  out = out.replace(/[\t ]+\n/g, "\n");
  out = out.replace(/\n{3,}/g, "\n\n");
  // Pass 3 — trim leading/trailing whitespace introduced by stripped markers
  // at the boundaries of the original string.
  return out.trim();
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
