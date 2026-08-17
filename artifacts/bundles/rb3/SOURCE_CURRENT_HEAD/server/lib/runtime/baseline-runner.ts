// Task #1103 — Baseline lifecycle helper.
//
// Why this exists:
//   Production run #93 left the baseline in a "Baseline unavailable —
//   temporary error, please retry." string with NO machine-readable status
//   and NO manual recourse. The baseline IIFE in routes.ts was duplicated
//   verbatim across the single-run and comparison paths, both of which
//   wrote outcome only into a free-text `standardError` column. The UI
//   could not distinguish (still trying | retrying | hard-failed but
//   retryable | hard-failed permanently) and a manual retry route had
//   nothing reliable to read or write.
//
// What this helper guarantees:
//   1. A single explicit lifecycle is persisted to `sessions.baseline_*`:
//        pending → running → (retrying →) succeeded | failed
//   2. Up to BASELINE_MAX_RETRIES automatic retries on retryable provider
//      errors (5xx / network / isRetryableProviderError === true), with
//      rate-limit-aware back-off shared from retry-manager.ts (Task #1493 /
//      #2274): 429s use the Retry-After header or a 60s floor / 90s cap,
//      other transient errors use a 30s-cap exponential back-off. Default
//      is 1 retry (original behaviour). The retry counter is bumped via
//      `incrementBaselineRetryCount` so a manual retry route can enforce
//      per-session retry budgets.
//   3. On final failure, `baselineRetryAvailable` is set to true ONLY
//      when the failure is plausibly transient (retryable or unknown) so
//      the manual retry route can refuse retries on permanent failures
//      (`missing_key`).
//   4. The legacy `standardOutput` / `standardError` writes and the
//      in-memory `sessionStore` updates are preserved so existing
//      callers (status endpoint, frontend) keep working.
//
// Used by:
//   - the single-run baseline IIFE in `POST /api/public/run`
//   - the comparison-run baseline IIFE in `POST /api/public/run-comparison`
//   - the manual retry route `POST /api/sessions/:id/baseline/retry`

import { storage } from "../../storage";
import {
  callModel,
  isRetryableProviderError,
  isCreditsExhaustedError,
  setProviderCreditExhausted,
  getFailoverProviders,
  getDefaultModelForProvider,
  type ProviderName,
} from "./providers";
import type { ContentBlock } from "./providers/openai";
import { benchKillSwitches, featureFlags } from "./feature-flags";
import { WorkloadClass } from "./concurrency-throttle";
// Task #2274 (audit remediation for #1493) — reuse retry-manager.ts's
// rate-limit-aware backoff instead of the flat 1000×2^n/8000ms formula, which
// had drifted out of sync with retry-manager's now-tuned 30s transient /
// 60s-floor 429 backoff (Task #1491 follow-on). Sustained 429s against the
// baseline call would otherwise keep retrying inside the same rate-limit
// window that the main phase retry path has since learned to avoid.
import { isRateLimitError, rateLimitBackoffMs, retryBackoffDelayMs } from "./retry-manager";

export type BaselineFailureReason = "missing_key" | "transient" | "unknown";
export type BaselineLifecycleStatus = "running" | "retrying" | "succeeded" | "failed";

export interface BaselineRunResult {
  ok: boolean;
  output?: string;
  error?: string;
  failureReason?: BaselineFailureReason;
  retryAvailable: boolean;
  retryCount: number;
}

export interface BaselineRunOptions {
  sessionId: number;
  provider: ProviderName;
  model: string;
  /**
   * The user-facing input. Always sent as a single user message — baseline
   * has NO system prompt by design (control group invariant). If
   * `imageDataUrl` is non-null, the message becomes a multi-part content
   * block array.
   */
  userInput: string;
  imageDataUrl?: string | null;
  /** BYOK key (already resolved by caller) — falls back to server key. */
  userApiKey?: string | null;
  /**
   * Hook called when the baseline output is successfully captured. Both
   * IIFE callers use this to update their in-memory `sessionStore` for
   * the polling endpoint. Errors thrown here are swallowed so a failing
   * sidecar cannot poison the lifecycle write.
   */
  onSuccess?: (output: string) => void;
  onFailure?: (msg: string, reason: BaselineFailureReason) => void;
  /**
   * Configuration object to persist alongside the standardOutput row
   * (provider/input/messageCount fingerprint built by buildBaselineConfig
   * in routes.ts). Optional so unit tests don't need to construct it.
   */
  standardOutputConfig?: unknown;
  /**
   * Caller-supplied audit-log tag so the lifecycle's own audit rows are
   * traceable to the call site (`single-run` | `comparison-run` |
   * `manual-retry`).
   */
  callSite: "single-run" | "comparison-run" | "manual-retry";
}

function buildMessages(opts: BaselineRunOptions) {
  const userContent: string | ContentBlock[] = opts.imageDataUrl
    ? [
        { type: "image_url" as const, image_url: { url: opts.imageDataUrl } },
        { type: "text" as const, text: opts.userInput },
      ]
    : opts.userInput;
  return [{ role: "user" as const, content: userContent }];
}

function classifyFailure(err: unknown): { isMissingKey: boolean; isRetryable: boolean } {
  const msg = err instanceof Error ? err.message : (typeof err === "string" ? err : "");
  const isMissingKey = msg.includes("no server API key is configured")
    || msg.includes("no user API key was provided");
  if (isMissingKey) return { isMissingKey: true, isRetryable: false };
  return { isMissingKey: false, isRetryable: isRetryableProviderError(err) };
}

async function persistFailure(
  sessionId: number,
  finalError: string,
  reason: BaselineFailureReason,
  retryCount: number,
): Promise<{ retryAvailable: boolean }> {
  // Permanent failures (missing key) are NOT retry-eligible — the same key
  // would still be missing on a manual retry. Transient and unknown errors
  // ARE eligible so the user / admin can retry from the UI.
  const retryAvailable = reason !== "missing_key";
  await storage.setBaselineStatus(sessionId, "failed", {
    retryAvailable,
    lastError: finalError,
    bumpAttemptAt: true,
  });
  await storage.updateSessionStandardOutput(sessionId, "", "unavailable").catch((err: unknown) => console.warn('[BASELINE-RUNNER] non-fatal operation failed:', err instanceof Error ? err.message : String(err)));
  await storage.updateSessionStandardError(sessionId, finalError).catch(err2 =>
    console.error(`[baseline-runner] Failed to save error for session ${sessionId}:`, err2),
  );
  await storage.createAuditLog({
    sessionId,
    action: "baseline_failed",
    details: { reason, retryAvailable, retryCount, finalError: finalError.slice(0, 500) },
  }).catch((err: unknown) => console.warn('[BASELINE-RUNNER] non-fatal operation failed:', err instanceof Error ? err.message : String(err)));
  return { retryAvailable };
}

async function persistSuccess(opts: BaselineRunOptions, output: string, retryCount: number): Promise<void> {
  await storage.setBaselineStatus(opts.sessionId, "succeeded", {
    retryAvailable: false,
    lastError: null,
    bumpAttemptAt: true,
  });
  await storage.updateSessionStandardOutput(
    opts.sessionId,
    output,
    "raw",
    opts.standardOutputConfig as Parameters<typeof storage.updateSessionStandardOutput>[3],
  ).catch((e) => console.error(`[baseline-runner] Failed to persist standard output for session ${opts.sessionId}:`, e));
  await storage.createAuditLog({
    sessionId: opts.sessionId,
    action: "baseline_succeeded",
    details: { retryCount, callSite: opts.callSite, outputLen: output.length },
  }).catch((err: unknown) => console.warn('[BASELINE-RUNNER] non-fatal operation failed:', err instanceof Error ? err.message : String(err)));
  try {
    opts.onSuccess?.(output);
  } catch (hookErr) {
    console.warn(`[baseline-runner] onSuccess hook threw (ignored):`, hookErr instanceof Error ? hookErr.message : String(hookErr));
  }
}

/**
 * Run the baseline call with the explicit lifecycle. Auto-retries up to
 * `BASELINE_MAX_RETRIES` times (default 1) on retryable errors, using
 * exponential back-off (1000 × 2^attempt, capped at 8000ms). Always
 * persists outcome to `sessions.baseline_*`.
 *
 * Task #1547 — Provider failover loop: when the primary provider returns a
 * non-retryable error (including credit exhaustion), the runner now advances
 * to the next provider in the failover chain before declaring permanent failure.
 * Maximum 3 total providers are tried (primary + 2 failovers) with up to
 * `BASELINE_MAX_RETRIES` auto-retries per provider on transient errors.
 *
 * The retry loop uses a local per-invocation counter so that every call
 * (including the manual-retry route) always gets up to `maxRetries`
 * attempts regardless of any prior auto-retries recorded in the database.
 * The persisted `incrementBaselineRetryCount` value is used only for
 * audit-logging and manual-retry budget accounting.
 *
 * Returns a result instead of throwing so callers (the IIFEs) keep their
 * existing fire-and-forget `.catch(err => console.error(...))` semantics
 * while still being able to inspect the outcome if they want.
 */
export async function runBaselineWithLifecycle(opts: BaselineRunOptions): Promise<BaselineRunResult> {
  await storage.setBaselineStatus(opts.sessionId, "running", { bumpAttemptAt: true, lastError: null });
  await storage.createAuditLog({
    sessionId: opts.sessionId,
    action: "baseline_started",
    details: { provider: opts.provider, model: opts.model, callSite: opts.callSite },
  }).catch((err: unknown) => console.warn('[BASELINE-RUNNER] non-fatal operation failed:', err instanceof Error ? err.message : String(err)));

  // Task #1547 — Build provider failover chain. The primary provider is always
  // first. Failover candidates are appended in priority order and filtered by
  // runtime health state (credits_exhausted providers are excluded). The chain
  // is capped at 3 entries (primary + 2 failovers) to bound total attempt cost.
  const fullChain = getFailoverProviders(opts.provider);
  const providerChain = fullChain.slice(0, 3);

  let globalRetryCount = 0;
  let lastErrMsg = "";
  let lastFailureReason: BaselineFailureReason = "unknown";

  for (let providerIdx = 0; providerIdx < providerChain.length; providerIdx++) {
    const activeProvider = providerChain[providerIdx];
    // Derive failover by provider identity, not position index.
    // When the primary is pre-marked credit-exhausted, getFailoverProviders()
    // excludes it from the chain, so the first entry (index 0) is already a
    // fallback provider — comparing by identity handles this correctly.
    const isFailoverProvider = activeProvider !== opts.provider;

    // For failover providers, use the server-side key rather than the user's
    // BYOK key (which is only valid for the provider the user selected).
    const activeApiKey = isFailoverProvider
      ? (opts.userApiKey && activeProvider === opts.provider ? opts.userApiKey : undefined)
      : (opts.userApiKey ?? undefined);

    const callOptions = {
      provider: activeProvider,
      modelSelectionMode: "exact" as const,
      providerFallback: false as const,
      role: "baseline_sidecar",
      model: isFailoverProvider ? getDefaultModelForProvider(activeProvider as ProviderName) : opts.model,
      messages: buildMessages(opts),
      maxTokens: 8192,
      skipInspection: true,
      // Task #2346 — baseline calls are background/benchmark work; they must
      // yield to interactive SYNTHESIS and PHASE work in the concurrency queue.
      workloadClass: WorkloadClass.BACKGROUND,
      ...(activeApiKey ? { userApiKey: activeApiKey } : {}),
    };

    if (isFailoverProvider) {
      console.log(`[baseline-runner] Failover: trying provider "${activeProvider}" for session ${opts.sessionId} (primary "${opts.provider}" unavailable)`);
      await storage.setBaselineStatus(opts.sessionId, "retrying", {
        lastError: `Failing over to ${activeProvider} — ${lastErrMsg.slice(0, 200)}`,
      });
      await storage.createAuditLog({
        sessionId: opts.sessionId,
        action: "baseline_provider_failover",
        details: {
          primaryProvider: opts.provider,
          failoverProvider: activeProvider,
          providerIdx,
          lastError: lastErrMsg.slice(0, 500),
          callSite: opts.callSite,
        },
      }).catch((err: unknown) => console.warn('[BASELINE-RUNNER] non-fatal operation failed:', err instanceof Error ? err.message : String(err)));
    }

    // --- Per-provider attempt loop ---
    const maxRetries = featureFlags.baselineMaxRetries;
    let providerLastErr = "";

    // First attempt for this provider.
    let firstAttemptResult: Awaited<ReturnType<typeof callModel>> | null = null;
    let firstAttemptErr: unknown = null;
    try {
      firstAttemptResult = await callModel(callOptions);
    } catch (err: unknown) {
      firstAttemptErr = err;
    }

    if (firstAttemptResult) {
      await persistSuccess(opts, firstAttemptResult.output, globalRetryCount);
      return { ok: true, output: firstAttemptResult.output, retryAvailable: false, retryCount: globalRetryCount };
    }

    providerLastErr = firstAttemptErr instanceof Error ? firstAttemptErr.message : String(firstAttemptErr);
    console.error(`[baseline-runner] First attempt (provider=${activeProvider}) failed for session ${opts.sessionId}:`, providerLastErr);

    const clsFirst = classifyFailure(firstAttemptErr);

    // Missing key — no point retrying this provider or failing over (the key
    // won't materialize). Mark as permanently failed.
    if (clsFirst.isMissingKey) {
      const finalError = "Baseline unavailable — API key not configured.";
      const { retryAvailable } = await persistFailure(opts.sessionId, finalError, "missing_key", globalRetryCount);
      try { opts.onFailure?.(finalError, "missing_key"); } catch (err: unknown) { console.warn('[BASELINE-RUNNER] onFailure callback threw (non-fatal):', err instanceof Error ? err.message : String(err)); }
      return { ok: false, error: finalError, failureReason: "missing_key", retryAvailable, retryCount: globalRetryCount };
    }

    // Task #1547 — Credit exhaustion: mark this provider as exhausted so the
    // process-wide failover gate excludes it, then advance to the next provider.
    if (isCreditsExhaustedError(firstAttemptErr)) {
      setProviderCreditExhausted(activeProvider);
      lastErrMsg = providerLastErr;
      lastFailureReason = "transient"; // allow manual retry after account is topped up
      console.warn(`[baseline-runner] Provider "${activeProvider}" returned credit exhaustion — advancing to next failover candidate`);
      continue; // next provider
    }

    // Non-retryable (but not missing key or credit exhaustion) — advance to next
    // provider rather than declaring permanent failure immediately.
    if (!clsFirst.isRetryable) {
      lastErrMsg = providerLastErr;
      lastFailureReason = "unknown";
      // If there are more providers to try, advance without stopping.
      if (providerIdx < providerChain.length - 1) continue;
      // Last provider in chain — fail permanently.
      const finalError = "Baseline unavailable.";
      const { retryAvailable } = await persistFailure(opts.sessionId, finalError, "unknown", globalRetryCount);
      try { opts.onFailure?.(finalError, "unknown"); } catch (err: unknown) { console.warn('[BASELINE-RUNNER] onFailure callback threw (non-fatal):', err instanceof Error ? err.message : String(err)); }
      return { ok: false, error: finalError, failureReason: "unknown", retryAvailable, retryCount: globalRetryCount };
    }

    // Retryable path — auto-retry up to `maxRetries` times for this provider.
    // Task #1493 / #2274: back-off is rate-limit-aware, sharing retry-manager.ts's
    // formula — a 429 waits its Retry-After header (or a 60s floor / 90s cap),
    // any other retryable transient error uses the generic 30s-cap exponential
    // back-off. Both come from retry-manager.ts so a future re-tune of one
    // retry path can't silently leave the other on stale values.
    const firstErrMsg = providerLastErr; // original first-attempt error — stable across iterations
    let lastRetryMsg = providerLastErr;
    let lastRawErr: unknown = firstAttemptErr;
    let providerRetryCount = 0;

    for (let iteration = 0; iteration < maxRetries; iteration++) {
      await storage.setBaselineStatus(opts.sessionId, "retrying", { lastError: lastRetryMsg.slice(0, 500) });
      const { count } = await storage.incrementBaselineRetryCount(opts.sessionId);
      providerRetryCount = count;
      globalRetryCount = count;

      await storage.createAuditLog({
        sessionId: opts.sessionId,
        action: "baseline_auto_retry",
        details: {
          iteration,
          retryCount: providerRetryCount,
          persistedRetryCount: providerRetryCount,
          maxRetries,
          provider: activeProvider,
          firstError: firstErrMsg.slice(0, 500),
          lastError: lastRetryMsg.slice(0, 500),
          callSite: opts.callSite,
        },
      }).catch((err: unknown) => console.warn('[BASELINE-RUNNER] non-fatal operation failed:', err instanceof Error ? err.message : String(err)));

      const isRateLimited = isRateLimitError(lastRawErr);
      const backoffMs = benchKillSwitches.retryBackoffDisabled
        ? 0
        : isRateLimited
          ? rateLimitBackoffMs(lastRawErr)
          : retryBackoffDelayMs(iteration);
      await storage.createAuditLog({
        sessionId: opts.sessionId,
        action: "baseline_retry_backoff_delay",
        details: {
          backoffMs,
          backoffAttempt: iteration,
          retryCount: providerRetryCount,
          persistedRetryCount: providerRetryCount,
          maxRetries,
          disabled: benchKillSwitches.retryBackoffDisabled,
          rateLimited: isRateLimited,
        },
      }).catch((err: unknown) => console.warn('[BASELINE-RUNNER] non-fatal operation failed:', err instanceof Error ? err.message : String(err)));
      if (backoffMs > 0) {
        await new Promise<void>(resolve => setTimeout(resolve, backoffMs));
      }

      try {
        const retryResult = await callModel(callOptions);
        await persistSuccess(opts, retryResult.output, globalRetryCount);
        return { ok: true, output: retryResult.output, retryAvailable: false, retryCount: globalRetryCount };
      } catch (retryErr: unknown) {
        lastRetryMsg = retryErr instanceof Error ? retryErr.message : String(retryErr);
        lastRawErr = retryErr;
        console.error(`[baseline-runner] Retry ${iteration + 1}/${maxRetries} (provider=${activeProvider}) failed for session ${opts.sessionId}:`, lastRetryMsg);
        const retryErrCls = classifyFailure(retryErr);
        if (retryErrCls.isMissingKey) {
          const finalError = "Baseline unavailable — API key not configured.";
          const { retryAvailable } = await persistFailure(opts.sessionId, finalError, "missing_key", globalRetryCount);
          try { opts.onFailure?.(finalError, "missing_key"); } catch (err: unknown) { console.warn('[BASELINE-RUNNER] onFailure callback threw (non-fatal):', err instanceof Error ? err.message : String(err)); }
          return { ok: false, error: finalError, failureReason: "missing_key", retryAvailable, retryCount: globalRetryCount };
        }
        // Credit exhaustion on retry — mark provider and advance to next.
        if (isCreditsExhaustedError(retryErr)) {
          setProviderCreditExhausted(activeProvider);
          lastErrMsg = lastRetryMsg;
          lastFailureReason = "transient";
          break; // break inner retry loop — outer loop will advance provider
        }
        if (!retryErrCls.isRetryable) {
          // Non-retryable error mid-retry — advance to next provider.
          lastErrMsg = lastRetryMsg;
          lastFailureReason = "unknown";
          break;
        }
        lastErrMsg = lastRetryMsg;
      }
    }

    // This provider's retries are exhausted (or we broke due to non-retryable).
    // If another provider is available, the outer loop will try it.
    lastFailureReason = "transient";
  } // end provider chain loop

  // All providers in the chain are exhausted.
  const finalError = "Baseline unavailable — temporary error, please retry.";
  const { retryAvailable } = await persistFailure(opts.sessionId, finalError, lastFailureReason, globalRetryCount);
  try { opts.onFailure?.(finalError, lastFailureReason); } catch (err: unknown) { console.warn('[BASELINE-RUNNER] onFailure callback threw (non-fatal):', err instanceof Error ? err.message : String(err)); }
  return { ok: false, error: finalError, failureReason: lastFailureReason, retryAvailable, retryCount: globalRetryCount };
}
