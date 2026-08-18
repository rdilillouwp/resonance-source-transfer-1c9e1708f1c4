/**
 * Task #1103 — Unit tests for the baseline lifecycle helper.
 *
 * The helper (`runBaselineWithLifecycle` in
 * `server/lib/runtime/baseline-runner.ts`) is the new single owner of the
 * baseline call's status writes. Production run #93 hung silently because
 * the baseline IIFE was duplicated across two routes, wrote outcome only
 * into a free-text `standardError` column, and offered no machine-
 * readable status for the new manual retry endpoint.
 *
 * These tests pin the four lifecycle paths the helper must guarantee:
 *
 *   1. Happy path — first attempt succeeds → status "succeeded",
 *      retryAvailable = false, no retry counter bump, onSuccess hook
 *      fires, persisted standardOutput is the provider's output.
 *
 *   2. Auto-retry success — first attempt throws a retryable error, the
 *      second attempt succeeds → status walks running → retrying →
 *      succeeded, retry counter is bumped exactly once, onSuccess hook
 *      fires with the retry's output.
 *
 *   3. Auto-retry failure — both attempts throw retryable errors →
 *      status ends "failed", retryAvailable = true (so the manual retry
 *      route can fire), failureReason = "transient", onFailure hook
 *      fires with the user-facing error string.
 *
 *   4. Permanent failure (missing key) — first attempt throws an error
 *      whose message indicates a missing API key → status "failed",
 *      retryAvailable = false (manual retry would just fail the same
 *      way), no auto-retry attempted, failureReason = "missing_key".
 *
 * The storage layer and provider call are mocked via vi.mock so the test
 * exercises only the helper's branching logic.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";

// ── Mocks ────────────────────────────────────────────────────────────────
// Storage is the helper's only collaborator besides the provider wrapper.
// We mock every method the helper touches; default each to a resolved
// no-op so a test that doesn't care about a particular method doesn't
// have to re-stub it.
const setBaselineStatusMock = vi.fn().mockResolvedValue(undefined);
const incrementBaselineRetryCountMock = vi.fn().mockResolvedValue({ count: 1 });
const updateSessionStandardOutputMock = vi.fn().mockResolvedValue(undefined);
const updateSessionStandardErrorMock = vi.fn().mockResolvedValue(undefined);
const createAuditLogMock = vi.fn().mockResolvedValue(undefined);

vi.mock("../../server/storage", () => ({
  storage: {
    setBaselineStatus: (...args: unknown[]) => setBaselineStatusMock(...args),
    incrementBaselineRetryCount: (...args: unknown[]) => incrementBaselineRetryCountMock(...args),
    updateSessionStandardOutput: (...args: unknown[]) => updateSessionStandardOutputMock(...args),
    updateSessionStandardError: (...args: unknown[]) => updateSessionStandardErrorMock(...args),
    createAuditLog: (...args: unknown[]) => createAuditLogMock(...args),
    touchLastPhaseCompleted: vi.fn().mockResolvedValue(undefined),
    updateSessionPhaseRoute: vi.fn().mockResolvedValue(undefined),
  },
}));

// callModel is the only provider-side function the helper invokes. We
// replace it with a per-test mock so we can simulate success, transient
// failure, and missing-key failure without hitting the network.
// isRetryableProviderError is preserved as the real implementation —
// the helper's classifier delegates to it, so we want the real
// retry-classification logic exercised in the auto-retry branch tests.
const callModelMock = vi.fn();
vi.mock("../../server/lib/runtime/providers", async () => {
  const actual = await vi.importActual<typeof import("../../server/lib/runtime/providers")>(
    "../../server/lib/runtime/providers",
  );
  return {
    ...actual,
    callModel: (...args: unknown[]) => callModelMock(...args),
    // Provider discovery/credential availability is covered separately. This
    // lifecycle suite owns the attempt/retry/status state machine, so keep its
    // provider chain deterministic even when the local test process has no
    // operator credentials configured.
    getFailoverProviders: (primary: string) => [primary],
  };
});

import { runBaselineWithLifecycle } from "../../server/lib/runtime/baseline-runner";

beforeEach(() => {
  vi.clearAllMocks();
  // Default: a plausible retry-counter return so retry branch tests can
  // observe a count even if they don't override.
  incrementBaselineRetryCountMock.mockResolvedValue({ count: 1 });
});

describe("runBaselineWithLifecycle — happy path", () => {
  it("first-attempt success persists succeeded with retryAvailable=false and no retry counter bump", async () => {
    callModelMock.mockResolvedValueOnce({ output: "Hello from baseline." });
    const onSuccess = vi.fn();
    const onFailure = vi.fn();

    const result = await runBaselineWithLifecycle({
      sessionId: 42,
      provider: "openai",
      model: "gpt-x",
      userApiKey: "test-openai-key",
      userInput: "what is 2+2?",
      callSite: "single-run",
      onSuccess,
      onFailure,
    });

    expect(result).toEqual({
      ok: true,
      output: "Hello from baseline.",
      retryAvailable: false,
      retryCount: 0,
    });

    // Lifecycle: running first, then succeeded. No "retrying" hop.
    const statuses = setBaselineStatusMock.mock.calls.map(c => c[1]);
    expect(statuses).toEqual(["running", "succeeded"]);
    expect(setBaselineStatusMock).toHaveBeenCalledWith(42, "succeeded", expect.objectContaining({
      retryAvailable: false,
      lastError: null,
    }));

    // standardOutput stored as raw, error path NOT touched.
    expect(updateSessionStandardOutputMock).toHaveBeenCalledWith(42, "Hello from baseline.", "raw", undefined);
    expect(updateSessionStandardErrorMock).not.toHaveBeenCalled();

    // Retry counter must NOT bump on first-try success.
    expect(incrementBaselineRetryCountMock).not.toHaveBeenCalled();

    // Hooks: success only.
    expect(onSuccess).toHaveBeenCalledWith("Hello from baseline.");
    expect(onFailure).not.toHaveBeenCalled();

    // Audit rows: started + succeeded.
    const actions = createAuditLogMock.mock.calls.map(c => c[0].action);
    expect(actions).toContain("baseline_started");
    expect(actions).toContain("baseline_succeeded");
    expect(actions).not.toContain("baseline_failed");
    expect(actions).not.toContain("baseline_auto_retry");
  });
});

describe("runBaselineWithLifecycle — auto-retry success", () => {
  it("retryable error then success → status walks running→retrying→succeeded and counter bumps once", async () => {
    // First call: retryable 503. Second call: success.
    const fiveOhThree = Object.assign(new Error("upstream 503 try again"), { status: 503 });
    callModelMock
      .mockRejectedValueOnce(fiveOhThree)
      .mockResolvedValueOnce({ output: "retry-success body" });
    incrementBaselineRetryCountMock.mockResolvedValueOnce({ count: 1 });

    const onSuccess = vi.fn();
    const result = await runBaselineWithLifecycle({
      sessionId: 7,
      provider: "openai",
      model: "gpt-x",
      userApiKey: "test-openai-key",
      userInput: "ping",
      callSite: "single-run",
      onSuccess,
    });

    expect(result.ok).toBe(true);
    expect(result.output).toBe("retry-success body");
    expect(result.retryCount).toBe(1);
    expect(result.retryAvailable).toBe(false);

    const statuses = setBaselineStatusMock.mock.calls.map(c => c[1]);
    expect(statuses).toEqual(["running", "retrying", "succeeded"]);

    // Counter bumped exactly once (one auto-retry budget).
    expect(incrementBaselineRetryCountMock).toHaveBeenCalledTimes(1);

    // Two callModel attempts.
    expect(callModelMock).toHaveBeenCalledTimes(2);

    // Hook fired with the retry output (not the failed first one).
    expect(onSuccess).toHaveBeenCalledWith("retry-success body");

    const actions = createAuditLogMock.mock.calls.map(c => c[0].action);
    expect(actions).toContain("baseline_auto_retry");
    expect(actions).toContain("baseline_succeeded");
    expect(actions).not.toContain("baseline_failed");
  }, 10_000);
});

describe("runBaselineWithLifecycle — auto-retry failure → manual-retry-eligible", () => {
  it("two retryable errors → failed with retryAvailable=true and failureReason=transient", async () => {
    const prevPriority = process.env.FAILOVER_PROVIDER_PRIORITY;
    process.env.FAILOVER_PROVIDER_PRIORITY = "openai";
    const fiveOhThree = Object.assign(new Error("upstream 503 try again"), { status: 503 });
    callModelMock
      .mockRejectedValueOnce(fiveOhThree)
      .mockRejectedValueOnce(fiveOhThree);
    incrementBaselineRetryCountMock.mockResolvedValueOnce({ count: 1 });

    const onFailure = vi.fn();
    const result = await runBaselineWithLifecycle({
      sessionId: 9,
      provider: "openai",
      model: "gpt-x",
      userApiKey: "test-openai-key",
      userInput: "ping",
      callSite: "comparison-run",
      onFailure,
    });

    expect(result.ok).toBe(false);
    expect(result.failureReason).toBe("transient");
    // Manual retry route depends on this being true to allow the user to
    // try again from the UI.
    expect(result.retryAvailable).toBe(true);
    expect(result.retryCount).toBe(1);

    // Final status row carries retryAvailable=true so the route can serve.
    expect(setBaselineStatusMock).toHaveBeenCalledWith(9, "failed", expect.objectContaining({
      retryAvailable: true,
      lastError: "Baseline unavailable — temporary error, please retry.",
    }));

    expect(updateSessionStandardErrorMock).toHaveBeenCalledWith(
      9,
      "Baseline unavailable — temporary error, please retry.",
    );
    expect(onFailure).toHaveBeenCalledWith(
      "Baseline unavailable — temporary error, please retry.",
      "transient",
    );

    const actions = createAuditLogMock.mock.calls.map(c => c[0].action);
    expect(actions).toContain("baseline_auto_retry");
    expect(actions).toContain("baseline_failed");

    if (prevPriority === undefined) delete process.env.FAILOVER_PROVIDER_PRIORITY;
    else process.env.FAILOVER_PROVIDER_PRIORITY = prevPriority;
  }, 10_000);
});

describe("runBaselineWithLifecycle — permanent failure (missing key)", () => {
  it("missing-key error fails fast with retryAvailable=false and no second attempt", async () => {
    callModelMock.mockRejectedValueOnce(new Error("no server API key is configured for openai"));

    const onFailure = vi.fn();
    const result = await runBaselineWithLifecycle({
      sessionId: 11,
      provider: "openai",
      model: "gpt-x",
      userApiKey: "test-openai-key",
      userInput: "ping",
      callSite: "single-run",
      onFailure,
    });

    expect(result.ok).toBe(false);
    expect(result.failureReason).toBe("missing_key");
    // Manual retry MUST be refused — same key would still be missing.
    expect(result.retryAvailable).toBe(false);
    expect(result.retryCount).toBe(0);

    // Only one callModel — no auto-retry on permanent errors.
    expect(callModelMock).toHaveBeenCalledTimes(1);
    expect(incrementBaselineRetryCountMock).not.toHaveBeenCalled();

    expect(setBaselineStatusMock).toHaveBeenCalledWith(11, "failed", expect.objectContaining({
      retryAvailable: false,
      lastError: "Baseline unavailable — API key not configured.",
    }));
    expect(onFailure).toHaveBeenCalledWith(
      "Baseline unavailable — API key not configured.",
      "missing_key",
    );
  });
});
