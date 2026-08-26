/**
 * Shared OpenAI judge-model fallback cascade for the benchmark scorers.
 *
 * Mirrors the runtime model-adoption behaviour (provider-health.ts) so that a
 * judge model being unavailable on the active key degrades gracefully to the
 * next reachable model instead of failing or corrupting an entire benchmark
 * run. This is the hard requirement: "a server being down must never break a
 * benchmark". The cascade stops early only on an auth failure (a broken key —
 * cascading would not help), and memoizes the first adopted model per process
 * so subsequent calls in the same run do not re-probe dead models.
 *
 * Bias handling: the caller passes the model(s) under evaluation in `exclude`.
 * Those are SOFT-excluded — deferred to the end of the candidate list, never
 * dropped — so availability always beats bias mitigation.
 */
import { OPENAI_JUDGE_MODEL_PRIORITY } from "./benchmark-config";

/** Thrown when every OpenAI judge candidate fails for non-auth reasons. */
export class JudgeProviderDownError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "JudgeProviderDownError";
  }
}

/**
 * True when an error message indicates the specific model is unavailable
 * (not present / no access). Mirrors provider-health's model-not-found signals.
 * A model-scoped "no access" / 403-forbidden is included here on purpose: it is
 * a per-model permission failure that must advance to the next candidate, never
 * abort the whole cascade.
 */
export function isModelUnavailableError(message: string): boolean {
  return /model_not_found|does not exist|do(?:es)? not have access|no such model|unknown model|\b404\b|\b403\b|forbidden/i.test(
    message,
  );
}

/**
 * True when an error message indicates a broken/invalid KEY (do not cascade).
 * Scoped to authentication (401 / invalid key) only. A 403/forbidden is NOT an
 * auth-key failure — it is a permission/access result that may be model- or
 * tier-scoped, so it is handled by `isModelUnavailableError` (advance) instead
 * of early-exiting the run. Robustness rule: only a genuine bad-key signal may
 * stop the cascade; everything ambiguous must advance.
 */
export function isAuthError(message: string): boolean {
  return /invalid_api_key|incorrect api key|unauthoriz|authentication|\b401\b/i.test(message);
}

let _adoptedOpenAIJudge: string | null = null;

/** The model adopted by the most recent successful cascade, if any. */
export function getAdoptedOpenAIJudge(): string | null {
  return _adoptedOpenAIJudge;
}

/** Reset the adopted-model memo. Test-only. */
export function _resetAdoptedOpenAIJudge(): void {
  _adoptedOpenAIJudge = null;
}

/**
 * Build the ordered OpenAI judge candidate list.
 *
 * - `preferred` is tried first (e.g. the --judge-a override or
 *   BENCHMARK_JUDGE_MODEL).
 * - Models in `exclude` (the model under evaluation, for bias) are SOFT-excluded:
 *   deferred to the end so they are only used as a last resort, never dropped.
 * - A previously-adopted, reachable, non-excluded model is promoted to the front
 *   so a run does not repeatedly probe models already known to be down.
 */
export function buildOpenAIJudgeCandidates(preferred: string, exclude: string[] = []): string[] {
  const excluded = new Set(exclude);
  const base = [preferred, ...OPENAI_JUDGE_MODEL_PRIORITY.filter((m) => m !== preferred)];

  const seen = new Set<string>();
  const deduped = base.filter((m) => (seen.has(m) ? false : (seen.add(m), true)));

  const preferredList = deduped.filter((m) => !excluded.has(m));
  const deferredList = deduped.filter((m) => excluded.has(m));
  let ordered = [...preferredList, ...deferredList];

  if (_adoptedOpenAIJudge && !excluded.has(_adoptedOpenAIJudge) && ordered.includes(_adoptedOpenAIJudge)) {
    ordered = [_adoptedOpenAIJudge, ...ordered.filter((m) => m !== _adoptedOpenAIJudge)];
  }
  return ordered;
}

/**
 * Run a single-model judge call across the candidate cascade.
 *
 * `judgeOnce(model)` must perform ONE judge attempt for the given model and
 * throw on failure (its error message is used for classification). The cascade:
 *   - returns the first successful result (and memoizes the model);
 *   - advances to the next candidate on model-unavailable / transient errors;
 *   - re-throws immediately on an auth error (broken key);
 *   - throws JudgeProviderDownError when every candidate fails for non-auth
 *     reasons (a genuine provider outage — the caller must not fabricate a score).
 */
export async function cascadeOpenAIJudge<T>(
  candidates: string[],
  judgeOnce: (model: string) => Promise<T>,
): Promise<{ result: T; model: string }> {
  if (candidates.length === 0) {
    throw new JudgeProviderDownError("no OpenAI judge candidates available");
  }
  let lastErr: Error = new Error("no judge candidates attempted");
  for (const model of candidates) {
    try {
      const result = await judgeOnce(model);
      _adoptedOpenAIJudge = model;
      return { result, model };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      lastErr = err instanceof Error ? err : new Error(message);
      // Model-scoped unavailability (model-not-found / no-access / 403-forbidden)
      // is checked FIRST so a per-model permission failure always advances to the
      // next candidate, even when the message also looks auth-ish.
      if (isModelUnavailableError(message)) {
        continue;
      }
      // Only a genuine bad-key signal (401 / invalid key) stops the cascade —
      // trying other models with the same broken key would not help.
      if (isAuthError(message)) {
        throw err instanceof Error ? err : new Error(message);
      }
      // Transient / other error — try the next candidate.
    }
  }
  throw new JudgeProviderDownError(`all OpenAI judge candidates failed: ${lastErr.message}`);
}
