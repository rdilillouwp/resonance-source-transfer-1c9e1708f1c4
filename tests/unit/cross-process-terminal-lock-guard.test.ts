/**
 * Task #2767 — Cross-process terminal lock guard unit tests.
 *
 * Verifies that when adaptiveIntelligence.terminalStateLocked=true is returned
 * from the DB, the phase execution loop exits early without invoking any
 * provider call (executePhase).
 *
 * Three guards are tested:
 *
 *   G1 — advanceSession entry guard (phase-controller.ts ~L12212):
 *        getCachedSession() returns terminalStateLocked=true inside the lock →
 *        advanceSession returns sessionComplete=true before reaching executePhase.
 *
 *   G2 — runSessionToCompletion between-group poll (phase-controller.ts ~L11301):
 *        storage.getSession() returns terminalStateLocked=true in the between-group
 *        DB poll → the group loop breaks before executePhase is dispatched.
 *
 *   G3 — advanceSessionInner inner guard (phase-controller.ts ~L12208):
 *        getCachedSession() returns terminalStateLocked=false at the advanceSession
 *        entry read, then terminalStateLocked=true at the advanceSessionInner read
 *        (simulating the narrow race window between the entry check and the inner
 *        function reading the snapshot) → advanceSessionInner returns
 *        sessionComplete=true before executePhase is reached.
 *
 * All tests use storage mocks consistent with the existing vitest suite layout
 * (same pattern as phase-controller-retrieval-per-phase.test.ts).
 *
 * _resetForTests() from session-execution-abort is called in beforeEach/afterEach
 * to prevent AbortController leaks between tests (required by the concurrency
 * test isolation invariant — see concurrency-test-isolation.md in memory).
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { committedTerminalTruthReceipt } from "./terminal-truth-write-receipt-fixture";

// ── 0. Hoisted spy declarations ────────────────────────────────────────────────
// vi.mock factories are hoisted; variables they close over must also be hoisted
// to avoid TDZ ReferenceErrors.

const {
  executePhaseStub,
  getCachedSessionStub,
  storageGetSessionStub,
  storageAcquireLockStub,
  updateCollectivePlanExecutionStub,
} = vi.hoisted(() => ({
  executePhaseStub: vi.fn(),
  getCachedSessionStub: vi.fn(),
  storageGetSessionStub: vi.fn(),
  storageAcquireLockStub: vi.fn().mockResolvedValue(true),
  updateCollectivePlanExecutionStub: vi.fn().mockResolvedValue(true),
}));

// ── 1. Storage ─────────────────────────────────────────────────────────────────
// storage.getSession is the unconditionally-fresh DB read used by the
// between-group poll (G2). storage.tryAcquireSessionLock guards advanceSession.

vi.mock("../../server/storage", () => ({
  storage: {
    getSession: (...a: unknown[]) => storageGetSessionStub(...a),
    tryAcquireSessionLock: (...a: unknown[]) => storageAcquireLockStub(...a),
    releaseSessionLock: vi.fn().mockResolvedValue(undefined),
    createAuditLog: vi.fn().mockResolvedValue({ id: 1 }),
    updateSessionAdaptiveIntelligence: vi.fn().mockResolvedValue(undefined),
    updateSession: vi.fn().mockResolvedValue(undefined),
    getAuditLogs: vi.fn().mockResolvedValue([]),
    getRouteExecutionGeneration: vi.fn().mockResolvedValue(0),
    checkRouteExecutionGeneration: vi.fn().mockResolvedValue({ current: true, generation: 0 }),
    createAuditLogIfGenerationMatches: vi.fn().mockResolvedValue({ written: true, id: 1 }),
    getPhaseExecutions: vi.fn().mockResolvedValue([]),
    createPhaseExecution: vi.fn().mockResolvedValue({ id: 1 }),
    updatePhaseExecution: vi.fn().mockResolvedValue(undefined),
    touchSessionHeartbeat: vi.fn().mockResolvedValue(undefined),
    touchLastPhaseCompleted: vi.fn().mockResolvedValue(undefined),
    getGoalValidationResult: vi.fn().mockResolvedValue(null),
    getUserSessionById: vi.fn().mockResolvedValue(null),
    updateSessionCurrentPhase: vi.fn().mockResolvedValue(undefined),
    getSourceDocument: vi.fn().mockResolvedValue(null),
    getChunksBySourceDocument: vi.fn().mockResolvedValue([]),
    getEvidenceItemsBySession: vi.fn().mockResolvedValue([]),
    tryClaimFinalization: vi.fn().mockResolvedValue(true),
    clearFinalizationClaim: vi.fn().mockResolvedValue(undefined),
    mergeRoutingDecisionTrace: vi.fn().mockResolvedValue(undefined),
    reclaimStaleFinalization: vi.fn().mockResolvedValue(0),
    getActiveHardeningRules: vi.fn().mockResolvedValue([]),
    incrementSessionPhaseGateFailCount: vi.fn().mockResolvedValue(0),
    persistTerminalTruthAtomic: vi.fn(async (payload: Record<string, unknown>) =>
      committedTerminalTruthReceipt(payload)),
    refreshFinalizationLeaseOwned: vi.fn().mockResolvedValue(undefined),
    updateSessionPhaseRoute: vi.fn().mockResolvedValue(undefined),
    updateSessionPhaseRouteIfGenerationMatches: vi.fn().mockResolvedValue(true),
    updateSessionProgressIfGenerationMatches: vi.fn().mockResolvedValue(true),
    updateCollectivePlanExecutionIfGenerationMatches: (...a: unknown[]) =>
      updateCollectivePlanExecutionStub(...a),
    updateExecutionAdaptiveIntelligenceFieldIfGenerationMatches: vi.fn().mockResolvedValue(true),
    touchSessionHeartbeatIfGenerationMatches: vi.fn().mockResolvedValue(true),
    touchLastPhaseCompletedIfGenerationMatches: vi.fn().mockResolvedValue(true),
    updateSessionRuntimeLayers: vi.fn().mockResolvedValue(undefined),
    updateSessionDisplayMode: vi.fn().mockResolvedValue(undefined),
    writeOutputFinalizationLedger: vi.fn().mockResolvedValue(undefined),
  },
}));

// ── 2. Execution context ───────────────────────────────────────────────────────
// getCachedSession is the cached read used at advanceSession entry (G1) and
// at the start of runSessionToCompletionInner's group loop (G2 initial read).

vi.mock("../../server/lib/runtime/execution-context", () => ({
  getCachedSession: (...a: unknown[]) => getCachedSessionStub(...a),
  runWithPhaseContext: vi
    .fn()
    .mockImplementation((_id: unknown, _snap: unknown, fn: () => unknown) => fn()),
  patchAdaptiveIntelligence: vi.fn().mockResolvedValue(undefined),
  invalidatePhaseSnapshot: vi.fn(),
  FINALIZATION_INSTANCE_ID: "test-instance-id",
}));

// ── 3. Phase executor — the provider call proxy ────────────────────────────────
// executePhase is the gateway to actual LLM/provider calls. Any call to it
// means the guard failed. Tests assert this was never invoked.

vi.mock("../../server/lib/runtime/executors/phase-executor", () => ({
  executePhase: (...a: unknown[]) => executePhaseStub(...a),
  getPreviousStepHash: vi.fn().mockResolvedValue("0000000000000000"),
}));

// ── 4. Providers ───────────────────────────────────────────────────────────────
// runWithLlmCallCounter is a transparent call-through wrapper used by
// runSessionToCompletion. The canonical callModel waterfall must never be reached.

vi.mock("../../server/lib/runtime/providers", () => ({
  callModel: vi.fn().mockRejectedValue(new Error("callModel must not be called — guard failed")),
  isRetryableProviderError: vi.fn(() => false),
  isCreditsExhaustedError: vi.fn(() => false),
  isRuntimeModelCascadeExhaustedError: vi.fn(() => false),
  runWithLlmCallCounter: vi
    .fn()
    .mockImplementation((fn: () => unknown) => fn()),
  getActiveLlmCallCount: vi.fn().mockReturnValue(0),
  clearSessionAnthropicFailoverBudget: vi.fn(),
}));

vi.mock("../../server/lib/runtime/providers/model-defaults", () => ({
  OPENAI_MINI_MODEL: "gpt-4o-mini",
  OPENAI_DEFAULT_MODEL: "gpt-4o",
  ANTHROPIC_BUDGET_FAILOVER_MODEL: "claude-haiku-4-5",
}));

vi.mock("../../server/lib/runtime/providers/keepalive-transport", () => ({
  // resolveWatchdogStageThresholdMs must return ≥ 3 × HEARTBEAT_INTERVAL_MS
  // (120_000ms × 3 = 360_000ms) or the invariant check inside advanceSessionInner
  // throws before phase dispatch is ever reached.
  resolveWatchdogStageThresholdMs: vi.fn().mockReturnValue(400_000),
  resolveProviderCallTimeoutMs: vi.fn().mockReturnValue(120_000),
  resolvePhaseBudgetCeilingMs: vi.fn().mockReturnValue(300_000),
  resolveCoalescerEvictionMs: vi.fn().mockReturnValue(60_000),
  TRANSPORT_TIMEOUT_MARGIN_MS: 30_000,
  PHASE_BUDGET_MARGIN_MS: 120_000,
  COALESCER_EVICTION_MARGIN_MS: 60_000,
  WATCHDOG_MARGIN_MS: 120_000,
  initKeepAliveTransport: vi.fn(),
  sharedFetchInit: vi.fn().mockReturnValue({}),
  isKeepAliveEnabled: vi.fn().mockReturnValue(false),
  getKeepAlivePoolConfig: vi.fn().mockReturnValue({}),
  getKeepAlivePoolMetrics: vi.fn().mockReturnValue({}),
}));

// ── 5. Phase dependency map (dynamic import inside runSessionToCompletionInner) ─

vi.mock("../../server/lib/runtime/phase-dependency-map", () => ({
  computeParallelGroups: vi.fn().mockReturnValue([["phase_1", "phase_2"]]),
  // Keep this guard test on the serial scheduler path; it exercises terminal
  // status polling, not dependency-ticket eligibility.
  createDependencyReadyTickets: vi.fn().mockReturnValue([{ ready: false }]),
  createPersistedDependencyReadyTickets: vi.fn().mockReturnValue([]),
  matchesPersistedDependencyReadyTicket: vi.fn().mockReturnValue(false),
  isPreSynthesisSchedulerBoundary: vi.fn().mockReturnValue(false),
  rebuildPendingPhaseGroups: vi.fn().mockImplementation(
    ({ phaseRoute, disposedPhaseIds }: { phaseRoute: string[]; disposedPhaseIds: Set<string> }) =>
      phaseRoute.filter((phaseId) => !disposedPhaseIds.has(phaseId)).map((phaseId) => [phaseId]),
  ),
}));

// ── 6. Execution governor (preflight check) ────────────────────────────────────
// runDGBudgetPreflightCheck runs before the group loop when basePhaseIndex=0.
// Mock it to return a passing verdict so the loop can start.

vi.mock("../../server/lib/runtime/execution-governor", () => ({
  runDGBudgetPreflightCheck: vi.fn().mockResolvedValue({ verdict: "ok" }),
  shouldSkipPhase: vi.fn().mockReturnValue({ skip: false }),
  classifyInput: vi.fn().mockReturnValue({ tier: "LOW" }),
  mapLegacyTier: vi.fn().mockReturnValue("LOW"),
  getDGExecutionBudget: vi.fn().mockReturnValue({ maxCalls: 10 }),
  evaluateTerminalExitDecision: vi.fn().mockReturnValue({ exit: false }),
  TIER_BUDGETS: { LOW: { maxCalls: 10 }, MEDIUM: { maxCalls: 20 }, HIGH: { maxCalls: 30 } },
}));

// ── 7. Feature flags ───────────────────────────────────────────────────────────
// sessionExpoManagerV1 must be falsy to skip the expo-manager dynamic import.

vi.mock("../../server/lib/runtime/feature-flags", () => ({
  benchKillSwitches: { phaseReuse: false },
  featureFlags: {
    runtimeAttributionEnabled: false,
    sessionExpoManagerV1: false,
    reasoningEscalationEnabled: false,
  },
  isRuntimeAttributionEnabled: vi.fn().mockReturnValue(false),
  isPhaseModelTierRoutingEnabled: vi.fn().mockReturnValue(false),
}));

// ── 8. Phase reuse cache ───────────────────────────────────────────────────────

vi.mock("../../server/lib/runtime/phase-reuse-cache", () => ({
  computePhaseCacheKey: vi.fn(),
  hashCacheKey: vi.fn(),
  tryLoadFromCache: vi.fn().mockResolvedValue(null),
  recordPhaseResult: vi.fn().mockResolvedValue(undefined),
  invalidateCascade: vi.fn(),
  markReused: vi.fn(),
  clearSessionCache: vi.fn(),
  getSessionReuseStats: vi.fn().mockReturnValue({}),
}));

// ── 9. Attribution / perf ──────────────────────────────────────────────────────

vi.mock("../../server/lib/runtime/attribution-recorder", () => ({
  recordPhaseStart: vi.fn(),
  recordPhaseEnd: vi.fn(),
  finalizeAndPersist: vi.fn().mockResolvedValue(undefined),
  recordTier: vi.fn(),
}));

vi.mock("../../server/lib/runtime/attribution-context", () => ({
  runInAttributionContext: vi
    .fn()
    .mockImplementation((_ctx: unknown, fn: () => unknown) => fn()),
}));

vi.mock("../../server/lib/runtime/perf-instrumentation-1267", () => ({
  isPerfInstrumentation1267Enabled: vi.fn().mockReturnValue(false),
  recordPhase: vi.fn(),
}));

// ── 10. Audit logger ───────────────────────────────────────────────────────────

vi.mock("../../server/lib/runtime/audit-logger", () => ({
  logSessionEvent: vi.fn().mockResolvedValue(undefined),
  logRuntimeSpine: vi.fn().mockResolvedValue(undefined),
}));

// ── 11. Snapshot events ────────────────────────────────────────────────────────

vi.mock("../../server/lib/runtime/snapshot-events", () => ({
  snapshotEvents: { emit: vi.fn() },
}));

// ── 12. Session lifecycle ──────────────────────────────────────────────────────

vi.mock("../../server/lib/runtime/session-state-transitions", () => ({
  setSessionStatusTracked: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../../server/lib/runtime/session-tracker", () => ({
  incrementActiveSessions: vi.fn(),
  decrementActiveSessions: vi.fn(),
}));

// ── 13. terminal-outcome legacy-fallback + feature-flag ───────────────────────
// legacyWriteSessionStatusColumns calls storage.updateSessionStatus which is not
// in the storage mock.  Mocking the entire module prevents the post-phase status
// write from throwing inside advanceSessionInner and triggering the phase-loop
// safety net before the second group iteration can fire.

vi.mock("../../server/lib/runtime/terminal-outcome/legacy-fallback", () => ({
  legacyWriteSessionStatusColumns: vi.fn().mockResolvedValue(undefined),
  legacyWriteFinalizationStatusColumns: vi.fn().mockResolvedValue(undefined),
  legacyWritePublicationStateColumns: vi.fn().mockResolvedValue(undefined),
  legacyWritePhaseProgressStatus: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../../server/lib/runtime/terminal-outcome/feature-flag", () => ({
  legacyTerminalWriteShouldBypass: vi.fn().mockReturnValue(false),
  isTerminalOutcomeV2Enabled: vi.fn().mockReturnValue(true),
  assertTerminalOutcomeV2Enabled: vi.fn(),
}));

// ── 14. Other dependencies referenced by phase-controller imports ──────────────

vi.mock("../../server/lib/runtime/finalization-gate", () => ({
  applyFinalizationGate: vi.fn().mockResolvedValue({ finalStatus: "certified", outputStatus: "certified" }),
  extractTrustInputsFromAI: vi.fn().mockReturnValue({}),
  persistCanonicalTerminalState: vi.fn().mockResolvedValue({ skipped: false, publicationState: "certified" }),
}));

vi.mock("../../server/lib/runtime/intelligence-pipeline-trigger", () => ({
  runPostSessionIntelligencePipelines: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../../server/lib/runtime/runtime-layer-classifier", () => ({
  classifySessionLayers: vi.fn().mockResolvedValue([]),
}));

vi.mock("../../server/lib/memory-gate", () => ({
  getMemoryContext: vi.fn().mockResolvedValue(null),
}));

vi.mock("../../server/lib/runtime/ethics-phase-graph", () => ({
  buildEthicsProtocolPhases: vi.fn().mockReturnValue([]),
  isLegacyPhaseBlockedForEthics: vi.fn().mockReturnValue(false),
}));

vi.mock("../../server/lib/runtime/psych-phase-graph", () => ({
  buildPsychProtocolPhases: vi.fn().mockReturnValue([]),
}));

vi.mock("../../server/lib/runtime/goal-validation-engine", () => ({
  runGoalValidation: vi.fn().mockResolvedValue(null),
  shouldSkipGoalValidation: vi.fn().mockReturnValue(true),
}));

vi.mock("../../server/lib/runtime/decision-recovery", () => ({
  recoverDecisionUnderUncertainty: vi.fn().mockResolvedValue(null),
  DecisionRecoveryValidationError: class extends Error {},
  buildDecisionRecoveryLog: vi.fn().mockReturnValue(""),
  trySalvageFailedSynthesis: vi.fn().mockResolvedValue(null),
  buildNonDecisionAdvisoryArtifactStub: vi.fn().mockReturnValue(null),
}));

vi.mock("../../server/lib/runtime/observation-schema-adapter", () => ({
  runObservationAdapter: vi.fn().mockResolvedValue({
    rejected: false,
    processedInput: "test input",
    wasTranslated: false,
    rejectionReason: null,
  }),
}));

vi.mock("../../server/lib/runtime/ecpe/pipeline-hook", () => ({
  intakeEvidenceOnly: vi.fn().mockResolvedValue(1),
  runEcpeInterception: vi.fn().mockResolvedValue({
    interceptionTriggered: false,
    hardlocked: false,
    withheld: false,
    advisory: false,
  }),
}));

vi.mock("../../server/lib/runtime/failure-hardening-engine", () => ({
  getPreRunHardeningContext: vi.fn().mockResolvedValue({
    rulesApplied: [],
    contextBlock: null,
  }),
}));

vi.mock("../../server/lib/runtime/semantic-coherence-checker", () => ({
  checkInterPhaseCoherence: vi.fn().mockResolvedValue({ coherent: true }),
}));

// ── Imports (after mocks are hoisted) ─────────────────────────────────────────

import {
  advanceSession,
  runSessionToCompletion,
} from "../../server/lib/runtime/phase-controller";
import { _resetForTests } from "../../server/lib/runtime/session-execution-abort";
import { computeParallelGroups } from "../../server/lib/runtime/phase-dependency-map";

// ── Shared fixtures ────────────────────────────────────────────────────────────

const SESSION_ID = 88_001;

/** Minimal protocol definition — phase-controller only reads phases[].id in
 *  the paths exercised by these tests. */
const MOCK_PROTOCOL = {
  id: 1,
  name: "Cross-Process Lock Guard Test Protocol",
  version: "1.0",
  definition: {
    phases: [
      { id: "phase_1", name: "Phase 1", systemPrompt: "Phase 1 prompt.", order: 0 },
      { id: "phase_2", name: "Phase 2", systemPrompt: "Phase 2 prompt.", order: 1 },
    ],
  },
};

/** Returns a minimal session row. terminalStateLocked controls the AI blob. */
function buildSession(terminalStateLocked: boolean, overrides: Record<string, unknown> = {}) {
  return {
    id: SESSION_ID,
    status: "in_progress",
    currentPhaseIndex: 0,
    // Phase disposition writes are generation-fenced. A missing generation is
    // not equivalent to generation 0 at this boundary; omitting it makes the
    // worker correctly discard the phase result as stale before G2 can run.
    routeExecutionGeneration: 0,
    adaptiveIntelligence: terminalStateLocked ? { terminalStateLocked: true } : {},
    phaseRoute: null,
    routeProfile: "standard",
    provider: "openai",
    protocolId: 1,
    userInput: "test input",
    standardOutput: null,
    synthesizedOutput: null,
    routeFamily: null,
    routeFamilyConfidence: null,
    finalStatus: null,
    outputStatus: null,
    terminalTruthSnapshot: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

// ── Test lifecycle ─────────────────────────────────────────────────────────────

beforeEach(() => {
  vi.clearAllMocks();
  _resetForTests(); // prevent AbortController leaks between tests
  // Default: lock acquisition succeeds.
  storageAcquireLockStub.mockResolvedValue(true);
  // Default: executePhase fails loudly if called — proves the guard fired.
  executePhaseStub.mockRejectedValue(
    new Error("executePhase must not be called — cross-process lock guard failed"),
  );
});

afterEach(() => {
  _resetForTests();
});

// ─────────────────────────────────────────────────────────────────────────────
// G1: advanceSession entry guard
// ─────────────────────────────────────────────────────────────────────────────

describe("cross-process terminal lock — G1: advanceSession entry guard", () => {
  it("returns sessionComplete=true without calling executePhase when terminalStateLocked=true at entry", async () => {
    // Arrange: getCachedSession returns a session with terminalStateLocked=true.
    // This is the snapshot read inside advanceSession before runWithPhaseContext.
    getCachedSessionStub.mockResolvedValue(buildSession(true));

    // Act: call the exported advanceSession (used by runSessionToCompletionInner).
    const result = await advanceSession(
      SESSION_ID,
      MOCK_PROTOCOL as Parameters<typeof advanceSession>[1],
      "test input",
      "openai",
    );

    // Assert: the guard returned early with sessionComplete=true.
    expect(result.sessionComplete).toBe(true);
    expect(result.success).toBe(false);

    // Critical assertion: no provider call was dispatched.
    expect(executePhaseStub).not.toHaveBeenCalled();
  });

  it("proceeds past the entry guard when terminalStateLocked is absent", async () => {
    // Arrange: a clean session — terminalStateLocked not set. executePhase
    // returns a minimal "passed" result so the call can complete without error.
    getCachedSessionStub.mockResolvedValue(buildSession(false));
    executePhaseStub.mockResolvedValue({ status: "passed", output: "Phase analysis output — meets the minimum enforcement-gate length requirement (>20 chars)." });

    // Act.
    // NOTE: this call will proceed past the lock guard and attempt to run a
    // phase. We don't assert the final result shape — only that executePhase
    // WAS reached, proving the guard did not fire on a clean session.
    await advanceSession(
      SESSION_ID,
      MOCK_PROTOCOL as Parameters<typeof advanceSession>[1],
      "test input",
      "openai",
    ).catch(() => {
      // Some downstream code may throw once executePhase returns a minimal
      // stub result — ignore; the executePhase call count is what we check.
    });

    expect(executePhaseStub).toHaveBeenCalled();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// G2: runSessionToCompletion between-group status-poll guard
//
// Tests the getCachedSession check at runSessionToCompletionInner ~L11238:
//
//   const currentSession = await getCachedSession(sessionId);
//   if (!currentSession || currentSession.status === "hardlocked" || ... "completed" ...) {
//     break;
//   }
//
// When another process writes the canonical terminal state between groups,
// `getCachedSession` returns a completed/terminal session and the loop breaks
// before executePhase is dispatched for the next group.
//
// Two singleton groups are required so the between-group poll position exists.
// The global mock returns a single 2-phase group (parallel path); it is
// overridden here to produce [["phase_1"], ["phase_2"]].
// ─────────────────────────────────────────────────────────────────────────────

describe("cross-process terminal lock — G2: group-loop terminal-status poll (runSessionToCompletion)", () => {
  beforeEach(() => {
    vi.mocked(computeParallelGroups).mockReturnValue([["phase_1"], ["phase_2"]]);
    storageGetSessionStub.mockResolvedValue({
      ...buildSession(false),
      phaseRoute: ["phase_1", "phase_2"],
      adaptiveIntelligence: {
        collectivePlanRequired: true,
        collectivePlanId: "cp-test-phase-1-phase-2",
        collectivePlanSeal: { version: 1, algorithm: "sha256", hash: "test", sealedAt: new Date().toISOString() },
        collectivePhasePlan: { phaseIds: ["phase_1", "phase_2"] },
      },
    });
  });

  afterEach(() => {
    // Restore the global default so other describe blocks are unaffected.
    vi.mocked(computeParallelGroups).mockReturnValue([["phase_1", "phase_2"]]);
  });

  it("breaks the group loop after the first group when getCachedSession returns a terminal status at the second group's poll", async () => {
    // Arrange: all getCachedSession reads start clean so the loop and phase_1
    // can proceed normally (G1 guard passes, executePhase is reached).
    getCachedSessionStub.mockResolvedValue(buildSession(false));

    // Let phase_1 finish and acquire its durable disposition first. Then, while
    // the group-level collective snapshot is being committed, simulate a peer
    // acquiring canonical terminal authority. This keeps advanceSession's own
    // post-provider reads on the original generation and makes the next fresh
    // group-start read the first observer of status="completed".
    executePhaseStub.mockResolvedValueOnce({
      status: "passed",
      output: "Phase 1 analysis output — meets the minimum length required by the enforcement gate (20 chars).",
    });
    updateCollectivePlanExecutionStub.mockImplementationOnce(async () => {
      getCachedSessionStub.mockResolvedValue(buildSession(false, { status: "completed" }));
      return true;
    });

    // Act: no broad catch — phase_1 completes cleanly (legacy-fallback mocked above)
    // and the completed fast-path returns without errors.
    const result = await runSessionToCompletion(
      SESSION_ID,
      MOCK_PROTOCOL as Parameters<typeof runSessionToCompletion>[1],
      "test input",
      "openai",
      ["phase_1", "phase_2"],
    );

    // Assert — loop-level observable: the between-group poll broke before dispatching
    // phase_2.  Only phase_1's event appears; finalization fast-pathed via "completed".
    expect(result.finalized).toBe(true);
    expect(result.phaseEvents).toHaveLength(1);
    expect(result.phaseEvents[0]).toMatchObject({ phaseId: "phase_1", status: "passed" });
    expect(updateCollectivePlanExecutionStub).toHaveBeenCalled();
    expect(updateCollectivePlanExecutionStub.mock.calls[0].slice(0, 2)).toEqual([
      SESSION_ID,
      0,
    ]);

    // Critical invariant: executePhase was called exactly once (phase_1), never for
    // phase_2 because the second group's getCachedSession returned "completed".
    expect(executePhaseStub).toHaveBeenCalledTimes(1);
  });

  it("dispatches executePhase when getCachedSession reports no terminal status", async () => {
    // Arrange: getCachedSession always returns a clean in_progress session.
    // executePhase is set to pass so the first group can proceed.
    getCachedSessionStub.mockResolvedValue(buildSession(false));
    executePhaseStub.mockResolvedValue({ status: "passed", output: "Phase analysis output — meets the minimum enforcement-gate length requirement (>20 chars)." });

    // Act: downstream post-phase storage calls may throw on minimal stubs — ignore.
    // The critical assertion is that executePhase WAS reached (guard did not fire).
    await runSessionToCompletion(
      SESSION_ID,
      MOCK_PROTOCOL as Parameters<typeof runSessionToCompletion>[1],
      "test input",
      "openai",
      ["phase_1", "phase_2"],
    ).catch(() => { /* post-phase stubs incomplete — only the call count matters */ });

    expect(executePhaseStub).toHaveBeenCalled();
  });
});

describe("peer-deferred execution ownership", () => {
  it("returns before completion telemetry and completion side effects", () => {
    const routes = readFileSync(resolve(process.cwd(), "server/routes.ts"), "utf8");
    const deferStart = routes.indexOf("const _deferredToAutoRun");
    const completionStart = routes.indexOf("const finalExecs", deferStart);
    const deferBlock = routes.slice(deferStart, completionStart);

    expect(deferBlock).toContain("if (_deferredToAutoRun)");
    expect(deferBlock).toContain("return;");
    expect(deferBlock).toContain("without completion side effects");
    expect(completionStart).toBeGreaterThan(deferStart);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// G3: advanceSessionInner inner guard (mid-race)
// ─────────────────────────────────────────────────────────────────────────────

describe("cross-process terminal lock — G3: advanceSessionInner inner guard (mid-race)", () => {
  it("returns sessionComplete=true without calling executePhase when terminalStateLocked=true is discovered inside advanceSessionInner after a clean entry check", async () => {
    // Arrange: simulate the narrow race window where the canonical terminal lock
    // is acquired by another process BETWEEN the advanceSession entry read and
    // the snapshot read inside advanceSessionInner.
    //
    // Call sequence:
    //   1. advanceSession (line ~12112): getCachedSession → unlocked (entry guard passes)
    //   2. advanceSessionInner (line ~12158): getCachedSession → LOCKED (inner guard fires)
    //
    // mockResolvedValueOnce chains return the values in order, one per call.
    getCachedSessionStub
      .mockResolvedValueOnce(buildSession(false)) // entry read — no lock yet
      .mockResolvedValueOnce(buildSession(true));  // inner read — lock acquired mid-race

    // Act: call the exported advanceSession.
    const result = await advanceSession(
      SESSION_ID,
      MOCK_PROTOCOL as Parameters<typeof advanceSession>[1],
      "test input",
      "openai",
    );

    // Assert: the inner guard returned sessionComplete=true.
    expect(result.sessionComplete).toBe(true);
    expect(result.success).toBe(false);

    // Critical assertion: no provider call was dispatched despite the clean entry check.
    expect(executePhaseStub).not.toHaveBeenCalled();
  });

  it("proceeds to executePhase when neither entry nor inner read is locked", async () => {
    // Arrange: both reads return a clean session — inner guard must not fire.
    getCachedSessionStub
      .mockResolvedValueOnce(buildSession(false)) // entry read
      .mockResolvedValueOnce(buildSession(false)); // inner read
    executePhaseStub.mockResolvedValue({ status: "passed", output: "Phase analysis output — meets the minimum enforcement-gate length requirement (>20 chars)." });

    // Act.
    await advanceSession(
      SESSION_ID,
      MOCK_PROTOCOL as Parameters<typeof advanceSession>[1],
      "test input",
      "openai",
    ).catch(() => {
      // Downstream code may throw on minimal stubs — ignore; call count is what matters.
    });

    // The inner guard must not have fired, so executePhase must have been reached.
    expect(executePhaseStub).toHaveBeenCalled();
  });
});
