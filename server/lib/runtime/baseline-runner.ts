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
//   2. One automatic retry on retryable provider errors (5xx / network /
//      isRetryableProviderError === true). The retry counter is bumped
//      via `incrementBaselineRetryCount` so a manual retry route can
//      enforce per-session retry budgets.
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
import { callModel, isRetryableProviderError, type ProviderName } from "./providers";
import type { ContentBlock } from "./providers/openai";
import { benchKillSwitches } from "./feature-flags";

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
  await storage.updateSessionStandardOutput(sessionId, "", "unavailable").catch(() => {});
  await storage.updateSessionStandardError(sessionId, finalError).catch(err2 =>
    console.error(`[baseline-runner] Failed to save error for session ${sessionId}:`, err2),
  );
  await storage.createAuditLog({
    sessionId,
    action: "baseline_failed",
    details: { reason, retryAvailable, retryCount, finalError: finalError.slice(0, 500) },
  }).catch(() => {});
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
  }).catch(() => {});
  try {
    opts.onSuccess?.(output);
  } catch (hookErr) {
    console.warn(`[baseline-runner] onSuccess hook threw (ignored):`, hookErr instanceof Error ? hookErr.message : String(hookErr));
  }
}

/**
 * Run the baseline call with the explicit lifecycle. Single auto-retry on
 * retryable errors. Always persists outcome to `sessions.baseline_*`.
 *
 * Returns a result instead of throwing so callers (the IIFEs) keep their
 * existing fire-and-forget `.catch(err => console.error(...))` semantics
 * while still being able to inspect the outcome if they want.
 */
export async function runBaselineWithLifecycle(opts: BaselineRunOptions): Promise<BaselineRunResult> {
  const callOptions = {
    provider: opts.provider,
    model: opts.model,
    messages: buildMessages(opts),
    maxTokens: 8192,
    skipInspection: true,
    ...(opts.userApiKey ? { userApiKey: opts.userApiKey } : {}),
  };

  await storage.setBaselineStatus(opts.sessionId, "running", { bumpAttemptAt: true, lastError: null });
  await storage.createAuditLog({
    sessionId: opts.sessionId,
    action: "baseline_started",
    details: { provider: opts.provider, model: opts.model, callSite: opts.callSite },
  }).catch(() => {});

  // First attempt.
  try {
    const callResult = await callModel(callOptions);
    await persistSuccess(opts, callResult.output, 0);
    return { ok: true, output: callResult.output, retryAvailable: false, retryCount: 0 };
  } catch (err: unknown) {
    const errMsg = err instanceof Error ? err.message : String(err);
    console.error(`[baseline-runner] First attempt failed for session ${opts.sessionId}:`, errMsg);
    const cls = classifyFailure(err);

    // Permanent failure path — no retry.
    if (cls.isMissingKey) {
      const finalError = "Baseline unavailable — API key not configured.";
      const { retryAvailable } = await persistFailure(opts.sessionId, finalError, "missing_key", 0);
      try { opts.onFailure?.(finalError, "missing_key"); } catch {}
      return { ok: false, error: finalError, failureReason: "missing_key", retryAvailable, retryCount: 0 };
    }

    // Non-retryable, non-missing-key path — fail immediately, retry-eligible
    // (we can't tell if a manual retry will succeed; let the user try once).
    if (!cls.isRetryable) {
      const finalError = "Baseline unavailable.";
      const { retryAvailable } = await persistFailure(opts.sessionId, finalError, "unknown", 0);
      try { opts.onFailure?.(finalError, "unknown"); } catch {}
      return { ok: false, error: finalError, failureReason: "unknown", retryAvailable, retryCount: 0 };
    }

    // Retryable path — wait then auto-retry once.
    await storage.setBaselineStatus(opts.sessionId, "retrying", { lastError: errMsg.slice(0, 500) });
    const { count: retryCount } = await storage.incrementBaselineRetryCount(opts.sessionId);
    await storage.createAuditLog({
      sessionId: opts.sessionId,
      action: "baseline_auto_retry",
      details: { retryCount, firstError: errMsg.slice(0, 500), callSite: opts.callSite },
    }).catch(() => {});

    // kill-switch: BENCH_DISABLE_RETRY_BACKOFF — see benchmarks/CONTRACT.md
    const backoffAttempt = retryCount - 1; // 0-indexed: first auto-retry = attempt 0
    const backoffMs = benchKillSwitches.retryBackoffDisabled
      ? 0
      : Math.min(1000 * Math.pow(2, backoffAttempt), 8000);
    await storage.createAuditLog({
      sessionId: opts.sessionId,
      action: "baseline_retry_backoff_delay",
      details: { backoffMs, backoffAttempt, retryCount, disabled: benchKillSwitches.retryBackoffDisabled },
    }).catch(() => {});
    if (backoffMs > 0) {
      await new Promise<void>(resolve => setTimeout(resolve, backoffMs));
    }
    try {
      const retryResult = await callModel(callOptions);
      await persistSuccess(opts, retryResult.output, retryCount);
      return { ok: true, output: retryResult.output, retryAvailable: false, retryCount };
    } catch (retryErr: unknown) {
      const retryMsg = retryErr instanceof Error ? retryErr.message : String(retryErr);
      console.error(`[baseline-runner] Retry also failed for session ${opts.sessionId}:`, retryMsg);
      const finalError = "Baseline unavailable — temporary error, please retry.";
      const { retryAvailable } = await persistFailure(opts.sessionId, finalError, "transient", retryCount);
      try { opts.onFailure?.(finalError, "transient"); } catch {}
      return { ok: false, error: finalError, failureReason: "transient", retryAvailable, retryCount };
    }
  }
}
