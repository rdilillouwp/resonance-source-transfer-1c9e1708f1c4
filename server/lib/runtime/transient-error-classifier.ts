import { classifyProviderError } from "./providers";

// ──────────────────────────────────────────────────────────────────────────────
// Transient-vs-real error classifier (Task #2230, WS4 — "Failed checks have
// consequences").
//
// PURPOSE
// Guarantee-affecting checks (quality gate, semantic verifier, constraint
// validator, grounding/claim verification, citation/numeric verification) call
// providers directly. When such a call fails, the check must NOT:
//   - treat the error as a clean pass (fail-open), nor
//   - mislabel a provider hiccup (429/5xx/timeout/network) as a quality failure
//     that buries an otherwise-good answer.
//
// This module is the single semantic seam that classifies a caught error into a
// defined failure action on the ladder: retry → degrade → withhold. It is a thin
// wrapper over the existing provider-level `classifyProviderError`; it performs
// NO DB writes and NEVER triggers Anthropic failover (see resonance-053).
// ──────────────────────────────────────────────────────────────────────────────

export type CheckErrorClass = "transient" | "real" | "indeterminate";
export type CheckFailureAction = "retry" | "degrade" | "withhold";

export interface CheckErrorClassification {
  /** transient = provider hiccup (retriable). real = genuine failure requiring a
   *  defined consequence. indeterminate = unclassifiable → fail toward caution. */
  errorClass: CheckErrorClass;
  isTransient: boolean;
  /** The action a caller should take when it cannot complete the check. */
  recommendedAction: CheckFailureAction;
  /** Stable, non-sensitive reason code (no prompt text, no model output). */
  reason: string;
  httpStatus?: number;
}

export interface ClassifyCheckErrorContext {
  /**
   * True when the provider returned a response (typically HTTP 200) but the
   * check could not parse/interpret it. A parse failure of a *successful*
   * response is a REAL evaluator failure — retrying rarely helps — and it must
   * never be treated as a transient hiccup nor as a clean pass.
   */
  parseFailure?: boolean;
}

/**
 * Classify an error caught inside a guarantee-affecting check.
 *
 * Ordering matters: credits-exhausted and auth failures are permanent operational
 * degradations (never retriable), a parse-of-a-received-response is a real
 * evaluator failure, and only genuine provider hiccups (429/5xx/network/timeout)
 * are transient/retriable. Anything unrecognized is indeterminate and fails
 * toward caution (degrade), never toward pass.
 */
export function classifyCheckError(
  error: unknown,
  context: ClassifyCheckErrorContext = {},
): CheckErrorClassification {
  if (context.parseFailure) {
    return {
      errorClass: "real",
      isTransient: false,
      recommendedAction: "degrade",
      reason: "evaluator_response_unparseable",
    };
  }

  const c = classifyProviderError(error);

  if (c.isCreditsExhausted) {
    return {
      errorClass: "real",
      isTransient: false,
      recommendedAction: "degrade",
      reason: "provider_credits_exhausted",
      httpStatus: c.httpStatus,
    };
  }

  if (c.isAuthFailure) {
    return {
      errorClass: "real",
      isTransient: false,
      recommendedAction: "degrade",
      reason: "provider_auth_failure",
      httpStatus: c.httpStatus,
    };
  }

  if (c.isRetryable || c.isRateLimited || c.isNetworkError) {
    const reason = c.isRateLimited
      ? "provider_rate_limited"
      : c.isNetworkError
        ? "provider_network_error"
        : "provider_transient_error";
    return {
      errorClass: "transient",
      isTransient: true,
      recommendedAction: "retry",
      reason,
      httpStatus: c.httpStatus,
    };
  }

  return {
    errorClass: "indeterminate",
    isTransient: false,
    recommendedAction: "degrade",
    reason: "unclassified_error",
    httpStatus: c.httpStatus,
  };
}

/** Convenience predicate for callers that only need the transient boolean. */
export function isTransientProviderError(error: unknown): boolean {
  return classifyCheckError(error).isTransient;
}

// ──────────────────────────────────────────────────────────────────────────────
// Bounded foreground retry helper.
//
// Gates run in the FOREGROUND synthesis path (not a sweeper/retry/background/
// maintenance path), so a small bounded retry of a transient provider error is
// permitted (constitution #14 concerns background paths only). It is OpenAI-only
// and never fails over to Anthropic (resonance-053). Backoff is capped so a
// persistent rate limit degrades rather than stalling the user's synthesis for a
// full 60s window — a foreground gate prefers "degrade" over a long stall.
// ──────────────────────────────────────────────────────────────────────────────

const CHECK_RETRY_MAX_ATTEMPTS = 2; // total attempts (1 initial + 1 retry)
const CHECK_RETRY_BASE_DELAY_MS = 500;
const CHECK_RETRY_MAX_DELAY_MS = 4_000;
// A 429 inside a foreground gate: retry once after a short wait, then degrade.
// A full rate-limit-window wait (60s) is unacceptable for a secondary check and
// would stall synthesis; the primary phase path owns the long 429 backoff.
const CHECK_RETRY_RATE_LIMIT_DELAY_MS = 2_000;

function sleepMs(ms: number): Promise<void> {
  return new Promise<void>(resolve => setTimeout(resolve, ms));
}

export type CheckRetryOutcome<T> =
  | { ok: true; value: T; attempts: number }
  | { ok: false; attempts: number; classification: CheckErrorClassification };

/**
 * Run a check operation with a bounded foreground retry on transient errors.
 * On success returns { ok: true, value }. On a non-transient error, or once
 * transient attempts are exhausted, returns { ok: false, classification } so the
 * caller can apply its defined failure action (degrade/withhold) — it never
 * swallows the failure into a pass.
 */
export async function runCheckWithTransientRetry<T>(
  operation: () => Promise<T>,
  opts: { maxAttempts?: number } = {},
): Promise<CheckRetryOutcome<T>> {
  const maxAttempts = Math.max(1, opts.maxAttempts ?? CHECK_RETRY_MAX_ATTEMPTS);
  let lastClassification: CheckErrorClassification | undefined;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const value = await operation();
      return { ok: true, value, attempts: attempt };
    } catch (err) {
      const classification = classifyCheckError(err);
      lastClassification = classification;

      if (classification.isTransient && attempt < maxAttempts) {
        const delay = classification.httpStatus === 429
          ? CHECK_RETRY_RATE_LIMIT_DELAY_MS
          : Math.min(
              CHECK_RETRY_MAX_DELAY_MS,
              CHECK_RETRY_BASE_DELAY_MS * Math.pow(2, attempt - 1),
            );
        await sleepMs(delay + Math.floor(Math.random() * 100));
        continue;
      }

      return { ok: false, attempts: attempt, classification };
    }
  }

  return {
    ok: false,
    attempts: maxAttempts,
    classification: lastClassification ?? {
      errorClass: "indeterminate",
      isTransient: false,
      recommendedAction: "degrade",
      reason: "unclassified_error",
    },
  };
}
