/**
 * Verifies that the typed 429 errors thrown by Anthropic and Gemini provider
 * adapters are correctly recognised by retry-manager's isRateLimitError() and
 * rateLimitBackoffMs(), and that untyped (old-style) 429 error messages are NOT
 * recognised as rate-limit errors (so any regression is immediately visible).
 *
 * These tests are pure — no HTTP calls, no imports of provider files.  They
 * validate the contract that the provider adapters must satisfy when they throw.
 */

import { describe, it, expect } from "vitest";
import {
  isRateLimitError,
  rateLimitBackoffMs,
  RATE_LIMIT_BACKOFF_FLOOR_MS,
  RATE_LIMIT_BACKOFF_MAX_MS,
} from "../../server/lib/runtime/retry-manager";

/**
 * Replicates the `Object.assign(new Error(msg), { status, headers })` pattern
 * that Anthropic and Gemini providers now use when they hit a 429.
 */
function makeProviderRateLimitError(retryAfterStr: string | null) {
  const msg = `Provider rate limited (429)${retryAfterStr ? ` — retry after ${retryAfterStr}s` : ""}`;
  return Object.assign(new Error(msg), {
    status: 429,
    headers: { "retry-after": retryAfterStr },
  });
}

describe("Provider 429 typed error → retry-manager contract", () => {
  // ── isRateLimitError ─────────────────────────────────────────────────────

  it("isRateLimitError returns true for a typed error with status=429 (Retry-After present)", () => {
    expect(isRateLimitError(makeProviderRateLimitError("60"))).toBe(true);
  });

  it("isRateLimitError returns true for a typed error with status=429 (Retry-After absent)", () => {
    expect(isRateLimitError(makeProviderRateLimitError(null))).toBe(true);
  });

  it("isRateLimitError returns false for an untyped plain Error (old provider behaviour)", () => {
    // The old Anthropic/Gemini throw was: new Error("rate limit exceeded. Please try again later.")
    // with no .status field.  Verify the regression guard.
    expect(isRateLimitError(new Error("Anthropic rate limit exceeded. Please try again later."))).toBe(false);
    expect(isRateLimitError(new Error("Gemini rate limit exceeded. Please try again later."))).toBe(false);
  });

  it("isRateLimitError returns false for a 5xx error", () => {
    expect(isRateLimitError(Object.assign(new Error("Server error"), { status: 503 }))).toBe(false);
  });

  it("isRateLimitError returns false for null / non-object", () => {
    expect(isRateLimitError(null)).toBe(false);
    expect(isRateLimitError(undefined)).toBe(false);
    expect(isRateLimitError("rate limit")).toBe(false);
  });

  // ── rateLimitBackoffMs reads Retry-After from typed provider error ────────

  it("rateLimitBackoffMs uses Retry-After header from typed provider error (45s → ≥45 000 ms)", () => {
    const err = makeProviderRateLimitError("45");
    for (let i = 0; i < 30; i++) {
      const ms = rateLimitBackoffMs(err);
      // upward-only jitter: never below the Retry-After value
      expect(ms).toBeGreaterThanOrEqual(45_000);
      expect(ms).toBeLessThanOrEqual(RATE_LIMIT_BACKOFF_MAX_MS);
    }
  });

  it("rateLimitBackoffMs falls back to RATE_LIMIT_BACKOFF_FLOOR_MS when Retry-After is null", () => {
    const err = makeProviderRateLimitError(null);
    for (let i = 0; i < 30; i++) {
      const ms = rateLimitBackoffMs(err);
      expect(ms).toBeGreaterThanOrEqual(RATE_LIMIT_BACKOFF_FLOOR_MS);
      expect(ms).toBeLessThanOrEqual(RATE_LIMIT_BACKOFF_MAX_MS);
    }
  });

  it("rateLimitBackoffMs caps at RATE_LIMIT_BACKOFF_MAX_MS even with jitter", () => {
    // Retry-After=80s is near the ceiling (max=90s); jitter must not exceed it.
    const err = makeProviderRateLimitError("80");
    for (let i = 0; i < 100; i++) {
      expect(rateLimitBackoffMs(err)).toBeLessThanOrEqual(RATE_LIMIT_BACKOFF_MAX_MS);
    }
  });
});
