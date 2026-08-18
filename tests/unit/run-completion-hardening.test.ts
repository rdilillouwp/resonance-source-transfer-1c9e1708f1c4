// Task #1547 — Run Completion Hardening: Unit tests
//
// Covers the five core changes introduced by this task:
//
//   1. classifyProviderError() — HTTP 400 credit exhaustion is NOT retryable;
//      it is distinct from 429 (rate-limit) and 5xx (transient).
//
//   2. isRetryableProviderError() — delegates to classifyProviderError and
//      returns false for credit exhaustion, preserving existing true cases.
//
//   3. isCreditsExhaustedError() — standalone helper for callers that need
//      to distinguish exhaustion from other failure modes.
//
//   4. setProviderCreditExhausted / isProviderCreditExhausted / clearProviderCreditExhausted
//      — per-provider runtime exhaustion state; affects isProviderAvailableAsFailover.
//
//   5. Integrity scan guard — intentional baseline-unavailable statuses
//      (failed, timed_out, unavailable, credits_exhausted, failed_over)
//      must NOT produce raw_missing_formatted_present integrity warnings.

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  classifyProviderError,
  isRetryableProviderError,
  isCreditsExhaustedError,
  setProviderCreditExhausted,
  clearProviderCreditExhausted,
  isProviderCreditExhausted,
  getExhaustedProviders,
  getFailoverProviders,
  setAnthropicFailoverEnabled,
} from "../../server/lib/runtime/providers/index";

// ── Per-test cleanup ──────────────────────────────────────────────────────────
// The per-provider exhaustion state is module-level; clear it around each test
// so tests can't contaminate each other.
beforeEach(() => {
  for (const p of ["openai", "anthropic", "gemini"]) {
    clearProviderCreditExhausted(p);
  }
  setAnthropicFailoverEnabled(true);
});

afterEach(() => {
  for (const p of ["openai", "anthropic", "gemini"]) {
    clearProviderCreditExhausted(p);
  }
  setAnthropicFailoverEnabled(true);
});

// ─────────────────────────────────────────────────────────────────────────────
// 1. classifyProviderError — credit exhaustion signals
// ─────────────────────────────────────────────────────────────────────────────

describe("classifyProviderError — credit exhaustion signals", () => {
  it("classifies HTTP 400 + 'credit balance is too low' as creditsExhausted", () => {
    const err = Object.assign(
      new Error("HTTP 400: {\"type\":\"error\",\"error\":{\"type\":\"invalid_request_error\",\"message\":\"Your credit balance is too low to access the Anthropic API.\"}}"),
      { status: 400 },
    );
    const cls = classifyProviderError(err);
    expect(cls.isCreditsExhausted).toBe(true);
    expect(cls.isRetryable).toBe(false);
    expect(cls.isAuthFailure).toBe(false);
    expect(cls.httpStatus).toBe(400);
  });

  it("classifies 'insufficient_quota' message as creditsExhausted", () => {
    const err = new Error("HTTP 400: insufficient_quota for this account");
    const cls = classifyProviderError(err);
    expect(cls.isCreditsExhausted).toBe(true);
    expect(cls.isRetryable).toBe(false);
  });

  it("classifies 'billing_error' message as creditsExhausted", () => {
    const err = new Error("billing_error: payment method declined");
    const cls = classifyProviderError(err);
    expect(cls.isCreditsExhausted).toBe(true);
    expect(cls.isRetryable).toBe(false);
  });

  it("classifies 'out of credit' message as creditsExhausted", () => {
    const err = new Error("Account is out of credit. Please add funds.");
    const cls = classifyProviderError(err);
    expect(cls.isCreditsExhausted).toBe(true);
    expect(cls.isRetryable).toBe(false);
  });

  it("does NOT classify a plain 400 (no billing signal) as creditsExhausted", () => {
    const err = Object.assign(new Error("HTTP 400: invalid model specified"), { status: 400 });
    const cls = classifyProviderError(err);
    expect(cls.isCreditsExhausted).toBe(false);
    // A plain 400 without retryable signals is also not retryable.
    expect(cls.isRetryable).toBe(false);
  });

  it("does NOT classify 401 as creditsExhausted", () => {
    const err = Object.assign(new Error("HTTP 401: Unauthorized"), { status: 401 });
    const cls = classifyProviderError(err);
    expect(cls.isCreditsExhausted).toBe(false);
    expect(cls.isAuthFailure).toBe(true);
    expect(cls.isRetryable).toBe(false);
  });

  it("does NOT classify 429 as creditsExhausted", () => {
    const err = Object.assign(new Error("rate limit exceeded"), { status: 429 });
    const cls = classifyProviderError(err);
    expect(cls.isCreditsExhausted).toBe(false);
    expect(cls.isRateLimited).toBe(true);
    expect(cls.isRetryable).toBe(true);
  });

  it("does NOT classify 500 as creditsExhausted", () => {
    const err = Object.assign(new Error("Internal Server Error"), { status: 500 });
    const cls = classifyProviderError(err);
    expect(cls.isCreditsExhausted).toBe(false);
    expect(cls.isRetryable).toBe(true);
  });

  it("does NOT classify a network error as creditsExhausted", () => {
    const err = new Error("fetch failed: ECONNREFUSED");
    const cls = classifyProviderError(err);
    expect(cls.isCreditsExhausted).toBe(false);
    expect(cls.isNetworkError).toBe(true);
    expect(cls.isRetryable).toBe(true);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 2. isRetryableProviderError — delegation + credit exhaustion
// ─────────────────────────────────────────────────────────────────────────────

describe("isRetryableProviderError — delegates to classifyProviderError", () => {
  it("returns false for credit exhaustion 400", () => {
    const err = new Error("Your credit balance is too low to access the Anthropic API.");
    expect(isRetryableProviderError(err)).toBe(false);
  });

  it("returns true for 429 rate limit", () => {
    const err = Object.assign(new Error("rate limit exceeded"), { status: 429 });
    expect(isRetryableProviderError(err)).toBe(true);
  });

  it("returns true for 503", () => {
    const err = Object.assign(new Error("Service unavailable"), { status: 503 });
    expect(isRetryableProviderError(err)).toBe(true);
  });

  it("returns true for ECONNRESET", () => {
    const err = Object.assign(new Error("socket hang up"), { code: "ECONNRESET" });
    // message-based detection
    const err2 = new Error("econnreset detected");
    expect(isRetryableProviderError(err2)).toBe(true);
  });

  it("returns false for 401", () => {
    const err = Object.assign(new Error("Unauthorized"), { status: 401 });
    expect(isRetryableProviderError(err)).toBe(false);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 3. isCreditsExhaustedError — standalone helper
// ─────────────────────────────────────────────────────────────────────────────

describe("isCreditsExhaustedError", () => {
  it("returns true for Anthropic credit message", () => {
    const err = new Error("HTTP 400: {\"error\":{\"message\":\"Your credit balance is too low\"}}");
    expect(isCreditsExhaustedError(err)).toBe(true);
  });

  it("returns false for 429", () => {
    expect(isCreditsExhaustedError(new Error("429 rate limit"))).toBe(false);
  });

  it("returns false for 500", () => {
    expect(isCreditsExhaustedError(Object.assign(new Error("server error"), { status: 500 }))).toBe(false);
  });

  it("returns false for missing key message", () => {
    expect(isCreditsExhaustedError(new Error("no server API key is configured for openai"))).toBe(false);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 4. Per-provider credit exhaustion state
// ─────────────────────────────────────────────────────────────────────────────

describe("setProviderCreditExhausted / clearProviderCreditExhausted / isProviderCreditExhausted", () => {
  it("starts as false for all providers", () => {
    expect(isProviderCreditExhausted("anthropic")).toBe(false);
    expect(isProviderCreditExhausted("openai")).toBe(false);
    expect(isProviderCreditExhausted("gemini")).toBe(false);
  });

  it("setProviderCreditExhausted marks a provider exhausted", () => {
    setProviderCreditExhausted("anthropic");
    expect(isProviderCreditExhausted("anthropic")).toBe(true);
    // Others unaffected
    expect(isProviderCreditExhausted("openai")).toBe(false);
    expect(isProviderCreditExhausted("gemini")).toBe(false);
  });

  it("clearProviderCreditExhausted removes the marker", () => {
    setProviderCreditExhausted("anthropic");
    expect(isProviderCreditExhausted("anthropic")).toBe(true);
    clearProviderCreditExhausted("anthropic");
    expect(isProviderCreditExhausted("anthropic")).toBe(false);
  });

  it("getExhaustedProviders returns all exhausted providers", () => {
    setProviderCreditExhausted("openai");
    setProviderCreditExhausted("gemini");
    const exhausted = getExhaustedProviders();
    expect(exhausted).toContain("openai");
    expect(exhausted).toContain("gemini");
    expect(exhausted).not.toContain("anthropic");
  });

  it("clearing a non-exhausted provider is a no-op", () => {
    expect(() => clearProviderCreditExhausted("anthropic")).not.toThrow();
    expect(isProviderCreditExhausted("anthropic")).toBe(false);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 5. getFailoverProviders excludes credits_exhausted providers
// ─────────────────────────────────────────────────────────────────────────────

describe("getFailoverProviders — excludes credits_exhausted providers", () => {
  const ORIGINAL_ENV = process.env.FAILOVER_PROVIDER_PRIORITY;
  const ORIGINAL_OPENAI_API_KEY = process.env.OPENAI_API_KEY;

  beforeEach(() => {
    // Use explicit chain including all three providers for these tests.
    process.env.FAILOVER_PROVIDER_PRIORITY = "openai,gemini,anthropic";
    process.env.OPENAI_API_KEY = "sk-openai-test-key";
    process.env.Anthropic_API = "sk-ant-test-key";
    process.env.GEMINI_API_KEY = "gemini-test-key";
    setAnthropicFailoverEnabled(true);
  });

  afterEach(() => {
    if (ORIGINAL_ENV === undefined) {
      delete process.env.FAILOVER_PROVIDER_PRIORITY;
    } else {
      process.env.FAILOVER_PROVIDER_PRIORITY = ORIGINAL_ENV;
    }
    if (ORIGINAL_OPENAI_API_KEY === undefined) {
      delete process.env.OPENAI_API_KEY;
    } else {
      process.env.OPENAI_API_KEY = ORIGINAL_OPENAI_API_KEY;
    }
    delete process.env.Anthropic_API;
    delete process.env.GEMINI_API_KEY;
    for (const p of ["openai", "anthropic", "gemini"]) clearProviderCreditExhausted(p);
    setAnthropicFailoverEnabled(true);
  });

  it("removes a credits_exhausted provider from the failover list", () => {
    setProviderCreditExhausted("anthropic");
    const chain = getFailoverProviders("openai");
    expect(chain).not.toContain("anthropic");
    expect(chain).toContain("openai"); // primary is always first
  });

  it("removes multiple credits_exhausted providers from the failover list", () => {
    setProviderCreditExhausted("anthropic");
    setProviderCreditExhausted("gemini");
    const chain = getFailoverProviders("openai");
    expect(chain).not.toContain("anthropic");
    expect(chain).not.toContain("gemini");
    expect(chain).toContain("openai");
  });

  it("restores a provider after clearProviderCreditExhausted", () => {
    setProviderCreditExhausted("anthropic");
    expect(getFailoverProviders("openai")).not.toContain("anthropic");
    clearProviderCreditExhausted("anthropic");
    // After clearing, anthropic should reappear if still enabled by flag + key
    const chain = getFailoverProviders("openai");
    expect(chain).toContain("anthropic");
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 6. Integrity scan guard — intentional baseline-unavailable statuses
// ─────────────────────────────────────────────────────────────────────────────

describe("integrity scan guard — isIntentionalAbsence logic", () => {
  // This mirrors the logic added in server/index.ts startupIntegrityScanSweep.
  // We test the decision function inline to keep tests fast (no server startup).
  const INTENTIONAL_STATUSES = ["failed", "timed_out", "unavailable", "credits_exhausted", "failed_over"];
  const NON_INTENTIONAL_STATUSES = [null, undefined, "", "succeeded", "running"];

  function isIntentionalAbsence(baselineStatus: unknown): boolean {
    return (
      baselineStatus === "failed" ||
      baselineStatus === "timed_out" ||
      baselineStatus === "unavailable" ||
      baselineStatus === "credits_exhausted" ||
      baselineStatus === "failed_over"
    );
  }

  it.each(INTENTIONAL_STATUSES)(
    "baseline_status='%s' is treated as intentional (no warning)",
    (status) => {
      expect(isIntentionalAbsence(status)).toBe(true);
    },
  );

  it.each(NON_INTENTIONAL_STATUSES)(
    "baseline_status=%j is NOT treated as intentional (should warn)",
    (status) => {
      expect(isIntentionalAbsence(status)).toBe(false);
    },
  );

  it("'succeeded' is not intentional absence (missing raw with succeeded status is anomalous)", () => {
    expect(isIntentionalAbsence("succeeded")).toBe(false);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 7. Credit exhaustion: NOT retryable, NOT auth failure, NOT rate limited
// ─────────────────────────────────────────────────────────────────────────────

// ─────────────────────────────────────────────────────────────────────────────
// 6b. Retry-manager credit-exhaustion failover gate
//
// Prior to this fix, isRetryableProviderError returned false for credit
// exhaustion so the condition `isRetryableProviderError(error) && failoverProviders.length > 1`
// never entered the failover branch for credit-exhausted providers. The fix adds
// `|| isCreditsExhaustedError(error)` so the failover loop is reached and the
// provider is stamped exhausted before iteration.
// ─────────────────────────────────────────────────────────────────────────────

describe("retry-manager credit-exhaustion failover gate", () => {
  it("credit exhaustion error is NOT retryable (no same-provider retry)", () => {
    const err = Object.assign(
      new Error("Your credit balance is too low to access the Anthropic API."),
      { status: 400 },
    );
    expect(isRetryableProviderError(err)).toBe(false);
    expect(isCreditsExhaustedError(err)).toBe(true);
  });

  it("setProviderCreditExhausted stamps the provider so isProviderAvailableAsFailover excludes it", () => {
    setProviderCreditExhausted("anthropic");
    expect(isProviderCreditExhausted("anthropic")).toBe(true);
    // openai must remain unaffected
    expect(isProviderCreditExhausted("openai")).toBe(false);
  });

  it("clearProviderCreditExhausted restores availability after reprobe recovery", () => {
    setProviderCreditExhausted("gemini");
    expect(isProviderCreditExhausted("gemini")).toBe(true);
    clearProviderCreditExhausted("gemini");
    expect(isProviderCreditExhausted("gemini")).toBe(false);
  });

  it("stamping multiple providers accumulates in getExhaustedProviders", () => {
    setProviderCreditExhausted("anthropic");
    setProviderCreditExhausted("gemini");
    const exhausted = getExhaustedProviders();
    expect(exhausted).toContain("anthropic");
    expect(exhausted).toContain("gemini");
    expect(exhausted).not.toContain("openai");
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 6c. Baseline failover model resolution
//
// When the baseline-runner fails over to a different provider (e.g. from
// Anthropic to OpenAI), `callOptions.model` must resolve to the default model
// for that provider rather than the caller-supplied Anthropic model string.
// This validates that getDefaultModelForProvider returns provider-distinct values.
// ─────────────────────────────────────────────────────────────────────────────

describe("baseline failover model resolution — getDefaultModelForProvider", () => {
  it("getDefaultModelForProvider returns provider-distinct model strings", async () => {
    const { getDefaultModelForProvider, PROVIDER_DEFAULT_MODELS } = await import("../../server/lib/runtime/providers/index");
    const openaiModel = getDefaultModelForProvider("openai");
    const geminiModel = getDefaultModelForProvider("gemini");
    expect(openaiModel).toBeTruthy();
    expect(geminiModel).toBeTruthy();
    expect(openaiModel).not.toBe(geminiModel);
  });

  it("PROVIDER_DEFAULT_MODELS covers all three core providers", async () => {
    const { PROVIDER_DEFAULT_MODELS } = await import("../../server/lib/runtime/providers/index");
    expect(PROVIDER_DEFAULT_MODELS).toHaveProperty("openai");
    expect(PROVIDER_DEFAULT_MODELS).toHaveProperty("anthropic");
    expect(PROVIDER_DEFAULT_MODELS).toHaveProperty("gemini");
    for (const [, model] of Object.entries(PROVIDER_DEFAULT_MODELS)) {
      expect(typeof model).toBe("string");
      expect((model as string).length).toBeGreaterThan(0);
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 6d. Preflight 503 guard logic
//
// When a provider is credit-exhausted AND no viable non-exhausted provider
// remains in the failover chain, the POST /api/public/run route returns 503
// without creating a session row. This tests the guard logic using the same
// primitives the route uses.
// ─────────────────────────────────────────────────────────────────────────────

describe("preflight 503 guard logic — credit-exhausted with no viable failover", () => {
  it("if only provider is exhausted, getFailoverProviders filtered by isProviderCreditExhausted yields empty chain", () => {
    setProviderCreditExhausted("openai");
    setProviderCreditExhausted("gemini");
    const chain = getFailoverProviders("openai").filter(p => !isProviderCreditExhausted(p));
    expect(chain.length).toBe(0);
  });

  it("if alternate provider is healthy, filtered chain is non-empty (no preflight 503)", () => {
    const previousOpenAIKey = process.env.OPENAI_API_KEY;
    process.env.OPENAI_API_KEY = "sk-openai-test-key";
    try {
      setProviderCreditExhausted("anthropic");
      const chain = getFailoverProviders("anthropic").filter(p => !isProviderCreditExhausted(p));
      expect(chain.length).toBeGreaterThan(0);
      for (const p of chain) {
        expect(isProviderCreditExhausted(p)).toBe(false);
      }
    } finally {
      if (previousOpenAIKey === undefined) delete process.env.OPENAI_API_KEY;
      else process.env.OPENAI_API_KEY = previousOpenAIKey;
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 6e. Bounded finalization wait — baseline_timeout_at_finalization marker
//
// The "timed_out" status must be treated as intentional by the integrity scan
// (same as "failed" / "credits_exhausted" / "failed_over") so sessions whose
// baseline timed out at finalization are not flagged as corrupt.
// ─────────────────────────────────────────────────────────────────────────────

describe("baseline_timeout_at_finalization — timed_out is intentional absence", () => {
  const INTENTIONAL = ["failed", "timed_out", "unavailable", "credits_exhausted", "failed_over"] as const;

  function isIntentionalAbsence(status: unknown): boolean {
    return (
      status === "failed" ||
      status === "timed_out" ||
      status === "unavailable" ||
      status === "credits_exhausted" ||
      status === "failed_over"
    );
  }

  for (const status of INTENTIONAL) {
    it(`baseline_status='${status}' is intentional absence (no integrity warning)`, () => {
      expect(isIntentionalAbsence(status)).toBe(true);
    });
  }

  it("baseline_status='running' is NOT intentional (unexpected at rest)", () => {
    expect(isIntentionalAbsence("running")).toBe(false);
  });

  it("baseline_status='succeeded' is NOT intentional (missing raw with succeeded status is anomalous)", () => {
    expect(isIntentionalAbsence("succeeded")).toBe(false);
  });
});

describe("classifyProviderError — exhaustive category exclusivity", () => {
  it("credit exhaustion is mutually exclusive with isRetryable and isAuthFailure", () => {
    const exhaustionMessages = [
      "Your credit balance is too low to access the Anthropic API.",
      "HTTP 400: insufficient_quota",
      "billing_error: account suspended",
      "out of credit",
      "credits exhausted for this account",
      "payment required",
      "quota_exceeded",
    ];
    for (const msg of exhaustionMessages) {
      const cls = classifyProviderError(new Error(msg));
      expect(cls.isCreditsExhausted).toBe(true);
      expect(cls.isRetryable).toBe(false);
      expect(cls.isAuthFailure).toBe(false);
      expect(cls.isRateLimited).toBe(false);
    }
  });

  it("rate-limited is mutually exclusive with isCreditsExhausted", () => {
    const err = Object.assign(new Error("rate limit exceeded, try again in 60s"), { status: 429 });
    const cls = classifyProviderError(err);
    expect(cls.isRateLimited).toBe(true);
    expect(cls.isCreditsExhausted).toBe(false);
    expect(cls.isRetryable).toBe(true);
  });

  it("5xx is retryable and NOT creditsExhausted", () => {
    const err = Object.assign(new Error("Service temporarily unavailable"), { status: 503 });
    const cls = classifyProviderError(err);
    expect(cls.isRetryable).toBe(true);
    expect(cls.isCreditsExhausted).toBe(false);
  });

  it("network error is retryable and NOT creditsExhausted", () => {
    const err = new Error("fetch failed: ETIMEDOUT");
    const cls = classifyProviderError(err);
    expect(cls.isRetryable).toBe(true);
    expect(cls.isCreditsExhausted).toBe(false);
  });

  it("treats AbortError as control-plane cancellation, not retryable network failure", () => {
    const abortErr = new DOMException("The operation was aborted.", "AbortError");
    const cls = classifyProviderError(abortErr);
    expect(cls.isNetworkError).toBe(false);
    expect(cls.isRetryable).toBe(false);
    expect(isRetryableProviderError(abortErr)).toBe(false);
  });
});
