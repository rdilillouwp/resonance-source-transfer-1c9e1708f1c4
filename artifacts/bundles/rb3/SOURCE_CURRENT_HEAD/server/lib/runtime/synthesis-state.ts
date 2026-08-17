/**
 * Synthesis state predicates — authoritative definitions for "synthesis truly started"
 * and "synthesis truly completed", based on explicit AI blob stamps written by the
 * synthesis pipeline, not on body-presence or synthesisAttempted alone.
 *
 * These guards prevent OCG / arbitration polling paths from falsely claiming synthesis
 * occurred when they merely found a body or checked a single flag.
 *
 * Protocol:
 *   1. Before the synthesis LLM call begins: stamp
 *        synthesisAttempted=true, synthesisStatus="running", synthesisStartedAt=<ISO>
 *   2. After the LLM call completes successfully: stamp
 *        synthesisStatus="completed", synthesisFinishedAt=<ISO>, synthesisMs=<n>, synthesisOutputChars=<n>
 *
 * hasTrustedSynthesisStarted: requires both synthesisAttempted=true AND synthesisStartedAt.
 * hasTrustedCompletedSynthesis: requires all six fields — subset of the completion stamp.
 */

/**
 * Returns true only when synthesis durably started, based on the explicit pre-synthesis
 * stamp written to the AI blob BEFORE the synthesis LLM call begins.
 *
 * Requirements:
 *   - synthesisAttempted === true  (written at the synthesis_started boundary)
 *   - synthesisStartedAt is a non-empty string  (written at the same boundary)
 *
 * Body presence alone, synthesisAttempted alone, or synthesisStatus alone are NOT
 * sufficient — any one condition in isolation can occur without synthesis having
 * genuinely started (e.g. the OCG false stamp wrote synthesisAttempted before this fix).
 */
export function hasTrustedSynthesisStarted(ai: Record<string, unknown>): boolean {
  if (ai.synthesisAttempted !== true) return false;
  const startedAt = ai.synthesisStartedAt;
  if (typeof startedAt !== "string" || startedAt.trim().length === 0) return false;
  return true;
}

/**
 * Returns true only when synthesis durably completed with a valid output, based on the
 * explicit completion stamp written to the AI blob after the synthesis LLM call finishes.
 *
 * Requirements (all must hold):
 *   - hasTrustedSynthesisStarted(ai) === true
 *   - synthesisStatus is "completed" or "succeeded"
 *   - synthesisFinishedAt is a non-empty string
 *   - synthesisMs is a finite non-negative number
 *   - synthesisOutputChars > 0
 *
 * Strictly stronger than hasTrustedSynthesisStarted. A session where synthesis started
 * but threw / timed out before completing satisfies hasTrustedSynthesisStarted but NOT
 * hasTrustedCompletedSynthesis.
 */
export function hasTrustedCompletedSynthesis(ai: Record<string, unknown>): boolean {
  if (!hasTrustedSynthesisStarted(ai)) return false;
  const status = ai.synthesisStatus;
  if (status !== "completed" && status !== "succeeded") return false;
  const finishedAt = ai.synthesisFinishedAt;
  if (typeof finishedAt !== "string" || finishedAt.trim().length === 0) return false;
  const ms = ai.synthesisMs;
  if (typeof ms !== "number" || !isFinite(ms) || ms < 0) return false;
  const chars = ai.synthesisOutputChars;
  if (typeof chars !== "number" || chars <= 0) return false;
  return true;
}
