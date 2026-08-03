/**
 * Regression tests for executor-consolidation defect fixes.
 *
 * Covers:
 *   Defect A — budgetAllocationRef is async (type-level + runtime)
 *   Defect F — failed expo follow-up work marking (onGroupComplete)
 *   ExpoWorkItemStatus type includes "failed"
 */

import { describe, it, expect, vi, afterEach } from "vitest";

// Mock patchAdaptiveIntelligence so onGroupComplete doesn't call the real DB.
vi.mock("../../server/lib/runtime/execution-context", () => ({
  patchAdaptiveIntelligence: vi.fn().mockResolvedValue(undefined),
  getSessionExecutionContext: vi.fn(),
  setSessionExecutionContext: vi.fn(),
  clearSessionExecutionContext: vi.fn(),
}));

// ─── ExpoWorkItemStatus type sanity ──────────────────────────────────────────

describe("ExpoWorkItemStatus type includes 'failed'", () => {
  it("accepts 'failed' as a valid status value", () => {
    const status: import("../../server/lib/runtime/expo-manager-types").ExpoWorkItemStatus = "failed";
    expect(status).toBe("failed");
  });
});

// ─── budgetAllocationRef is async (Defect A) ─────────────────────────────────

describe("RunToCompletionOpts.budgetAllocationRef is async (Defect A)", () => {
  it("accepts an async callback and the call returns a Promise", async () => {
    const opts: import("../../server/lib/runtime/phase-controller").RunToCompletionOpts = {
      budgetAllocationRef: async () => undefined,
    };
    const result = opts.budgetAllocationRef!();
    expect(typeof (result as any).then).toBe("function");
    expect(await result).toBeUndefined();
  });

  it("async callback returning a typed allocation is accepted by the interface", async () => {
    const mockAlloc: import("../../server/lib/runtime/types").ExecutionBudgetAllocation = {
      maxCalls: 10,
      maxTimeMs: 120_000,
      synthesisCallsReserved: 2,
      protectedRepairCallsReserved: 1,
      softCeilingCalls: 8,
      softCeilingTimeMs: 90_000,
    };
    const opts: import("../../server/lib/runtime/phase-controller").RunToCompletionOpts = {
      budgetAllocationRef: async () => mockAlloc,
    };
    const result = await opts.budgetAllocationRef!();
    expect(result).toBe(mockAlloc);
    expect(result?.maxCalls).toBe(10);
  });
});

// ─── onGroupComplete — failed work item marking (Defect F) ───────────────────
//
// Strategy: embed the case file directly in the AI blob under the "_expoCase" key
// so readExpoCaseFile reads it via the real code path. patchAdaptiveIntelligence
// is mocked above so no DB access occurs. We verify the case file state by
// inspecting what patchAdaptiveIntelligence was called with.

const EXPO_CASE_KEY = "_expoCase";

function makeWorkItem(id: string, phaseId: string, status = "pending"): Record<string, unknown> {
  return {
    id, type: "capability_phase", status, priority: "normal",
    phaseId, discoveryId: `d-${id}`, groupIdx: 0,
    dedupKey: `${phaseId}:0`, completedAtGroupIdx: null,
  };
}

function makeCaseFile(workItems: Record<string, unknown>[]): Record<string, unknown> {
  return {
    v: 1, sessionId: 99999, createdAt: Date.now(),
    discoveries: [], workItems, auditTrail: [], additionsPerPhase: {},
    additionalPhasesAdded: 0, convergenceGateCount: 0,
    deduplicationKeys: [], disclosedUncertainties: [],
  };
}

function makeAI(caseFile: Record<string, unknown>): Record<string, unknown> {
  return { [EXPO_CASE_KEY]: caseFile };
}

describe("onGroupComplete — failed work item marking (Defect F)", () => {
  afterEach(() => vi.clearAllMocks());

  it("marks work items for failed phases as 'failed' when groupPhaseIds is provided", async () => {
    const { onGroupComplete } = await import("../../server/lib/runtime/expo-manager");
    const { patchAdaptiveIntelligence } = await import("../../server/lib/runtime/execution-context");
    const mockPatch = vi.mocked(patchAdaptiveIntelligence);

    const wi = makeWorkItem("wi-1", "phase_7");
    const caseFile = makeCaseFile([wi]);
    const ai = makeAI(caseFile);

    await onGroupComplete(
      99999, [], ["phase_7"], new Set<string>(), 0,
      ai as any, "MEDIUM" as any, "test input",
      ["phase_7"],  // groupPhaseIds: phase_7 was dispatched but did not pass
    );

    expect(mockPatch).toHaveBeenCalledOnce();
    const patchedCase = mockPatch.mock.calls[0][1][EXPO_CASE_KEY] as any;
    const patchedWi = patchedCase.workItems[0];
    expect(patchedWi.status).toBe("failed");
    expect(patchedWi.completedAtGroupIdx).toBe(0);
  });

  it("leaves pending work items untouched when groupPhaseIds is absent (backward compat)", async () => {
    const { onGroupComplete } = await import("../../server/lib/runtime/expo-manager");
    const { patchAdaptiveIntelligence } = await import("../../server/lib/runtime/execution-context");
    const mockPatch = vi.mocked(patchAdaptiveIntelligence);

    const wi = makeWorkItem("wi-2", "phase_8");
    const caseFile = makeCaseFile([wi]);
    const ai = makeAI(caseFile);

    // groupPhaseIds omitted — backward-compat path
    await onGroupComplete(
      99998, [], ["phase_8"], new Set<string>(), 0,
      ai as any, "MEDIUM" as any, "test input",
      // groupPhaseIds intentionally absent
    );

    expect(mockPatch).toHaveBeenCalledOnce();
    const patchedCase = mockPatch.mock.calls[0][1][EXPO_CASE_KEY] as any;
    expect(patchedCase.workItems[0].status).toBe("pending");
  });

  it("does not overwrite a non-pending work item (completed stays completed)", async () => {
    const { onGroupComplete } = await import("../../server/lib/runtime/expo-manager");
    const { patchAdaptiveIntelligence } = await import("../../server/lib/runtime/execution-context");
    const mockPatch = vi.mocked(patchAdaptiveIntelligence);

    const wi = makeWorkItem("wi-3", "phase_9", "completed");
    (wi as any).completedAtGroupIdx = 0;
    const caseFile = makeCaseFile([wi]);
    const ai = makeAI(caseFile);

    await onGroupComplete(
      99997, [], ["phase_9"], new Set<string>(), 1,
      ai as any, "MEDIUM" as any, "test input",
      ["phase_9"],
    );

    expect(mockPatch).toHaveBeenCalledOnce();
    const patchedCase = mockPatch.mock.calls[0][1][EXPO_CASE_KEY] as any;
    // Must remain "completed", not overwritten to "failed"
    expect(patchedCase.workItems[0].status).toBe("completed");
  });

  it("marks passed as completed and failed as failed in the same group", async () => {
    const { onGroupComplete } = await import("../../server/lib/runtime/expo-manager");
    const { patchAdaptiveIntelligence } = await import("../../server/lib/runtime/execution-context");
    const mockPatch = vi.mocked(patchAdaptiveIntelligence);

    const wiPassed = makeWorkItem("wi-p", "phase_10");
    const wiFailed = makeWorkItem("wi-f", "phase_11");
    const caseFile = makeCaseFile([wiPassed, wiFailed]);
    const ai = makeAI(caseFile);

    await onGroupComplete(
      99996, ["phase_10"],               // phase_10 passed
      ["phase_10", "phase_11"],
      new Set<string>(["phase_10"]),
      2, ai as any, "HIGH" as any, "test input",
      ["phase_10", "phase_11"],           // both were dispatched
    );

    expect(mockPatch).toHaveBeenCalledOnce();
    const patchedCase = mockPatch.mock.calls[0][1][EXPO_CASE_KEY] as any;
    const pWi = patchedCase.workItems.find((w: any) => w.id === "wi-p");
    const fWi = patchedCase.workItems.find((w: any) => w.id === "wi-f");
    expect(pWi.status).toBe("completed");
    expect(fWi.status).toBe("failed");
    expect(fWi.completedAtGroupIdx).toBe(2);
  });
});
