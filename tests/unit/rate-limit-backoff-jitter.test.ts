/**
 * Verifies that rateLimitBackoffMs() applies upward-only jitter so that
 * concurrent sessions hitting the same rate-limit window retry at different
 * times instead of synchronising into a second burst.
 *
 * Properties tested:
 *   1. Result is always ≥ base (floor or Retry-After) — never fires too early.
 *   2. Result is always ≤ RATE_LIMIT_BACKOFF_MAX_MS — never hangs indefinitely.
 *   3. N samples across a 50-run series are not all identical — jitter is active.
 *   4. Spread covers at least a meaningful range of the [base, base+15s] window.
 */

import { describe, it, expect } from "vitest";
import {
  rateLimitBackoffMs,
  RATE_LIMIT_BACKOFF_FLOOR_MS,
  RATE_LIMIT_BACKOFF_MAX_MS,
} from "../../server/lib/runtime/retry-manager";

function makeErr(status: number, retryAfterStr?: string | null) {
  return Object.assign(new Error("rate limit"), {
    status,
    headers: retryAfterStr !== undefined ? { "retry-after": retryAfterStr } : undefined,
  });
}

describe("rateLimitBackoffMs jitter", () => {
  const SAMPLES = 60;

  it("all results ≥ RATE_LIMIT_BACKOFF_FLOOR_MS when no Retry-After", () => {
    const err = makeErr(429);
    for (let i = 0; i < SAMPLES; i++) {
      expect(rateLimitBackoffMs(err)).toBeGreaterThanOrEqual(RATE_LIMIT_BACKOFF_FLOOR_MS);
    }
  });

  it("all results ≤ RATE_LIMIT_BACKOFF_MAX_MS when no Retry-After", () => {
    const err = makeErr(429);
    for (let i = 0; i < SAMPLES; i++) {
      expect(rateLimitBackoffMs(err)).toBeLessThanOrEqual(RATE_LIMIT_BACKOFF_MAX_MS);
    }
  });

  it("produces varied results (jitter is active) — not all identical across 60 samples", () => {
    const err = makeErr(429);
    const seen = new Set<number>();
    for (let i = 0; i < SAMPLES; i++) {
      seen.add(rateLimitBackoffMs(err));
    }
    // 60 samples from [60000, 75000) should yield >> 1 distinct value.
    // Even a bad PRNG would produce at least 5 distinct values; require ≥2.
    expect(seen.size).toBeGreaterThan(1);
  });

  it("spread spans at least 1 s across 60 samples (jitter is meaningful)", () => {
    const err = makeErr(429);
    const vals: number[] = [];
    for (let i = 0; i < SAMPLES; i++) vals.push(rateLimitBackoffMs(err));
    expect(Math.max(...vals) - Math.min(...vals)).toBeGreaterThan(1_000);
  });

  it("respects Retry-After header: all results ≥ header value (upward-only jitter)", () => {
    const err = makeErr(429, "45");
    for (let i = 0; i < SAMPLES; i++) {
      expect(rateLimitBackoffMs(err)).toBeGreaterThanOrEqual(45_000);
    }
  });

  it("handles Retry-After=0 gracefully — falls back to RATE_LIMIT_BACKOFF_FLOOR_MS", () => {
    const err = makeErr(429, "0");
    for (let i = 0; i < 20; i++) {
      expect(rateLimitBackoffMs(err)).toBeGreaterThanOrEqual(RATE_LIMIT_BACKOFF_FLOOR_MS);
    }
  });

  it("handles malformed Retry-After ('bogus') — falls back to RATE_LIMIT_BACKOFF_FLOOR_MS", () => {
    const err = makeErr(429, "bogus");
    for (let i = 0; i < 20; i++) {
      expect(rateLimitBackoffMs(err)).toBeGreaterThanOrEqual(RATE_LIMIT_BACKOFF_FLOOR_MS);
    }
  });

  it("handles null Retry-After — falls back to RATE_LIMIT_BACKOFF_FLOOR_MS", () => {
    const err = makeErr(429, null);
    for (let i = 0; i < 20; i++) {
      expect(rateLimitBackoffMs(err)).toBeGreaterThanOrEqual(RATE_LIMIT_BACKOFF_FLOOR_MS);
    }
  });

  it("caps at RATE_LIMIT_BACKOFF_MAX_MS even when Retry-After is near the ceiling", () => {
    // 80s Retry-After + 15s max jitter = 95s, which exceeds the 90s cap.
    const err = makeErr(429, "80");
    for (let i = 0; i < SAMPLES; i++) {
      expect(rateLimitBackoffMs(err)).toBeLessThanOrEqual(RATE_LIMIT_BACKOFF_MAX_MS);
    }
  });
});
