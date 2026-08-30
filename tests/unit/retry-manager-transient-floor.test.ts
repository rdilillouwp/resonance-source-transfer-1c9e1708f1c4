/**
 * Task #1488 — regression coverage for the transient-error retry floor
 * added to `executeWithRetry`.
 *
 * Root cause: when `phase.retryLimit` is `undefined` (the default for many
 * phases) the Task-#1072 normalization coerces it to 0, meaning only a single
 * attempt is made. A transient provider error (429, 503, network blip) on
 * that lone attempt causes the PHASE-GATE to fire with 0 phases passed.
 *
 * Fix (Task #1488): when `rawRetryLimitWasMissing` is true AND a transient
 * error is detected by `isRetryableProviderError`, bump `effectiveRetryLimit`
 * to `TRANSIENT_RETRY_FLOOR` (2) so the loop continues. Hard validation
 * failures and explicitly-set retryLimits (including explicit 0) are
 * unaffected.
 *
 * These tests exercise:
 *   1. retryLimit=undefined + transient error on attempt 0 → floor applied,
 *      attempt 1 succeeds → phase passes.
 *   2. retryLimit=undefined + transient errors on ALL 3 attempts →
 *      best-available accepted after TRANSIENT_RETRY_FLOOR exhausted.
 *   3. retryLimit=0 (explicit) + transient error → NO floor (explicit zero
 *      is never elevated).
 *   4. retryLimit=undefined + non-transient error → NO floor.
 *   5. retryLimit=undefined + transient error on attempt 0, recovery on
 *      attempt 2 → floor_applied event fired once, callModel called 3×.
 *   6. retryLimit=1 (explicit) + transient error → uses explicit limit,
 *      no floor_applied event emitted.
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

import { executeWithRetry, retryBackoffDelayMs } from "../../server/lib/runtime/retry-manager";
import { RuntimeModelCascadeExhaustedError } from "../../server/lib/runtime/providers/runtime-model-cascade";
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
    retryLimit: 0,
    retryStrategy: "rehydrate_then_repair",
    moduleType: "cognition",
    moduleOwner: "model",
    retryPolicy: { maxAttempts: 1, strategy: "rehydrate_then_repair" },
    hardlockTriggers: [],
    validators: [],
    nextPhaseIds: [],
    ...overrides,
  };
}

function makeCtx(phase: PhaseDefinition): PhaseExecutionContext {
  return {
    sessionId: 888_000,
    phaseDefinition: phase,
    phaseIndex: 0,
    provider: "openai",
    model: undefined,
    userInput: "Should I take the new job?",
    priorOutputs: {},
    inputContentType: "factual",
    routeProfile: "express",
  };
}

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
  model: "gpt-test",
  provider: "openai" as const,
  finishReason: "stop",
  providerRequestId: "req_ok",
};

function transientError(): Error {
  const e = new Error("rate limit exceeded — 429");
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
  summary: "model error placeholder",
  corrections: ["model errored"],
};

beforeEach(() => {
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

  checkHardlockConditionsMock.mockReturnValue({ shouldHardlock: false });

  // Task #1491 — disable retry backoff in all base tests so they run at full
  // speed; the dedicated backoff describe block uses fake timers instead.
  process.env.BENCH_DISABLE_RETRY_BACKOFF = "1";
});

afterEach(() => {
  vi.restoreAllMocks();
  delete process.env.BENCH_DISABLE_RETRY_BACKOFF;
});

describe("executeWithRetry — Task #1488 transient-error retry floor", () => {
  it("repairs only the rejected cognitive fields while preserving valid phase text", async () => {
    const phase = makePhase({ retryLimit: 1 });
    const invalidEnvelope = {
      ...SUCCESS_CALL,
      output: JSON.stringify({
        phaseOutput: "KEEP THIS VALID PHASE OUTPUT",
        cognitiveAssessment: {
          status: "available",
          dimensions: [{
            dimension: "evidence",
            applicability: "applicable",
            materiality: "high",
            rationale: "Evidence is material.",
            evidence: ["claim"],
            requestedPhaseIds: ["phase_999"],
          }],
        },
      }),
    };
    const repairedEnvelope = {
      ...SUCCESS_CALL,
      output: JSON.stringify({
        phaseOutput: "KEEP THIS VALID PHASE OUTPUT",
        cognitiveAssessment: {
          status: "available",
          dimensions: [{
            dimension: "evidence",
            applicability: "applicable",
            materiality: "high",
            rationale: "Evidence is material.",
            evidence: ["claim"],
            requestedPhaseIds: ["phase_9b"],
          }],
        },
      }),
    };
    callModelMock
      .mockResolvedValueOnce(invalidEnvelope)
      .mockResolvedValueOnce(repairedEnvelope);
    validatePhaseOutputMock.mockReturnValue(PASS_VALIDATION);
    isRetryableProviderErrorMock.mockReturnValue(false);

    const { result } = await executeWithRetry({
      ...makeCtx(phase),
      cognitiveAssessmentRequired: true,
    }, 100);

    expect(result.status).toBe("passed");
    expect(result.output).toContain("KEEP THIS VALID PHASE OUTPUT");
    expect(result.cognitiveAssessment).toEqual({
      status: "available",
      dimensions: [{
        dimension: "evidence",
        applicability: "applicable",
        materiality: "high",
        rationale: "Evidence is material.",
        evidence: ["claim"],
        requestedPhaseIds: ["phase_9b"],
      }],
    });
    expect(result.cognitiveContractIssues).toBeUndefined();
    expect(callModelMock).toHaveBeenCalledTimes(2);
    const repairMessages = callModelMock.mock.calls[1][0].messages as Array<{ role: string; content: string }>;
    expect(repairMessages).toEqual(expect.arrayContaining([
      expect.objectContaining({ role: "assistant", content: "KEEP THIS VALID PHASE OUTPUT" }),
      expect.objectContaining({
        role: "user",
        content: expect.stringContaining("UNKNOWN_PHASE_ID"),
      }),
    ]));
  });

  it("fails a required invalid assessment while preserving the valid phase text and bounded issues", async () => {
    const phase = makePhase({ retryLimit: 0 });
    callModelMock.mockResolvedValueOnce({
      ...SUCCESS_CALL,
      output: JSON.stringify({
        phaseOutput: "VALID PHASE TEXT MUST SURVIVE CONTRACT EXHAUSTION",
        cognitiveAssessment: {
          status: "available",
          dimensions: [{
            dimension: "evidence",
            applicability: "applicable",
            materiality: "high",
            rationale: "Evidence is material.",
            evidence: ["claim"],
            requestedPhaseIds: ["phase_999"],
          }],
        },
      }),
    });
    validatePhaseOutputMock.mockReturnValue(PASS_VALIDATION);
    isRetryableProviderErrorMock.mockReturnValue(false);

    const { result } = await executeWithRetry({
      ...makeCtx(phase),
      cognitiveAssessmentRequired: true,
    }, 109);

    expect(result.status).toBe("failed");
    expect(result.output).toContain("VALID PHASE TEXT MUST SURVIVE CONTRACT EXHAUSTION");
    expect(result.hardlockReason).toBe(
      "REQUIRED_PHASE_CONTRACT_VALIDATION:CONTRACT_INVALID",
    );
    expect(result.cognitiveContractIssues).toEqual([
      expect.objectContaining({
        category: "cross_field",
        code: "UNKNOWN_PHASE_ID",
        actual: "<redacted-string:9-chars>",
      }),
    ]);
    expect(result.cognitiveAssessment).toEqual({
      status: "unavailable",
      reasonCode: "CONTRACT_INVALID",
      dimensions: [],
    });
  });

  it("does not relabel a provider failure as a cognitive contract failure", async () => {
    const phase = makePhase({ retryLimit: 0 });
    callModelMock.mockRejectedValueOnce(new Error("provider transport failed"));
    validatePhaseOutputMock.mockReturnValue(FAIL_VALIDATION);
    isRetryableProviderErrorMock.mockReturnValue(false);

    const { result } = await executeWithRetry({
      ...makeCtx(phase),
      cognitiveAssessmentRequired: true,
    }, 100);

    expect(result.hardlockReason).not.toContain("REQUIRED_PHASE_CONTRACT_VALIDATION");
    expect(result.callError?.errorMessage).toContain("provider transport failed");
    expect(result.cognitiveAssessment).toEqual({
      status: "unavailable",
      reasonCode: "PROVIDER_FAILURE",
      dimensions: [],
    });
  });

  it.each([
    ["provider", Object.assign(new Error("provider transport failed after repair"), { name: "ProviderTransportError" })],
    ["refusal", Object.assign(new Error("provider refused after repair"), { name: "ProviderRefusalError" })],
  ])(
    "does not let an earlier malformed assessment contaminate a later %s failure",
    async (_kind, terminalError) => {
      const phase = makePhase({ retryLimit: 1 });
      callModelMock
        .mockResolvedValueOnce({
          ...SUCCESS_CALL,
          output: JSON.stringify({
            phaseOutput: "VALID TEXT FROM MALFORMED ASSESSMENT ATTEMPT",
            cognitiveAssessment: {
              status: "available",
              dimensions: [{
                dimension: "evidence",
                applicability: "applicable",
                materiality: "high",
                rationale: "Evidence matters.",
                evidence: ["claim"],
                requestedPhaseIds: ["phase_999"],
              }],
            },
          }),
        })
        .mockRejectedValueOnce(terminalError);
      validatePhaseOutputMock.mockReturnValue(PASS_VALIDATION);
      isRetryableProviderErrorMock.mockReturnValue(false);

      const { result } = await executeWithRetry({
        ...makeCtx(phase),
        cognitiveAssessmentRequired: true,
      }, 111);

      expect(result.status).toBe("failed");
      expect(result.hardlockReason).toMatch(/^PROVIDER_FAILURE:/);
      expect(result.hardlockReason).not.toContain("REQUIRED_PHASE_CONTRACT_VALIDATION");
      expect(result.cognitiveContractIssues).toBeUndefined();
      expect(result.callError?.errorMessage).toContain(terminalError.message);
      expect(result.cognitiveAssessment).toEqual({
        status: "unavailable",
        reasonCode: "PROVIDER_FAILURE",
        dimensions: [],
      });
    },
  );

  it.each([
    ["timeout", Object.assign(new Error("provider timed out"), { name: "PhaseTimeoutError" }), false],
    ["transient", Object.assign(new Error("temporary upstream failure"), { name: "FetchError" }), true],
    ["refusal", Object.assign(new Error("provider refused the request"), { name: "ProviderRefusalError" }), false],
  ])(
    "keeps required %s failures in the provider-failure class with no contract reason",
    async (_kind, providerError, retryable) => {
      const phase = makePhase({ retryLimit: 0 });
      callModelMock.mockRejectedValueOnce(providerError);
      validatePhaseOutputMock.mockReturnValue(FAIL_VALIDATION);
      isRetryableProviderErrorMock.mockReturnValue(retryable);

      const { result } = await executeWithRetry({
        ...makeCtx(phase),
        cognitiveAssessmentRequired: true,
      }, 110);

      expect(result.status).toBe("failed");
      expect(result.hardlockReason).toMatch(/^PROVIDER_FAILURE:/);
      expect(result.hardlockReason).not.toContain("REQUIRED_PHASE_CONTRACT_VALIDATION");
      expect(result.validatorResults?.summary).not.toContain(
        "REQUIRED_PHASE_CONTRACT_VALIDATION",
      );
      expect(result.cognitiveContractIssues).toBeUndefined();
      expect(result.cognitiveAssessment).toEqual({
        status: "unavailable",
        reasonCode: "PROVIDER_FAILURE",
        dimensions: [],
      });
    },
  );

  it("degrades an invalid assessment on a route-optional phase without terminal contract failure", async () => {
    const phase = makePhase({ retryLimit: 0 });
    callModelMock.mockResolvedValueOnce({
      ...SUCCESS_CALL,
      output: JSON.stringify({
        phaseOutput: "OPTIONAL PHASE TEXT REMAINS USABLE",
        cognitiveAssessment: {
          status: "available",
          dimensions: [{
            dimension: "evidence",
            applicability: "applicable",
            materiality: "high",
            rationale: "Evidence matters.",
            evidence: ["claim"],
            requestedPhaseIds: ["phase_999"],
          }],
        },
      }),
    });
    validatePhaseOutputMock.mockReturnValue(PASS_VALIDATION);

    const { result } = await executeWithRetry({
      ...makeCtx(phase),
      cognitiveAssessmentRequired: false,
    }, 100);

    expect(result.status).toBe("passed");
    expect(result.output).toContain("OPTIONAL PHASE TEXT REMAINS USABLE");
    expect(result.hardlockReason).toBeUndefined();
    expect(result.cognitiveAssessment).toEqual({
      status: "unavailable",
      reasonCode: "CONTRACT_INVALID",
      dimensions: [],
    });
  });

  it("retryLimit=undefined + transient 429 on attempt 0 → floor applied, attempt 1 succeeds → phase passes", async () => {
    const phase = makePhase({ retryLimit: undefined as unknown as number });

    isRetryableProviderErrorMock.mockReturnValue(true);

    callModelMock
      .mockRejectedValueOnce(transientError())
      .mockResolvedValueOnce(SUCCESS_CALL);

    // Note: the validator fast-path battery detects the "[MODEL ERROR]:" prefix
    // produced by the catch block and short-circuits validatePhaseOutput on
    // attempt 0.  The mock therefore only needs to cover attempt 1's success
    // output (no once-value needed for the model-error placeholder).
    validatePhaseOutputMock.mockReturnValue(PASS_VALIDATION);

    const { result } = await executeWithRetry(makeCtx(phase), 101);

    expect(callModelMock).toHaveBeenCalledTimes(2);
    expect(result.status).toBe("passed");
    expect(result.model).toBe("gpt-test");

    const floorEvent = logSessionEventMock.mock.calls.find(
      (c) => c[1] === "phase_retry_limit_transient_floor_applied",
    );
    expect(floorEvent, "phase_retry_limit_transient_floor_applied must be emitted").toBeTruthy();
    expect(floorEvent![2]).toMatchObject({
      phaseId: "phase_1",
      attempt: 0,
      transientFloor: 2,
    });
  });

  it("retryLimit=undefined + transient errors on all 3 attempts → floor is applied and the phase fails closed", async () => {
    const phase = makePhase({ retryLimit: undefined as unknown as number });

    isRetryableProviderErrorMock.mockReturnValue(true);

    callModelMock
      .mockRejectedValueOnce(transientError())
      .mockRejectedValueOnce(transientError())
      .mockRejectedValueOnce(transientError());

    validatePhaseOutputMock.mockReturnValue(FAIL_VALIDATION);

    const { result } = await executeWithRetry(makeCtx(phase), 102);

    expect(callModelMock).toHaveBeenCalledTimes(3);
    expect(result.status).toBe("failed");

    const floorEvent = logSessionEventMock.mock.calls.find(
      (c) => c[1] === "phase_retry_limit_transient_floor_applied",
    );
    expect(floorEvent).toBeTruthy();
  });

  it("retryLimit=0 (explicit) + transient error → NO floor applied, only 1 failed attempt", async () => {
    const phase = makePhase({ retryLimit: 0 });

    isRetryableProviderErrorMock.mockReturnValue(true);

    callModelMock.mockRejectedValueOnce(transientError());
    validatePhaseOutputMock.mockReturnValue(FAIL_VALIDATION);

    const { result } = await executeWithRetry(makeCtx(phase), 103);

    expect(callModelMock).toHaveBeenCalledTimes(1);
    expect(result.status).toBe("failed");

    const floorEvent = logSessionEventMock.mock.calls.find(
      (c) => c[1] === "phase_retry_limit_transient_floor_applied",
    );
    expect(floorEvent, "floor must NOT fire for explicit retryLimit=0").toBeUndefined();
  });

  it("retryLimit=undefined + non-transient error → NO floor applied, only 1 attempt", async () => {
    const phase = makePhase({ retryLimit: undefined as unknown as number });

    isRetryableProviderErrorMock.mockReturnValue(false);

    callModelMock.mockRejectedValueOnce(new Error("content_policy_violation"));
    validatePhaseOutputMock.mockReturnValue(FAIL_VALIDATION);

    const { result } = await executeWithRetry(makeCtx(phase), 104);

    expect(callModelMock).toHaveBeenCalledTimes(1);

    const floorEvent = logSessionEventMock.mock.calls.find(
      (c) => c[1] === "phase_retry_limit_transient_floor_applied",
    );
    expect(floorEvent, "floor must NOT fire for non-transient errors").toBeUndefined();
  });

  it("retryLimit=undefined + transient on attempt 0, succeeds on attempt 2 → floor_applied once, callModel called 3×", async () => {
    const phase = makePhase({ retryLimit: undefined as unknown as number });

    isRetryableProviderErrorMock.mockReturnValue(true);

    callModelMock
      .mockRejectedValueOnce(transientError())
      .mockRejectedValueOnce(transientError())
      .mockResolvedValueOnce(SUCCESS_CALL);

    validatePhaseOutputMock
      .mockReturnValueOnce(FAIL_VALIDATION)
      .mockReturnValueOnce(FAIL_VALIDATION)
      .mockReturnValue(PASS_VALIDATION);

    const { result } = await executeWithRetry(makeCtx(phase), 105);

    expect(callModelMock).toHaveBeenCalledTimes(3);
    expect(result.status).toBe("passed");

    const floorEvents = logSessionEventMock.mock.calls.filter(
      (c) => c[1] === "phase_retry_limit_transient_floor_applied",
    );
    expect(floorEvents).toHaveLength(1);
    expect(floorEvents[0][2]).toMatchObject({ attempt: 0, transientFloor: 2 });
  });

  it("retryLimit=1 (explicit) + transient error → no floor_applied event, uses explicit limit", async () => {
    const phase = makePhase({ retryLimit: 1 });

    isRetryableProviderErrorMock.mockReturnValue(true);

    callModelMock
      .mockRejectedValueOnce(transientError())
      .mockResolvedValueOnce(SUCCESS_CALL);

    validatePhaseOutputMock
      .mockReturnValueOnce(FAIL_VALIDATION)
      .mockReturnValue(PASS_VALIDATION);

    const { result } = await executeWithRetry(makeCtx(phase), 106);

    expect(callModelMock).toHaveBeenCalledTimes(2);
    expect(result.status).toBe("passed");

    const floorEvent = logSessionEventMock.mock.calls.find(
      (c) => c[1] === "phase_retry_limit_transient_floor_applied",
    );
    expect(floorEvent, "floor must NOT fire for explicit retryLimit=1").toBeUndefined();
  });

  it("retryLimit=NaN + transient error → floor applied (NaN is a missing/invalid value)", async () => {
    const phase = makePhase({ retryLimit: NaN });

    isRetryableProviderErrorMock.mockReturnValue(true);

    callModelMock
      .mockRejectedValueOnce(transientError())
      .mockResolvedValueOnce(SUCCESS_CALL);

    // Same as the undefined case: [MODEL ERROR] triggers the fast-path and
    // skips validatePhaseOutput on attempt 0, so no FAIL once-value is needed.
    validatePhaseOutputMock.mockReturnValue(PASS_VALIDATION);

    const { result } = await executeWithRetry(makeCtx(phase), 107);

    expect(callModelMock).toHaveBeenCalledTimes(2);
    expect(result.status).toBe("passed");

    const floorEvent = logSessionEventMock.mock.calls.find(
      (c) => c[1] === "phase_retry_limit_transient_floor_applied",
    );
    expect(floorEvent, "floor must fire for NaN retryLimit").toBeTruthy();
  });
});

describe("executeWithRetry — Task #1491 exponential backoff between retries", () => {
  beforeEach(() => {
    // Allow backoff in this describe block (global beforeEach disables it).
    delete process.env.BENCH_DISABLE_RETRY_BACKOFF;
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    process.env.BENCH_DISABLE_RETRY_BACKOFF = "1";
  });

  it("logs phase_retry_backoff_delay with 1 000 ms for attempt 0 (no-failover path)", async () => {
    const phase = makePhase({ retryLimit: undefined as unknown as number });
    isRetryableProviderErrorMock.mockReturnValue(true);
    vi.spyOn(Math, "random").mockReturnValue(1);

    callModelMock
      .mockRejectedValueOnce(new Error("transient network timeout"))
      .mockResolvedValueOnce(SUCCESS_CALL);

    validatePhaseOutputMock.mockReturnValue(PASS_VALIDATION);

    const runPromise = executeWithRetry(makeCtx(phase), 201);
    await vi.runAllTimersAsync();
    const { result } = await runPromise;

    expect(result.status).toBe("passed");
    expect(callModelMock).toHaveBeenCalledTimes(2);

    const backoffEvent = logSessionEventMock.mock.calls.find(
      (c) => c[1] === "phase_retry_backoff_delay",
    );
    expect(backoffEvent, "phase_retry_backoff_delay must be logged").toBeTruthy();
    expect(backoffEvent![2]).toMatchObject({
      phaseId: "phase_1",
      attempt: 0,
      delayMs: 1_000,
      path: "canonical_cascade_single_provider",
    });
  });

  it("logs 2 000 ms delay for attempt 1 (exponential growth)", async () => {
    const phase = makePhase({ retryLimit: 2 });
    isRetryableProviderErrorMock.mockReturnValue(true);
    vi.spyOn(Math, "random").mockReturnValue(1);

    callModelMock
      .mockRejectedValueOnce(new Error("transient network timeout"))
      .mockRejectedValueOnce(new Error("transient network timeout"))
      .mockResolvedValueOnce(SUCCESS_CALL);

    validatePhaseOutputMock
      .mockReturnValueOnce(FAIL_VALIDATION)
      .mockReturnValueOnce(FAIL_VALIDATION)
      .mockReturnValue(PASS_VALIDATION);

    const runPromise = executeWithRetry(makeCtx(phase), 202);
    await vi.runAllTimersAsync();
    const { result } = await runPromise;

    expect(result.status).toBe("passed");

    const backoffEvents = logSessionEventMock.mock.calls.filter(
      (c) => c[1] === "phase_retry_backoff_delay",
    );
    expect(backoffEvents).toHaveLength(2);
    expect(backoffEvents[0][2]).toMatchObject({ attempt: 0, delayMs: 1_000 });
    expect(backoffEvents[1][2]).toMatchObject({ attempt: 1, delayMs: 2_000 });
  });

  it("no backoff event on the last attempt (attempt === effectiveRetryLimit)", async () => {
    const phase = makePhase({ retryLimit: 1 });
    isRetryableProviderErrorMock.mockReturnValue(true);
    vi.spyOn(Math, "random").mockReturnValue(1);

    callModelMock
      .mockRejectedValueOnce(new Error("transient network timeout"))
      .mockResolvedValueOnce(SUCCESS_CALL);

    validatePhaseOutputMock
      .mockReturnValueOnce(FAIL_VALIDATION)
      .mockReturnValue(PASS_VALIDATION);

    const runPromise = executeWithRetry(makeCtx(phase), 203);
    await vi.runAllTimersAsync();
    const { result } = await runPromise;

    expect(result.status).toBe("passed");

    const backoffEvents = logSessionEventMock.mock.calls.filter(
      (c) => c[1] === "phase_retry_backoff_delay",
    );
    // attempt 0 < effectiveRetryLimit (1) → delay fired
    expect(backoffEvents).toHaveLength(1);
    expect(backoffEvents[0][2]).toMatchObject({ attempt: 0, delayMs: 1_000 });
  });

  it("BENCH_DISABLE_RETRY_BACKOFF=1 suppresses all backoff events and delays", async () => {
    process.env.BENCH_DISABLE_RETRY_BACKOFF = "1";

    const phase = makePhase({ retryLimit: undefined as unknown as number });
    isRetryableProviderErrorMock.mockReturnValue(true);

    callModelMock
      .mockRejectedValueOnce(new Error("rate limit exceeded — 429"))
      .mockResolvedValueOnce(SUCCESS_CALL);

    validatePhaseOutputMock.mockReturnValue(PASS_VALIDATION);

    const { result } = await executeWithRetry(makeCtx(phase), 204);

    expect(result.status).toBe("passed");
    expect(callModelMock).toHaveBeenCalledTimes(2);

    const backoffEvent = logSessionEventMock.mock.calls.find(
      (c) => c[1] === "phase_retry_backoff_delay",
    );
    expect(backoffEvent, "no backoff event when kill switch is on").toBeUndefined();
  });

  it("transient full-jitter delay is capped at the configured 30 000 ms ceiling", async () => {
    const phase = makePhase({ retryLimit: 5 });
    isRetryableProviderErrorMock.mockReturnValue(true);
    vi.spyOn(Math, "random").mockReturnValue(1);

    callModelMock
      .mockRejectedValueOnce(new Error("transient network timeout"))
      .mockRejectedValueOnce(new Error("transient network timeout"))
      .mockRejectedValueOnce(new Error("transient network timeout"))
      .mockRejectedValueOnce(new Error("transient network timeout"))
      .mockRejectedValueOnce(new Error("transient network timeout"))
      .mockResolvedValueOnce(SUCCESS_CALL);

    validatePhaseOutputMock
      .mockReturnValueOnce(FAIL_VALIDATION)
      .mockReturnValueOnce(FAIL_VALIDATION)
      .mockReturnValueOnce(FAIL_VALIDATION)
      .mockReturnValueOnce(FAIL_VALIDATION)
      .mockReturnValueOnce(FAIL_VALIDATION)
      .mockReturnValue(PASS_VALIDATION);

    const runPromise = executeWithRetry(makeCtx(phase), 205);
    await vi.runAllTimersAsync();
    await runPromise;

    const backoffEvents = logSessionEventMock.mock.calls.filter(
      (c) => c[1] === "phase_retry_backoff_delay",
    );
    const delays = backoffEvents.map((c: unknown[]) => (c[2] as { delayMs: number }).delayMs);
    expect(Math.max(...delays)).toBeLessThanOrEqual(30_000);
    expect(retryBackoffDelayMs(10)).toBe(30_000);
  });

  it("canonical-cascade-exhausted path logs the outer retry backoff once", async () => {
    const phase = makePhase({ retryLimit: undefined as unknown as number });
    isRetryableProviderErrorMock.mockReturnValue(true);
    vi.spyOn(Math, "random").mockReturnValue(1);

    const cause = new Error("transient network timeout");
    const cascadeError = new RuntimeModelCascadeExhaustedError(
      "canonical cascade exhausted",
      [
        { provider: "openai", model: "gpt-5", role: "phase:phase_1:main", outcome: "error", failureKind: "provider_transient" },
        { provider: "anthropic", model: "claude-opus-4-1", role: "phase:phase_1:main", outcome: "error", failureKind: "provider_transient" },
      ],
      cause,
    );
    callModelMock
      .mockRejectedValueOnce(cascadeError)
      .mockResolvedValueOnce(SUCCESS_CALL);
    validatePhaseOutputMock.mockReturnValue(PASS_VALIDATION);

    const runPromise = executeWithRetry(makeCtx(phase), 206);
    await vi.runAllTimersAsync();
    const { result } = await runPromise;

    expect(result.status).toBe("passed");
    expect(callModelMock).toHaveBeenCalledTimes(2);

    const backoffEvent = logSessionEventMock.mock.calls.find(
      (c) => c[1] === "phase_retry_backoff_delay",
    );
    expect(backoffEvent).toBeTruthy();
    expect(backoffEvent![2]).toMatchObject({
      phaseId: "phase_1",
      attempt: 0,
      delayMs: 1_000,
      path: "canonical_cascade_exhausted",
    });
  });

  it("retries a cascade whose candidates are only temporarily quarantined", async () => {
    const phase = makePhase({ retryLimit: undefined as unknown as number });
    isRetryableProviderErrorMock.mockReturnValue(true);
    const cascadeError = new RuntimeModelCascadeExhaustedError(
      "canonical cascade temporarily quarantined",
      [
        {
          provider: "openai",
          model: "gpt-5",
          role: "phase:phase_1:main",
          outcome: "skipped_unhealthy",
          failureKind: "transient",
        },
        {
          provider: "gemini",
          model: "gemini-2.5-pro",
          role: "phase:phase_1:main",
          outcome: "skipped_unhealthy",
          failureKind: "rate_limited",
        },
      ],
    );
    callModelMock
      .mockRejectedValueOnce(cascadeError)
      .mockResolvedValueOnce(SUCCESS_CALL);
    validatePhaseOutputMock.mockReturnValue(PASS_VALIDATION);

    const runPromise = executeWithRetry(makeCtx(phase), 207);
    await vi.runAllTimersAsync();
    const { result } = await runPromise;

    expect(result.status).toBe("passed");
    expect(result.callError?.errorClass).not.toBe("NoViableProviderCandidate");
    expect(callModelMock).toHaveBeenCalledTimes(2);
  });

  it("emits a terminal provider disposition only after every candidate fails permanently", async () => {
    const cascadeError = new RuntimeModelCascadeExhaustedError(
      "canonical cascade permanently unavailable",
      [
        {
          provider: "openai",
          model: "gpt-5",
          role: "phase:phase_1:main",
          outcome: "error",
          failureKind: "model_unavailable",
        },
        {
          provider: "gemini",
          model: "gemini-2.5-pro",
          role: "phase:phase_1:main",
          outcome: "skipped_unhealthy",
          failureKind: "capability_unsupported",
        },
      ],
    );
    callModelMock.mockRejectedValueOnce(cascadeError);

    const { result } = await executeWithRetry(makeCtx(makePhase()), 208);

    expect(result.status).toBe("failed");
    expect(result.callError).toMatchObject({
      errorClass: "NoViableProviderCandidate",
    });
    expect(logSessionEventMock).toHaveBeenCalledWith(
      888_000,
      "no_viable_provider_candidate",
      expect.objectContaining({ phaseId: "phase_1" }),
    );
  });
});
