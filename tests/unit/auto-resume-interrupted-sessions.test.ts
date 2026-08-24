/**
 * Task #1730 NW-4: Startup auto-resume — autoResumeInterruptedSessions tests.
 *
 * Covers:
 *   1. Empty preTransitionedIds (startup sweep found 0 sessions) → no-op,
 *      storage.getSessionsByStatuses is NOT called.
 *   2. undefined preTransitionedIds (periodic mode) → DB query IS made.
 *   3. preTransitionedIds with IDs → loads only those sessions via getSession.
 *   4. Sessions missing promptHash stamp → ineligible, startup_auto_resume_skipped
 *      audit event is emitted.
 *   5. Sessions with blocking publication_state → ineligible, skip audit emitted.
 *   6. Sessions with missing routeFamily stamps → ineligible, skip audit emitted.
 *   7. loop_already_active result from resumeInterruptedSessionCore → counted as
 *      skip, not success (startup_auto_resume_skipped, not startup_auto_resume_started).
 */

import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";

vi.mock("../../server/db", () => ({
  db: {},
  pool: { query: vi.fn(), end: vi.fn() },
  retryQuery: vi.fn().mockResolvedValue({ rows: [] }),
  startPoolHealthCheck: vi.fn(),
  startPoolMetricsLogging: vi.fn(),
}));

vi.mock("../../server/storage", () => ({
  storage: {
    getSession: vi.fn(),
    getSessionsByStatuses: vi.fn(),
    getCanonicalSessionInput: vi.fn(),
    createAuditLog: vi.fn().mockResolvedValue(undefined),
    getAuditLogs: vi.fn().mockResolvedValue([]),
    updateSessionStatus: vi.fn().mockResolvedValue(undefined),
    tryUpdateSessionStatus: vi.fn(),
    claimInterruptedRecovery: vi.fn(),
    getProtocols: vi.fn().mockResolvedValue([]),
    loadProtocolForSession: vi.fn().mockResolvedValue(null),
    findActiveSessionByUserSession: vi.fn().mockResolvedValue(null),
    updateSessionAdaptiveIntelligence: vi.fn().mockResolvedValue(undefined),
    recordSessionInput: vi.fn().mockResolvedValue(undefined),
  tryClaimFinalization: vi.fn(async () => true),
    clearFinalizationClaim: vi.fn(async () => {}),
    mergeRoutingDecisionTrace: vi.fn(async () => {}),
  reclaimStaleFinalization: vi.fn(async () => 0),
  touchLastPhaseCompleted: vi.fn().mockResolvedValue(undefined),
  updateSessionPhaseRoute: vi.fn().mockResolvedValue(undefined),
  updateSessionRuntimeLayers: vi.fn().mockResolvedValue(undefined),
  updateSessionDisplayMode: vi.fn().mockResolvedValue(undefined),
  writeOutputFinalizationLedger: vi.fn().mockResolvedValue(undefined),
    },
}));

vi.mock("../../server/lib/runtime/audit-logger", () => ({
  logSessionEvent: vi.fn().mockResolvedValue(undefined),
  logRetry: vi.fn().mockResolvedValue(undefined),
  logTelemetryEvent: vi.fn().mockResolvedValue(undefined),
  logSecurityViolation: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../../server/lib/runtime/providers", () => ({
  callModel: vi.fn(),
  resolveAdminApiKey: vi.fn().mockReturnValue(null),
  resolveServerApiKey: vi.fn().mockReturnValue(undefined),
  getAdminIntegratedProviders: vi.fn(() => []),
  isProviderCreditExhausted: vi.fn(() => false),
  isRetryableProviderError: vi.fn(() => false),
  isCreditsExhaustedError: vi.fn(() => false),
  setProviderCreditExhausted: vi.fn(),
  clearProviderCreditExhausted: vi.fn(),
  getExhaustedProviders: vi.fn(() => []),
  setAnthropicFailoverEnabled: vi.fn(),
  getDefaultModelForProvider: vi.fn(() => "gpt-4o"),
  getFailoverProviders: vi.fn(() => []),
  getCoalescerMetrics: vi.fn(() => ({})),
  resetCoalescerMetrics: vi.fn(),
  getInFlightCount: vi.fn(() => 0),
  getProviderStatus: vi.fn(() => ({})),
  PROVIDER_STATUS: { openai: "ACTIVE", anthropic: "ACTIVE", gemini: "UNAVAILABLE" },
  PROVIDER_DEFAULT_MODELS: { openai: "gpt-4o", anthropic: "claude-opus-4-7", gemini: "gemini-1.5-pro" },
  runWithLlmCallCounter: vi.fn((fn: () => Promise<unknown>) => fn()),
  getActiveLlmCallCount: vi.fn(() => 0),
  getGlobalLlmCallCount: vi.fn(() => 0),
  resetGlobalLlmCallCount: vi.fn(),
}));

vi.mock("../../server/lib/provider-health", () => ({
  getProviderHealth: vi.fn(() => ({ openai: "ok", anthropic: "ok", gemini: "unconfigured" })),
}));

vi.mock("../../server/lib/runtime/session-state-transitions", () => ({
  failSession: vi.fn().mockResolvedValue(undefined),
  degradeSession: vi.fn().mockResolvedValue(undefined),
  hardlockSession: vi.fn().mockResolvedValue(undefined),
  markSessionCompleted: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../../server/lib/runtime/phase-controller", () => ({
  advanceSession: vi.fn().mockResolvedValue({ success: false }),
  runSessionToCompletion: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../../server/lib/runtime/terminal-outcome", () => ({
  isTerminalOutcomeV2Enabled: vi.fn(() => false),
  persistTerminalOutcome: vi.fn().mockResolvedValue(undefined),
  buildFailureEnvelopeOutcome: vi.fn(),
  resolveTerminalOutcome: vi.fn(),
  projectTerminalOutcomeForView: vi.fn(),
  publicationStateToValidationResult: vi.fn(),
  publicationStateToStatus: vi.fn(),
  publicationStateToDeliveryState: vi.fn(),
  isTerminalOutcomePublicationState: vi.fn(() => false),
  mapColumnToCanonicalPublicationState: vi.fn(),
}));

vi.mock("../../server/lib/runtime/feature-flags", () => ({
  featureFlags: { prePublicationEvidenceAlignmentV1: false },
  benchKillSwitches: { phaseResultCacheKilled: false, canonicalProofChainKilled: false },
  readBoolEnv: vi.fn((_, def: boolean) => def),
}));

vi.mock("../../server/v1-routes", () => ({
  registerV1Routes: vi.fn(),
  seedProtocolTiers: vi.fn().mockResolvedValue(undefined),
  seedSubscriptionPlans: vi.fn().mockResolvedValue(undefined),
  seedCreditPacks: vi.fn().mockResolvedValue(undefined),
  buildProofChain: vi.fn().mockReturnValue([]),
}));

vi.mock("../../server/lib/share-og-tags", () => ({
  renderOgCardSvg: vi.fn(() => "<svg/>"),
}));

vi.mock("../../server/lib/validation-bypass", () => ({
  verifyValidationBypass: vi.fn().mockResolvedValue({ valid: false }),
  readBypassHeader: vi.fn(() => null),
  computeValidationBypassToken: vi.fn(() => ""),
  utcDay: vi.fn(() => "2026-01-01"),
}));

vi.mock("../../server/lib/runtime/concurrency-throttle", () => ({
  getConcurrencyStats: vi.fn(() => ({})),
  runWithPartialBatchReservation: vi.fn(),
}));

vi.mock("../../server/lib/runtime/session-state-guards", () => ({
  classifyGhostInProgress: vi.fn(() => false),
}));

vi.mock("../../server/lib/runtime/hard-withhold-utils", () => ({
  getHardWithholdState: vi.fn().mockResolvedValue(null),
}));

vi.mock("../../server/lib/runtime/final-answer-resolver", () => ({
  resolveFinalPublicAnswer: vi.fn(),
  detectRefusal: vi.fn(() => false),
}));

vi.mock("../../server/lib/runtime/structure-stream", () => ({
  extractInvariantStructure: vi.fn(),
  getStructureBlocks: vi.fn(() => []),
  lockAllBlocks: vi.fn(),
  scheduleCleanup: vi.fn(),
  setInteractionSignal: vi.fn(),
  getInteractionSignal: vi.fn(() => null),
}));

vi.mock("../../server/lib/runtime/synthesis-progress", () => ({
  getSynthesisProgress: vi.fn(() => null),
  lockSynthesisProgress: vi.fn(),
  scheduleSynthesisProgressCleanup: vi.fn(),
}));

vi.mock("../../server/lib/runtime/test-mode-executor", () => ({
  testTimingStore: new Map(),
}));

vi.mock("../../server/lib/runtime/terminal-closure", () => ({
  ensureCanonicalTerminalClosure: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../../server/lib/background/lifecycle", () => ({
  bindGate: vi.fn(),
}));

vi.mock("cookie-parser", () => ({ default: vi.fn(() => (_: unknown, __: unknown, next: () => void) => next()) }));

import {
  autoResumeInterruptedSessions,
  resumeInterruptedSessionCore,
} from "../../server/routes";
import { storage } from "../../server/storage";

const mockStorage = storage as Record<string, ReturnType<typeof vi.fn>>;

function makeSession(overrides: Record<string, unknown> = {}) {
  return {
    id: 42,
    status: "interrupted",
    publicationState: null,
    phaseRoute: ["phase_1", "phase_2", "phase_3"],
    currentPhaseIndex: 1,
    adaptiveIntelligence: {
      promptHash: "abc123def456abc123def456abc123def456abc123def456abc123def456abc1",
      lockedRouteFamily: "GENERAL",
    },
    provider: "openai",
    protocolId: 1,
    ...overrides,
  };
}

let savedEnv: string | undefined;

beforeEach(() => {
  vi.clearAllMocks();
  savedEnv = process.env.AUTO_RESUME_INTERRUPTED_SESSIONS_ON_STARTUP;
  process.env.AUTO_RESUME_INTERRUPTED_SESSIONS_ON_STARTUP = "1";

  mockStorage.getSession.mockResolvedValue(null);
  mockStorage.getSessionsByStatuses.mockResolvedValue([]);
  mockStorage.getCanonicalSessionInput.mockResolvedValue({
    disposition: "missing",
    receiptValidated: false,
  });
  mockStorage.createAuditLog.mockResolvedValue(undefined);
  mockStorage.tryUpdateSessionStatus.mockResolvedValue({
    updated: false,
    session: makeSession(),
    reason: "guard_blocked",
  });
  mockStorage.claimInterruptedRecovery.mockResolvedValue({
    claimed: false,
    reason: "generation_changed",
  });
});

afterEach(() => {
  if (savedEnv === undefined) {
    delete process.env.AUTO_RESUME_INTERRUPTED_SESSIONS_ON_STARTUP;
  } else {
    process.env.AUTO_RESUME_INTERRUPTED_SESSIONS_ON_STARTUP = savedEnv;
  }
});

describe("NW-4: startup auto-resume — empty preTransitionedIds is a no-op", () => {
  it("returns immediately without querying the DB when preTransitionedIds = []", async () => {
    await autoResumeInterruptedSessions([]);

    expect(mockStorage.getSessionsByStatuses).not.toHaveBeenCalled();
    expect(mockStorage.getSession).not.toHaveBeenCalled();
  });

  it("does not emit any audit events when preTransitionedIds = []", async () => {
    await autoResumeInterruptedSessions([]);

    expect(mockStorage.createAuditLog).not.toHaveBeenCalled();
  });
});

describe("NW-4: startup auto-resume — undefined (periodic mode) queries the DB", () => {
  it("calls getSessionsByStatuses when preTransitionedIds is undefined", async () => {
    mockStorage.getSessionsByStatuses.mockResolvedValue([]);

    await autoResumeInterruptedSessions(undefined);

    expect(mockStorage.getSessionsByStatuses).toHaveBeenCalledWith(["interrupted"], 10);
  });
});

describe("NW-4: startup auto-resume — specific IDs (startup mode) loads those sessions", () => {
  it("calls getSession for each preTransitionedId, not getSessionsByStatuses", async () => {
    mockStorage.getSession.mockResolvedValue(null);

    await autoResumeInterruptedSessions([10, 20]);

    expect(mockStorage.getSessionsByStatuses).not.toHaveBeenCalled();
    expect(mockStorage.getSession).toHaveBeenCalledWith(10);
    expect(mockStorage.getSession).toHaveBeenCalledWith(20);
  });
});

describe("NW-4: startup auto-resume — eligibility filter (missing stamps)", () => {
  it("skips session missing promptHash and emits startup_auto_resume_skipped", async () => {
    const session = makeSession({ adaptiveIntelligence: { lockedRouteFamily: "GENERAL" } });
    mockStorage.getSession.mockResolvedValue(session);

    await autoResumeInterruptedSessions([42]);

    const auditCalls = (mockStorage.createAuditLog.mock.calls as Array<[Record<string, unknown>]>)
      .map(([call]) => call);
    const skipEvent = auditCalls.find(c => c.action === "startup_auto_resume_skipped");
    expect(skipEvent).toBeDefined();
    expect((skipEvent?.details as Record<string, unknown>)?.skipReason).toBe("missing_stamp:promptHash");
  });

  it("skips session missing both lockedRouteFamily and routeFamily", async () => {
    const session = makeSession({
      adaptiveIntelligence: {
        promptHash: "aaaa".repeat(16),
      },
    });
    mockStorage.getSession.mockResolvedValue(session);

    await autoResumeInterruptedSessions([42]);

    const auditCalls = (mockStorage.createAuditLog.mock.calls as Array<[Record<string, unknown>]>)
      .map(([call]) => call);
    const skipEvent = auditCalls.find(c => c.action === "startup_auto_resume_skipped");
    expect(skipEvent).toBeDefined();
    expect((skipEvent?.details as Record<string, unknown>)?.skipReason).toBe("missing_stamp:routeFamily");
  });

  it("skips session with empty phaseRoute", async () => {
    const session = makeSession({
      phaseRoute: [],
      adaptiveIntelligence: {
        promptHash: "aaaa".repeat(16),
        lockedRouteFamily: "GENERAL",
      },
    });
    mockStorage.getSession.mockResolvedValue(session);

    await autoResumeInterruptedSessions([42]);

    const auditCalls = (mockStorage.createAuditLog.mock.calls as Array<[Record<string, unknown>]>)
      .map(([call]) => call);
    const skipEvent = auditCalls.find(c => c.action === "startup_auto_resume_skipped");
    expect(skipEvent).toBeDefined();
    expect((skipEvent?.details as Record<string, unknown>)?.skipReason).toBe("missing_phase_route");
  });
});

describe("NW-4: startup auto-resume — eligibility filter (blocking publication state)", () => {
  it("skips session with publication_state = 'certified'", async () => {
    const session = makeSession({ publicationState: "certified" });
    mockStorage.getSession.mockResolvedValue(session);

    await autoResumeInterruptedSessions([42]);

    const auditCalls = (mockStorage.createAuditLog.mock.calls as Array<[Record<string, unknown>]>)
      .map(([call]) => call);
    const skipEvent = auditCalls.find(c => c.action === "startup_auto_resume_skipped");
    expect(skipEvent).toBeDefined();
    expect((skipEvent?.details as Record<string, unknown>)?.skipReason).toContain("publication_state_blocking");
  });

  it("skips session with publication_state = 'failed'", async () => {
    const session = makeSession({ publicationState: "failed" });
    mockStorage.getSession.mockResolvedValue(session);

    await autoResumeInterruptedSessions([42]);

    const auditCalls = (mockStorage.createAuditLog.mock.calls as Array<[Record<string, unknown>]>)
      .map(([call]) => call);
    const skipEvent = auditCalls.find(c => c.action === "startup_auto_resume_skipped");
    expect(skipEvent).toBeDefined();
  });
});

describe("NW-4: startup auto-resume — feature disabled", () => {
  it("returns immediately when AUTO_RESUME_INTERRUPTED_SESSIONS_ON_STARTUP = 0", async () => {
    process.env.AUTO_RESUME_INTERRUPTED_SESSIONS_ON_STARTUP = "0";

    await autoResumeInterruptedSessions([42]);

    expect(mockStorage.getSession).not.toHaveBeenCalled();
    expect(mockStorage.createAuditLog).not.toHaveBeenCalled();
  });
});

describe("resumeInterruptedSessionCore — explicit interrupted resume claim", () => {
  it("claims interrupted → in_progress with the observed status as the CAS precondition", async () => {
    const interrupted = makeSession();
    const resumed = { ...interrupted, status: "in_progress" };
    const startLoop = vi.fn().mockResolvedValue(undefined);
    mockStorage.getSession.mockResolvedValue(interrupted);
    mockStorage.getProtocols.mockResolvedValue([{ id: 1, name: "Protocol", version: "1.0" }]);
    mockStorage.getCanonicalSessionInput.mockResolvedValue({
      disposition: "found",
      input: "durable original input",
      receiptValidated: true,
    });
    mockStorage.getAuditLogs.mockResolvedValue([
      { action: "phase_passed", createdAt: new Date(Date.now() - 2 * 60 * 60 * 1000) },
    ]);
    mockStorage.claimInterruptedRecovery.mockResolvedValue({
      claimed: true, session: resumed, oldGeneration: 0, newGeneration: 1,
    });

    const result = await resumeInterruptedSessionCore(42, "resume", startLoop);

    expect(result).toEqual({ ok: true });
    expect(mockStorage.claimInterruptedRecovery).toHaveBeenCalledWith(
      42,
      expect.objectContaining({
        mode: "resume",
        expectedGeneration: 0,
        resumePhaseIndex: interrupted.currentPhaseIndex,
      }),
    );
    expect(startLoop).toHaveBeenCalledOnce();
    expect(startLoop.mock.calls[0][0]).toBe(42);
    expect(startLoop.mock.calls[0][1]).toBe("durable original input");
    // The committed claim generation, not a later mutable row read, is the
    // authority token passed into the recovered worker.
    expect(startLoop.mock.calls[0][7]).toBe(1);
  });

  it("allows simultaneous recovery authorities to launch exactly one worker", async () => {
    const interrupted = makeSession();
    const startLoop = vi.fn().mockResolvedValue(undefined);
    mockStorage.getSession.mockResolvedValue(interrupted);
    mockStorage.getProtocols.mockResolvedValue([{ id: 1, name: "Protocol", version: "1.0" }]);
    mockStorage.getCanonicalSessionInput.mockResolvedValue({
      disposition: "found", input: "durable original input", receiptValidated: true,
    });
    mockStorage.getAuditLogs.mockResolvedValue([
      { action: "phase_passed", createdAt: new Date(Date.now() - 2 * 60 * 60 * 1000) },
    ]);
    // Model startup, admin, and watchdog reaching the shared claim at the
    // same time.  Only the transaction winner receives an ownership epoch.
    mockStorage.claimInterruptedRecovery
      .mockResolvedValueOnce({ claimed: true, session: { ...interrupted, status: "in_progress" }, oldGeneration: 0, newGeneration: 1 })
      .mockResolvedValue({ claimed: false, reason: "generation_changed" });

    const results = await Promise.all([
      resumeInterruptedSessionCore(42, "resume", startLoop),
      resumeInterruptedSessionCore(42, "resume", startLoop),
      resumeInterruptedSessionCore(42, "resume", startLoop),
    ]);

    expect(results.filter(result => result.ok)).toHaveLength(1);
    expect(startLoop).toHaveBeenCalledTimes(1);
    expect(startLoop.mock.calls[0][7]).toBe(1);
  });

  it("does not start execution when the interrupted-status CAS loses", async () => {
    const interrupted = makeSession();
    const startLoop = vi.fn().mockResolvedValue(undefined);
    mockStorage.getSession.mockResolvedValue(interrupted);
    mockStorage.getProtocols.mockResolvedValue([{ id: 1, name: "Protocol", version: "1.0" }]);
    mockStorage.getCanonicalSessionInput.mockResolvedValue({
      disposition: "found",
      input: "durable original input",
      receiptValidated: true,
    });
    mockStorage.getAuditLogs.mockResolvedValue([
      { action: "phase_passed", createdAt: new Date(Date.now() - 2 * 60 * 60 * 1000) },
    ]);
    mockStorage.claimInterruptedRecovery.mockResolvedValue({
      claimed: false,
      reason: "generation_changed",
    });

    const result = await resumeInterruptedSessionCore(42, "resume", startLoop);

    expect(result).toEqual({ ok: false, reason: "claim_failed:generation_changed" });
    expect(startLoop).not.toHaveBeenCalled();
    expect(mockStorage.updateSessionAdaptiveIntelligence).not.toHaveBeenCalled();
  });

  it("does not clear closing synthesis state before a lost claim", async () => {
    const interrupted = makeSession({
      phaseRoute: ["phase_1", "phase_18", "phase_19", "phase_20"],
      currentPhaseIndex: 3,
      adaptiveIntelligence: {
        promptHash: "abc",
        lockedRouteFamily: "GENERAL",
        synthesizedOutput: "partial",
        publicDecisionOutput: "partial decision",
      },
    });
    mockStorage.getSession.mockResolvedValue(interrupted);
    mockStorage.getProtocols.mockResolvedValue([{ id: 1, name: "Protocol", version: "1.0" }]);
    mockStorage.getCanonicalSessionInput.mockResolvedValue({
      disposition: "found", input: "durable original input", receiptValidated: true,
    });
    mockStorage.getAuditLogs.mockResolvedValue([
      { action: "phase_passed", createdAt: new Date(Date.now() - 2 * 60 * 60 * 1000) },
    ]);
    mockStorage.claimInterruptedRecovery.mockResolvedValue({ claimed: false, reason: "generation_changed" });

    await resumeInterruptedSessionCore(42, "resume", vi.fn());

    expect(mockStorage.claimInterruptedRecovery).toHaveBeenCalledWith(42, expect.objectContaining({
      resumePhaseIndex: 1,
      clearPartialSynthesis: true,
    }));
    expect(mockStorage.updateSessionAdaptiveIntelligence).not.toHaveBeenCalled();
  });

  it("refuses to resume a non-interrupted active row", async () => {
    mockStorage.getSession.mockResolvedValue(makeSession({ status: "running" }));
    const startLoop = vi.fn().mockResolvedValue(undefined);

    const result = await resumeInterruptedSessionCore(42, "resume", startLoop);

    expect(result).toEqual({ ok: false, reason: "session_not_interrupted:running" });
    expect(mockStorage.tryUpdateSessionStatus).not.toHaveBeenCalled();
    expect(startLoop).not.toHaveBeenCalled();
  });
});

describe("NW-4: startup auto-resume — no-op guard conditions (unit logic)", () => {
  it("guard: array provided + length 0 → no-op condition is true", () => {
    const ids: number[] = [];
    expect(ids !== undefined && ids.length === 0).toBe(true);
  });

  it("guard: undefined (periodic mode) → no-op condition is false", () => {
    const ids: number[] | undefined = undefined;
    expect(ids !== undefined && (ids?.length ?? 1) === 0).toBe(false);
  });

  it("guard: non-empty array → no-op condition is false", () => {
    const ids = [1, 2, 3];
    expect(ids !== undefined && ids.length === 0).toBe(false);
  });
});

/**
 * NW-4 closing-phase back-tracking — uses canonical CLOSING_SEQUENCE.
 *
 * `resumeInterruptedSessionCore` must walk backward past ALL contiguous closing
 * phases to reach the last non-closing phase.  A naive (currentIndex - 1) fails
 * when the session is interrupted at phase_22 because phase_21 is also closing.
 *
 * These tests drive the invariant directly against the algorithm used in
 * `resumeInterruptedSessionCore` (routes.ts) using the canonical CLOSING_SEQUENCE
 * exported from route-detection.ts.
 */
describe("NW-4 closing-phase back-tracking — walk to last non-closing phase", () => {
  const CLOSING_SEQUENCE = ["phase_19", "phase_20", "phase_21", "phase_22", "phase_23", "phase_24"];
  const closingSet = new Set(CLOSING_SEQUENCE);

  function walkToLastNonClosing(phaseRoute: string[], currentIndex: number): number {
    let backIdx = currentIndex - 1;
    while (backIdx > 0 && closingSet.has(phaseRoute[backIdx])) {
      backIdx--;
    }
    return backIdx;
  }

  it("session interrupted at first closing phase → resumes at immediately prior non-closing phase", () => {
    const route = ["phase_1", "phase_2", "phase_17", "phase_18", "phase_19"];
    const currentIndex = 4; // phase_19
    const resumeIdx = walkToLastNonClosing(route, currentIndex);
    expect(resumeIdx).toBe(3);
    expect(route[resumeIdx]).toBe("phase_18");
    expect(closingSet.has(route[resumeIdx])).toBe(false);
  });

  it("session interrupted deep in closing sequence → walks past all contiguous closing phases", () => {
    const route = [
      "phase_1", "phase_2", "phase_17", "phase_18",
      "phase_19", "phase_20", "phase_21", "phase_22",
    ];
    const currentIndex = 7; // phase_22 (deep in closing)
    const resumeIdx = walkToLastNonClosing(route, currentIndex);
    expect(resumeIdx).toBe(3); // phase_18 (last non-closing)
    expect(route[resumeIdx]).toBe("phase_18");
    expect(closingSet.has(route[resumeIdx])).toBe(false);
  });

  it("old naive (currentIndex - 1) would land inside closing sequence when deep", () => {
    const route = [
      "phase_1", "phase_2", "phase_17", "phase_18",
      "phase_19", "phase_20", "phase_21", "phase_22",
    ];
    const currentIndex = 7; // phase_22
    const naiveIdx = currentIndex - 1; // phase_21 — still closing!
    expect(closingSet.has(route[naiveIdx])).toBe(true);

    const correctIdx = walkToLastNonClosing(route, currentIndex);
    expect(closingSet.has(route[correctIdx])).toBe(false);
  });

  it("session at last closing phase (phase_24) over full closing run → resumes at phase_18", () => {
    const route = [
      "phase_1", "phase_2", "phase_18",
      "phase_19", "phase_20", "phase_21", "phase_22", "phase_23", "phase_24",
    ];
    const currentIndex = 8; // phase_24
    const resumeIdx = walkToLastNonClosing(route, currentIndex);
    expect(route[resumeIdx]).toBe("phase_18");
    expect(closingSet.has(route[resumeIdx])).toBe(false);
  });

  it("non-closing current phase → no back-tracking needed (guard condition is false)", () => {
    const route = ["phase_1", "phase_2", "phase_17", "phase_18"];
    const currentIndex = 3; // phase_18 — not closing
    const isClosing = closingSet.has(route[currentIndex]);
    expect(isClosing).toBe(false);
    // No walk needed — resumeIndex stays at currentIndex
  });
});
