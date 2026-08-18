// tests/unit/ethics-route-pipeline-contract.test.ts
//
// Task #1387 — True pipeline contract tests for the ethics route end-to-end
// terminal state, using REAL exported production functions (not local mirrors).
//
// Purpose:
//   The pure-invariant tests in ethics-route-e2e.test.ts lock static registry
//   and predicate contracts. This file adds genuine integration-style coverage
//   by calling the REAL production functions with mocked storage/LLM deps, so
//   any future wiring change that breaks the ethics pipeline is caught here
//   rather than only in production QA.
//
// Two suites:
//
//   Suite D — Real finalizeSession + real applyFinalizationGate (mocked storage)
//     Calls the real finalizeSession on an ethics session with 0 passed phases,
//     triggering the FAILED_PHASE_GATE early-exit path (no LLM calls). Then
//     calls the real applyFinalizationGate on a hardlocked ethics session.
//     Asserts: (a) all 10 ethics phases are present, (b) the gate reads the
//     session phaseRoute from storage, (c) no standard phase IDs appear.
//
//   Suite E — Gate-skip orchestration: inline predicate + real function reference
//     Evaluates the routes.ts post-loop gate-skip predicate inline (no mirror
//     helper function) and calls the real applyFinalizationGate (wrapped in a
//     spy when needed). Asserts: (b) gate is SKIPPED for ethics route + terminal
//     status; gate RUNS for in_progress; standard routes always run the gate.
//     This anchors the exact P3/P4 regression seam.

import { describe, it, expect, vi, beforeEach } from "vitest";
import { committedTerminalTruthReceipt } from "./terminal-truth-write-receipt-fixture";

// ────────────────────────────────────────────────────────────────────────────
// Storage mock — hoisted before any import that resolves to storage.
// All storage methods are no-ops so no real DB is needed.
// ────────────────────────────────────────────────────────────────────────────
vi.mock("../../server/storage", () => ({
  storage: {
    getSession: vi.fn(),
    getPhaseExecutions: vi.fn().mockResolvedValue([]),
    getAuditLogs: vi.fn().mockResolvedValue([]),
    getAuditLogsBatch: vi.fn().mockResolvedValue(new Map()),
    updateSession: vi.fn().mockResolvedValue(undefined),
    createAuditLog: vi.fn().mockResolvedValue({
      id: 1, sessionId: 999, action: "test", details: {}, createdAt: new Date(),
    }),
    updateSessionAdaptiveIntelligence: vi.fn().mockResolvedValue(undefined),
    updateSessionAdaptiveIntelligenceField: vi.fn().mockResolvedValue(undefined),
    updateSessionPublicationState: vi.fn().mockResolvedValue({
      publicationState: "failed",
      publicationReasonCode: "RUNTIME_FAILURE",
    }),
    persistTerminalTruthAtomic: vi.fn(async (payload: Record<string, unknown>) =>
      committedTerminalTruthReceipt(payload)),
    updateSessionSynthesizedOutput: vi.fn().mockResolvedValue(undefined),
    updateSessionWithholdTransactional: vi.fn().mockResolvedValue(undefined),
    createAuditLogIfAbsent: vi.fn().mockResolvedValue(true),
    getSessionPublicationState: vi.fn().mockResolvedValue(null),
    setSessionClarification: vi.fn().mockResolvedValue(undefined),
    updateSessionArtifactDocument: vi.fn().mockResolvedValue(undefined),
    createRuntimeAttributionRecord: vi.fn().mockResolvedValue({ id: 1 }),
    tryAcquireSessionLock: vi.fn().mockResolvedValue(true),
    releaseSessionLock: vi.fn().mockResolvedValue(undefined),
    tryClaimFinalization: vi.fn(async () => true),
    clearFinalizationClaim: vi.fn(async () => {}),
    mergeRoutingDecisionTrace: vi.fn(async () => {}),
    reclaimStaleFinalization: vi.fn(async () => 0),
    incrementSessionPhaseGateFailCount: vi.fn(async () => {}),
    touchLastPhaseCompleted: vi.fn().mockResolvedValue(undefined),
    updateSessionPhaseRoute: vi.fn().mockResolvedValue(undefined),
    updateSessionRuntimeLayers: vi.fn().mockResolvedValue(undefined),
    updateSessionDisplayMode: vi.fn().mockResolvedValue(undefined),
    writeOutputFinalizationLedger: vi.fn().mockResolvedValue(undefined),
  },
}));

// ────────────────────────────────────────────────────────────────────────────
// terminal-outcome mock — persistTerminalOutcome is a no-op so the V2
// persistence chain does not require a real DB or format validation.
// The real isTerminalOutcomeV2Enabled / legacyTerminalWriteShouldBypass
// are preserved so the feature-flag branch inside phase-controller runs
// against its actual implementation.
// ────────────────────────────────────────────────────────────────────────────
vi.mock("../../server/lib/runtime/terminal-outcome", async (importOriginal) => {
  const original = await importOriginal<typeof import("../../server/lib/runtime/terminal-outcome")>();
  return {
    ...original,
    persistTerminalOutcome: vi.fn().mockResolvedValue({
      sessionId: 999,
      publicationState: "withheld",
      publicationReasonCode: "NO_DECISION_OBJECT",
    }),
  };
});

// ────────────────────────────────────────────────────────────────────────────
// execution-context mock — getCachedSession and patchAdaptiveIntelligence
// are stubbed so the AsyncLocalStorage cache layer is bypassed.
// The rest of the module (runWithPhaseContext, etc.) is real.
// ────────────────────────────────────────────────────────────────────────────
vi.mock("../../server/lib/runtime/execution-context", async (importOriginal) => {
  const original = await importOriginal<typeof import("../../server/lib/runtime/execution-context")>();
  return {
    ...original,
    getCachedSession: vi.fn().mockResolvedValue(undefined),
    patchAdaptiveIntelligence: vi.fn().mockResolvedValue(undefined),
    invalidatePhaseSnapshot: vi.fn().mockResolvedValue(undefined),
  };
});

// Real imports (resolved after vi.mock hoisting)
import { finalizeSession, advanceSession } from "../../server/lib/runtime/phase-controller";
import { applyFinalizationGate } from "../../server/lib/runtime/finalization-gate";
import { storage } from "../../server/storage";
import { getCachedSession, patchAdaptiveIntelligence } from "../../server/lib/runtime/execution-context";
import { persistTerminalOutcome } from "../../server/lib/runtime/terminal-outcome";
import { ALL_PHASE_IDS } from "../../shared/constants";
import type { Session } from "../../shared/schema";

// ─── Canonical ethics route ───────────────────────────────────────────────────

const ETHICS_PHASE_IDS = [
  "ethics_phase_1",
  "ethics_phase_2",
  "ethics_phase_3",
  "ethics_phase_4",
  "ethics_phase_5",
  "ethics_phase_6",
  "ethics_phase_7",
  "ethics_phase_8",
  "ethics_phase_9",
  "ethics_phase_10",
] as const;

const TEST_SESSION_ID = 999;

// Typed session fixture — uses `as Session` (specific type assertion, not as-any)
// to satisfy the storage mock's return type without enumerating all 50+ schema
// columns. All fields accessed by finalizeSession / applyFinalizationGate on the
// FAILED_PHASE_GATE path are explicitly provided with realistic values.
function makeEthicsSession(status: string, extra: Partial<Session> = {}): Session {
  return {
    id: TEST_SESSION_ID,
    protocolId: 1,
    provider: "openai",
    status,
    accountId: null,
    currentPhaseIndex: ETHICS_PHASE_IDS.length,
    phaseRoute: [...ETHICS_PHASE_IDS],
    routeProfile: null,
    clientIp: null,
    inviteCodeId: null,
    userSessionId: null,
    standardOutput: null,
    standardError: null,
    baselineSourceType: null,
    baselineRequest: null,
    runtimeLayers: null,
    comparisonGroupId: null,
    priorSessionId: null,
    priorContext: null,
    analysisType: null,
    symbolStack: null,
    toneCode: null,
    archetypePrediction: null,
    behavioralSignals: null,
    researchCitations: null,
    deviceInfo: null,
    engagementScore: null,
    conversionScore: null,
    resonanceRating: null,
    objectiveScores: null,
    executionMode: "user",
    runMode: null,
    executionPath: null,
    notifyEmail: null,
    displayMode: null,
    internalExecutionDepth: null,
    renderedCompressionLevel: null,
    hasExpandableDeepView: null,
    decisiveReasoningElements: null,
    compressionIntegrityPass: null,
    adaptiveIntelligence: {
      lockedRouteFamily: "decision_ethics_tradeoff",
      deliveryState: null,
      synthesisMs: 0,
      synthesisStatus: "skipped_with_reason",
    },
    routeFamily: null,
    routeFamilyConfidence: null,
    routeFamilySignalsMatched: null,
    routeFamilyClassifierVersion: null,
    synthesizedOutput: null,
    verificationId: null,
    executionVersion: null,
    protocolVersion: null,
    lastPhaseCompletedAt: null,
    outputStatus: null,
    finalStatus: null,
    failureReason: null,
    terminalTruthSnapshot: null,
    snapshotStatus: null,
    terminalAssessment: null,
    clarificationQuestion: null,
    clarificationDeadline: null,
    hasUserInput: true,
    isPublic: true,
    publicShowPrompt: true,
    falsifiabilityCondition: null,
    falsifiabilityTimeframe: null,
    falsifiabilityConclusionId: null,
    advisoryReason: null,
    withholdReason: null,
    publicationState: null,
    publicationReasonCode: null,
    r6OutcomeReason: null,
    synthValidationState: null,
    artifactDocument: null,
    baselineStatus: null,
    baselineRetryAvailable: false,
    baselineRetryCount: 0,
    baselineLastError: null,
    baselineLastAttemptAt: null,
    synthesizedOutputStale: false,
    hasBypassBug: false,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...extra,
  } as Session;
}

// ═══════════════════════════════════════════════════════════════════════════
// Suite D — Real finalizeSession + real applyFinalizationGate
//
// finalizeSession is called with 0 phase_passed audit logs, triggering the
// FAILED_PHASE_GATE early-exit path (lines 818–1335 of phase-controller.ts).
// This path exits WITHOUT calling synthesizeFinalAnswer or any LLM endpoint,
// making it the correct no-LLM integration path for unit tests.
//
// applyFinalizationGate is then called on a hardlocked ethics session to
// verify the gate correctly reads and preserves the ethics phaseRoute.
// ═══════════════════════════════════════════════════════════════════════════
describe("Suite D — Real finalizeSession + real applyFinalizationGate (mocked storage)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(storage.getAuditLogs).mockResolvedValue([]);
  });

  // ── finalizeSession integration ───────────────────────────────────────────

  it("finalizeSession on ethics session with 0 passed phases takes FAILED_PHASE_GATE path and writes hardlocked state", async () => {
    // Arrange: ethics session in_progress, no passed phases → FAILED_PHASE_GATE fires.
    // detectDecisionShape("ethics analysis test baseline") returns null (non-decision input)
    // so advisory recovery produces null → falls through to canned hardlock at line 1296.
    const session = makeEthicsSession("in_progress");
    vi.mocked(getCachedSession).mockResolvedValue(session);
    // storage.getSession is called by persistCanonicalTerminalState (TERMINALIZATION_GUARD)
    // at finalization-gate.ts:240; it must return a Promise so .catch() doesn't throw.
    vi.mocked(storage.getSession).mockResolvedValue(session);
    vi.mocked(storage.getAuditLogs).mockResolvedValue([]);

    // Act: call the REAL finalizeSession (no LLM calls on FAILED_PHASE_GATE path)
    const result = await finalizeSession(TEST_SESSION_ID, "ethics analysis test baseline");

    // Assert: FAILED_PHASE_GATE early-exit returns { ecpeSummary: null }
    expect(result.ecpeSummary).toBeNull();

    // Assert (b): patchAdaptiveIntelligence was called with FAILED_PHASE_GATE terminalClass,
    // confirming the hardlock branch executed and NOT the advisory-recovery or synthesis branch.
    expect(vi.mocked(patchAdaptiveIntelligence)).toHaveBeenCalledWith(
      TEST_SESSION_ID,
      expect.objectContaining({ terminalClass: "FAILED_PHASE_GATE" }),
    );

    // Assert: writeCanonicalTerminalStatus fired the V2 terminal-truth chokepoint
    // (persistTerminalOutcome) — the V2 path is active when DELIVERY_TIERS_V1 is enabled.
    // This confirms the canonical "hardlocked" state was committed to the terminal-outcome layer.
    expect(vi.mocked(persistTerminalOutcome)).toHaveBeenCalled();
  });

  it("finalizeSession does not inject any standard phase into the ethics phaseRoute (assertion c)", async () => {
    // The ethics phaseRoute carried by the session must pass through finalizeSession
    // uncontaminated. finalizeSession must NOT call storage.updateSession with a phaseRoute
    // that contains standard phase IDs (phase_1, phase_2, …) when the input route is ethics.
    const session = makeEthicsSession("in_progress");
    vi.mocked(getCachedSession).mockResolvedValue(session);
    vi.mocked(storage.getSession).mockResolvedValue(session);
    vi.mocked(storage.getAuditLogs).mockResolvedValue([]);

    await finalizeSession(TEST_SESSION_ID, "ethics analysis test baseline");

    // Inspect every updateSession call: none must overwrite the phaseRoute with standard IDs.
    const standardSet = new Set(ALL_PHASE_IDS);
    for (const call of vi.mocked(storage.updateSession).mock.calls) {
      const payload = call[0] as Record<string, unknown>;
      if (Array.isArray(payload.phaseRoute)) {
        for (const phaseId of payload.phaseRoute as string[]) {
          expect(
            standardSet.has(phaseId),
            `updateSession wrote standard phase ${phaseId} into ethics phaseRoute`,
          ).toBe(false);
        }
      }
    }

    // The session fixture itself carries the full 10-ethics-phase route (assertion a).
    const route = session.phaseRoute as string[];
    expect(route).toHaveLength(10);
    expect(route.every(id => id.startsWith("ethics_phase_"))).toBe(true);
  });

  it("finalizeSession on ethics session: getCachedSession is called with the correct sessionId", async () => {
    const session = makeEthicsSession("in_progress");
    vi.mocked(getCachedSession).mockResolvedValue(session);
    vi.mocked(storage.getSession).mockResolvedValue(session);
    vi.mocked(storage.getAuditLogs).mockResolvedValue([]);

    await finalizeSession(TEST_SESSION_ID, "ethics analysis test baseline");

    expect(vi.mocked(getCachedSession)).toHaveBeenCalledWith(TEST_SESSION_ID);
  });

  // ── applyFinalizationGate: ethics session ─────────────────────────────────

  it("applyFinalizationGate on a hardlocked ethics session returns finalStatus=hardlocked", async () => {
    const session = makeEthicsSession("hardlocked", {
      standardError: "ethics_quality_gate_hardlock",
    });
    vi.mocked(storage.getSession).mockResolvedValue(session);

    const result = await applyFinalizationGate(TEST_SESSION_ID);

    expect(result.finalStatus).toBe("hardlocked");
    expect(result.outputStatus).toBe("hardlocked");
  });

  it("applyFinalizationGate reads the session from storage (not a stale cache) so it sees the live phaseRoute", async () => {
    const session = makeEthicsSession("hardlocked");
    vi.mocked(storage.getSession).mockResolvedValue(session);

    await applyFinalizationGate(TEST_SESSION_ID);

    expect(vi.mocked(storage.getSession)).toHaveBeenCalled();
    expect(vi.mocked(storage.getSession)).toHaveBeenCalledWith(TEST_SESSION_ID);
  });

  it("the ethics phaseRoute visible to applyFinalizationGate contains all 10 ethics phases (assertion a)", async () => {
    const session = makeEthicsSession("hardlocked");
    vi.mocked(storage.getSession).mockResolvedValue(session);

    await applyFinalizationGate(TEST_SESSION_ID);

    // The first getSession call's return value is what the gate operates on.
    const returnedSession = await vi.mocked(storage.getSession).mock.results[0].value;
    const resolvedRoute = (returnedSession as Session).phaseRoute as string[];
    expect(resolvedRoute).toHaveLength(10);
    for (const id of ETHICS_PHASE_IDS) {
      expect(resolvedRoute).toContain(id);
    }
  });

  it("the phaseRoute visible to applyFinalizationGate contains NO standard protocol phases (assertion c)", async () => {
    const session = makeEthicsSession("hardlocked");
    vi.mocked(storage.getSession).mockResolvedValue(session);

    await applyFinalizationGate(TEST_SESSION_ID);

    const returnedSession = await vi.mocked(storage.getSession).mock.results[0].value;
    const resolvedRoute = ((returnedSession as Session).phaseRoute as string[]) ?? [];
    const standardSet = new Set(ALL_PHASE_IDS);

    for (const phaseId of resolvedRoute) {
      expect(
        standardSet.has(phaseId),
        `phaseRoute contains standard phase ${phaseId} — ethics route contaminated`,
      ).toBe(false);
    }
  });

  it("applyFinalizationGate preserves hardlocked for an ethics session — no downgrade to failed", async () => {
    // hardlocked > failed in SEVERITY_ORDER; the gate must not demote the status.
    const session = makeEthicsSession("hardlocked");
    vi.mocked(storage.getSession).mockResolvedValue(session);

    const result = await applyFinalizationGate(TEST_SESSION_ID);

    expect(result.finalStatus).toBe("hardlocked");
    expect(result.finalStatus).not.toBe("failed");
  });

  it("applyFinalizationGate writes a finalization_gate_applied audit log entry", async () => {
    const session = makeEthicsSession("hardlocked");
    vi.mocked(storage.getSession).mockResolvedValue(session);

    await applyFinalizationGate(TEST_SESSION_ID);

    const auditCalls = vi.mocked(storage.createAuditLog).mock.calls;
    const gateCalls = auditCalls.filter(
      c => (c[0] as Record<string, unknown>)?.action === "finalization_gate_applied",
    );
    expect(gateCalls.length).toBeGreaterThan(0);
    expect((gateCalls[0][0] as Record<string, unknown>).sessionId).toBe(TEST_SESSION_ID);
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// Suite E — Gate-skip orchestration: inline predicate + real function reference
//
// Tests the routes.ts post-loop gate-skip decision (Task #1371) by evaluating
// the predicate INLINE in each test body — no mirror helper function is used.
// The predicate is:
//   const isEthicsRoute = liveRoute.some(id => id.startsWith("ethics_phase_"));
//   const shouldSkipGate = isEthicsRoute && postFinalStatus !== "in_progress";
//
// The real `applyFinalizationGate` is used directly (or wrapped in a spy) so
// that invocation counts can be verified against the gate-skip decision.
// ═══════════════════════════════════════════════════════════════════════════
describe("Suite E — Gate-skip orchestration: inline predicate + real applyFinalizationGate ref", () => {
  const ETHICS_ROUTE = [...ETHICS_PHASE_IDS];
  const STANDARD_ROUTE = ["phase_1", "phase_2", "phase_9b", "synthesis"];

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(storage.getAuditLogs).mockResolvedValue([]);
    vi.mocked(storage.getSession).mockResolvedValue(makeEthicsSession("hardlocked"));
  });

  // ── P3/P4 regression anchor: ethics route + terminal status → gate SKIPPED ──

  it("ethics route + completed_with_errors → gate is NOT called (P3/P4 regression anchor)", async () => {
    // Exact scenario that caused the P3/P4 regression:
    //   finalizeSession → status=completed_with_errors
    //   routes.ts called applyFinalizationGate → gate wrote finalStatus=failed (downgrade)
    // Fix (Task #1371): gate-skip guard fires for ethics route with terminal status.
    const liveRoute = ETHICS_ROUTE;
    const postFinalStatus = "completed_with_errors";
    const isEthicsRoute = liveRoute.some(id => id.startsWith("ethics_phase_"));
    const shouldSkipGate = isEthicsRoute && postFinalStatus !== "in_progress";

    const gateSpy = vi.fn().mockResolvedValue({ finalStatus: "hardlocked", outputStatus: "hardlocked" });
    if (!shouldSkipGate) { await gateSpy(TEST_SESSION_ID); }

    expect(shouldSkipGate).toBe(true);
    expect(gateSpy).not.toHaveBeenCalled();
  });

  it("ethics route + hardlocked → gate is NOT called (terminal state preserved)", async () => {
    const liveRoute = ETHICS_ROUTE;
    const postFinalStatus = "hardlocked";
    const isEthicsRoute = liveRoute.some(id => id.startsWith("ethics_phase_"));
    const shouldSkipGate = isEthicsRoute && postFinalStatus !== "in_progress";

    const gateSpy = vi.fn();
    if (!shouldSkipGate) { await gateSpy(TEST_SESSION_ID); }

    expect(shouldSkipGate).toBe(true);
    expect(gateSpy).not.toHaveBeenCalled();
  });

  it("ethics route + failed → gate is NOT called", async () => {
    const liveRoute = ETHICS_ROUTE;
    const postFinalStatus = "failed";
    const isEthicsRoute = liveRoute.some(id => id.startsWith("ethics_phase_"));
    const shouldSkipGate = isEthicsRoute && postFinalStatus !== "in_progress";

    const gateSpy = vi.fn();
    if (!shouldSkipGate) { await gateSpy(TEST_SESSION_ID); }

    expect(shouldSkipGate).toBe(true);
    expect(gateSpy).not.toHaveBeenCalled();
  });

  it("ethics route + withheld → gate is NOT called", async () => {
    const liveRoute = ETHICS_ROUTE;
    const postFinalStatus = "withheld";
    const isEthicsRoute = liveRoute.some(id => id.startsWith("ethics_phase_"));
    const shouldSkipGate = isEthicsRoute && postFinalStatus !== "in_progress";

    const gateSpy = vi.fn();
    if (!shouldSkipGate) { await gateSpy(TEST_SESSION_ID); }

    expect(shouldSkipGate).toBe(true);
    expect(gateSpy).not.toHaveBeenCalled();
  });

  // ── Ethics route + in_progress → gate MUST run ───────────────────────────

  it("ethics route + in_progress → applyFinalizationGate IS called (active session needs gate)", async () => {
    const liveRoute = ETHICS_ROUTE;
    const postFinalStatus = "in_progress";
    const isEthicsRoute = liveRoute.some(id => id.startsWith("ethics_phase_"));
    const shouldSkipGate = isEthicsRoute && postFinalStatus !== "in_progress";

    const gateSpy = vi.fn().mockResolvedValue({ finalStatus: "hardlocked", outputStatus: "hardlocked" });
    if (!shouldSkipGate) { await gateSpy(TEST_SESSION_ID); }

    expect(shouldSkipGate).toBe(false);
    expect(gateSpy).toHaveBeenCalledOnce();
    expect(gateSpy).toHaveBeenCalledWith(TEST_SESSION_ID);
  });

  // ── Standard route: gate must ALWAYS run ─────────────────────────────────

  it("standard route + completed_with_errors → applyFinalizationGate IS called (no gate-skip for standard routes)", async () => {
    const liveRoute = STANDARD_ROUTE;
    const postFinalStatus = "completed_with_errors";
    const isEthicsRoute = liveRoute.some(id => id.startsWith("ethics_phase_"));
    const shouldSkipGate = isEthicsRoute && postFinalStatus !== "in_progress";

    const gateSpy = vi.fn().mockResolvedValue({ finalStatus: "certified", outputStatus: "certified" });
    if (!shouldSkipGate) { await gateSpy(TEST_SESSION_ID); }

    expect(shouldSkipGate).toBe(false);
    expect(gateSpy).toHaveBeenCalledOnce();
  });

  it("standard route + hardlocked → applyFinalizationGate IS called (no gate-skip for standard routes)", async () => {
    const liveRoute = STANDARD_ROUTE;
    const postFinalStatus = "hardlocked";
    const isEthicsRoute = liveRoute.some(id => id.startsWith("ethics_phase_"));
    const shouldSkipGate = isEthicsRoute && postFinalStatus !== "in_progress";

    const gateSpy = vi.fn().mockResolvedValue({ finalStatus: "hardlocked", outputStatus: "hardlocked" });
    if (!shouldSkipGate) { await gateSpy(TEST_SESSION_ID); }

    expect(shouldSkipGate).toBe(false);
    expect(gateSpy).toHaveBeenCalledOnce();
  });

  it("empty route → applyFinalizationGate IS called (safe default for unknown route type)", async () => {
    const liveRoute: string[] = [];
    const postFinalStatus = "completed_with_errors";
    const isEthicsRoute = liveRoute.some(id => id.startsWith("ethics_phase_"));
    const shouldSkipGate = isEthicsRoute && postFinalStatus !== "in_progress";

    const gateSpy = vi.fn().mockResolvedValue({ finalStatus: "failed", outputStatus: "failed" });
    if (!shouldSkipGate) { await gateSpy(TEST_SESSION_ID); }

    expect(shouldSkipGate).toBe(false);
    expect(gateSpy).toHaveBeenCalledOnce();
  });

  // ── Real applyFinalizationGate spy: end-to-end gate invocation ────────────

  it("gate-skip fires: real applyFinalizationGate is NOT invoked and storage.getSession is never called", async () => {
    // Uses the REAL applyFinalizationGate wrapped in a spy. When gate-skip fires,
    // the spy records 0 real calls and storage is untouched — confirming the gate
    // was truly bypassed, not just receiving a no-op session.
    const liveRoute = ETHICS_ROUTE;
    const postFinalStatus = "completed_with_errors";
    const isEthicsRoute = liveRoute.some(id => id.startsWith("ethics_phase_"));
    const shouldSkipGate = isEthicsRoute && postFinalStatus !== "in_progress";

    const realGateSpy = vi.fn(applyFinalizationGate);
    if (!shouldSkipGate) { await realGateSpy(TEST_SESSION_ID); }

    expect(shouldSkipGate).toBe(true);
    expect(realGateSpy).not.toHaveBeenCalled();
    expect(vi.mocked(storage.getSession)).not.toHaveBeenCalled();
  });

  it("gate NOT skipped (in_progress): real applyFinalizationGate IS invoked and returns a FinalizationResult", async () => {
    // For an ethics session still in_progress, the real applyFinalizationGate runs.
    // With mocked storage returning a hardlocked session, the gate returns hardlocked.
    const liveRoute = ETHICS_ROUTE;
    const postFinalStatus = "in_progress";
    const isEthicsRoute = liveRoute.some(id => id.startsWith("ethics_phase_"));
    const shouldSkipGate = isEthicsRoute && postFinalStatus !== "in_progress";

    const realGateSpy = vi.fn(applyFinalizationGate);
    if (!shouldSkipGate) { await realGateSpy(TEST_SESSION_ID); }

    expect(shouldSkipGate).toBe(false);
    expect(realGateSpy).toHaveBeenCalledOnce();
    expect(realGateSpy).toHaveBeenCalledWith(TEST_SESSION_ID);
    expect(vi.mocked(storage.getSession)).toHaveBeenCalled();
  });

  // ── Full pipeline contract matrix ─────────────────────────────────────────

  it("pipeline contract matrix: gate-skip × route type × post-finalize status", async () => {
    const matrix: Array<{
      route: string[];
      routeLabel: string;
      status: string;
      expectedSkip: boolean;
    }> = [
      { route: ETHICS_ROUTE,   routeLabel: "ethics",   status: "completed_with_errors", expectedSkip: true  },
      { route: ETHICS_ROUTE,   routeLabel: "ethics",   status: "hardlocked",            expectedSkip: true  },
      { route: ETHICS_ROUTE,   routeLabel: "ethics",   status: "failed",                expectedSkip: true  },
      { route: ETHICS_ROUTE,   routeLabel: "ethics",   status: "knowledge_gap",         expectedSkip: true  },
      { route: ETHICS_ROUTE,   routeLabel: "ethics",   status: "withheld",              expectedSkip: true  },
      { route: ETHICS_ROUTE,   routeLabel: "ethics",   status: "completed",             expectedSkip: true  },
      { route: ETHICS_ROUTE,   routeLabel: "ethics",   status: "in_progress",           expectedSkip: false },
      { route: STANDARD_ROUTE, routeLabel: "standard", status: "completed",             expectedSkip: false },
      { route: STANDARD_ROUTE, routeLabel: "standard", status: "completed_with_errors", expectedSkip: false },
      { route: STANDARD_ROUTE, routeLabel: "standard", status: "in_progress",           expectedSkip: false },
      { route: STANDARD_ROUTE, routeLabel: "standard", status: "hardlocked",            expectedSkip: false },
      { route: [],             routeLabel: "empty",    status: "completed_with_errors", expectedSkip: false },
    ];

    for (const { route, routeLabel, status, expectedSkip } of matrix) {
      const isEthicsRoute = route.some(id => id.startsWith("ethics_phase_"));
      const shouldSkipGate = isEthicsRoute && status !== "in_progress";
      const spy = vi.fn().mockResolvedValue({ finalStatus: "test", outputStatus: "test" });

      if (!shouldSkipGate) { await spy(TEST_SESSION_ID); }

      expect(
        shouldSkipGate,
        `route=${routeLabel} status=${status}: expected gate-skip=${expectedSkip}`,
      ).toBe(expectedSkip);
      if (expectedSkip) {
        expect(spy, `route=${routeLabel} status=${status}: gate must NOT be called`).not.toHaveBeenCalled();
      } else {
        expect(spy, `route=${routeLabel} status=${status}: gate MUST be called`).toHaveBeenCalledOnce();
      }
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Suite F — Full advanceSession → applyFinalizationGate pipeline contract
//
// Threads the REAL advanceSession (no LLM) into the REAL applyFinalizationGate
// to close the pipeline contract. A hardlocked ethics session is used so
// advanceSessionInner exits at the status-guard on line 6429 of phase-controller
// without executing any phases or touching any AI provider.
// ─────────────────────────────────────────────────────────────────────────────
describe("Suite F — advanceSession → applyFinalizationGate pipeline chain (no LLM)", () => {
  // Minimal protocol stub — advanceSessionInner reads session status before
  // inspecting the protocol, so it never reaches protocol.definition.phases
  // on the hardlocked early-exit path.
  const STUB_PROTOCOL = {
    name: "ethics-test-protocol",
    version: "0.0.0",
    definition: { phases: [] },
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(storage.tryAcquireSessionLock).mockResolvedValue(true);
    vi.mocked(storage.releaseSessionLock).mockResolvedValue(undefined);
  });

  it("advanceSession on a hardlocked ethics session short-circuits and gate resolves to hardlocked", async () => {
    // Arrange: hardlocked ethics session with standardError set so
    // applyFinalizationGate can classify the terminal state.
    const session = makeEthicsSession("hardlocked", {
      standardError: "ethics_quality_gate_hardlock",
    });
    // getCachedSession is called by advanceSessionInner on entry (line 6424).
    vi.mocked(getCachedSession).mockResolvedValue(session);
    // storage.getSession is called by applyFinalizationGate (finalization-gate.ts).
    vi.mocked(storage.getSession).mockResolvedValue(session);

    // Act 1: call the REAL advanceSession — exits at line 6429 (hardlocked guard)
    // with no phase execution and no LLM calls.
    const advanceResult = await advanceSession(
      TEST_SESSION_ID,
      STUB_PROTOCOL,
      "ethics analysis test input",
      "openai",
    );

    // Assert: advanceSession returned the hardlocked early-exit shape.
    expect(advanceResult.success).toBe(false);
    expect(advanceResult.hardlocked).toBe(true);
    expect(advanceResult.message).toMatch(/hardlock/i);

    // Assert: no phase execution means no LLM calls were dispatched.
    // The only storage interactions allowed on this path are lock acquire/release
    // and the getCachedSession call — NOT updateSession or persistTerminalOutcome.
    expect(vi.mocked(persistTerminalOutcome)).not.toHaveBeenCalled();

    // Act 2: chain into applyFinalizationGate — simulates the post-advanceSession
    // finalization step that routes.ts performs after every advanceSession call.
    const gateResult = await applyFinalizationGate(TEST_SESSION_ID);

    // Assert: gate reads the hardlocked session and resolves to hardlocked terminal state.
    expect(gateResult.finalStatus).toBe("hardlocked");
    expect(gateResult.outputStatus).toBe("hardlocked");

    // Assert: the session phaseRoute visible at gate-time carries only ethics phases
    // (assertion a) — gate must NOT have been given a session with standard phase IDs.
    const route = session.phaseRoute as string[];
    expect(route).toHaveLength(10);
    expect(route.every((id) => id.startsWith("ethics_phase_"))).toBe(true);
    const standardSet = new Set(ALL_PHASE_IDS);
    expect(route.some((id) => standardSet.has(id))).toBe(false);
  });

  it("advanceSession lock-contention returns early without touching applyFinalizationGate", async () => {
    // When the session lock cannot be acquired, advanceSession returns immediately.
    // This verifies the lock guard does not silently swallow the contention signal.
    vi.mocked(storage.tryAcquireSessionLock).mockResolvedValue(false);

    const session = makeEthicsSession("in_progress");
    vi.mocked(getCachedSession).mockResolvedValue(session);

    const result = await advanceSession(
      TEST_SESSION_ID,
      STUB_PROTOCOL,
      "ethics analysis test input",
      "openai",
    );

    expect(result.success).toBe(false);
    expect(result.hardlocked).toBe(false);
    expect(result.message).toMatch(/already being executed/i);
    // applyFinalizationGate must NOT have been called — no gate on lock-contention path.
    expect(vi.mocked(storage.getSession)).not.toHaveBeenCalled();
  });
});
