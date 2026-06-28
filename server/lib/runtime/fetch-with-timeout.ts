// Task #1104 — Codebase-wide hang and watchdog audit.
//
// Reusable wrapper around `fetch()` that:
//   1. Imposes a hard wall-clock ceiling via AbortController + setTimeout.
//   2. Optionally composes a caller-supplied AbortSignal (so upstream
//      cancellation — e.g. a synthesis rung wall-clock kill or watchdog
//      lease reap — propagates into the underlying fetch).
//   3. Logs a clear `[<label>] TIMEOUT after <ms>ms` line when the
//      ceiling fires, so production stack traces have actionable context.
//   4. Throws a labelled `Error` on timeout so callers can distinguish
//      "we cancelled this" from "the network layer cancelled it".
//
// This module exists because production run #93 hung on a raw
// `await fetch(...)` with no signal and no timeout. The task #1104
// audit flagged the same shape across PayPal, Anthropic (BYOK),
// Gemini, OAuth, IP lookup, and several internal clients. All those
// sites are progressively migrated to this wrapper.
//
// Defaults are intentionally conservative — see the per-call-site
// constants in the consumers (`paypal-service.ts`, `anthropic.ts`,
// `gemini.ts`, `auth-routes.ts`).

/**
 * SSRF denylist: returns true if the hostname maps to an RFC 1918 private
 * address, loopback, or link-local range. This is a hostname-level check;
 * it does NOT perform post-DNS-resolution IP validation (which would require
 * a custom DNS resolver). It covers the common SSRF vectors for
 * user-supplied endpoints (e.g. BYOK provider URLs, webhook targets).
 */
function _isBlockedHostname(url: string): boolean {
  try {
    const { hostname } = new URL(url);
    if (hostname === "localhost") return true;
    if (hostname === "::1") return true;
    if (/^127\./.test(hostname)) return true;          // 127.0.0.0/8
    if (/^10\./.test(hostname)) return true;           // 10.0.0.0/8
    if (/^172\.(1[6-9]|2\d|3[01])\./.test(hostname)) return true; // 172.16.0.0/12
    if (/^192\.168\./.test(hostname)) return true;     // 192.168.0.0/16
    if (/^169\.254\./.test(hostname)) return true;     // 169.254.0.0/16 (AWS/GCP metadata)
    if (/^0\./.test(hostname)) return true;            // 0.0.0.0/8
    if (/^[fF][cCdD]/.test(hostname)) return true;    // IPv6 ULA fc00::/7
    if (/^[fF][eE][89aAbB]/.test(hostname)) return true; // IPv6 link-local fe80::/10
    return false;
  } catch {
    return true; // unparseable URL → deny by default
  }
}

export class FetchTimeoutError extends Error {
  constructor(public readonly label: string, public readonly timeoutMs: number) {
    super(`[${label}] fetch timed out after ${timeoutMs}ms`);
    this.name = "FetchTimeoutError";
  }
}

export interface FetchWithTimeoutOptions {
  /** Hard wall-clock budget in ms. Required — no implicit default. */
  timeoutMs: number;
  /** Short label used in the abort log line. e.g. `paypal:create-order`. */
  label: string;
  /** Optional caller signal composed into the internal controller. */
  externalSignal?: AbortSignal;
}

export async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  opts: FetchWithTimeoutOptions,
): Promise<Response> {
  const { timeoutMs, label, externalSignal } = opts;

  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  let detachExternal: (() => void) | null = null;
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      const onAbort = () => controller.abort();
      externalSignal.addEventListener("abort", onAbort, { once: true });
      detachExternal = () => externalSignal.removeEventListener("abort", onAbort);
    }
  }

  if (_isBlockedHostname(url)) {
    clearTimeout(timer);
    if (detachExternal) detachExternal();
    throw new Error(`[${label}] SSRF denylist: request to private/loopback address blocked (${new URL(url).hostname})`);
  }

  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    return response;
  } catch (err: unknown) {
    if (timedOut) {
      console.warn(`[${label}] TIMEOUT after ${timeoutMs}ms`);
      throw new FetchTimeoutError(label, timeoutMs);
    }
    if (controller.signal.aborted && externalSignal?.aborted) {
      // Caller-driven abort (rung kill / watchdog reap). Propagate as-is
      // so the caller's own error message takes precedence.
      throw err;
    }
    throw err;
  } finally {
    clearTimeout(timer);
    if (detachExternal) detachExternal();
  }
}

/**
 * Convenience wrapper for "send this and tell me whether it actually
 * resolved within budget" — converts the FetchTimeoutError into a
 * boolean for call sites that don't need to surface the response.
 */
export async function tryFetchWithinBudget(
  url: string,
  init: RequestInit,
  opts: FetchWithTimeoutOptions,
): Promise<{ ok: true; response: Response } | { ok: false; error: Error }> {
  try {
    const response = await fetchWithTimeout(url, init, opts);
    return { ok: true, response };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err : new Error(String(err)) };
  }
}
