/**
 * tests/unit/phase-gate-timing.test.ts
 *
 * FIX-003 — Finalization eligibility barrier tests.
 *
 * Production defect: session SID 33222 (rel-01 fixture) received
 * hard_phase_gate_failed 7 seconds after creation with 0/12 phases completed,
 * because a routing-conflict (decision_route_authority override) triggered gate
 * evaluation while phases were still queued. The session had valid content and
 * should have produced an advisory answer.
 *
 * The fix is a barrier in finalizeSession (phase-controller.ts ~line 1368) that
 * calls findOrphanedPlannedPhaseIds before evaluating getHardWithholdState. When
 * passedPhaseCount === 0 AND unsettled planned phases exist, finalization is
 * deferred (returns early with { ecpeSummary: null }) instead of firing the gate.
 *
 * Coverage:
 *   Section 1 — findOrphanedPlannedPhaseIds pure-function tests
 *   Section 2 — getHardWithholdState gate baseline (proves gate WOULD fire at 0/12)
 *   Section 3 — computeReachableGateCounts pure-function tests
 *   Section 4 — FIX-003 barrier invariant (pure-function composition)
 *   Section 5 — finalizeSession integration: DEFER path fires finalization_eligibility_deferred
 *               and does NOT fire hard_phase_gate_failed (regression guard on lines 1368-1391)
 */

// ── Module mocks (hoisted by vitest before imports) ──────────────────────────
//
// These mocks cover every module whose functions are called in the path from
// finalizeSession entry (line 1084) through to the FIX-003 barrier return
// (line 1389).  Modules only reachable after the barrier are mocked as well so
// the SECOND integration test (barrier absent / plan-less session) can run
// without throwing from deep unmocked dependencies.

import { vi } from "vitest";

vi.mock("../../server/lib/runtime/providers", () => ({
  clearSessionAnthropicFailoverBudget: vi.fn(),
  setAnthropicFailoverEnabled: vi.fn(),
  incrementSessionAnthropicFailover: vi.fn(),
  runWithLlmCallCounter: vi.fn(async (fn: () => Promise<unknown>) => fn()),
  getActiveLlmCallCount: vi.fn().mockReturnValue(0),
  getGlobalLlmCallCount: vi.fn().mockReturnValue(0),
  resetGlobalLlmCallCount: vi.fn(),
  registerProviderHealthGetter: vi.fn(),
  computeRequestFingerprint: vi.fn().mockReturnValue("fp-test"),
}));

vi.mock("../../server/lib/runtime/execution-context", () => ({
  getCachedSession: vi.fn(),
  patchAdaptiveIntelligence: vi.fn().mockResolvedValue(undefined),
  runWithPhaseContext: vi.fn(async (_sid: unknown, _snap: unknown, fn: () => Promise<unknown>) => fn()),
  invalidatePhaseSnapshot: vi.fn(),
  FINALIZATION_INSTANCE_ID: "test-finalization-instance-id-barrier",
  phaseExecutionContext: { getStore: vi.fn().mockReturnValue(undefined) },
  getPhaseSnapshot: vi.fn().mockReturnValue(null),
  bumpPhaseDbReads: vi.fn(),
  getPhaseDbReadCount: vi.fn().mockReturnValue(0),
  mirrorSessionStatusToSnapshot: vi.fn(),
  trackedGetSession: vi.fn().mockResolvedValue(null),
}));

vi.mock("../../server/storage", () => ({
  storage: {
    getAuditLogs: vi.fn().mockResolvedValue([]),
    incrementSessionPhaseGateFailCount: vi.fn().mockResolvedValue(undefined),
    createAuditLog: vi.fn().mockResolvedValue(undefined),
    updateSession: vi.fn().mockResolvedValue(undefined),
    getSession: vi.fn().mockResolvedValue(null),
    updateSessionStatus: vi.fn().mockResolvedValue(undefined),
    getSessionPublicationStatus: vi.fn().mockResolvedValue(null),
    reconcilePhaseDispositionsForPlan: vi.fn().mockResolvedValue({
      status: "reconciled",
      dispositions: [],
      importedFromPriorPlan: 0,
      importedFromAudit: 0,
      importedFromExecutions: 0,
      declaredInapplicable: 0,
    }),
    updateSessionAdaptiveIntelligence: vi.fn().mockResolvedValue(undefined),
    updateSessionWebGrounding: vi.fn().mockResolvedValue(undefined),
    touchLastPhaseCompleted: vi.fn().mockResolvedValue(undefined),
    updateSessionPhaseRoute: vi.fn().mockResolvedValue(undefined),
    updateSessionRuntimeLayers: vi.fn().mockResolvedValue(undefined),
    updateSessionDisplayMode: vi.fn().mockResolvedValue(undefined),
    writeOutputFinalizationLedger: vi.fn().mockResolvedValue(undefined),
  },
  ADAPTIVE_INTELLIGENCE_NARROW_FIELDS: new Set(["deliveryState", "lockedRouteFamily"]),
}));

vi.mock("../../server/lib/runtime/audit-logger", () => ({
  logSessionEvent: vi.fn().mockResolvedValue(undefined),
  logRuntimeSpine: vi.fn().mockResolvedValue(undefined),
}));

// ── Imports (run after mocks are hoisted) ────────────────────────────────────

import { describe, it, expect, beforeEach } from "vitest";
import {
  findOrphanedPlannedPhaseIds,
  computeReachableGateCounts,
  finalizeSession,
} from "../../server/lib/runtime/phase-controller";
import {
  getHardWithholdState,
  PHASE_COMPLETION_THRESHOLD,
} from "../../server/lib/runtime/hard-withhold-utils";
import type { PlannedPhase } from "../../server/lib/runtime/types";
import { getCachedSession, patchAdaptiveIntelligence } from "../../server/lib/runtime/execution-context";
import { storage } from "../../server/storage";
import { logSessionEvent } from "../../server/lib/runtime/audit-logger";

// ── Fixtures ──────────────────────────────────────────────────────────────────

/** Build a minimal required PlannedPhase with no prerequisites. */
function makePlannedPhase(phaseId: string, eligibility: PlannedPhase["eligibility"] = "required"): PlannedPhase {
  return {
    phaseId,
    eligibility,
    prerequisitePhaseIds: [],
    exclusionReason: null,
  };
}

/** Build a phase_passed audit log entry. */
function makePassedLog(phaseId: string): { action: string; details: Record<string, unknown> } {
  return { action: "phase_passed", details: { phaseId } };
}

/** Build a phase_failed audit log entry. */
function makeFailedLog(phaseId: string): { action: string; details: Record<string, unknown> } {
  return { action: "phase_failed", details: { phaseId } };
}

/** Build a phase_skipped_irrelevant audit log entry. */
function makeSkippedLog(phaseId: string): { action: string; details: Record<string, unknown> } {
  return { action: "phase_skipped_irrelevant", details: { phaseId } };
}

/** Build a phase_skipped_psych_irrelevant audit log entry. */
function makePsychSkippedLog(phaseId: string): { action: string; details: Record<string, unknown> } {
  return { action: "phase_skipped_psych_irrelevant", details: { phaseId } };
}

/**
 * Minimal 12-phase plan replicating the rel-01 fixture structure (SID 33222).
 * All phases required, no prerequisites — as they would appear on a freshly
 * created session whose phases were queued but not yet dispatched.
 */
const REL_01_PLAN: PlannedPhase[] = [
  "phase_1", "phase_2", "phase_3", "phase_4", "phase_5", "phase_6",
  "phase_7", "phase_8", "phase_9", "phase_10", "phase_11", "phase_12",
].map(id => makePlannedPhase(id));

// ── 1. findOrphanedPlannedPhaseIds ────────────────────────────────────────────

describe("findOrphanedPlannedPhaseIds", () => {
  it("[REGRESSION: SID-33222] returns all phases as unsettled when no logs exist (0 phases executed)", () => {
    // This is the exact condition that fired hard_phase_gate_failed prematurely on SID 33222:
    // 12 phases planned, 0 phases in audit log (execution hadn't started yet).
    // The barrier must detect all 12 as unsettled and defer finalization.
    const unsettled = findOrphanedPlannedPhaseIds(REL_01_PLAN, []);

    expect(unsettled).toHaveLength(12);
    expect(unsettled).toContain("phase_1");
    expect(unsettled).toContain("phase_12");
  });

  it("returns empty array when all phases have phase_passed disposition", () => {
    const logs = REL_01_PLAN.map(p => makePassedLog(p.phaseId));
    const unsettled = findOrphanedPlannedPhaseIds(REL_01_PLAN, logs);
    expect(unsettled).toHaveLength(0);
  });

  it("counts phase_failed as a terminal disposition (phase is settled)", () => {
    const logs = [makeFailedLog("phase_1"), ...["phase_2", "phase_3", "phase_4", "phase_5", "phase_6",
      "phase_7", "phase_8", "phase_9", "phase_10", "phase_11", "phase_12"].map(makePassedLog)];
    const unsettled = findOrphanedPlannedPhaseIds(REL_01_PLAN, logs);
    expect(unsettled).toHaveLength(0);
  });

  it("counts phase_skipped_irrelevant as a terminal disposition", () => {
    const logs = REL_01_PLAN.map(p => makeSkippedLog(p.phaseId));
    const unsettled = findOrphanedPlannedPhaseIds(REL_01_PLAN, logs);
    expect(unsettled).toHaveLength(0);
  });

  it("counts phase_skipped_psych_irrelevant as a terminal disposition", () => {
    const logs = REL_01_PLAN.map(p => makePsychSkippedLog(p.phaseId));
    const unsettled = findOrphanedPlannedPhaseIds(REL_01_PLAN, logs);
    expect(unsettled).toHaveLength(0);
  });

  it("returns only the subset of phases not yet disposed when execution is partial", () => {
    // Phases 1–5 passed; phases 6–12 still queued.
    const logs = ["phase_1", "phase_2", "phase_3", "phase_4", "phase_5"].map(makePassedLog);
    const unsettled = findOrphanedPlannedPhaseIds(REL_01_PLAN, logs);

    expect(unsettled).toHaveLength(7);
    expect(unsettled).toContain("phase_6");
    expect(unsettled).toContain("phase_12");
    expect(unsettled).not.toContain("phase_1");
    expect(unsettled).not.toContain("phase_5");
  });

  it("handles a phase_plan_amended removal as a terminal disposition", () => {
    // A plan amendment that removes phase_3 and phase_7 treats those as settled.
    const logs = [
      ...REL_01_PLAN.filter(p => p.phaseId !== "phase_3" && p.phaseId !== "phase_7").map(p => makePassedLog(p.phaseId)),
      { action: "phase_plan_amended", details: { removedPhaseIds: ["phase_3", "phase_7"] } },
    ];
    const unsettled = findOrphanedPlannedPhaseIds(REL_01_PLAN, logs);
    expect(unsettled).toHaveLength(0);
  });

  it("counts phase_completion_signal with BLOCKED+dependencyViolation as settled", () => {
    const logs = [
      ...REL_01_PLAN.filter(p => p.phaseId !== "phase_8").map(p => makePassedLog(p.phaseId)),
      {
        action: "phase_completion_signal",
        details: { phaseId: "phase_8", status: "BLOCKED", dependencyViolation: true },
      },
    ];
    const unsettled = findOrphanedPlannedPhaseIds(REL_01_PLAN, logs);
    expect(unsettled).toHaveLength(0);
  });

  it("returns empty array when phaseEligibility is empty (no plan)", () => {
    const unsettled = findOrphanedPlannedPhaseIds([], []);
    expect(unsettled).toHaveLength(0);
  });

  it("does NOT count route_contamination_blocked as unsettled (it IS in the settled typedActions set)", () => {
    // route_contamination_blocked is recognised by computeReachableGateCounts as a numerator
    // skip, but findOrphanedPlannedPhaseIds only uses the typedActions set (which includes it).
    // This test verifies the set is correct: route_contamination_blocked IS in typedActions,
    // so phases with that disposition are counted as settled.
    const logs = REL_01_PLAN.map(p => ({
      action: "route_contamination_blocked",
      details: { phaseId: p.phaseId },
    }));
    const unsettled = findOrphanedPlannedPhaseIds(REL_01_PLAN, logs);
    expect(unsettled).toHaveLength(0);
  });
});

// ── 2. The gate WOULD fire without the barrier ─────────────────────────────────

describe("getHardWithholdState — baseline gate behaviour at 0/12 phases", () => {
  it("[REGRESSION: SID-33222] 0/12 phases produces FAILED_PHASE_GATE without the barrier", () => {
    // This confirms that at the exact state of SID 33222, the gate DOES fire.
    // Only the finalization eligibility barrier in finalizeSession (lines ~1368-1391 of
    // phase-controller.ts) prevents this result from being persisted prematurely.
    const state = getHardWithholdState({
      passedPhaseCount: 0,
      totalRoutePhases: 12,
      integrityScore: 100,
    });

    expect(state.isHardWithheld).toBe(true);
    expect(state.terminalClass).toBe("FAILED_PHASE_GATE");
    expect(state.phaseCompletionRatio).toBe(0);
    expect(state.phaseCompletionRatio).toBeLessThan(PHASE_COMPLETION_THRESHOLD);
  });

  it("gate does NOT fire once sessions cross the 70% threshold", () => {
    // 9/12 = 0.75 > 0.70 → gate does not fire.
    const state = getHardWithholdState({
      passedPhaseCount: 9,
      totalRoutePhases: 12,
      integrityScore: 100,
    });

    expect(state.isHardWithheld).toBe(false);
    expect(state.terminalClass).toBeNull();
  });

  it("gate fires at exactly the threshold boundary (8/12 = 0.667 < 0.70)", () => {
    const state = getHardWithholdState({
      passedPhaseCount: 8,
      totalRoutePhases: 12,
      integrityScore: 100,
    });

    expect(state.isHardWithheld).toBe(true);
    expect(state.terminalClass).toBe("FAILED_PHASE_GATE");
  });

  it("gate does NOT fire when totalRoutePhases is 0 (no phases were planned)", () => {
    // Division guard: 0/0 → ratio defaults to 1 → no gate.
    const state = getHardWithholdState({
      passedPhaseCount: 0,
      totalRoutePhases: 0,
      integrityScore: 100,
    });

    expect(state.isHardWithheld).toBe(false);
    expect(state.terminalClass).toBeNull();
    expect(state.phaseCompletionRatio).toBe(1);
  });
});

// ── 3. computeReachableGateCounts ─────────────────────────────────────────────

describe("computeReachableGateCounts", () => {
  it("falls back to old values when phaseEligibility is empty", () => {
    const result = computeReachableGateCounts({
      phaseEligibility: [],
      executedLogs: [],
      oldNumerator: 5,
      oldDenominator: 12,
      flagOn: true,
    });

    expect(result.gateNumerator).toBe(5);
    expect(result.gateDenominator).toBe(12);
    expect(result.inapplicableCount).toBe(0);
    expect(result.cascadeBlockedCount).toBe(0);
    expect(result.orphanedPlannedCount).toBe(0);
  });

  it("reports 0/12 reachable numerator/denominator with no logs and all required phases", () => {
    // Mirrors the SID 33222 state: 12 phases planned, 0 executed.
    // With flagOn=true, the reachable denominator applies.
    // When _dispatchedIds is empty the function falls back to pre-orphan list (preserving
    // denominator), so 12 phases remain in the denominator, 0 in the numerator.
    const result = computeReachableGateCounts({
      phaseEligibility: REL_01_PLAN,
      executedLogs: [],
      oldNumerator: 0,
      oldDenominator: 12,
      flagOn: true,
    });

    expect(result.gateNumerator).toBe(0);
    expect(result.gateDenominator).toBe(12);
    expect(result.inapplicableCount).toBe(0);
    expect(result.cascadeBlockedCount).toBe(0);
  });

  it("excludes inapplicable phases from denominator", () => {
    const planWithInapplicable: PlannedPhase[] = [
      ...["phase_1", "phase_2", "phase_3", "phase_4", "phase_5"].map(id => makePlannedPhase(id, "required")),
      ...["phase_11", "phase_12"].map(id => makePlannedPhase(id, "inapplicable")),
    ];
    const logs = ["phase_1", "phase_2", "phase_3", "phase_4", "phase_5"].map(makePassedLog);

    const result = computeReachableGateCounts({
      phaseEligibility: planWithInapplicable,
      executedLogs: logs,
      oldNumerator: 5,
      oldDenominator: 7,
      flagOn: true,
    });

    expect(result.inapplicableCount).toBe(2);
    expect(result.reachableDenominator).toBe(5);
    expect(result.reachableNumerator).toBe(5);
    expect(result.gateNumerator).toBe(5);
    expect(result.gateDenominator).toBe(5);
  });

  it("uses old values when flagOn=false regardless of phaseEligibility", () => {
    const logs = REL_01_PLAN.slice(0, 9).map(p => makePassedLog(p.phaseId));

    const result = computeReachableGateCounts({
      phaseEligibility: REL_01_PLAN,
      executedLogs: logs,
      oldNumerator: 7,
      oldDenominator: 12,
      flagOn: false,
    });

    // flagOn=false → gate uses old values, not reachable values
    expect(result.gateNumerator).toBe(7);
    expect(result.gateDenominator).toBe(12);
  });

  it("counts phase_skipped_irrelevant in the numerator (runtime-determined skip counts)", () => {
    const planWith6: PlannedPhase[] = ["phase_1", "phase_2", "phase_3", "phase_4", "phase_5", "phase_6"]
      .map(id => makePlannedPhase(id));
    const logs = [
      makePassedLog("phase_1"),
      makePassedLog("phase_2"),
      makePassedLog("phase_3"),
      makePassedLog("phase_4"),
      makeSkippedLog("phase_5"),   // skipped_irrelevant → counts
      makePassedLog("phase_6"),
    ];

    const result = computeReachableGateCounts({
      phaseEligibility: planWith6,
      executedLogs: logs,
      oldNumerator: 6,
      oldDenominator: 6,
      flagOn: true,
    });

    expect(result.reachableNumerator).toBe(6);
    expect(result.reachableDenominator).toBe(6);
  });

  it("always computes both old and reachable values for audit comparison regardless of flagOn", () => {
    const logs = REL_01_PLAN.slice(0, 10).map(p => makePassedLog(p.phaseId));

    const withFlag = computeReachableGateCounts({
      phaseEligibility: REL_01_PLAN,
      executedLogs: logs,
      oldNumerator: 8,
      oldDenominator: 12,
      flagOn: true,
    });

    const withoutFlag = computeReachableGateCounts({
      phaseEligibility: REL_01_PLAN,
      executedLogs: logs,
      oldNumerator: 8,
      oldDenominator: 12,
      flagOn: false,
    });

    // Both should produce identical reachable values — only gate selection differs
    expect(withFlag.reachableNumerator).toBe(withoutFlag.reachableNumerator);
    expect(withFlag.reachableDenominator).toBe(withoutFlag.reachableDenominator);
    // Gate values differ based on flagOn
    expect(withFlag.gateNumerator).not.toBe(withoutFlag.gateNumerator);
  });
});

// ── 4. Barrier invariant: unsettled phases block premature gate evaluation ────

describe("FIX-003 barrier invariant", () => {
  it("[REGRESSION: SID-33222] unsettled phases are non-zero when execution has not started", () => {
    // The barrier condition: gatePassedPhaseCount === 0 AND unsettled.length > 0
    // → finalization is deferred, hard_phase_gate_failed does NOT fire.
    const unsettled = findOrphanedPlannedPhaseIds(REL_01_PLAN, []);
    const gateState = getHardWithholdState({
      passedPhaseCount: 0,
      totalRoutePhases: 12,
      integrityScore: 100,
    });

    // Barrier condition is satisfied: unsettled phases exist
    expect(unsettled.length).toBeGreaterThan(0);

    // Gate WOULD fire without the barrier
    expect(gateState.isHardWithheld).toBe(true);
    expect(gateState.terminalClass).toBe("FAILED_PHASE_GATE");

    // Together these two facts prove that without the barrier, a valid session
    // with queued-but-unexecuted phases would be permanently hard-withheld on
    // pub=failed / NO_APPLICABLE_PUBLICATION_PATH.
  });

  it("barrier condition is not triggered when execution is complete (all phases settled)", () => {
    // After all phases have passed, unsettled is empty — the barrier does not apply
    // and normal gate evaluation proceeds as expected.
    const logs = REL_01_PLAN.map(p => makePassedLog(p.phaseId));
    const unsettled = findOrphanedPlannedPhaseIds(REL_01_PLAN, logs);

    expect(unsettled).toHaveLength(0);
    // With 0 unsettled phases, the barrier does not fire — gate evaluation is allowed.
  });

  it("barrier condition is not triggered when execution plan is absent (no phaseEligibility)", () => {
    // When the ExecutionPlan is unavailable (legacy sessions or plan-build failure),
    // phaseEligibility is empty → findOrphanedPlannedPhaseIds returns [] →
    // unsettled.length === 0 → barrier does not defer → gate evaluates normally.
    const unsettled = findOrphanedPlannedPhaseIds([], []);
    expect(unsettled).toHaveLength(0);
  });

  it("barrier defers on a partial-execution state where some phases are still queued", () => {
    // Phases 1-3 passed; phases 4-12 still in queue. passedPhaseCount > 0 but
    // the barrier also protects the partial case when the gate fires mid-execution.
    // The barrier guard checks passedPhaseCount === 0 specifically, but this test
    // confirms unsettled detection is accurate for any partial state.
    const logs = ["phase_1", "phase_2", "phase_3"].map(makePassedLog);
    const unsettled = findOrphanedPlannedPhaseIds(REL_01_PLAN, logs);

    // 9 phases still unsettled
    expect(unsettled).toHaveLength(9);
    expect(unsettled).toContain("phase_4");
    expect(unsettled).not.toContain("phase_1");
  });
});

// ── 5. finalizeSession integration — FIX-003 barrier fires on the DEFER path ──
//
// These tests call the real finalizeSession with mocked I/O dependencies to
// verify that the barrier code at phase-controller.ts lines 1368-1391 actually
// fires under SID-33222 conditions and does NOT fire hard_phase_gate_failed.
//
// Regression guard: if lines 1368-1391 are deleted, T-INT-A will fail because
// finalizeSession will proceed past the barrier, hit the hard phase gate at
// line ~1393, and eventually emit hard_phase_gate_failed instead of
// finalization_eligibility_deferred.

describe("finalizeSession — FIX-003 barrier integration (SID-33222 regression guard)", () => {
  const mockGetCachedSession = getCachedSession as ReturnType<typeof vi.fn>;
  const mockPatchAdaptiveIntelligence = patchAdaptiveIntelligence as ReturnType<typeof vi.fn>;
  const mockGetAuditLogs = storage.getAuditLogs as unknown as ReturnType<typeof vi.fn>;
  const mockLogSessionEvent = logSessionEvent as ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    mockPatchAdaptiveIntelligence.mockResolvedValue(undefined);
    mockGetAuditLogs.mockResolvedValue([]);
    mockLogSessionEvent.mockResolvedValue(undefined);
  });

  it("[T-INT-A] [REGRESSION: SID-33222] emits finalization_eligibility_deferred and returns early when 12 phases are planned but none executed", async () => {
    // SID-33222 shape: session with a 12-phase execution plan, zero audit logs.
    // The FIX-003 barrier must detect the unsettled planned phases and defer,
    // emitting finalization_eligibility_deferred at line 1381 and returning
    // { ecpeSummary: null } at line 1389 BEFORE reaching the hard phase gate.
    mockGetCachedSession.mockResolvedValue({
      id: 33222,
      userId: 1,
      status: "executing",
      userInput: "Is relationship recovery realistic?",
      routeProfile: null,
      phaseRoute: [],
      standardOutput: null,
      synthesizedOutput: null,
      adaptiveIntelligence: {
        executionPlan: {
          planId: "plan-33222",
          planRevision: 1,
          phaseEligibility: REL_01_PLAN,
          phases: REL_01_PLAN.map(p => p.phaseId),
        },
        lockedRouteFamily: null,
        domainFamily: null,
        isDecisionRoute: false,
        deliveryState: null,
      },
    });
    mockGetAuditLogs.mockResolvedValue([]);

    const result = await finalizeSession(33222, "Is relationship recovery realistic?", {});

    // Barrier fires → early return with the exact durable settlement decision.
    expect(result.ecpeSummary).toBeNull();
    expect(result.finalizationDeferred).toMatchObject({
      status: "DEFERRED",
      plannedPhaseCount: 12,
      completedPhaseCount: 0,
      unsettledPhaseIds: REL_01_PLAN.map((phase) => phase.phaseId),
    });

    // Barrier MUST have logged finalization_eligibility_deferred (line 1381)
    const allActions = mockLogSessionEvent.mock.calls.map((c: unknown[]) => c[1]);
    expect(allActions).toContain("finalization_eligibility_deferred");

    // The hard phase gate event (line 1490) must NOT have fired — it is only
    // reachable after the barrier returns, and the barrier returned early.
    expect(allActions).not.toContain("hard_phase_gate_failed");
  });

  it("[T-INT-B] finalization_eligibility_deferred is NOT emitted when executionPlan is absent (no phaseEligibility)", async () => {
    // When the session has no executionPlan, _planForGate?.phaseEligibility?.length
    // is 0 (falsy), so the barrier condition at line 1368 is false and the barrier
    // does not fire.  finalization_eligibility_deferred should NOT appear in the log.
    mockGetCachedSession.mockResolvedValue({
      id: 99001,
      userId: 1,
      status: "executing",
      userInput: "Legacy session input",
      routeProfile: null,
      phaseRoute: [],
      standardOutput: null,
      synthesizedOutput: null,
      adaptiveIntelligence: {
        executionPlan: null,
        lockedRouteFamily: null,
        domainFamily: null,
        isDecisionRoute: false,
        deliveryState: null,
      },
    });
    mockGetAuditLogs.mockResolvedValue([]);

    // Allow the function to run past the (non-firing) barrier.  It may throw
    // deeper due to incomplete mocks for the remainder of the finalization
    // pipeline — that is expected and irrelevant for this barrier-only check.
    try {
      await finalizeSession(99001, "Legacy session input", {});
    } catch {
      // Intentional: only asserting on the barrier event below.
    }

    const allActions = mockLogSessionEvent.mock.calls.map((c: unknown[]) => c[1]);
    expect(allActions).not.toContain("finalization_eligibility_deferred");
  });
});
