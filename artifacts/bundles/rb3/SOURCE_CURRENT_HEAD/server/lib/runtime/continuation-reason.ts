// ═══════════════════════════════════════════════════════════════════════════
// Continuation reason classifier (Task #902).
//
// The retry-manager's continuation loop fires whenever the upstream finish
// reason is a truncation signal (`length` / `max_tokens` / `MAX_TOKENS`).
// For diagnostic value (and so the benchmark harness can attribute the
// continuation tail to the correct cause) we additionally classify the
// shape of the partial output. The classification is purely advisory —
// it never gates whether we continue.
//
// Keep the surface tiny and dependency-free so it can be safely called
// from inside the retry loop without import cycles.
// ═══════════════════════════════════════════════════════════════════════════

export type ContinuationReasonClass =
  | "hit_max_tokens"
  | "partial_json"
  | "incomplete_section_marker"
  | "other";

const SECTION_MARKER_PATTERNS: RegExp[] = [
  /^#{1,6}\s+\S/m, // markdown heading at line start
  /^\s*[-*]\s+\S/m, // bullet list item
  /^\s*\d+\.\s+\S/m, // numbered list item
  /^\s*\[[A-Z][A-Z0-9_-]+\]\s*:/m, // bracketed phase markers like [PHASE_2]:
];

function looksLikeIncompleteJson(tail: string): boolean {
  // Cheap heuristic: any unbalanced brace/bracket count in the tail is a
  // strong signal the JSON object/array was cut mid-stream.
  let openCurly = 0;
  let openSquare = 0;
  let inString = false;
  let escape = false;
  for (let i = 0; i < tail.length; i++) {
    const ch = tail[i];
    if (escape) {
      escape = false;
      continue;
    }
    if (ch === "\\") {
      escape = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;
    if (ch === "{") openCurly++;
    else if (ch === "}") openCurly--;
    else if (ch === "[") openSquare++;
    else if (ch === "]") openSquare--;
  }
  return openCurly > 0 || openSquare > 0 || inString;
}

function endsMidSectionMarker(output: string): boolean {
  // If the output was definitely mid-line (no trailing newline) AND a
  // section marker exists earlier, the most recent section is likely
  // unfinished.
  if (output.length === 0) return false;
  const trailing = output.slice(-2_000);
  const hasMarker = SECTION_MARKER_PATTERNS.some((rx) => rx.test(trailing));
  const trailingChar = output[output.length - 1];
  const endsCleanly = trailingChar === "\n" || trailingChar === " ";
  return hasMarker && !endsCleanly;
}

/**
 * Classify the most-likely cause of a truncated phase output.
 *
 * `finishReason` is the upstream finish_reason that triggered the
 * continuation; `output` is the accumulated phase output so far.
 */
export function classifyContinuationReason(
  finishReason: string,
  output: string,
): ContinuationReasonClass {
  // Only meaningful when we know we hit max-tokens; everything else
  // collapses to "other" so the caller doesn't over-attribute.
  const isTruncation =
    finishReason === "length" ||
    finishReason === "max_tokens" ||
    finishReason === "MAX_TOKENS";
  if (!isTruncation) return "other";

  const tail = output.slice(-4_000);
  if (looksLikeIncompleteJson(tail)) return "partial_json";
  if (endsMidSectionMarker(output)) return "incomplete_section_marker";
  return "hit_max_tokens";
}
