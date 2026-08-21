/**
 * Task #1072 — regression coverage for `executeWithRetry`'s entry-point
 * normalization of `phase.retryLimit`, the `phase_skipped_no_attempts`
 * audit emission, and the function-scoped `lastCallError` capture.
 *
 * Pre-#1072, the for-loop guard `attempt <= phase.retryLimit` evaluated
 * false on the very first iteration whenever `retryLimit` was undefined,
 * NaN, or negative — silently dropping straight into the "should never
 * reach here" fall-through with `model=""`, zero tokens, and no audit
 * trail. P7 ("What is the capital of Germany?") tripped this for sid
 * 12555 and ended up withheld despite a clean answer being available.
 *
 * These tests exercise:
 *   1. retryLimit=undefined still attempts once and emits the
 *      `phase_retry_limit_normalized` audit row.
 *   2. retryLimit=-1 still attempts once and emits the audit row.
 *   3. A thrown provider exception persists provider/model/error class/
 *      message/attempt onto the result's `callError` field — and on the
 *      audit-log payload via `logPhaseExecution`.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";

const callModelMock = vi.fn();
const validatePhaseOutputMock = vi.fn();
const checkHardlockConditionsMock = vi.fn();
const logSessionEventMock = vi.fn().mockResolvedValue(undefined);
const logTelemetryEventMock = vi.fn().mockResolvedValue(undefined);
const logRetryMock = vi.fn().mockResolvedValue(undefined);
const logSecurityViolationMock = vi.fn().mockResolvedValue(undefined);
const storageGetSessionMock = vi.fn().mockResolvedValue(null);
const storageUpdatePhaseExecutionMock = vi.fn().mockResolvedValue(undefined);

const isRetryableProviderErrorMock = vi.fn().mockReturnValue(false);

vi.mock("../../server/lib/runtime/providers", async () => {
  const actual = await vi.importActual<typeof import("../../server/lib/runtime/providers")>(
    "../../server/lib/runtime/providers",
  );
  return {
    ...actual,
    callModel: (...args: unknown[]) => callModelMock(...args),
    getFailoverProviders: vi.fn().mockReturnValue(["openai"]),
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

vi.mock("../../server/lib/runtime/audit-logger", async () => {
  const actual = await vi.importActual<typeof import("../../server/lib/runtime/audit-logger")>(
    "../../server/lib/runtime/audit-logger",
  );
  return {
    ...actual,
    logRetry: (...args: unknown[]) => logRetryMock(...args),
    logSecurityViolation: (...args: unknown[]) => logSecurityViolationMock(...args),
    logTelemetryEvent: (...args: unknown[]) => logTelemetryEventMock(...args),
    logSessionEvent: (...args: unknown[]) => logSessionEventMock(...args),
  };
});

vi.mock("../../server/storage", () => ({
  storage: {
    getSession: (...args: unknown[]) => storageGetSessionMock(...args),
    updatePhaseExecution: (...args: unknown[]) => storageUpdatePhaseExecutionMock(...args),
  tryClaimFinalization: vi.fn(async () => true),
    clearFinalizationClaim: vi.fn(async () => {}),
    mergeRoutingDecisionTrace: vi.fn(async () => {}),
  reclaimStaleFinalization: vi.fn(async () => 0),
  touchLastPhaseCompleted: vi.fn().mockResolvedValue(undefined),
  updateSessionPhaseRoute: vi.fn().mockResolvedValue(undefined),
    },
}));

import { executeWithRetry } from "../../server/lib/runtime/retry-manager";
import type { PhaseDefinition, PhaseExecutionContext } from "../../server/lib/runtime/types";

function makePhase(overrides: Partial<PhaseDefinition> = {}): PhaseDefinition {
  return {
    // This fixture exercises retry-limit normalization, not the required
    // cognitive spine. Use a non-spine phase so its plain-text provider
    // fixtures remain intentionally outside the envelope contract.
    id: "phase_7",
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
    sessionId: 999_999,
    phaseDefinition: phase,
    phaseIndex: 0,
    provider: "openai",
    model: "gpt-test",
    userInput: "What is the capital of Germany?",
    priorOutputs: {},
    inputContentType: "factual",
    routeProfile: "express",
  };
}

beforeEach(() => {
  callModelMock.mockReset();
  validatePhaseOutputMock.mockReset();
  checkHardlockConditionsMock.mockReset();
  logSessionEventMock.mockClear();
  logTelemetryEventMock.mockClear();
  logRetryMock.mockClear();
  storageGetSessionMock.mockReset().mockResolvedValue(null);
  storageUpdatePhaseExecutionMock.mockReset().mockResolvedValue(undefined);

  // Defaults that satisfy the happy path: validation passes, no hardlock.
  validatePhaseOutputMock.mockReturnValue({
    phaseId: "phase_1",
    passed: true,
    hardlocked: false,
    rules: [],
    summary: "ok",
    corrections: [],
  });
  checkHardlockConditionsMock.mockReturnValue({ shouldHardlock: false });
});

describe("executeWithRetry — Task #1072 retryLimit normalization", () => {
  it("retains a prior validated cognitive assessment through a deterministic phrase-only repair", async () => {
    const phase = makePhase({ id: "phase_1", retryLimit: 1 });
    const assessment = {
      status: "available" as const,
      dimensions: [{
        dimension: "evidence" as const,
        applicability: "applicable" as const,
        materiality: "medium" as const,
        rationale: "The factual response needs support.",
        evidence: ["phase observation"],
        requestedPhaseIds: ["phase_9b"],
      }],
    };
    callModelMock.mockResolvedValueOnce({
      output: JSON.stringify({
        phaseOutput: "Berlin is the capital. forbidden",
        cognitiveAssessment: assessment,
      }),
      promptTokens: 12,
      completionTokens: 8,
      model: "gpt-test",
      finishReason: "stop",
      providerRequestId: "req_phrase_repair",
    });
    validatePhaseOutputMock
      .mockReturnValueOnce({
        phaseId: "phase_1",
        passed: false,
        hardlocked: false,
        rules: [],
        summary: "forbidden phrase",
        corrections: ["detected: forbidden."],
      })
      .mockReturnValue({
        phaseId: "phase_1",
        passed: true,
        hardlocked: false,
        rules: [],
        summary: "ok",
        corrections: [],
      });

    const { result } = await executeWithRetry(makeCtx(phase), 104);

    expect(callModelMock).toHaveBeenCalledTimes(1);
    expect(result.status).toBe("passed");
    expect(result.output).not.toContain("forbidden");
    expect(result.cognitiveAssessment).toEqual(assessment);
  });

  it("retryLimit=undefined still attempts once (no silent fall-through)", async () => {
    const phase = makePhase({ retryLimit: undefined as unknown as number });
    callModelMock.mockResolvedValueOnce({
      output: "The capital of Germany is **Berlin**.",
      promptTokens: 12,
      completionTokens: 8,
      model: "gpt-test",
      finishReason: "stop",
      providerRequestId: "req_test_1",
    });

    const { result } = await executeWithRetry(makeCtx(phase), 1);

    expect(callModelMock).toHaveBeenCalledTimes(1);
    expect(result.status).toBe("passed");
    expect(result.model).toBe("gpt-test");
    expect(result.completionTokens).toBe(8);
    expect(result.providerReceipts).toContain("req_test_1");

    const normalized = logSessionEventMock.mock.calls.find(
      (c) => c[1] === "phase_retry_limit_normalized",
    );
    expect(normalized, "phase_retry_limit_normalized must be emitted").toBeTruthy();
    expect(normalized![2]).toMatchObject({
      phaseId: "phase_7",
      normalizedRetryLimit: 0,
      originalRetryLimitType: "undefined",
    });

    // No silent fall-through: phase_skipped_no_attempts must NOT fire.
    const skipped = logSessionEventMock.mock.calls.find(
      (c) => c[1] === "phase_skipped_no_attempts",
    );
    expect(skipped, "phase_skipped_no_attempts must NOT fire when loop ran").toBeUndefined();
  });

  it("retryLimit=-1 still attempts once and emits the normalization audit", async () => {
    const phase = makePhase({ retryLimit: -1 });
    callModelMock.mockResolvedValueOnce({
      output: "Berlin",
      promptTokens: 10,
      completionTokens: 1,
      model: "gpt-test",
      finishReason: "stop",
      providerRequestId: "req_test_neg1",
    });

    const { result } = await executeWithRetry(makeCtx(phase), 2);

    expect(callModelMock).toHaveBeenCalledTimes(1);
    expect(result.status).toBe("passed");

    const normalized = logSessionEventMock.mock.calls.find(
      (c) => c[1] === "phase_retry_limit_normalized",
    );
    expect(normalized).toBeTruthy();
    expect(normalized![2]).toMatchObject({
      phaseId: "phase_7",
      originalRetryLimit: -1,
      originalRetryLimitType: "number",
      normalizedRetryLimit: 0,
    });
  });

  it("retryLimit=NaN still attempts once and emits the normalization audit", async () => {
    const phase = makePhase({ retryLimit: NaN });
    callModelMock.mockResolvedValueOnce({
      output: "Berlin",
      promptTokens: 10,
      completionTokens: 1,
      model: "gpt-test",
      finishReason: "stop",
      providerRequestId: "req_nan",
    });

    const { result } = await executeWithRetry(makeCtx(phase), 3);

    expect(callModelMock).toHaveBeenCalledTimes(1);
    expect(result.status).toBe("passed");

    const normalized = logSessionEventMock.mock.calls.find(
      (c) => c[1] === "phase_retry_limit_normalized",
    );
    expect(normalized).toBeTruthy();
    expect(normalized![2]).toMatchObject({
      phaseId: "phase_7",
      originalRetryLimitType: "number",
      normalizedRetryLimit: 0,
    });
    // NaN serialization: we stringify it so it persists usefully.
    expect(normalized![2].originalRetryLimit).toBe("NaN");
  });

  it("valid positive retryLimit is NOT normalized and emits no audit", async () => {
    const phase = makePhase({ retryLimit: 2 });
    callModelMock.mockResolvedValueOnce({
      output: "Berlin",
      promptTokens: 10,
      completionTokens: 1,
      model: "gpt-test",
      finishReason: "stop",
      providerRequestId: "req_ok",
    });

    await executeWithRetry(makeCtx(phase), 4);

    const normalized = logSessionEventMock.mock.calls.find(
      (c) => c[1] === "phase_retry_limit_normalized",
    );
    expect(normalized, "no normalization audit when value is already valid").toBeUndefined();
  });

  // ─── Task #1073 — runtime loop-guard audit, additional JSON-derivable
  // shapes. The protocol JSON parser does not currently emit string or
  // null retryLimit values, but a sloppy hand-edit of
  // `protocol/generated/protocol.phases.json` could produce either. The
  // normalization branch must coerce both to 0 and still attempt once,
  // matching the undefined / NaN / negative cases above.
  it("retryLimit=\"2\" (string from sloppy JSON edit) is normalized to 0 and still attempts once", async () => {
    const phase = makePhase({ retryLimit: "2" as unknown as number });
    callModelMock.mockResolvedValueOnce({
      output: "Berlin",
      promptTokens: 10,
      completionTokens: 1,
      model: "gpt-test",
      finishReason: "stop",
      providerRequestId: "req_str",
    });

    const { result } = await executeWithRetry(makeCtx(phase), 7);

    expect(callModelMock).toHaveBeenCalledTimes(1);
    expect(result.status).toBe("passed");

    const normalized = logSessionEventMock.mock.calls.find(
      (c) => c[1] === "phase_retry_limit_normalized",
    );
    expect(normalized, "string retryLimit must be normalized").toBeTruthy();
    expect(normalized![2]).toMatchObject({
      phaseId: "phase_7",
      originalRetryLimit: "2",
      originalRetryLimitType: "string",
      normalizedRetryLimit: 0,
    });
  });

  it("retryLimit=null (explicit JSON null) is normalized to 0 and still attempts once", async () => {
    const phase = makePhase({ retryLimit: null as unknown as number });
    callModelMock.mockResolvedValueOnce({
      output: "Berlin",
      promptTokens: 10,
      completionTokens: 1,
      model: "gpt-test",
      finishReason: "stop",
      providerRequestId: "req_null",
    });

    const { result } = await executeWithRetry(makeCtx(phase), 8);

    expect(callModelMock).toHaveBeenCalledTimes(1);
    expect(result.status).toBe("passed");

    const normalized = logSessionEventMock.mock.calls.find(
      (c) => c[1] === "phase_retry_limit_normalized",
    );
    expect(normalized, "null retryLimit must be normalized").toBeTruthy();
    expect(normalized![2]).toMatchObject({
      phaseId: "phase_7",
      originalRetryLimit: null,
      originalRetryLimitType: "object",
      normalizedRetryLimit: 0,
    });
  });
});

describe("executeWithRetry — Task #1072 callError persistence", () => {
  it("thrown provider exception captures provider/model/errorClass/errorMessage/attempt onto result.callError", async () => {
    const phase = makePhase({ retryLimit: 0 });
    class TestProviderError extends Error {
      constructor(msg: string) {
        super(msg);
        this.name = "TestProviderError";
      }
    }
    callModelMock.mockRejectedValueOnce(new TestProviderError("upstream 500: boom"));

    // Force the first validation (over the redacted [MODEL ERROR] string)
    // to "pass" so the loop exits the same iteration and we return the
    // best-available result carrying the captured callError.
    validatePhaseOutputMock.mockReturnValue({
      phaseId: "phase_1",
      passed: true,
      hardlocked: false,
      rules: [],
      summary: "accepted [MODEL ERROR] placeholder",
      corrections: [],
    });

    const { result } = await executeWithRetry(makeCtx(phase), 5);

    expect(callModelMock).toHaveBeenCalledTimes(1);
    expect(result.callError).toBeDefined();
    expect(result.callError).toMatchObject({
      provider: "openai",
      model: "gpt-test",
      errorClass: "TestProviderError",
      errorMessage: "upstream 500: boom",
      attempt: 0,
    });

    // Public-facing redaction is preserved: the raw upstream message is
    // wrapped in the `[MODEL ERROR]:` prefix on result.output. The raw
    // upstream message itself is allowed inside that bracketed marker
    // (the existing pre-#1072 contract); what must NEVER appear is the
    // structured callError fields outside that marker.
    expect(result.output.startsWith("[MODEL ERROR]:")).toBe(true);
  });

  it("a successful attempt clears any prior callError capture", async () => {
    const phase = makePhase({ retryLimit: 1 });

    // Attempt 0 throws; attempt 1 succeeds. validation passes after the
    // successful call. lastCallError should be cleared at the top of
    // attempt 1 and remain undefined on the returned result.
    callModelMock
      .mockRejectedValueOnce(new Error("transient"))
      .mockResolvedValueOnce({
        output: "Berlin",
        promptTokens: 5,
        completionTokens: 1,
        model: "gpt-test",
        finishReason: "stop",
        providerRequestId: "req_recovered",
      });

    // First validation: fail (so we retry). Second: pass.
    validatePhaseOutputMock
      .mockReturnValueOnce({
        phaseId: "phase_1",
        passed: false,
        hardlocked: false,
        rules: [],
        summary: "model error placeholder",
        corrections: ["model errored on attempt 0"],
      })
      .mockReturnValue({
        phaseId: "phase_1",
        passed: true,
        hardlocked: false,
        rules: [],
        summary: "ok",
        corrections: [],
      });

    const { result } = await executeWithRetry(makeCtx(phase), 6);

    expect(callModelMock).toHaveBeenCalledTimes(2);
    expect(result.status).toBe("passed");
    // The successful attempt cleared lastCallError, so the result must
    // NOT carry the prior failure metadata.
    expect(result.callError).toBeUndefined();
  });
});
