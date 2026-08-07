/**
 * Task #2464 — Provider-aware retry rotation.
 *
 * Tests for isQuotaExhaustedError and the quota-exhaustion fast-fail path
 * inside executeWithRetry. Quota-exhausted 429s are non-transient: the retry
 * manager must:
 *   1. Immediately classify them as non-transient (trip circuit breaker).
 *   2. Mark the provider as credit-exhausted.
 *   3. Emit a `provider_quota_exhausted` structured audit event.
 *   4. NOT retry on the same provider.
 *   5. Allow Anthropic failover (treating quota exhaustion like credit exhaustion).
 *   6. For ordinary (non-quota) 429s: call rateLimitBackoffMs (Retry-After aware)
 *      and retry on the same provider.
 *   7. For transient OpenAI 429s: NOT fail over to Anthropic.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const callModelMock = vi.fn();
const validatePhaseOutputMock = vi.fn();
const checkHardlockConditionsMock = vi.fn();
const logSessionEventMock = vi.fn().mockResolvedValue(undefined);
const logTelemetryEventMock = vi.fn().mockResolvedValue(undefined);
const logRetryMock = vi.fn().mockResolvedValue(undefined);
const logSecurityViolationMock = vi.fn().mockResolvedValue(undefined);
const storageGetSessionMock = vi.fn().mockResolvedValue(null);
const storageUpdatePhaseExecutionMock = vi.fn().mockResolvedValue(undefined);
const storageUpdateSessionAdaptiveIntelligenceMock = vi.fn().mockResolvedValue(undefined);
const isRetryableProviderErrorMock = vi.fn();
const setProviderCreditExhaustedMock = vi.fn();
const isProviderCreditExhaustedMock = vi.fn().mockReturnValue(false);
const getFailoverProvidersMock = vi.fn().mockReturnValue(["openai"]);
const isSessionAnthropicBudgetExhaustedMock = vi.fn().mockReturnValue(false);
const incrementSessionAnthropicFailoverMock = vi.fn();
const incrementDailyAnthropicFailoverMock = vi.fn();

vi.mock("../../server/lib/runtime/providers", async () => {
  const actual = await vi.importActual<typeof import("../../server/lib/runtime/providers")>(
    "../../server/lib/runtime/providers",
  );
  return {
    ...actual,
    callModel: (...args: unknown[]) => callModelMock(...args),
    getFailoverProviders: (...args: unknown[]) => getFailoverProvidersMock(...args),
    isRetryableProviderError: (...args: unknown[]) => isRetryableProviderErrorMock(...args),
    setProviderCreditExhausted: (...args: unknown[]) => setProviderCreditExhaustedMock(...args),
    isProviderCreditExhausted: (...args: unknown[]) => isProviderCreditExhaustedMock(...args),
    isSessionAnthropicBudgetExhausted: (...args: unknown[]) => isSessionAnthropicBudgetExhaustedMock(...args),
    incrementSessionAnthropicFailover: (...args: unknown[]) => incrementSessionAnthropicFailoverMock(...args),
    incrementDailyAnthropicFailover: (...args: unknown[]) => incrementDailyAnthropicFailoverMock(...args),
  };
});

vi.mock("../../server/lib/runtime/validators", async () => {
  const actual = await vi.importActual<typeof import("../../server/lib/runtime/validators")>(
    "../../server/lib/runtime/validators",
  );
  return {
    ...actual,
    validatePhaseOutput: (...args: unknown[]) => validatePhaseOutputMock(...args),
  };
});

vi.mock("../../server/lib/runtime/hardlock-manager", () => ({
  checkHardlockConditions: (...args: unknown[]) => checkHardlockConditionsMock(...args),
}));

vi.mock("../../server/lib/runtime/audit-logger", () => ({
  logRetry: (...args: unknown[]) => logRetryMock(...args),
  logSecurityViolation: (...args: unknown[]) => logSecurityViolationMock(...args),
  logTelemetryEvent: (...args: unknown[]) => logTelemetryEventMock(...args),
  logSessionEvent: (...args: unknown[]) => logSessionEventMock(...args),
}));

vi.mock("../../server/storage", () => ({
  storage: {
    getSession: (...args: unknown[]) => storageGetSessionMock(...args),
    updatePhaseExecution: (...args: unknown[]) => storageUpdatePhaseExecutionMock(...args),
    updateSessionAdaptiveIntelligence: (...args: unknown[]) => storageUpdateSessionAdaptiveIntelligenceMock(...args),
    tryClaimFinalization: vi.fn(async () => true),
    clearFinalizationClaim: vi.fn(async () => {}),
    mergeRoutingDecisionTrace: vi.fn(async () => {}),
    reclaimStaleFinalization: vi.fn(async () => 0),
    touchLastPhaseCompleted: vi.fn().mockResolvedValue(undefined),
    updateSessionPhaseRoute: vi.fn().mockResolvedValue(undefined),
  },
}));

import {
  executeWithRetry,
  isQuotaExhaustedError,
  resetProviderCircuitBreakersForTest,
} from "../../server/lib/runtime/retry-manager";
import type { PhaseDefinition, PhaseExecutionContext } from "../../server/lib/runtime/types";

function makePhase(overrides: Partial<PhaseDefinition> = {}): PhaseDefinition {
  return {
    id: "phase_1",
    name: "Test Phase",
    order: 1,
    description: "test",
    requiredInputs: [],
    requiredOutputs: [],
    requiredHeadings: [],
    forbiddenPatterns: [],
    repassTriggers: [],
    retryLimit: 2,
    retryStrategy: "rehydrate_then_repair",
    moduleType: "cognition",
    moduleOwner: "model",
    retryPolicy: { maxAttempts: 3, strategy: "rehydrate_then_repair" },
    hardlockTriggers: [],
    validators: [],
    nextPhaseIds: [],
    ...overrides,
  };
}

function makeCtx(phase: PhaseDefinition, overrides: Partial<PhaseExecutionContext> = {}): PhaseExecutionContext {
  return {
    sessionId: 999_001,
    phaseDefinition: phase,
    phaseIndex: 0,
    provider: "openai",
    model: "gpt-test",
    userInput: "Should I take the new job?",
    priorOutputs: {},
    inputContentType: "factual",
    routeProfile: "express",
    ...overrides,
  };
}

function makeQuotaError(msg = "You have exceeded your current quota, please check your plan and billing details."): Error {
  const e = new Error(msg);
  (e as unknown as Record<string, unknown>).status = 429;
  return e;
}

function makeOrdinaryRateLimitError(): Error {
  const e = new Error("Rate limit exceeded. Please retry after 30 seconds.");
  (e as unknown as Record<string, unknown>).status = 429;
  (e as unknown as Record<string, unknown>).headers = { "retry-after": "30" };
  return e;
}

const PASS_VALIDATION = {
  phaseId: "phase_1",
  passed: true,
  hardlocked: false,
  rules: [],
  summary: "ok",
  corrections: [],
};

const FAIL_VALIDATION = {
  phaseId: "phase_1",
  passed: false,
  hardlocked: false,
  rules: [],
  summary: "failed",
  corrections: ["content failure"],
};

const SUCCESS_CALL = {
  output: "BOTTOM LINE: Take the job.\n\nRATIONALE: Strong growth trajectory.",
  promptTokens: 15,
  completionTokens: 12,
  model: "gpt-test",
  finishReason: "stop",
  providerRequestId: "req_ok",
};

beforeEach(() => {
  resetProviderCircuitBreakersForTest();
  callModelMock.mockReset();
  validatePhaseOutputMock.mockReset();
  checkHardlockConditionsMock.mockReset();
  logSessionEventMock.mockClear();
  logTelemetryEventMock.mockClear();
  logRetryMock.mockClear();
  storageGetSessionMock.mockReset().mockResolvedValue(null);
  storageUpdatePhaseExecutionMock.mockReset().mockResolvedValue(undefined);
  storageUpdateSessionAdaptiveIntelligenceMock.mockReset().mockResolvedValue(undefined);
  isRetryableProviderErrorMock.mockReset();
  setProviderCreditExhaustedMock.mockReset();
  isProviderCreditExhaustedMock.mockReturnValue(false);
  getFailoverProvidersMock.mockReset().mockReturnValue(["openai"]);
  isSessionAnthropicBudgetExhaustedMock.mockReturnValue(false);
  incrementSessionAnthropicFailoverMock.mockReset();
  incrementDailyAnthropicFailoverMock.mockReset();
  checkHardlockConditionsMock.mockReturnValue({ shouldHardlock: false });
  process.env.BENCH_DISABLE_RETRY_BACKOFF = "1";
});

afterEach(() => {
  vi.restoreAllMocks();
  delete process.env.BENCH_DISABLE_RETRY_BACKOFF;
});

describe("isQuotaExhaustedError", () => {
  it("returns true for 429 with 'exceeded your current quota' in top-level message", () => {
    const e = makeQuotaError("You have exceeded your current quota, please check your plan.");
    expect(isQuotaExhaustedError(e)).toBe(true);
  });

  it("returns true for 429 with 'billing_hard_limit_reached' in top-level message", () => {
    const e = makeQuotaError("billing_hard_limit_reached: your account has hit the hard limit");
    expect(isQuotaExhaustedError(e)).toBe(true);
  });

  it("returns true for 429 with 'quota_exceeded' in top-level message", () => {
    const e = makeQuotaError("quota_exceeded for model gpt-4o");
    expect(isQuotaExhaustedError(e)).toBe(true);
  });

  it("returns true when quota string is in nested .error.message field (structured payload)", () => {
    const e = new Error("Request failed with status 429");
    (e as unknown as Record<string, unknown>).status = 429;
    (e as unknown as Record<string, unknown>).error = {
      message: "You have exceeded your current quota, please check your plan and billing details.",
      type: "insufficient_quota",
      code: "insufficient_quota",
    };
    expect(isQuotaExhaustedError(e)).toBe(true);
  });

  it("returns true when quota string is in nested .body.error.message field", () => {
    const e = new Error("API error 429");
    (e as unknown as Record<string, unknown>).status = 429;
    (e as unknown as Record<string, unknown>).body = {
      error: {
        message: "billing_hard_limit_reached: account billing limit exceeded",
        type: "billing_limit",
      },
    };
    expect(isQuotaExhaustedError(e)).toBe(true);
  });

  it("returns false for an ordinary transient 429 (no quota string in any field)", () => {
    const e = makeOrdinaryRateLimitError();
    expect(isQuotaExhaustedError(e)).toBe(false);
  });

  it("returns false for a non-429 error even if message contains quota string", () => {
    const e = new Error("exceeded your current quota");
    (e as unknown as Record<string, unknown>).status = 400;
    expect(isQuotaExhaustedError(e)).toBe(false);
  });

  it("returns false when not an Error instance", () => {
    expect(isQuotaExhaustedError("exceeded your current quota")).toBe(false);
    expect(isQuotaExhaustedError({ status: 429, message: "quota_exceeded" })).toBe(false);
  });

  it("returns false for errors with no status field", () => {
    const e = new Error("exceeded your current quota");
    expect(isQuotaExhaustedError(e)).toBe(false);
  });
});

describe("executeWithRetry — quota-exhaustion 429 (no failover)", () => {
  it("quota 429 → immediately non-transient, status=failed, callModel called once", async () => {
    const phase = makePhase({ retryLimit: 2 });
    isRetryableProviderErrorMock.mockReturnValue(true);

    callModelMock.mockRejectedValueOnce(makeQuotaError());
    validatePhaseOutputMock.mockReturnValue(FAIL_VALIDATION);

    const { result } = await executeWithRetry(makeCtx(phase), 2001);

    expect(callModelMock).toHaveBeenCalledTimes(1);
    expect(result.status).toBe("failed");
    expect(result.output).toMatch(/QUOTA EXHAUSTED/);
  });

  it("quota 429 → provider_quota_exhausted audit event emitted", async () => {
    const phase = makePhase({ retryLimit: 2 });
    isRetryableProviderErrorMock.mockReturnValue(true);

    callModelMock.mockRejectedValueOnce(makeQuotaError());
    validatePhaseOutputMock.mockReturnValue(FAIL_VALIDATION);

    await executeWithRetry(makeCtx(phase), 2002);

    const quotaEvent = logSessionEventMock.mock.calls.find(
      (c) => c[1] === "provider_quota_exhausted",
    );
    expect(quotaEvent, "provider_quota_exhausted must be emitted").toBeTruthy();
    expect(quotaEvent![2]).toMatchObject({
      provider: "openai",
      phaseId: "phase_1",
    });
  });

  it("quota 429 → setProviderCreditExhausted called with the active provider", async () => {
    const phase = makePhase({ retryLimit: 2 });
    isRetryableProviderErrorMock.mockReturnValue(true);

    callModelMock.mockRejectedValueOnce(makeQuotaError());
    validatePhaseOutputMock.mockReturnValue(FAIL_VALIDATION);

    await executeWithRetry(makeCtx(phase), 2003);

    expect(setProviderCreditExhaustedMock).toHaveBeenCalledWith("openai");
  });

  it("quota 429 → no retry backoff event logged (non-transient fast-exit)", async () => {
    const phase = makePhase({ retryLimit: 2 });
    isRetryableProviderErrorMock.mockReturnValue(true);

    callModelMock.mockRejectedValueOnce(makeQuotaError());
    validatePhaseOutputMock.mockReturnValue(FAIL_VALIDATION);

    await executeWithRetry(makeCtx(phase), 2004);

    const backoffEvent = logSessionEventMock.mock.calls.find(
      (c) => c[1] === "phase_retry_backoff_delay",
    );
    expect(backoffEvent, "no backoff event for quota exhaustion").toBeUndefined();
  });

  it("ordinary 429 → uses Retry-After backoff and retries (not a fast-exit)", async () => {
    const phase = makePhase({ retryLimit: 1 });
    isRetryableProviderErrorMock.mockReturnValue(true);

    callModelMock
      .mockRejectedValueOnce(makeOrdinaryRateLimitError())
      .mockResolvedValueOnce(SUCCESS_CALL);
    validatePhaseOutputMock.mockReturnValue(PASS_VALIDATION);

    delete process.env.BENCH_DISABLE_RETRY_BACKOFF;
    vi.useFakeTimers();

    const runPromise = executeWithRetry(makeCtx(phase), 2005);
    await vi.runAllTimersAsync();
    const { result } = await runPromise;

    vi.useRealTimers();
    process.env.BENCH_DISABLE_RETRY_BACKOFF = "1";

    expect(callModelMock).toHaveBeenCalledTimes(2);
    expect(result.status).toBe("passed");

    const backoffEvent = logSessionEventMock.mock.calls.find(
      (c) => c[1] === "phase_retry_backoff_delay",
    );
    expect(backoffEvent, "ordinary 429 should log backoff").toBeTruthy();
    expect(backoffEvent![2]).toMatchObject({
      isRateLimit: true,
      path: "no_failover",
    });
  });
});

describe("executeWithRetry — circuit breaker classification (quota vs ordinary 429)", () => {
  /**
   * The task requires quota-exhaustion 429s to be treated as non-transient and trip
   * the circuit breaker (CIRCUIT_FAIL_THRESHOLD = 5), while ordinary rate-limit 429s must NOT.
   *
   * Primary observable: after 5 quota errors the circuit opens and callModel is NOT
   * invoked for the 6th session (the circuit-open throw happens before the model call).
   * Secondary observable: quota errors call setProviderCreditExhausted immediately;
   * ordinary 429s do not.
   */

  it("quota 429 marks provider as credit-exhausted (permanent, non-transient classification)", async () => {
    const phase = makePhase({ retryLimit: 0 });
    isRetryableProviderErrorMock.mockReturnValue(true);

    callModelMock.mockRejectedValueOnce(makeQuotaError());
    validatePhaseOutputMock.mockReturnValue(FAIL_VALIDATION);

    const { result } = await executeWithRetry(makeCtx(phase), 2010);

    expect(setProviderCreditExhaustedMock).toHaveBeenCalledWith("openai");
    expect(result.status).toBe("failed");
    expect(result.output).toMatch(/QUOTA EXHAUSTED/);
  });

  it("quota 429 trips circuit breaker after CIRCUIT_FAIL_THRESHOLD consecutive failures", async () => {
    // CIRCUIT_FAIL_THRESHOLD = 5 (verified in retry-manager.ts line 65).
    // Sessions 1–5: each hits a quota 429 → circuit records non-transient failure each time.
    // Session 6: circuit is open → _isCircuitOpen() returns true → throw happens BEFORE callModel.
    //
    // The key observable: callModel is called exactly 5 times total, NOT 6.
    // If the circuit did NOT open (regression), callModel would be invoked for session 6.
    const phase = makePhase({ retryLimit: 0 });
    isRetryableProviderErrorMock.mockReturnValue(false);

    for (let i = 0; i < 5; i++) {
      callModelMock.mockRejectedValueOnce(makeQuotaError());
      validatePhaseOutputMock.mockReturnValue(FAIL_VALIDATION);
      await executeWithRetry(makeCtx(phase), 2011 + i);
    }

    // Session 6: circuit is open — set up a success mock that WOULD succeed if callModel were called.
    // If the circuit is correctly open, callModel must NOT be invoked, so this mock stays unconsumed.
    callModelMock.mockResolvedValueOnce(SUCCESS_CALL);
    validatePhaseOutputMock.mockReturnValue(FAIL_VALIDATION);
    await executeWithRetry(makeCtx(phase), 2016);

    // callModel must have been called exactly 5 times (not 6).
    // A count of 6 means the circuit did NOT open — that is the regression we are guarding against.
    expect(callModelMock, "circuit should block the 6th call to callModel").toHaveBeenCalledTimes(5);
  });

  it("ordinary 429 does NOT mark provider as credit-exhausted", async () => {
    const phase = makePhase({ retryLimit: 0 });
    isRetryableProviderErrorMock.mockReturnValue(true);

    callModelMock.mockRejectedValueOnce(makeOrdinaryRateLimitError());
    validatePhaseOutputMock.mockReturnValue(FAIL_VALIDATION);

    await executeWithRetry(makeCtx(phase), 2020);

    expect(setProviderCreditExhaustedMock).not.toHaveBeenCalled();
  });

  it("ordinary 429 allows subsequent success on the same provider", async () => {
    const phase = makePhase({ retryLimit: 1 });
    isRetryableProviderErrorMock.mockReturnValue(true);

    callModelMock
      .mockRejectedValueOnce(makeOrdinaryRateLimitError())
      .mockResolvedValueOnce(SUCCESS_CALL);
    validatePhaseOutputMock
      .mockReturnValueOnce(FAIL_VALIDATION)
      .mockReturnValue(PASS_VALIDATION);

    delete process.env.BENCH_DISABLE_RETRY_BACKOFF;
    vi.useFakeTimers();

    const runPromise = executeWithRetry(makeCtx(phase), 2021);
    await vi.runAllTimersAsync();
    const { result } = await runPromise;

    vi.useRealTimers();
    process.env.BENCH_DISABLE_RETRY_BACKOFF = "1";

    expect(result.status).toBe("passed");
    expect(callModelMock).toHaveBeenCalledTimes(2);
  });
});

describe("executeWithRetry — Anthropic failover policy with quota exhaustion", () => {
  it("quota 429 on OpenAI → Anthropic failover allowed (permanent failure)", async () => {
    const phase = makePhase({ retryLimit: 1 });
    isRetryableProviderErrorMock.mockReturnValue(true);
    getFailoverProvidersMock.mockReturnValue(["openai", "anthropic"]);

    callModelMock
      .mockRejectedValueOnce(makeQuotaError())
      .mockResolvedValueOnce({ ...SUCCESS_CALL, model: "claude-test" });
    validatePhaseOutputMock.mockReturnValue(PASS_VALIDATION);

    const { result } = await executeWithRetry(makeCtx(phase), 2030);

    expect(callModelMock).toHaveBeenCalledTimes(2);
    expect(result.status).toBe("passed");
  });

  it("transient 429 on OpenAI → Anthropic failover skipped (not emergency)", async () => {
    const phase = makePhase({ retryLimit: 1 });
    isRetryableProviderErrorMock.mockReturnValue(true);
    getFailoverProvidersMock.mockReturnValue(["openai", "anthropic"]);

    callModelMock
      .mockRejectedValueOnce(makeOrdinaryRateLimitError())
      .mockResolvedValueOnce(SUCCESS_CALL);
    validatePhaseOutputMock.mockReturnValue(PASS_VALIDATION);

    const { result } = await executeWithRetry(makeCtx(phase), 2031);

    expect(result.status).toBe("passed");

    const failoverEvents = logSessionEventMock.mock.calls.filter(
      (c) => c[1] === "provider_failover",
    );
    const anthropicFailover = failoverEvents.find(
      (c) => c[2]?.toProvider === "anthropic",
    );
    expect(anthropicFailover, "Anthropic must NOT be used for transient 429").toBeUndefined();
  });
});

describe("executeWithRetry — circuit-open provider rotation and ordinary-429 failover policy", () => {
  it("circuit-open → rotates to next provider in failover chain (callModel called on fallback)", async () => {
    // When the circuit is open for the primary provider, the failover gate must
    // select the next provider from getFailoverProviders() rather than failing fast.
    // The observable: callModel is invoked a second time (on the fallback provider)
    // and the session completes with the fallback output.
    const phase = makePhase({ retryLimit: 2 });
    isRetryableProviderErrorMock.mockReturnValue(false);
    // Expose a two-entry failover chain: primary "openai", fallback "gemini".
    getFailoverProvidersMock.mockReturnValue(["openai", "gemini"]);

    // Trip the circuit for openai: 5 consecutive quota failures (CIRCUIT_FAIL_THRESHOLD=5).
    for (let i = 0; i < 5; i++) {
      callModelMock.mockRejectedValueOnce(makeQuotaError());
      validatePhaseOutputMock.mockReturnValue(FAIL_VALIDATION);
      await executeWithRetry(makeCtx(phase), 3010 + i);
    }
    callModelMock.mockClear();
    logSessionEventMock.mockClear();

    // Session after circuit opens: callModel should fail over to "gemini" and succeed.
    callModelMock.mockResolvedValueOnce({ ...SUCCESS_CALL, model: "gemini-test" });
    validatePhaseOutputMock.mockReturnValue(PASS_VALIDATION);

    const { result } = await executeWithRetry(makeCtx(phase), 3015);

    // callModel must have been invoked exactly once (on the fallback provider, not zero times).
    expect(callModelMock, "circuit-open should rotate to fallback provider").toHaveBeenCalledTimes(1);
    expect(result.status).toBe("passed");
  });

  it("ordinary transient 429 does NOT trigger immediate provider failover", async () => {
    // An ordinary (non-quota) rate-limit 429 must retry on the same provider with
    // Retry-After backoff. It must not cause an immediate failover to a secondary
    // provider while the primary circuit is still closed.
    const phase = makePhase({ retryLimit: 1 });
    isRetryableProviderErrorMock.mockReturnValue(true);
    getFailoverProvidersMock.mockReturnValue(["openai", "gemini"]);

    // First call: ordinary rate-limit 429.
    // Second call: success (same provider, same attempt chain).
    callModelMock
      .mockRejectedValueOnce(makeOrdinaryRateLimitError())
      .mockResolvedValueOnce(SUCCESS_CALL);
    validatePhaseOutputMock
      .mockReturnValueOnce(FAIL_VALIDATION)
      .mockReturnValue(PASS_VALIDATION);

    delete process.env.BENCH_DISABLE_RETRY_BACKOFF;
    vi.useFakeTimers();
    const runPromise = executeWithRetry(makeCtx(phase), 3020);
    await vi.runAllTimersAsync();
    const { result } = await runPromise;
    vi.useRealTimers();
    process.env.BENCH_DISABLE_RETRY_BACKOFF = "1";

    // Two callModel invocations: both on openai (no failover to gemini).
    expect(callModelMock).toHaveBeenCalledTimes(2);
    expect(result.status).toBe("passed");

    // Confirm no provider_failover event was logged (no switch away from primary).
    const failoverEvents = logSessionEventMock.mock.calls.filter(
      (c) => c[1] === "provider_failover",
    );
    expect(failoverEvents, "ordinary 429 must not trigger failover log event").toHaveLength(0);
  });
});

describe("executeWithRetry — quota exhaustion with failover that also fails", () => {
  it("quota 429 → failover tried → all fail → status=failed, no retry on primary", async () => {
    const phase = makePhase({ retryLimit: 2 });
    isRetryableProviderErrorMock.mockReturnValue(true);
    getFailoverProvidersMock.mockReturnValue(["openai", "anthropic"]);

    callModelMock
      .mockRejectedValueOnce(makeQuotaError())
      .mockRejectedValueOnce(new Error("anthropic unavailable"));
    validatePhaseOutputMock.mockReturnValue(FAIL_VALIDATION);

    const { result } = await executeWithRetry(makeCtx(phase), 2040);

    expect(callModelMock).toHaveBeenCalledTimes(2);
    expect(result.status).toBe("failed");
    expect(result.output).toMatch(/QUOTA EXHAUSTED/);
  });
});
