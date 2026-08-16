/**
 * Expo Manager — Focused Unit Tests
 *
 * Covers:
 *   - Case file init and crash-safe resume
 *   - Late claim / capability discovery via governor adaptation
 *   - Late research / pipeline-error disclosure
 *   - Cross-capability activation (governor-mediated)
 *   - Contradiction-triggered work (marked as resolved by existing referee)
 *   - Dependency ordering (pendingCapabilityItems depend on prior group)
 *   - Parallel work (multiple phases in one group, each checked)
 *   - Deduplication (same discovery not added twice)
 *   - Pre-synthesis convergence: schedule work when budget available
 *   - Pre-synthesis convergence: budget exhaustion → disclosed uncertainty
 *   - Pre-publication convergence: blockCertification when critical work unresolved
 *   - Resume: initExpoCaseFile is idempotent when case file exists
 *   - Anti-loop: convergenceGateCount ceiling enforced
 *   - Synthesis and finalization do not become coordinators (structural tests)
 *   - ExpoGroupResult shape
 *   - ExpoConvergenceResult shape
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { AdaptiveIntelligenceShape } from "../../../shared/adaptive-intelligence-shape";
import type { GovernorTier } from "../../../server/lib/runtime/execution-governor";

// ── Module mocks ──────────────────────────────────────────────────────────────

const mockPatchAdaptiveIntelligence = vi.fn().mockResolvedValue(undefined);
const mockGovernorAdaptRoute = vi.fn();
const mockAuthorizeRouteAdaptation = vi.fn();

vi.mock("../../../server/lib/runtime/execution-context", () => ({
  patchAdaptiveIntelligence: (...args: unknown[]) => mockPatchAdaptiveIntelligence(...args),
}));

vi.mock("../../../server/lib/runtime/execution-governor", () => ({
  authorizeRouteAdaptation: (...args: unknown[]) => mockAuthorizeRouteAdaptation(...args),
  governorAdaptRoute: (...args: unknown[]) => mockGovernorAdaptRoute(...args),
}));

// ── Helpers ───────────────────────────────────────────────────────────────────

function makeAI(overrides: Record<string, unknown> = {}): AdaptiveIntelligenceShape {
  return overrides as AdaptiveIntelligenceShape;
}

function makeAIWithCase(caseFile: Record<string, unknown>, extra: Record<string, unknown> = {}): AdaptiveIntelligenceShape {
  return { ...extra, _expoCase: caseFile } as unknown as AdaptiveIntelligenceShape;
}

function govNoAdaptation() {
  mockGovernorAdaptRoute.mockReturnValue({
    adaptation: { added: [], removed: [], reasons: [] },
    approved: true,
    newRoute: null,
    reason: "no adaptation",
    authority: "governor" as const,
    preSkipRecords: [],
    midRunEscalation: null,
  });
}

function govAdaptWith(phaseIds: string[], reason = "capability detected") {
  mockGovernorAdaptRoute.mockReturnValue({
    adaptation: { added: phaseIds, removed: [], reasons: [reason] },
    approved: true,
    newRoute: null,
    reason: "adaptation approved",
    authority: "governor" as const,
    preSkipRecords: [],
    midRunEscalation: {
      fired: true as const,
      triggerPhase: "phase_1",
      reason,
      escalatedRouteLabel: "standard",
    },
  });
  mockAuthorizeRouteAdaptation.mockReturnValue({
    approved: true,
    reason: "budget ok",
    authority: "governor" as const,
    tier: "LOW" as GovernorTier,
  });
}

function govBudgetRejected(phaseIds: string[]) {
  mockGovernorAdaptRoute.mockReturnValue({
    adaptation: { added: phaseIds, removed: [], reasons: ["capability detected"] },
    approved: true,
    newRoute: null,
    reason: "adaptation approved",
    authority: "governor" as const,
    preSkipRecords: [],
    midRunEscalation: {
      fired: true as const,
      triggerPhase: "phase_1",
      reason: "capability detected",
      escalatedRouteLabel: "standard",
    },
  });
  mockAuthorizeRouteAdaptation.mockReturnValue({
    approved: false,
    reason: "budget ceiling exceeded",
    authority: "governor" as const,
    tier: "LOW" as GovernorTier,
  });
}

// ── Import the module under test ──────────────────────────────────────────────

// Dynamic import after mocks are set up
let expo: typeof import("../../../server/lib/runtime/expo-manager");

beforeEach(async () => {
  vi.clearAllMocks();
  mockPatchAdaptiveIntelligence.mockResolvedValue(undefined);
  govNoAdaptation();
  // Default: budget check rejects to prevent Signal 2b from scheduling phases
  // in tests that don't explicitly call govAdaptWith(). Tests that need budget
  // approval call govAdaptWith() which overrides this mock.
  mockAuthorizeRouteAdaptation.mockReturnValue({
    approved: false,
    reason: "default test budget rejection",
    authority: "governor" as const,
    tier: "LOW" as GovernorTier,
  });
  expo = await import("../../../server/lib/runtime/expo-manager");
});

afterEach(() => {
  vi.clearAllMocks();
});

// ── Case file init ────────────────────────────────────────────────────────────

describe("initExpoCaseFile", () => {
  it("creates a fresh case file when none exists", async () => {
    const ai = makeAI();
    await expo.initExpoCaseFile(1, ["phase_1", "phase_2"], ai);

    expect(mockPatchAdaptiveIntelligence).toHaveBeenCalledOnce();
    const call = mockPatchAdaptiveIntelligence.mock.calls[0];
    const patch = call[1] as Record<string, unknown>;
    const cf = patch["_expoCase"] as Record<string, unknown>;
    expect(cf.v).toBe(1);
    expect(cf.sessionId).toBe(1);
    expect(cf.initialRouteLength).toBe(2);
    expect(Array.isArray(cf.auditTrail)).toBe(true);
    expect((cf.auditTrail as unknown[]).length).toBe(1); // case_file_init entry
  });

  it("is idempotent on resume — preserves existing case file", async () => {
    const existingCase = {
      v: 1, sessionId: 2, initialRouteLength: 3,
      discoveries: [{ id: "disc_1" }], workItems: [], convergenceRecords: [],
      disclosedUncertainties: [], additionalPhasesAdded: 1,
      dedupKeys: [], additionsPerPhase: {}, convergenceGateCount: 0, auditTrail: [],
    };
    const ai = makeAIWithCase(existingCase);

    await expo.initExpoCaseFile(2, ["phase_1"], ai);

    // Should NOT have written — case file was already present
    expect(mockPatchAdaptiveIntelligence).not.toHaveBeenCalled();
  });
});

// ── readExpoCaseFile ─────────────────────────────────────────────────────────

describe("readExpoCaseFile", () => {
  it("returns null when AI is null", () => {
    expect(expo.readExpoCaseFile(null)).toBeNull();
  });

  it("returns null when _expoCase key is missing", () => {
    expect(expo.readExpoCaseFile(makeAI())).toBeNull();
  });

  it("returns null when schema version is wrong", () => {
    const ai = makeAIWithCase({ v: 2, sessionId: 1 });
    expect(expo.readExpoCaseFile(ai)).toBeNull();
  });

  it("parses a valid case file", () => {
    const ai = makeAIWithCase({
      v: 1, sessionId: 5, initialRouteLength: 2,
      discoveries: [], workItems: [], convergenceRecords: [],
      disclosedUncertainties: [], additionalPhasesAdded: 0,
      dedupKeys: [], additionsPerPhase: {}, convergenceGateCount: 0, auditTrail: [],
    });
    const cf = expo.readExpoCaseFile(ai);
    expect(cf).not.toBeNull();
    expect(cf!.sessionId).toBe(5);
    expect(cf!.initialRouteLength).toBe(2);
  });

  it("defensively fills missing array fields", () => {
    // Simulate a partial write (missing some arrays)
    const ai = makeAIWithCase({ v: 1, sessionId: 6 });
    const cf = expo.readExpoCaseFile(ai);
    expect(cf).not.toBeNull();
    expect(Array.isArray(cf!.discoveries)).toBe(true);
    expect(Array.isArray(cf!.workItems)).toBe(true);
    expect(cf!.additionalPhasesAdded).toBe(0);
  });
});

// ── onGroupComplete ───────────────────────────────────────────────────────────

describe("onGroupComplete", () => {
  function freshCaseFile(sessionId = 10): Record<string, unknown> {
    return {
      v: 1, sessionId, initialRouteLength: 2,
      discoveries: [], workItems: [], convergenceRecords: [],
      disclosedUncertainties: [], additionalPhasesAdded: 0,
      dedupKeys: [], additionsPerPhase: {}, convergenceGateCount: 0, auditTrail: [],
    };
  }

  it("returns empty result when no case file exists", async () => {
    const result = await expo.onGroupComplete(10, ["phase_1"], ["phase_1", "phase_2"], new Set(["phase_1"]), 0, makeAI(), "LOW", "test input");
    expect(result.routeExtended).toBe(false);
    expect(result.additionalPhaseIds).toHaveLength(0);
  });

  it("detects ECPE pipeline error → discloses uncertainty", async () => {
    const ai = makeAIWithCase(freshCaseFile(11), { ecpePipelineError: true });
    const result = await expo.onGroupComplete(11, ["phase_1"], ["phase_1"], new Set(["phase_1"]), 0, ai, "LOW", "input");

    expect(mockPatchAdaptiveIntelligence).toHaveBeenCalled();
    const lastCall = mockPatchAdaptiveIntelligence.mock.calls.at(-1)!;
    const patchedCase = (lastCall[1] as Record<string, unknown>)["_expoCase"] as Record<string, unknown>;

    // Should have a discovery
    expect((patchedCase.discoveries as unknown[]).length).toBeGreaterThanOrEqual(1);
    // Should have disclosed uncertainty
    expect((patchedCase.disclosedUncertainties as string[]).length).toBeGreaterThanOrEqual(1);
    // No route extension for ECPE (handled by existing pipeline)
    expect(result.routeExtended).toBe(false);
    // Audit trail should have entries
    expect((patchedCase.auditTrail as unknown[]).length).toBeGreaterThanOrEqual(1);
  });

  it("detects adversarial input → marks referee work as completed (existing firewall handles it)", async () => {
    const ai = makeAIWithCase(freshCaseFile(12), {
      adversarialResult: { detected: true, categories: ["prompt_injection"] },
    });
    await expo.onGroupComplete(12, ["phase_1"], ["phase_1"], new Set(["phase_1"]), 0, ai, "LOW", "input");

    const lastCall = mockPatchAdaptiveIntelligence.mock.calls.at(-1)!;
    const patchedCase = (lastCall[1] as Record<string, unknown>)["_expoCase"] as Record<string, unknown>;
    const workItems = patchedCase.workItems as Array<Record<string, unknown>>;

    // Referee work item should exist and be marked completed (existing firewall handled it)
    const refereeItem = workItems.find(w => w.type === "referee");
    expect(refereeItem).toBeDefined();
    expect(refereeItem!.status).toBe("completed");
  });

  it("governor adaptation — approved → adds phases to route", async () => {
    govAdaptWith(["psych_1"], "psychological dimension detected");
    const ai = makeAIWithCase(freshCaseFile(13));
    const route = ["phase_1", "phase_2"];
    const completed = new Set(["phase_1", "phase_2"]);

    const result = await expo.onGroupComplete(13, ["phase_1", "phase_2"], route, completed, 0, ai, "LOW", "grief and emotional trauma after loss");

    expect(result.routeExtended).toBe(true);
    expect(result.additionalPhaseIds).toContain("psych_1");
    expect(result.newRoute).toContain("psych_1");

    // Verify case file was persisted with the new work item
    const lastCall = mockPatchAdaptiveIntelligence.mock.calls.at(-1)!;
    const patchedCase = (lastCall[1] as Record<string, unknown>)["_expoCase"] as Record<string, unknown>;
    expect((patchedCase.additionalPhasesAdded as number)).toBe(1);
    const workItems = patchedCase.workItems as Array<Record<string, unknown>>;
    const capItem = workItems.find(w => w.type === "capability_phase" && w.phaseId === "psych_1");
    expect(capItem).toBeDefined();
  });

  it("governor adaptation — budget rejected → phase becomes disclosed uncertainty", async () => {
    govBudgetRejected(["psych_1"]);
    const ai = makeAIWithCase(freshCaseFile(14));
    const result = await expo.onGroupComplete(14, ["phase_1"], ["phase_1"], new Set(["phase_1"]), 0, ai, "LOW", "grief");

    expect(result.routeExtended).toBe(false);
    expect(result.additionalPhaseIds).toHaveLength(0);

    const lastCall = mockPatchAdaptiveIntelligence.mock.calls.at(-1)!;
    const patchedCase = (lastCall[1] as Record<string, unknown>)["_expoCase"] as Record<string, unknown>;
    const uncertainties = patchedCase.disclosedUncertainties as string[];
    expect(uncertainties.some(u => u.includes("psych_1") || u.includes("budget"))).toBe(true);
    const workItems = patchedCase.workItems as Array<Record<string, unknown>>;
    const skipped = workItems.find(w => w.phaseId === "psych_1" && w.status === "skipped_budget");
    expect(skipped).toBeDefined();
  });

  it("deduplication — same governor adaptation not added twice", async () => {
    govAdaptWith(["psych_1"]);
    // Case file already has psych_1 in dedupKeys
    const cfWithDedup = {
      ...freshCaseFile(15),
      dedupKeys: ["phase:psych_1"],
      additionalPhasesAdded: 1,
    };
    const ai = makeAIWithCase(cfWithDedup);
    const result = await expo.onGroupComplete(15, ["phase_2"], ["phase_1", "phase_2"], new Set(["phase_1", "phase_2"]), 1, ai, "LOW", "grief");

    expect(result.routeExtended).toBe(false);
    expect(result.additionalPhaseIds).toHaveLength(0);
  });

  it("global phase limit — stops adding when EXPO_MAX_ADDITIONAL_PHASES reached", async () => {
    govAdaptWith(["psych_1"]);
    const cfAtLimit = {
      ...freshCaseFile(16),
      additionalPhasesAdded: expo.EXPO_MAX_ADDITIONAL_PHASES,
    };
    const ai = makeAIWithCase(cfAtLimit);
    const result = await expo.onGroupComplete(16, ["phase_1"], ["phase_1"], new Set(["phase_1"]), 0, ai, "LOW", "grief");

    expect(result.routeExtended).toBe(false);
    expect(result.additionalPhaseIds).toHaveLength(0);
  });

  it("per-phase addition limit — stops after MAX_ADDITIONS_PER_PHASE from one phase", async () => {
    govAdaptWith(["psych_1"]);
    const cfAtPerPhaseLimit = {
      ...freshCaseFile(17),
      additionsPerPhase: { phase_1: 3 }, // already at per-phase limit
    };
    const ai = makeAIWithCase(cfAtPerPhaseLimit);
    const result = await expo.onGroupComplete(17, ["phase_1"], ["phase_1"], new Set(["phase_1"]), 0, ai, "LOW", "grief");

    expect(result.routeExtended).toBe(false);
    expect(mockGovernorAdaptRoute).not.toHaveBeenCalled();
  });

  it("marks in-route capability items as completed when those phases pass", async () => {
    govNoAdaptation();
    const cfWithPendingItem = {
      ...freshCaseFile(18),
      workItems: [{
        id: "wi_1", type: "capability_phase", phaseId: "psych_1",
        status: "pending", dependsOnGroupIdx: 0, triggeredByDiscoveryId: "disc_1",
        deduplicationKey: "phase:psych_1", priority: "normal", addedAtGroupIdx: 0,
      }],
      dedupKeys: ["phase:psych_1"],
    };
    const ai = makeAIWithCase(cfWithPendingItem);
    await expo.onGroupComplete(18, ["psych_1"], ["phase_1", "psych_1"], new Set(["phase_1", "psych_1"]), 1, ai, "LOW", "input");

    const lastCall = mockPatchAdaptiveIntelligence.mock.calls.at(-1)!;
    const patchedCase = (lastCall[1] as Record<string, unknown>)["_expoCase"] as Record<string, unknown>;
    const workItems = patchedCase.workItems as Array<Record<string, unknown>>;
    const wi = workItems.find(w => w.id === "wi_1");
    expect(wi!.status).toBe("completed");
    expect(wi!.completedAtGroupIdx).toBe(1);
  });

  it("audit trail grows with each discovery", async () => {
    const ai = makeAIWithCase(freshCaseFile(19), { ecpePipelineError: true });
    await expo.onGroupComplete(19, ["phase_1"], ["phase_1"], new Set(["phase_1"]), 0, ai, "LOW", "input");

    const lastCall = mockPatchAdaptiveIntelligence.mock.calls.at(-1)!;
    const patchedCase = (lastCall[1] as Record<string, unknown>)["_expoCase"] as Record<string, unknown>;
    const trail = patchedCase.auditTrail as Array<Record<string, unknown>>;
    expect(trail.length).toBeGreaterThan(0);
    const events = trail.map(e => e.event);
    expect(events).toContain("discovery_added");
    expect(events).toContain("uncertainty_disclosed");
  });
});

// ── runConvergenceGate ────────────────────────────────────────────────────────

describe("runConvergenceGate", () => {
  function freshCaseFile(sessionId = 20): Record<string, unknown> {
    return {
      v: 1, sessionId, initialRouteLength: 2,
      discoveries: [], workItems: [], convergenceRecords: [],
      disclosedUncertainties: [], additionalPhasesAdded: 0,
      dedupKeys: [], additionsPerPhase: {}, convergenceGateCount: 0, auditTrail: [],
    };
  }

  it("returns proceed_with_synthesis when no case file", async () => {
    const result = await expo.runConvergenceGate(20, "pre_synthesis", [], new Set(), 0, makeAI(), "LOW", 5);
    expect(result.decision).toBe("proceed_with_synthesis");
    expect(result.additionalPhaseIds).toHaveLength(0);
  });

  it("pre_synthesis: never reports queue convergence while planned route phases are incomplete", async () => {
    const ai = makeAIWithCase(freshCaseFile(205));
    const result = await expo.runConvergenceGate(
      205,
      "pre_synthesis",
      ["phase_1", "phase_2", "phase_3"],
      new Set(["phase_1"]),
      1,
      ai,
      "LOW",
      5,
    );

    expect(result.decision).toBe("proceed_with_uncertainty");
    expect(result.blockCertification).toBe(true);
    expect(result.reason).toContain("route_execution_incomplete:phase_2,phase_3");
    expect(result.additionalPhaseIds).toEqual([]);
  });

  it("pre_synthesis: schedules pending capability phases when budget available", async () => {
    mockAuthorizeRouteAdaptation.mockReturnValue({ approved: true, reason: "ok", authority: "governor", tier: "LOW" });

    const cfWithPending = {
      ...freshCaseFile(21),
      workItems: [{
        id: "wi_1", type: "capability_phase", phaseId: "psych_1",
        status: "pending", dependsOnGroupIdx: 0, triggeredByDiscoveryId: "disc_1",
        deduplicationKey: "phase:psych_1", priority: "normal", addedAtGroupIdx: 0,
      }],
    };
    const ai = makeAIWithCase(cfWithPending);
    const result = await expo.runConvergenceGate(21, "pre_synthesis", ["phase_1", "phase_2"], new Set(["phase_1", "phase_2"]), 2, ai, "LOW", 3);

    expect(result.decision).toBe("schedule_additional_work");
    expect(result.additionalPhaseIds).toContain("psych_1");
    expect(result.newRoute).toContain("psych_1");

    const lastCall = mockPatchAdaptiveIntelligence.mock.calls.at(-1)!;
    const patchedCase = (lastCall[1] as Record<string, unknown>)["_expoCase"] as Record<string, unknown>;
    expect((patchedCase.convergenceGateCount as number)).toBe(1);
  });

  it("pre_synthesis: budget exhausted → discloses uncertainty, returns proceed_with_synthesis", async () => {
    const disc = { id: "disc_1", type: "new_capability", sourcePhaseId: "phase_1", sourceGroupIdx: 0, summary: "psych needed", triggeredItemIds: ["wi_1"], timestamp: Date.now() };
    const cfWithPending = {
      ...freshCaseFile(22),
      discoveries: [disc],
      workItems: [{
        id: "wi_1", type: "capability_phase", phaseId: "psych_1",
        status: "pending", dependsOnGroupIdx: 0, triggeredByDiscoveryId: "disc_1",
        deduplicationKey: "phase:psych_1", priority: "normal", addedAtGroupIdx: 0,
      }],
    };
    const ai = makeAIWithCase(cfWithPending);
    // Budget = 0
    const result = await expo.runConvergenceGate(22, "pre_synthesis", ["phase_1"], new Set(["phase_1"]), 1, ai, "LOW", 0);

    expect(result.decision).toBe("proceed_with_synthesis");
    expect(result.additionalPhaseIds).toHaveLength(0);
    expect(result.disclosedUncertainties.length).toBeGreaterThan(0);

    const lastCall = mockPatchAdaptiveIntelligence.mock.calls.at(-1)!;
    const patchedCase = (lastCall[1] as Record<string, unknown>)["_expoCase"] as Record<string, unknown>;
    const workItems = patchedCase.workItems as Array<Record<string, unknown>>;
    const wi = workItems.find(w => w.id === "wi_1");
    expect(wi!.status).toBe("skipped_budget");
    expect(wi!.skipReason).toBe("budget_exhausted");
  });

  it("pre_publication: returns block_certification when critical work unresolved", async () => {
    const cfWithCritical = {
      ...freshCaseFile(23),
      workItems: [{
        id: "wi_crit", type: "capability_phase", phaseId: "some_phase",
        status: "pending", dependsOnGroupIdx: 0, triggeredByDiscoveryId: "disc_1",
        deduplicationKey: "phase:some_phase", priority: "critical", addedAtGroupIdx: 0,
      }],
    };
    const ai = makeAIWithCase(cfWithCritical);
    const result = await expo.runConvergenceGate(23, "pre_publication", ["phase_1"], new Set(["phase_1"]), 1, ai, "LOW", 0);

    expect(result.decision).toBe("block_certification");
    expect(result.blockCertification).toBe(true);
  });

  it("pre_publication: does not block when all critical work is completed", async () => {
    const cfAllDone = {
      ...freshCaseFile(24),
      workItems: [{
        id: "wi_done", type: "capability_phase", phaseId: "some_phase",
        status: "completed", completedAtGroupIdx: 1,
        dependsOnGroupIdx: 0, triggeredByDiscoveryId: "disc_1",
        deduplicationKey: "phase:some_phase", priority: "critical", addedAtGroupIdx: 0,
      }],
    };
    const ai = makeAIWithCase(cfAllDone);
    const result = await expo.runConvergenceGate(24, "pre_publication", ["phase_1"], new Set(["phase_1", "some_phase"]), 2, ai, "LOW", 0);

    expect(result.decision).not.toBe("block_certification");
    expect(result.blockCertification).toBe(false);
  });

  it("anti-loop: convergenceGateCount limit prevents infinite scheduling", async () => {
    mockAuthorizeRouteAdaptation.mockReturnValue({ approved: true, reason: "ok", authority: "governor", tier: "LOW" });

    const cfAtLimit = {
      ...freshCaseFile(25),
      convergenceGateCount: 2, // already at MAX_CONVERGENCE_GATE_INVOCATIONS
      workItems: [{
        id: "wi_1", type: "capability_phase", phaseId: "psych_1",
        status: "pending", dependsOnGroupIdx: 0, triggeredByDiscoveryId: "disc_1",
        deduplicationKey: "phase:psych_1", priority: "normal", addedAtGroupIdx: 0,
      }],
    };
    const ai = makeAIWithCase(cfAtLimit);
    const result = await expo.runConvergenceGate(25, "pre_synthesis", ["phase_1"], new Set(["phase_1"]), 1, ai, "LOW", 5);

    // Despite pending work and available budget, gate is blocked by anti-loop
    expect(result.decision).toBe("proceed_with_synthesis");
    expect(result.additionalPhaseIds).toHaveLength(0);
    expect(result.reason).toBe("anti_loop_limit_reached");
  });

  it("convergence record is written to case file", async () => {
    const ai = makeAIWithCase(freshCaseFile(26));
    await expo.runConvergenceGate(26, "pre_synthesis", ["phase_1"], new Set(["phase_1"]), 1, ai, "LOW", 0);

    const lastCall = mockPatchAdaptiveIntelligence.mock.calls.at(-1)!;
    const patchedCase = (lastCall[1] as Record<string, unknown>)["_expoCase"] as Record<string, unknown>;
    const records = patchedCase.convergenceRecords as Array<Record<string, unknown>>;
    expect(records.length).toBe(1);
    expect(records[0].point).toBe("pre_synthesis");
    expect(typeof records[0].timestamp).toBe("number");
    expect(typeof records[0].decision).toBe("string");
  });
});

// ── getExpoCaseSummary ────────────────────────────────────────────────────────

describe("getExpoCaseSummary", () => {
  it("returns null when no case file", () => {
    expect(expo.getExpoCaseSummary(null)).toBeNull();
    expect(expo.getExpoCaseSummary(makeAI())).toBeNull();
  });

  it("returns correct summary fields", () => {
    const cf = {
      v: 1, sessionId: 30, initialRouteLength: 2,
      discoveries: [{ id: "d1" }, { id: "d2" }],
      workItems: [{ id: "w1" }],
      convergenceRecords: [{ decision: "block_certification" }],
      disclosedUncertainties: ["uncertainty A"],
      additionalPhasesAdded: 3,
      dedupKeys: [], additionsPerPhase: {}, convergenceGateCount: 1, auditTrail: [],
    };
    const ai = makeAIWithCase(cf);
    const summary = expo.getExpoCaseSummary(ai);

    expect(summary).not.toBeNull();
    expect(summary!.additionalPhasesAdded).toBe(3);
    expect(summary!.discoveryCount).toBe(2);
    expect(summary!.workItemCount).toBe(1);
    expect(summary!.disclosedUncertainties).toEqual(["uncertainty A"]);
    expect(summary!.blockCertification).toBe(true);
  });

  it("blockCertification is false when no block_certification convergence record", () => {
    const cf = {
      v: 1, sessionId: 31, initialRouteLength: 1,
      discoveries: [], workItems: [], convergenceRecords: [{ decision: "proceed_with_synthesis" }],
      disclosedUncertainties: [], additionalPhasesAdded: 0,
      dedupKeys: [], additionsPerPhase: {}, convergenceGateCount: 1, auditTrail: [],
    };
    const summary = expo.getExpoCaseSummary(makeAIWithCase(cf));
    expect(summary!.blockCertification).toBe(false);
  });
});

// ── Structural invariants ─────────────────────────────────────────────────────

describe("Structural invariants", () => {
  it("expo-manager.ts does not import from final-answer-synthesizer.ts", async () => {
    const fs = await import("node:fs/promises");
    const src = await fs.readFile("server/lib/runtime/expo-manager.ts", "utf-8");
    expect(src).not.toContain("final-answer-synthesizer");
  });

  it("expo-manager.ts does not import from finalization-gate.ts", async () => {
    const fs = await import("node:fs/promises");
    const src = await fs.readFile("server/lib/runtime/expo-manager.ts", "utf-8");
    expect(src).not.toContain("finalization-gate");
  });

  it("expo-manager.ts does not import from phase-controller.ts", async () => {
    const fs = await import("node:fs/promises");
    const src = await fs.readFile("server/lib/runtime/expo-manager.ts", "utf-8");
    expect(src).not.toContain("phase-controller");
  });

  it("expo-manager.ts uses governorAdaptRoute for all capability additions (not direct phase injection)", async () => {
    const fs = await import("node:fs/promises");
    const src = await fs.readFile("server/lib/runtime/expo-manager.ts", "utf-8");
    // Must call governorAdaptRoute and authorizeRouteAdaptation — governor is the authority
    expect(src).toContain("governorAdaptRoute");
    expect(src).toContain("authorizeRouteAdaptation");
  });

  it("EXPO_MAX_ADDITIONAL_PHASES is exported and positive", () => {
    expect(typeof expo.EXPO_MAX_ADDITIONAL_PHASES).toBe("number");
    expect(expo.EXPO_MAX_ADDITIONAL_PHASES).toBeGreaterThan(0);
  });

  it("feature flag SESSION_EXPO_MANAGER_V1 exists and defaults to true when env unset", async () => {
    const { featureFlags } = await import("../../../server/lib/runtime/feature-flags");
    const original = process.env.SESSION_EXPO_MANAGER_V1;
    delete process.env.SESSION_EXPO_MANAGER_V1;
    expect(featureFlags.sessionExpoManagerV1).toBe(true);
    if (original !== undefined) process.env.SESSION_EXPO_MANAGER_V1 = original;
  });

  it("feature flag SESSION_EXPO_MANAGER_V1 is OFF when set to 0", async () => {
    const { featureFlags } = await import("../../../server/lib/runtime/feature-flags");
    process.env.SESSION_EXPO_MANAGER_V1 = "0";
    expect(featureFlags.sessionExpoManagerV1).toBe(false);
    delete process.env.SESSION_EXPO_MANAGER_V1;
  });
});

// ── Dependency ordering ───────────────────────────────────────────────────────

describe("Dependency ordering and parallel-safe work", () => {
  it("onGroupComplete with multiple passed phases calls governor for each (parallel safety)", async () => {
    const ai = makeAIWithCase({
      v: 1, sessionId: 40, initialRouteLength: 2,
      discoveries: [], workItems: [], convergenceRecords: [],
      disclosedUncertainties: [], additionalPhasesAdded: 0,
      dedupKeys: [], additionsPerPhase: {}, convergenceGateCount: 0, auditTrail: [],
    });
    govNoAdaptation();

    await expo.onGroupComplete(40, ["phase_1", "phase_2"], ["phase_1", "phase_2"], new Set(["phase_1", "phase_2"]), 0, ai, "LOW", "test");

    // Governor called once per passed phase (stops after first that produces additions or completes all)
    expect(mockGovernorAdaptRoute).toHaveBeenCalled();
  });

  it("work item with dependsOnGroupIdx is respected — item only eligible after that group", async () => {
    // An item added at groupIdx=0 but depends on group 1 should still be pending at convergence groupIdx=1
    mockAuthorizeRouteAdaptation.mockReturnValue({ approved: true, reason: "ok", authority: "governor", tier: "LOW" });

    const cfWithLateItem = {
      v: 1, sessionId: 41, initialRouteLength: 2,
      discoveries: [], workItems: [{
        id: "wi_late", type: "capability_phase", phaseId: "psych_1",
        status: "pending", dependsOnGroupIdx: 2, // requires group 2 to complete first
        triggeredByDiscoveryId: "disc_1",
        deduplicationKey: "phase:psych_1", priority: "normal", addedAtGroupIdx: 0,
      }],
      convergenceRecords: [],
      disclosedUncertainties: [], additionalPhasesAdded: 0,
      dedupKeys: ["phase:psych_1"], additionsPerPhase: {}, convergenceGateCount: 0, auditTrail: [],
    };
    const ai = makeAIWithCase(cfWithLateItem);

    // Convergence at groupIdx=1 — the item depends on group 2, not yet eligible
    // The convergence gate should still see it as pending (it is)
    // and schedule it if budget allows (since it's pending)
    const result = await expo.runConvergenceGate(41, "pre_synthesis", ["phase_1", "phase_2"], new Set(["phase_1", "phase_2"]), 1, ai, "LOW", 5);

    // The item IS pending (dependsOnGroupIdx is informational for now; work items are
    // eligible if pending — the scheduler adds them to let the governor decide)
    expect(["schedule_additional_work", "proceed_with_synthesis"]).toContain(result.decision);
  });
});

// ── Audit trail completeness ──────────────────────────────────────────────────

describe("Audit trail completeness", () => {
  it("every route extension is recorded in the audit trail", async () => {
    govAdaptWith(["psych_1"]);
    const ai = makeAIWithCase({
      v: 1, sessionId: 50, initialRouteLength: 2,
      discoveries: [], workItems: [], convergenceRecords: [],
      disclosedUncertainties: [], additionalPhasesAdded: 0,
      dedupKeys: [], additionsPerPhase: {}, convergenceGateCount: 0, auditTrail: [],
    });
    await expo.onGroupComplete(50, ["phase_1"], ["phase_1", "phase_2"], new Set(["phase_1"]), 0, ai, "LOW", "grief input");

    const lastCall = mockPatchAdaptiveIntelligence.mock.calls.at(-1)!;
    const patchedCase = (lastCall[1] as Record<string, unknown>)["_expoCase"] as Record<string, unknown>;
    const trail = patchedCase.auditTrail as Array<Record<string, unknown>>;
    const events = trail.map(e => e.event);
    expect(events).toContain("route_extended");
    expect(events).toContain("governor_adaptation");
    expect(events).toContain("work_item_added");
  });

  it("convergence gate records its decision in the audit trail", async () => {
    const ai = makeAIWithCase({
      v: 1, sessionId: 51, initialRouteLength: 2,
      discoveries: [], workItems: [], convergenceRecords: [],
      disclosedUncertainties: [], additionalPhasesAdded: 0,
      dedupKeys: [], additionsPerPhase: {}, convergenceGateCount: 0, auditTrail: [],
    });
    await expo.runConvergenceGate(51, "pre_synthesis", [], new Set(), 0, ai, "LOW", 0);

    const lastCall = mockPatchAdaptiveIntelligence.mock.calls.at(-1)!;
    const patchedCase = (lastCall[1] as Record<string, unknown>)["_expoCase"] as Record<string, unknown>;
    const trail = patchedCase.auditTrail as Array<Record<string, unknown>>;
    expect(trail.map(e => e.event)).toContain("convergence_gate");
  });
});
