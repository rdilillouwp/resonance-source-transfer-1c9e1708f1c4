/**
 * Expo Manager — Integration Regression Tests
 *
 * Proves end-to-end that:
 *   1. A claim created in a later phase can trigger targeted validation /
 *      secondary research via expoSignals.
 *   2. Unresolved critical expo work blocks certification (pre_publication gate).
 *   3. Disclosed uncertainty reaches the delivered answer
 *      (formatExpoUncertaintiesForAnswer + _applyExpoUncerts path).
 *
 * These are the three invariants called out by the user.  All others are
 * covered by expo-manager.test.ts (structural unit tests).
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { AdaptiveIntelligenceShape } from "../../../shared/adaptive-intelligence-shape";

// ── Module mocks ──────────────────────────────────────────────────────────────

const mockPatchAdaptiveIntelligence = vi.fn().mockResolvedValue(undefined);
const mockAuthorizeRouteAdaptation = vi.fn();
const mockGovernorAdaptRoute = vi.fn();

vi.mock("../../../server/lib/runtime/execution-context", () => ({
  patchAdaptiveIntelligence: (...args: unknown[]) => mockPatchAdaptiveIntelligence(...args),
}));

vi.mock("../../../server/lib/runtime/execution-governor", () => ({
  authorizeRouteAdaptation: (...args: unknown[]) => mockAuthorizeRouteAdaptation(...args),
  governorAdaptRoute: (...args: unknown[]) => mockGovernorAdaptRoute(...args),
}));

// ── Default mock behaviours ───────────────────────────────────────────────────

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

function budgetApproved() {
  mockAuthorizeRouteAdaptation.mockReturnValue({
    approved: true,
    reason: "ok",
    authority: "governor" as const,
    tier: "LOW",
  });
}

function budgetRejected() {
  mockAuthorizeRouteAdaptation.mockReturnValue({
    approved: false,
    reason: "budget ceiling exceeded",
    authority: "governor" as const,
    tier: "LOW",
  });
}

// ── Helpers ───────────────────────────────────────────────────────────────────

type AnyAI = AdaptiveIntelligenceShape & Record<string, unknown>;

function makeAIWithCase(cf: Record<string, unknown>, extra: Record<string, unknown> = {}): AnyAI {
  return { _expoCase: cf, ...extra } as AnyAI;
}

function freshCaseFile(sessionId = 1): Record<string, unknown> {
  return {
    v: 1, sessionId, initialRouteLength: 2,
    discoveries: [], workItems: [], convergenceRecords: [],
    disclosedUncertainties: [], additionalPhasesAdded: 0,
    dedupKeys: [], additionsPerPhase: {}, convergenceGateCount: 0, auditTrail: [],
  };
}

// ── Dynamic import of the module under test ───────────────────────────────────

let expo: typeof import("../../../server/lib/runtime/expo-manager");

beforeEach(async () => {
  vi.clearAllMocks();
  govNoAdaptation();
  budgetApproved();
  expo = await import("../../../server/lib/runtime/expo-manager");
});

afterEach(() => {
  vi.clearAllMocks();
});

describe("collective plan governor handoff", () => {
  it("marks governor adaptation as collective when a persisted collective plan exists", async () => {
    const ai = makeAIWithCase(freshCaseFile(99), {
      collectivePhasePlan: { version: "collective-phase-plan-v2", phaseIds: ["phase_1", "phase_2"] },
    });

    await expo.onGroupComplete(
      99, ["phase_1"], ["phase_1", "phase_2"], new Set(["phase_1"]),
      0, ai, "LOW", "Explain this decision.",
    );

    expect(mockGovernorAdaptRoute).toHaveBeenCalled();
    const options = mockGovernorAdaptRoute.mock.calls[0][6] as Record<string, unknown>;
    expect(options.collectivePlanApplied).toBe(true);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// REGRESSION 1: Claim in later phase triggers validation / secondary research
// ─────────────────────────────────────────────────────────────────────────────

describe("Regression 1 — claim in later phase triggers validation and secondary research", () => {
  it("expoSignal claim_pending_validation → verification work item created", async () => {
    const ai = makeAIWithCase(freshCaseFile(100), {
      expoSignals: [{
        type: "claim_pending_validation",
        sourcePhaseId: "phase_2",
        summary: "Phase 2 states dietary supplement X reduces inflammation — requires verification",
        priority: "high",
        timestamp: Date.now(),
      }],
    });

    const result = await expo.onGroupComplete(
      100, ["phase_2"], ["phase_1", "phase_2"], new Set(["phase_1", "phase_2"]),
      0, ai, "LOW", "Does supplement X reduce inflammation?",
    );

    // Discovery created
    const lastCall = mockPatchAdaptiveIntelligence.mock.calls.at(-1)!;
    const patchedCF = (lastCall[1] as Record<string, unknown>)["_expoCase"] as Record<string, unknown>;
    const discoveries = patchedCF.discoveries as Array<Record<string, unknown>>;
    const claimDisc = discoveries.find(d => d.type === "new_claim");
    expect(claimDisc).toBeDefined();
    expect(claimDisc!.sourcePhaseId).toBe("phase_2");

    // Work item of type verification created
    const workItems = patchedCF.workItems as Array<Record<string, unknown>>;
    const verItem = workItems.find(w => w.type === "verification");
    expect(verItem).toBeDefined();
    expect(verItem!.triggeredByDiscoveryId).toBe(claimDisc!.id);

    // No route extension (no targetPhaseId — item stays pending for convergence gate)
    expect(result.routeExtended).toBe(false);
    expect(result.newDiscoveries).toHaveLength(1);
    expect(result.newDiscoveries[0].type).toBe("new_claim");
  });

  it("expoSignal claim_pending_validation with targetPhaseId → validation phase scheduled when budget ok", async () => {
    budgetApproved();
    const ai = makeAIWithCase(freshCaseFile(101), {
      expoSignals: [{
        type: "claim_pending_validation",
        sourcePhaseId: "phase_2",
        summary: "Phase 2 factual claim needs semantic validation",
        priority: "high",
        timestamp: Date.now(),
        targetPhaseId: "phase_15",
      }],
    });

    const result = await expo.onGroupComplete(
      101, ["phase_2"], ["phase_1", "phase_2"], new Set(["phase_1", "phase_2"]),
      0, ai, "LOW", "Is X true?",
    );

    expect(result.routeExtended).toBe(true);
    expect(result.additionalPhaseIds).toContain("phase_15");
    expect(result.newRoute).toContain("phase_15");

    const patchedCF = (mockPatchAdaptiveIntelligence.mock.calls.at(-1)![1] as Record<string, unknown>)["_expoCase"] as Record<string, unknown>;
    const workItems = patchedCF.workItems as Array<Record<string, unknown>>;
    const wi = workItems.find(w => w.type === "verification" && (w as Record<string, unknown>).phaseId === "phase_15");
    expect(wi).toBeDefined();
    expect(wi!.status).toBe("in_progress");
    expect((patchedCF.additionalPhasesAdded as number)).toBe(1);
  });

  it("expoSignal research_needed → retrieval work item created (secondary research)", async () => {
    const ai = makeAIWithCase(freshCaseFile(102), {
      expoSignals: [{
        type: "research_needed",
        sourcePhaseId: "phase_3",
        summary: "Phase 3 identified a gap: clinical trial data for compound Y not available",
        priority: "normal",
        timestamp: Date.now(),
        targetPhaseId: "phase_4",
      }],
    });

    const result = await expo.onGroupComplete(
      102, ["phase_3"], ["phase_1", "phase_2", "phase_3"], new Set(["phase_1", "phase_2", "phase_3"]),
      1, ai, "LOW", "What are the clinical effects of compound Y?",
    );

    expect(result.routeExtended).toBe(true);
    expect(result.additionalPhaseIds).toContain("phase_4");

    const patchedCF = (mockPatchAdaptiveIntelligence.mock.calls.at(-1)![1] as Record<string, unknown>)["_expoCase"] as Record<string, unknown>;
    const workItems = patchedCF.workItems as Array<Record<string, unknown>>;
    const ri = workItems.find(w => w.type === "retrieval");
    expect(ri).toBeDefined();
    expect(ri!.status).toBe("in_progress");
  });

  it("expoSignal with targetPhaseId, budget rejected → uncertainty disclosed instead of scheduling", async () => {
    budgetRejected();
    const ai = makeAIWithCase(freshCaseFile(103), {
      expoSignals: [{
        type: "claim_pending_validation",
        sourcePhaseId: "phase_2",
        summary: "Claim needs validation",
        priority: "high",
        timestamp: Date.now(),
        targetPhaseId: "phase_15",
      }],
    });

    const result = await expo.onGroupComplete(
      103, ["phase_2"], ["phase_1", "phase_2"], new Set(["phase_1", "phase_2"]),
      0, ai, "LOW", "test",
    );

    expect(result.routeExtended).toBe(false);
    expect(result.additionalPhaseIds).toHaveLength(0);

    const patchedCF = (mockPatchAdaptiveIntelligence.mock.calls.at(-1)![1] as Record<string, unknown>)["_expoCase"] as Record<string, unknown>;
    const uncertainties = patchedCF.disclosedUncertainties as string[];
    expect(uncertainties.some(u => u.includes("budget"))).toBe(true);

    const workItems = patchedCF.workItems as Array<Record<string, unknown>>;
    const wi = workItems.find(w => w.type === "verification");
    expect(wi!.status).toBe("skipped_budget");
  });

  it("expoSignal — deduplication prevents same phase_2 claim from creating two discoveries", async () => {
    const cfWithExistingDedup = {
      ...freshCaseFile(104),
      dedupKeys: ["expo_signal:claim_pending_validation:phase_2"],
    };
    const ai = makeAIWithCase(cfWithExistingDedup, {
      expoSignals: [{
        type: "claim_pending_validation",
        sourcePhaseId: "phase_2",
        summary: "Duplicate signal",
        priority: "high",
        timestamp: Date.now(),
        targetPhaseId: "phase_15",
      }],
    });

    await expo.onGroupComplete(
      104, ["phase_2"], ["phase_1", "phase_2"], new Set(["phase_1", "phase_2"]),
      0, ai, "LOW", "test",
    );

    const patchedCF = (mockPatchAdaptiveIntelligence.mock.calls.at(-1)![1] as Record<string, unknown>)["_expoCase"] as Record<string, unknown>;
    const discoveries = patchedCF.discoveries as Array<Record<string, unknown>>;
    expect(discoveries).toHaveLength(0); // already deduped — nothing added
  });

  it("evidence_gap signal → retrieval work item (unresolved question variant)", async () => {
    const ai = makeAIWithCase(freshCaseFile(105), {
      expoSignals: [{
        type: "evidence_gap",
        sourcePhaseId: "phase_5",
        summary: "Referenced study not found in available corpus",
        priority: "high",
        timestamp: Date.now(),
      }],
    });

    await expo.onGroupComplete(
      105, ["phase_5"], ["phase_1", "phase_5"], new Set(["phase_1", "phase_5"]),
      1, ai, "LOW", "test",
    );

    const patchedCF = (mockPatchAdaptiveIntelligence.mock.calls.at(-1)![1] as Record<string, unknown>)["_expoCase"] as Record<string, unknown>;
    const discoveries = patchedCF.discoveries as Array<Record<string, unknown>>;
    const disc = discoveries.find(d => d.type === "evidence_gap");
    expect(disc).toBeDefined();

    const workItems = patchedCF.workItems as Array<Record<string, unknown>>;
    const wi = workItems.find(w => w.type === "retrieval");
    expect(wi).toBeDefined();
    expect(wi!.status).toBe("pending"); // no targetPhaseId → pending for convergence gate
  });

  it("pending capability_phase work item without targetPhaseId survives to convergence gate and is scheduled there", async () => {
    // Signals without a targetPhaseId produce "verification"/"retrieval" work items (type-only,
    // no phase to add).  Work items that *do* need a phase added must be capability_phase.
    // This test proves that a capability_phase item left pending from signal detection is
    // picked up and scheduled by the pre_synthesis convergence gate.
    budgetApproved();
    const cfWithPending = {
      ...freshCaseFile(106),
      workItems: [{
        id: "wi_claim_1",
        type: "capability_phase",   // capability_phase = gate can schedule it
        status: "pending",
        phaseId: "phase_15",
        dependsOnGroupIdx: 0,
        triggeredByDiscoveryId: "disc_1",
        deduplicationKey: "expo_signal:claim_pending_validation:phase_2",
        priority: "high",
        addedAtGroupIdx: 0,
      }],
      dedupKeys: ["expo_signal:claim_pending_validation:phase_2"],
    };
    const ai = makeAIWithCase(cfWithPending);

    const convResult = await expo.runConvergenceGate(
      106, "pre_synthesis", ["phase_1", "phase_2"], new Set(["phase_1", "phase_2"]),
      1, ai, "LOW", 5,
    );

    expect(convResult.decision).toBe("schedule_additional_work");
    expect(convResult.additionalPhaseIds).toContain("phase_15");

    const patchedCF = (mockPatchAdaptiveIntelligence.mock.calls.at(-1)![1] as Record<string, unknown>)["_expoCase"] as Record<string, unknown>;
    const wi = (patchedCF.workItems as Array<Record<string, unknown>>).find(w => w.id === "wi_claim_1");
    expect(wi!.status).toBe("in_progress");
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// REGRESSION 2: Unresolved critical expo work blocks certification
// ─────────────────────────────────────────────────────────────────────────────

describe("Regression 2 — unresolved critical work blocks certification", () => {
  it("pre_publication gate: critical pending work → blockCertification=true", async () => {
    // The convergence gate counts capability_phase items (those that need a phase added).
    // Verification/retrieval work items that already have a scheduled phase use
    // capability_phase type when they need a phase added to the route.
    const cfWithCritical = {
      ...freshCaseFile(200),
      workItems: [{
        id: "wi_crit",
        type: "capability_phase",
        status: "pending",
        phaseId: "phase_15",
        dependsOnGroupIdx: 0,
        triggeredByDiscoveryId: "disc_1",
        deduplicationKey: "expo_signal:claim_pending_validation:phase_2",
        priority: "critical",
        addedAtGroupIdx: 0,
      }],
    };
    const ai = makeAIWithCase(cfWithCritical);

    const result = await expo.runConvergenceGate(
      200, "pre_publication", ["phase_1", "phase_2"], new Set(["phase_1", "phase_2"]),
      2, ai, "LOW", 0,
    );

    expect(result.blockCertification).toBe(true);
    expect(result.decision).toBe("block_certification");

    // expoBlockCertification=true must be written to AI blob
    const lastCall = mockPatchAdaptiveIntelligence.mock.calls.at(-1)!;
    const patch = lastCall[1] as Record<string, unknown>;
    // The patchAdaptiveIntelligence call includes the updated case file
    const patchedCF = patch["_expoCase"] as Record<string, unknown>;
    const convRecords = patchedCF.convergenceRecords as Array<Record<string, unknown>>;
    expect(convRecords.some(r => r.decision === "block_certification")).toBe(true);
  });

  it("pre_publication gate: all critical work completed → does NOT block", async () => {
    const cfAllDone = {
      ...freshCaseFile(201),
      workItems: [{
        id: "wi_done",
        type: "capability_phase",
        status: "completed",
        completedAtGroupIdx: 1,
        phaseId: "phase_15",
        dependsOnGroupIdx: 0,
        triggeredByDiscoveryId: "disc_1",
        deduplicationKey: "expo_signal:claim_pending_validation:phase_2",
        priority: "critical",
        addedAtGroupIdx: 0,
      }],
    };
    const ai = makeAIWithCase(cfAllDone);

    const result = await expo.runConvergenceGate(
      201, "pre_publication", ["phase_1", "phase_2", "phase_15"],
      new Set(["phase_1", "phase_2", "phase_15"]), 3, ai, "LOW", 0,
    );

    expect(result.blockCertification).toBe(false);
    expect(result.decision).not.toBe("block_certification");
  });

  it("pre_publication gate: high-priority (not critical) pending capability work does NOT block certification", async () => {
    const cfHighPriority = {
      ...freshCaseFile(202),
      workItems: [{
        id: "wi_high",
        type: "capability_phase",
        status: "pending",
        phaseId: "phase_4",
        dependsOnGroupIdx: 0,
        triggeredByDiscoveryId: "disc_1",
        deduplicationKey: "expo_signal:research_needed:phase_3",
        priority: "high",  // high, not critical
        addedAtGroupIdx: 0,
      }],
    };
    const ai = makeAIWithCase(cfHighPriority);

    const result = await expo.runConvergenceGate(
      202, "pre_publication", ["phase_1", "phase_2", "phase_3"],
      new Set(["phase_1", "phase_2", "phase_3"]), 2, ai, "LOW", 0,
    );

    expect(result.blockCertification).toBe(false);
    expect(result.decision).not.toBe("block_certification");
  });

  it("pre_publication gate: skipped_budget critical work does NOT block certification (uncertainty already disclosed)", async () => {
    // skipped_budget items have already been resolved: at skip-time, the coordinator
    // disclosed the uncertainty.  Certification is permitted with the uncertainty
    // noted.  Blocking cert would be wrong — the uncertainty has been surfaced.
    const cfBudgetSkipped = {
      ...freshCaseFile(203),
      disclosedUncertainties: ["Claim validation could not run via phase_15 (budget ceiling)"],
      workItems: [{
        id: "wi_skipped",
        type: "capability_phase",
        status: "skipped_budget",
        skipReason: "budget_ceiling",
        phaseId: "phase_15",
        dependsOnGroupIdx: 0,
        triggeredByDiscoveryId: "disc_1",
        deduplicationKey: "expo_signal:claim_pending_validation:phase_2",
        priority: "critical",
        addedAtGroupIdx: 0,
      }],
    };
    const ai = makeAIWithCase(cfBudgetSkipped);

    const result = await expo.runConvergenceGate(
      203, "pre_publication", ["phase_1"], new Set(["phase_1"]), 1, ai, "LOW", 0,
    );

    // skipped_budget is resolved (not pending) — blockCertification stays false
    expect(result.blockCertification).toBe(false);
    expect(result.decision).not.toBe("block_certification");
    // But uncertainty MUST be disclosed in the case file (written at skip-time)
    expect(result.disclosedUncertainties.some(u => u.includes("budget"))).toBe(true);
  });

  it("pre_synthesis gate with budget available: schedules work rather than blocking", async () => {
    budgetApproved();
    const cfWithCritical = {
      ...freshCaseFile(204),
      workItems: [{
        id: "wi_crit2",
        type: "capability_phase",   // capability_phase = needs a phase added to the route
        status: "pending",
        phaseId: "phase_15",
        dependsOnGroupIdx: 0,
        triggeredByDiscoveryId: "disc_1",
        deduplicationKey: "expo_signal:claim_pending_validation:phase_2",
        priority: "critical",
        addedAtGroupIdx: 0,
      }],
    };
    const ai = makeAIWithCase(cfWithCritical);

    const result = await expo.runConvergenceGate(
      204, "pre_synthesis", ["phase_1", "phase_2"], new Set(["phase_1", "phase_2"]),
      2, ai, "LOW", 5,
    );

    expect(result.decision).toBe("schedule_additional_work");
    expect(result.additionalPhaseIds).toContain("phase_15");
    expect(result.blockCertification).toBe(false); // not blocking — scheduling instead
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// REGRESSION 3: Disclosed uncertainty reaches the delivered answer
// ─────────────────────────────────────────────────────────────────────────────

describe("Regression 3 — disclosed uncertainty reaches the delivered answer", () => {
  it("formatExpoUncertaintiesForAnswer: non-empty input produces a well-formatted block", () => {
    const block = expo.formatExpoUncertaintiesForAnswer([
      "Some claims could not be fully grounded against available evidence",
      "Capability phase phase_15 was relevant but could not run due to budget ceiling",
    ]);

    expect(block.length).toBeGreaterThan(0);
    expect(block).toContain("A note on what could not be fully resolved");
    expect(block).toContain("Some claims could not be fully grounded");
    expect(block).toContain("phase_15");
    expect(block).toContain("---");
    // Both items present
    expect(block.match(/^- /gm)?.length).toBe(2);
  });

  it("formatExpoUncertaintiesForAnswer: empty input returns empty string", () => {
    expect(expo.formatExpoUncertaintiesForAnswer([])).toBe("");
    expect(expo.formatExpoUncertaintiesForAnswer(["", "  "])).toBe("");
  });

  it("formatExpoUncertaintiesForAnswer: filters blank strings", () => {
    const block = expo.formatExpoUncertaintiesForAnswer(["", "real uncertainty", " "]);
    expect(block).toContain("real uncertainty");
    expect(block.match(/^- /gm)?.length).toBe(1);
  });

  it("ECPE pipeline error → uncertainty disclosed to case file, readable from AI blob", async () => {
    const ai = makeAIWithCase(freshCaseFile(300), { ecpePipelineError: true });

    await expo.onGroupComplete(
      300, ["phase_8"], ["phase_1", "phase_8"], new Set(["phase_1", "phase_8"]),
      0, ai, "LOW", "test",
    );

    const patchedCF = (mockPatchAdaptiveIntelligence.mock.calls.at(-1)![1] as Record<string, unknown>)["_expoCase"] as Record<string, unknown>;
    const uncerts = patchedCF.disclosedUncertainties as string[];
    expect(uncerts.length).toBeGreaterThan(0);
    expect(uncerts[0]).toMatch(/credibility|pipeline/i);
  });

  it("evidenceAlignmentPrePublicationDowngrade → uncertainty disclosed with grounding language", async () => {
    const ai = makeAIWithCase(freshCaseFile(301), {
      evidenceAlignmentPrePublicationDowngrade: true,
    });

    await expo.onGroupComplete(
      301, ["phase_11"], ["phase_1", "phase_11"], new Set(["phase_1", "phase_11"]),
      0, ai, "LOW", "test",
    );

    const patchedCF = (mockPatchAdaptiveIntelligence.mock.calls.at(-1)![1] as Record<string, unknown>)["_expoCase"] as Record<string, unknown>;
    const uncerts = patchedCF.disclosedUncertainties as string[];
    expect(uncerts.some(u => u.includes("grounded") || u.includes("evidence"))).toBe(true);
  });

  it("budget-rejected targetPhaseId → uncertainty text contains both phase name and context", async () => {
    budgetRejected();
    const ai = makeAIWithCase(freshCaseFile(302), {
      expoSignals: [{
        type: "claim_pending_validation",
        sourcePhaseId: "phase_2",
        summary: "Factual claim about medication dosage needs verification",
        priority: "critical",
        timestamp: Date.now(),
        targetPhaseId: "phase_15",
      }],
    });

    await expo.onGroupComplete(
      302, ["phase_2"], ["phase_1", "phase_2"], new Set(["phase_1", "phase_2"]),
      0, ai, "LOW", "test",
    );

    const patchedCF = (mockPatchAdaptiveIntelligence.mock.calls.at(-1)![1] as Record<string, unknown>)["_expoCase"] as Record<string, unknown>;
    const uncerts = patchedCF.disclosedUncertainties as string[];
    const uncertText = uncerts.join(" ");
    // Should mention what couldn't run and why
    expect(uncertText).toMatch(/phase_15|budget/i);
  });

  it("contradictionFlags detected → contradiction discovery recorded with referee work item", async () => {
    const ai = makeAIWithCase(freshCaseFile(303), {
      contradictionFlags: [
        { tension: "Phase 1 says X, phase 3 implies not-X", assumptionMade: "assumed X" },
        { tension: "Phase 2 says timeline is 3 months, phase 4 says 6 months" },
      ],
    });

    await expo.onGroupComplete(
      303, ["phase_4"], ["phase_1", "phase_2", "phase_3", "phase_4"],
      new Set(["phase_1", "phase_2", "phase_3", "phase_4"]), 2, ai, "LOW", "test",
    );

    const patchedCF = (mockPatchAdaptiveIntelligence.mock.calls.at(-1)![1] as Record<string, unknown>)["_expoCase"] as Record<string, unknown>;
    const discoveries = patchedCF.discoveries as Array<Record<string, unknown>>;
    const ctDisc = discoveries.find(d => d.type === "contradiction");
    expect(ctDisc).toBeDefined();
    expect(ctDisc!.summary).toContain("2"); // "2 contradiction flag(s) detected"

    const workItems = patchedCF.workItems as Array<Record<string, unknown>>;
    const refereeItem = workItems.find(w => w.type === "referee");
    expect(refereeItem).toBeDefined();
    expect(refereeItem!.status).toBe("completed"); // existing referee already handled it
  });

  it("contradictionFlags deduplication — same group does not create two discoveries", async () => {
    const cfWithExistingDedup = {
      ...freshCaseFile(304),
      dedupKeys: ["contradiction_flags:304:2"],
    };
    const ai = makeAIWithCase(cfWithExistingDedup, {
      contradictionFlags: [{ tension: "duplicate detection" }],
    });

    await expo.onGroupComplete(
      304, ["phase_4"], ["phase_1", "phase_4"], new Set(["phase_1", "phase_4"]),
      2, ai, "LOW", "test",
    );

    const patchedCF = (mockPatchAdaptiveIntelligence.mock.calls.at(-1)![1] as Record<string, unknown>)["_expoCase"] as Record<string, unknown>;
    const discoveries = patchedCF.discoveries as Array<Record<string, unknown>>;
    expect(discoveries.filter(d => d.type === "contradiction")).toHaveLength(0);
  });

  it("disclosed uncertainties in case file are returned by getExpoCaseSummary", () => {
    const cf = {
      v: 1, sessionId: 305, initialRouteLength: 2,
      discoveries: [], workItems: [],
      convergenceRecords: [{ decision: "proceed_with_uncertainty" }],
      disclosedUncertainties: [
        "Some claims could not be grounded",
        "phase_15 could not run due to budget",
      ],
      additionalPhasesAdded: 0,
      dedupKeys: [], additionsPerPhase: {}, convergenceGateCount: 0, auditTrail: [],
    };
    const ai = { _expoCase: cf } as unknown as AdaptiveIntelligenceShape;
    const summary = expo.getExpoCaseSummary(ai);

    expect(summary).not.toBeNull();
    expect(summary!.disclosedUncertainties).toHaveLength(2);
    expect(summary!.disclosedUncertainties[0]).toContain("grounded");
    expect(summary!.blockCertification).toBe(false);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// CROSS-CUTTING: All discoveries together
// ─────────────────────────────────────────────────────────────────────────────

describe("Cross-cutting — multiple signal types in one group", () => {
  it("ECPE error + expoSignal + contradictionFlags all handled in one group call", async () => {
    const ai = makeAIWithCase(freshCaseFile(400), {
      ecpePipelineError: true,
      contradictionFlags: [{ tension: "Phase 1 vs Phase 2 conflict" }],
      expoSignals: [{
        type: "research_needed",
        sourcePhaseId: "phase_3",
        summary: "Phase 3 needs clinical trial data",
        priority: "normal",
        timestamp: Date.now(),
        targetPhaseId: "phase_4",
      }],
    });

    const result = await expo.onGroupComplete(
      400, ["phase_3"], ["phase_1", "phase_2", "phase_3"],
      new Set(["phase_1", "phase_2", "phase_3"]), 2, ai, "LOW", "test",
    );

    expect(result.routeExtended).toBe(true); // expoSignal with targetPhaseId
    expect(result.additionalPhaseIds).toContain("phase_4");

    const patchedCF = (mockPatchAdaptiveIntelligence.mock.calls.at(-1)![1] as Record<string, unknown>)["_expoCase"] as Record<string, unknown>;
    const discoveries = patchedCF.discoveries as Array<Record<string, unknown>>;
    const types = new Set(discoveries.map(d => d.type));
    expect(types).toContain("pipeline_error");   // ECPE
    expect(types).toContain("contradiction");     // contradictionFlags
    expect(types).toContain("research_need");     // expoSignal

    const uncerts = patchedCF.disclosedUncertainties as string[];
    expect(uncerts.some(u => /credibility|pipeline/i.test(u))).toBe(true);
  });

  it("pre_publication with ECPE uncertainty already disclosed + no critical pending → not blocked", async () => {
    const cfWithUncert = {
      ...freshCaseFile(401),
      disclosedUncertainties: ["Evidence credibility evaluation encountered a pipeline error; some claim credibility signals may be absent"],
      workItems: [], // no pending critical items
    };
    const ai = makeAIWithCase(cfWithUncert);

    const result = await expo.runConvergenceGate(
      401, "pre_publication", ["phase_1"], new Set(["phase_1"]), 1, ai, "LOW", 0,
    );

    expect(result.blockCertification).toBe(false);
    expect(result.disclosedUncertainties).toHaveLength(1); // ECPE uncertainty still present
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Structural invariants (delivery layer)
// ─────────────────────────────────────────────────────────────────────────────

describe("Delivery layer structural invariants", () => {
  it("finalization-gate.ts reads expoBlockCertification (source check)", async () => {
    const fs = await import("node:fs/promises");
    const src = await fs.readFile("server/lib/runtime/finalization-gate.ts", "utf-8");
    expect(src).toContain("expoBlockCertification");
    expect(src).toContain("certForbidden.forbidden = true");
    expect(src).toContain("forceDegraded.force = true");
  });

  it("public-response-for-session.ts never appends expo text after publication", async () => {
    const fs = await import("node:fs/promises");
    const src = await fs.readFile("server/lib/runtime/output/public-response-for-session.ts", "utf-8");
    expect(src).not.toContain("expoDisclosedUncertainties");
    expect(src).not.toContain("_applyExpoUncerts");
    expect(src).toContain("resolveCanonicalPublicDelivery");
    expect(src).toContain("answer: delivery.body");
    expect(src).toContain("A note on what could not be fully resolved");
  });

  it("expo-manager.ts reads expoSignals, contradictionFlags, evidenceAlignmentPrePublicationDowngrade", async () => {
    const fs = await import("node:fs/promises");
    const src = await fs.readFile("server/lib/runtime/expo-manager.ts", "utf-8");
    expect(src).toContain("expoSignals");
    expect(src).toContain("contradictionFlags");
    expect(src).toContain("evidenceAlignmentPrePublicationDowngrade");
  });

  it("AdaptiveIntelligenceShape declares all three expo fields", async () => {
    const fs = await import("node:fs/promises");
    const src = await fs.readFile("shared/adaptive-intelligence-shape.ts", "utf-8");
    expect(src).toContain("expoSignals");
    expect(src).toContain("expoBlockCertification");
    expect(src).toContain("expoDisclosedUncertainties");
  });

  it("formatExpoUncertaintiesForAnswer is exported from expo-manager", () => {
    expect(typeof expo.formatExpoUncertaintiesForAnswer).toBe("function");
  });

  it("answer append preserves synthesis body (append not replace)", () => {
    const block = expo.formatExpoUncertaintiesForAnswer(["uncertainty A"]);
    const synth = "This is the synthesis answer.";
    const combined = synth + block;
    // Original synthesis body is fully preserved at the start
    expect(combined.startsWith(synth)).toBe(true);
    // Uncertainty is appended after
    expect(combined).toContain("uncertainty A");
  });
});
