/**
 * Task #2913 / #2464 — retry-manager behavior around the canonical model
 * waterfall. Model/provider rotation belongs to callModel; retry-manager only
 * retries the complete canonical waterfall when an infrastructure failure is
 * transient and fails fast when the final causal error is quota exhaustion.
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

vi.mock("../../server/lib/runtime/providers", async () => {
  const actual = await vi.importActual<typeof import("../../server/lib/runtime/providers")>(
    "../../server/lib/runtime/providers",
  );
  return {
    ...actual,
    callModel: (...args: unknown[]) => callModelMock(...args),
    isRetryableProviderError: (...args: unknown[]) => isRetryableProviderErrorMock(...args),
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
} from "../../server/lib/runtime/retry-manager";
import {
  RuntimeModelCascadeExhaustedError,
  type RuntimeModelAttemptTrace,
} from "../../server/lib/runtime/providers/runtime-model-cascade";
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

function makeCtx(
  phase: PhaseDefinition,
  overrides: Partial<PhaseExecutionContext> = {},
): PhaseExecutionContext {
  return {
    sessionId: 999_001,
    phaseDefinition: phase,
    phaseIndex: 0,
    provider: "openai",
    model: undefined,
    userInput: "Should I take the new job?",
    priorOutputs: {},
    inputContentType: "factual",
    routeProfile: "express",
    ...overrides,
  };
}

function makeQuotaError(
  msg = "You have exceeded your current quota, please check your plan and billing details.",
): Error {
  const error = new Error(msg);
  (error as unknown as Record<string, unknown>).status = 429;
  return error;
}

function makeOrdinaryRateLimitError(): Error {
  const error = new Error("Rate limit exceeded. Please retry after 30 seconds.");
  (error as unknown as Record<string, unknown>).status = 429;
  (error as unknown as Record<string, unknown>).headers = { "retry-after": "30" };
  return error;
}

function cascadeError(
  attempts: RuntimeModelAttemptTrace[],
  cause: Error,
): RuntimeModelCascadeExhaustedError {
  return new RuntimeModelCascadeExhaustedError(
    "canonical runtime model waterfall exhausted",
    attempts,
    cause,
  );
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
  output: JSON.stringify({
    phaseOutput: "BOTTOM LINE: Take the job.\n\nRATIONALE: Strong growth trajectory.",
    cognitiveAssessment: {
      status: "unavailable",
      reasonCode: "NOT_REQUESTED",
      dimensions: [],
    },
  }),
  promptTokens: 15,
  completionTokens: 12,
  model: "gpt-5",
  provider: "openai" as const,
  finishReason: "stop",
  providerRequestId: "req_ok",
};

beforeEach(() => {
  callModelMock.mockReset();
  validatePhaseOutputMock.mockReset();
  checkHardlockConditionsMock.mockReset().mockReturnValue({ shouldHardlock: false });
  logSessionEventMock.mockClear();
  logTelemetryEventMock.mockClear();
  logRetryMock.mockClear();
  logSecurityViolationMock.mockClear();
  storageGetSessionMock.mockReset().mockResolvedValue(null);
  storageUpdatePhaseExecutionMock.mockReset().mockResolvedValue(undefined);
  storageUpdateSessionAdaptiveIntelligenceMock.mockReset().mockResolvedValue(undefined);
  isRetryableProviderErrorMock.mockReset().mockReturnValue(false);
  process.env.BENCH_DISABLE_RETRY_BACKOFF = "1";
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  delete process.env.BENCH_DISABLE_RETRY_BACKOFF;
});

describe("isQuotaExhaustedError", () => {
  it.each([
    "You have exceeded your current quota, please check your plan.",
    "billing_hard_limit_reached: your account has hit the hard limit",
    "quota_exceeded for model gpt-5",
  ])("recognizes quota 429: %s", message => {
    expect(isQuotaExhaustedError(makeQuotaError(message))).toBe(true);
  });

  it("recognizes quota text in a nested error payload", () => {
    const error = new Error("Request failed with status 429");
    Object.assign(error, {
      status: 429,
      error: { message: "You have exceeded your current quota", code: "insufficient_quota" },
    });
    expect(isQuotaExhaustedError(error)).toBe(true);
  });

  it("recognizes quota text in a nested body payload", () => {
    const error = new Error("API error 429");
    Object.assign(error, {
      status: 429,
      body: { error: { message: "billing_hard_limit_reached" } },
    });
    expect(isQuotaExhaustedError(error)).toBe(true);
  });

  it("unwraps RuntimeModelCascadeExhaustedError and inspects the causal error", () => {
    const quota = makeQuotaError();
    const wrapped = cascadeError([
      {
        provider: "openai",
        model: "gpt-5",
        role: "phase:phase_1:main",
        outcome: "error",
        failureKind: "rate_limited",
      },
    ], quota);
    expect(isQuotaExhaustedError(wrapped)).toBe(true);
  });

  it("rejects ordinary rate limits, non-429 quota text, and non-Error values", () => {
    expect(isQuotaExhaustedError(makeOrdinaryRateLimitError())).toBe(false);
    const non429 = new Error("exceeded your current quota");
    Object.assign(non429, { status: 400 });
    expect(isQuotaExhaustedError(non429)).toBe(false);
    expect(isQuotaExhaustedError({ status: 429, message: "quota_exceeded" })).toBe(false);
  });
});

describe("executeWithRetry — canonical cascade ownership", () => {
  it("fails fast after the canonical cascade exhausts on quota and does not retry the waterfall", async () => {
    const quota = makeQuotaError();
    callModelMock.mockRejectedValueOnce(cascadeError([
      {
        provider: "openai",
        model: "gpt-5",
        role: "phase:phase_1:main",
        outcome: "error",
        failureKind: "rate_limited",
      },
      {
        provider: "gemini",
        model: "gemini-2.5-pro",
        role: "phase:phase_1:main",
        outcome: "error",
        failureKind: "credits_exhausted",
      },
    ], quota));
    validatePhaseOutputMock.mockReturnValue(FAIL_VALIDATION);

    const { result } = await executeWithRetry(makeCtx(makePhase({ retryLimit: 2 })), 2001);

    expect(callModelMock).toHaveBeenCalledOnce();
    expect(result.status).toBe("failed");
    expect(result.output).toMatch(/QUOTA EXHAUSTED/);
    expect(result.callError).toMatchObject({
      provider: "gemini",
      model: "gemini-2.5-pro",
      errorClass: "QuotaExhausted",
      attempt: 0,
    });
    expect(logSessionEventMock.mock.calls.some(call => call[1] === "phase_retry_backoff_delay")).toBe(false);
  });

  it("records failed cross-provider attribution from the canonical cascade", async () => {
    const lastError = new Error("all provider transports unavailable");
    callModelMock.mockRejectedValueOnce(cascadeError([
      {
        provider: "openai",
        model: "gpt-5",
        role: "phase:phase_1:main",
        outcome: "error",
        failureKind: "provider_transient",
      },
      {
        provider: "gemini",
        model: "gemini-2.5-pro",
        role: "phase:phase_1:main",
        outcome: "error",
        failureKind: "provider_transient",
      },
      {
        provider: "anthropic",
        model: "claude-opus-4-1",
        role: "phase:phase_1:main",
        outcome: "error",
        failureKind: "provider_transient",
      },
    ], lastError));
    validatePhaseOutputMock.mockReturnValue(FAIL_VALIDATION);

    await executeWithRetry(makeCtx(makePhase({ retryLimit: 0 })), 2002);

    const event = logSessionEventMock.mock.calls.find(call => call[1] === "provider_failover_failed");
    expect(event?.[2]).toMatchObject({
      originalProvider: "openai",
      attemptedProviders: ["openai", "gemini", "anthropic"],
    });
    expect(storageUpdateSessionAdaptiveIntelligenceMock).toHaveBeenCalledWith(
      999_001,
      expect.objectContaining({
        fallbackTriggered: true,
        fallbackOutcome: "failed",
        primaryProvider: "openai",
      }),
    );
  });

  it("uses the winner and complete attempt path returned by callModel without a local provider loop", async () => {
    callModelMock.mockResolvedValueOnce({
      ...SUCCESS_CALL,
      provider: "anthropic",
      model: "claude-opus-4-1",
      modelCascade: {
        primaryProvider: "openai",
        primaryModel: "gpt-5",
        selectedProvider: "anthropic",
        selectedModel: "claude-opus-4-1",
        degradedFromPrimary: true,
        attempts: [
          {
            provider: "openai",
            model: "gpt-5",
            role: "phase:phase_1:main",
            outcome: "error",
            failureKind: "provider_transient",
          },
          {
            provider: "anthropic",
            model: "claude-opus-4-1",
            role: "phase:phase_1:main",
            outcome: "success",
          },
        ],
      },
    });
    validatePhaseOutputMock.mockReturnValue(PASS_VALIDATION);

    const { result } = await executeWithRetry(makeCtx(makePhase({ retryLimit: 0 })), 2003);

    expect(callModelMock).toHaveBeenCalledOnce();
    expect(callModelMock.mock.calls[0][0]).toMatchObject({
      provider: "openai",
      role: "phase:phase_1:main",
    });
    expect(callModelMock.mock.calls[0][0]).not.toHaveProperty("model");
    expect(result.status).toBe("passed");
    expect(result.provider).toBe("anthropic");
    expect(result.model).toBe("claude-opus-4-1");
    expect(logSessionEventMock.mock.calls.some(call => call[1] === "provider_failover_success")).toBe(true);
  });

  it("retries the complete canonical waterfall for an ordinary transient 429", async () => {
    isRetryableProviderErrorMock.mockImplementation(error => error === ordinary429);
    const ordinary429 = makeOrdinaryRateLimitError();
    callModelMock
      .mockRejectedValueOnce(ordinary429)
      .mockResolvedValueOnce(SUCCESS_CALL);
    validatePhaseOutputMock.mockReturnValue(PASS_VALIDATION);

    const { result } = await executeWithRetry(makeCtx(makePhase({ retryLimit: 1 })), 2004);

    expect(callModelMock).toHaveBeenCalledTimes(2);
    expect(result.status).toBe("passed");
    const event = logSessionEventMock.mock.calls.find(call => call[1] === "phase_retry_backoff_delay");
    // BENCH_DISABLE_RETRY_BACKOFF suppresses the delay event; the important
    // invariant is two calls to the same canonical entry point, not a local
    // provider-specific failover.
    expect(event).toBeUndefined();
  });
});
