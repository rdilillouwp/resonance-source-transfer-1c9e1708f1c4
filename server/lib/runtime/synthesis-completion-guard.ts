/**
 * Shared predicate for determining whether a synthesis completion is proven
 * by its metadata triplet, as opposed to being inferred from body presence alone.
 *
 * Used by:
 *   - phase-controller.ts  (re-entry skip decision)
 *   - canonical-publication-decision.ts  (synthesisStatus fallback + skipped_with_reason branch)
 *
 * The invariant:  body presence alone is NOT proof of completion.  A failed or
 * partially-written synthesis can leave a non-empty body in synthesized_output
 * without ever stamping the completion metadata.  Only when all three fields
 * satisfy strict validity can a re-user or a publication-decision path treat
 * the prior run as genuinely finished.
 *
 * Strict requirements:
 *   1. synthesisFinishedAt  — non-empty, non-whitespace string (typeof + trim guard).
 *   2. synthesisMs          — not null/undefined/empty/whitespace before Number();
 *                             Number(null)==0, Number("")==0 are finite but do NOT
 *                             prove a real duration was measured.
 *   3. synthesisOutputChars — not null/undefined/empty/whitespace before Number();
 *                             must be a finite number ≥ 150.
 */
export function isTrustedSynthesisCompletionMetadata(
  ai: Record<string, unknown>,
): boolean {
  // 1. synthesisFinishedAt: must be a non-empty, non-whitespace string.
  const _at = ai.synthesisFinishedAt;
  if (typeof _at !== "string" || _at.trim().length === 0) return false;

  // 2. synthesisMs: null/undefined/empty/whitespace rejected before Number().
  const _msRaw = ai.synthesisMs;
  if (_msRaw === null || _msRaw === undefined) return false;
  const _msStr = typeof _msRaw === "string" ? _msRaw.trim() : String(_msRaw);
  if (_msStr === "") return false;
  const _ms = Number(_msStr);
  if (!Number.isFinite(_ms) || _ms < 0) return false;

  // 3. synthesisOutputChars: must be a finite number ≥ 150.
  const _charsRaw = ai.synthesisOutputChars;
  if (_charsRaw === null || _charsRaw === undefined) return false;
  const _charsStr =
    typeof _charsRaw === "string" ? _charsRaw.trim() : String(_charsRaw);
  if (_charsStr === "") return false;
  const _chars = Number(_charsStr);
  if (!Number.isFinite(_chars) || _chars < 150) return false;

  return true;
}
