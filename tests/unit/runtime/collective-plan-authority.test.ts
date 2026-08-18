import { describe, expect, it } from "vitest";
import {
  buildCollectivePhasePlan,
  mergeCollectivePhaseOverlay,
} from "../../../server/lib/runtime/collective-phase-plan";
import { ETHICS_PHASE_SEQUENCE } from "../../../server/lib/runtime/ethics-phase-graph";
import {
  deriveCollectiveExecutionFacts,
  deriveCollectivePlanExecutionSnapshotFromRecords,
  extendCollectivePhasePlan,
  getIntentionalOmissionIds,
  reconcilePhaseRouteToCollectivePlan,
} from "../../../server/lib/runtime/collective-plan-authority";

describe("collective plan runtime authority", () => {
  const input = "Should I accept a competitor contract or reject it to protect the company long-term?";

  it("keeps the planner route exact and removes a stale optional phase", () => {
    const plan = buildCollectivePhasePlan({ input });
    expect(plan.decisionOverlayApplied).toBe(true);
    expect(plan.phaseIds).not.toContain("phase_7");
    expect(getIntentionalOmissionIds(plan).has("phase_7")).toBe(true);

    const staleRoute = [...plan.phaseIds.slice(0, 6), "phase_7", ...plan.phaseIds.slice(6)];
    const reconciled = reconcilePhaseRouteToCollectivePlan(staleRoute, plan);

    expect(reconciled.phaseIds).toEqual(plan.phaseIds);
    expect(reconciled.removedByAuthority).toContain("phase_7");
    expect(reconciled.exactMatch).toBe(false);
  });

  it("detects order-only drift and duplicate route entries", () => {
    const plan = buildCollectivePhasePlan({ input });
    const reordered = [...plan.phaseIds];
    [reordered[0], reordered[1]] = [reordered[1], reordered[0]];
    const orderResult = reconcilePhaseRouteToCollectivePlan(reordered, plan);
    expect(orderResult.orderMismatch).toBe(true);
    expect(orderResult.drifted).toBe(true);
    expect(orderResult.phaseIds).toEqual(plan.phaseIds);

    const duplicateResult = reconcilePhaseRouteToCollectivePlan(
      [plan.phaseIds[0], ...plan.phaseIds],
      plan,
    );
    expect(duplicateResult.duplicateCandidatePhaseIds).toEqual([plan.phaseIds[0]]);
    expect(duplicateResult.exactMatch).toBe(false);
  });

  it("does not treat raw phase_passed events or provisional rows as completion proof", () => {
    const facts = deriveCollectiveExecutionFacts(
      [
        { phaseId: "phase_1", status: "passed", terminalAttemptStatus: null },
        { phaseId: "phase_2", status: "passed", terminalAttemptStatus: null },
      ],
      [
        { action: "phase_passed", details: { phaseId: "phase_1" } },
        { action: "phase_passed", details: { phaseId: "phase_2" } },
        { action: "phase_passed", details: { phaseId: "phase_2" } },
      ],
    );
    expect(facts.completedPhaseIds).toEqual([]);
    expect(facts.rawPhasePassedEventCount).toBe(3);
    expect(facts.rerunCount).toBe(1);
  });

  it("uses canonical rows and post-semantic completion signals as durable completion proof", () => {
    const facts = deriveCollectiveExecutionFacts(
      [
        { phaseId: "phase_1", status: "passed", terminalAttemptStatus: "canonical", attemptOrdinal: 1 },
        { phaseId: "phase_2", status: "passed", terminalAttemptStatus: null },
      ],
      [
        { action: "phase_passed", details: { phaseId: "phase_2" } },
        { action: "semantic_phase_rerun_triggered", details: { phaseId: "phase_2" } },
        { action: "phase_completion_signal", details: { phaseId: "phase_2", status: "PASS" } },
      ],
    );
    expect(facts.completedPhaseIds).toEqual(["phase_1", "phase_2"]);
    expect(facts.rerunCount).toBe(1);
  });


  it("uses phaseStatus=degraded as degradation evidence only after canonical completion", () => {
    const facts = deriveCollectiveExecutionFacts(
      [
        { phaseId: "phase_10", status: "passed", terminalAttemptStatus: "canonical", attemptOrdinal: 1 },
        { phaseId: "phase_11", status: "passed", terminalAttemptStatus: null, attemptOrdinal: 1 },
      ],
      [
        { action: "phase_passed", details: { phaseId: "phase_10", phaseStatus: "degraded", retries: 2 } },
        { action: "phase_passed", details: { phaseId: "phase_11", phaseStatus: "degraded", retries: 2 } },
      ],
    );
    expect(facts.completedPhaseIds).toEqual(["phase_10"]);
    expect(facts.degradedPhaseIds).toEqual(["phase_10"]);
    expect(facts.failedPhaseIds).toEqual([]);
    expect(facts.rawPhasePassedEventCount).toBe(2);
  });

  it("treats a post-semantic PARTIAL receipt as completed-with-degradation", () => {
    const facts = deriveCollectiveExecutionFacts(
      [
        { phaseId: "phase_9b", status: "degraded", terminalAttemptStatus: "canonical", attemptOrdinal: 1 },
      ],
      [
        { action: "phase_degraded", details: { phaseId: "phase_9b", degradationReason: "ECRE_TIMEOUT" } },
        { action: "phase_completion_signal", details: { phaseId: "phase_9b", status: "PARTIAL" } },
      ],
    );
    expect(facts.completedPhaseIds).toEqual(["phase_9b"]);
    expect(facts.degradedPhaseIds).toEqual(["phase_9b"]);
    expect(facts.failedPhaseIds).toEqual([]);
  });

  it("uses the newest durable terminal receipt regardless of audit row ordering", () => {
    const facts = deriveCollectiveExecutionFacts(
      [],
      [
        { action: "phase_failed", details: { phaseId: "phase_1" }, createdAt: "2026-08-15T00:00:20.000Z" },
        { action: "phase_completion_signal", details: { phaseId: "phase_1", status: "PASS" }, createdAt: "2026-08-15T00:00:10.000Z" },
      ],
    );
    expect(facts.completedPhaseIds).toEqual([]);
    expect(facts.failedPhaseIds).toEqual(["phase_1"]);
  });

  it("labels an infrastructure interruption as partial instead of complete", () => {
    const plan = buildCollectivePhasePlan({ input });
    const completed = plan.phaseIds.slice(0, 7);
    const snapshot = deriveCollectivePlanExecutionSnapshotFromRecords({
      plan,
      phaseExecutions: completed.map((phaseId) => ({
        phaseId,
        status: "passed",
        terminalAttemptStatus: "canonical",
      })),
      auditEvents: [],
      failureKind: "infra",
      source: "test",
      error: {
        errorClass: "Error",
        errorCode: "EIO",
        errorMessage: "EIO: i/o error, read",
        stackPreview: "Error: EIO: i/o error, read",
        source: "test",
      },
    });

    expect(snapshot.status).toBe("partial_infra_abort");
    expect(snapshot.completedPhaseIds).toHaveLength(7);
    expect(snapshot.missingPhaseIds.length).toBe(plan.phaseIds.length - 7);
    expect(snapshot.error?.errorCode).toBe("EIO");
  });

  it("requires explicit evidence-bearing runtime materiality to extend a sealed plan", () => {
    const plan = buildCollectivePhasePlan({ input });
    const candidate = [...plan.phaseIds.slice(0, 6), "phase_7", ...plan.phaseIds.slice(6)];
    const extended = extendCollectivePhasePlan(plan, {
      requestId: "test-extension-1",
      authority: "runtime_materiality",
      sourceComponent: "test_runtime_signal",
      phaseIds: ["phase_7"],
      candidatePhaseIds: candidate,
      triggeringEvidence: ["user requested a concrete deliverable after planning"],
      reason: "A concrete user-facing artifact became material at runtime",
      requestedAt: new Date(0).toISOString(),
    });

    expect(extended.phaseIds).toEqual(candidate);
    expect(getIntentionalOmissionIds(extended).has("phase_7")).toBe(false);
    expect(extended.decisions.filter((d) => d.phaseId === "phase_7")).toEqual([
      expect.objectContaining({
        included: true,
        source: "runtime_materiality",
        extensionEvidence: expect.objectContaining({ requestId: "test-extension-1" }),
      }),
    ]);
  });

  it("rejects an extension request that removes or reorders sealed phases", () => {
    const plan = buildCollectivePhasePlan({ input });
    expect(() => extendCollectivePhasePlan(plan, {
      requestId: "bad-extension",
      authority: "runtime_materiality",
      sourceComponent: "test",
      phaseIds: ["phase_7"],
      candidatePhaseIds: ["phase_2", "phase_1", "phase_7"],
      triggeringEvidence: ["test evidence"],
      reason: "test",
      requestedAt: new Date(0).toISOString(),
    })).toThrow("reordered or removed sealed phases");
  });

  it("advances overlay and active-family metadata with the revised membership", () => {
    const base = buildCollectivePhasePlan({ input: "Explain this database deadlock." });
    expect(base.decisionOverlayApplied).toBe(false);
    const candidate = mergeCollectivePhaseOverlay(base.phaseIds, ETHICS_PHASE_SEQUENCE);

    const extended = extendCollectivePhasePlan(base, {
      requestId: "test-extension-ethics",
      authority: "runtime_materiality",
      sourceComponent: "governor_route_adaptation",
      phaseIds: [...ETHICS_PHASE_SEQUENCE],
      candidatePhaseIds: candidate,
      triggeringEvidence: ["passed_phase_revealed_decision_or_ethics_materiality"],
      reason: "A passed phase revealed a material ethics conflict",
      requestedAt: new Date(0).toISOString(),
    });

    expect(extended.phaseIds).toEqual(candidate);
    expect(extended.isExpress).toBe(false);
    expect(extended.decisionOverlayApplied).toBe(true);
    expect(extended.psychologicalOverlayApplied).toBe(false);
    expect(extended.activePhaseFamilies).toContain("decision");
  });

  it("clears express metadata when runtime evidence expands an atomic plan", () => {
    const express = buildCollectivePhasePlan({
      input: "What is the capital of France?",
      expressApproved: true,
    });
    expect(express.isExpress).toBe(true);
    const candidate = ["phase_1", "phase_2", "phase_24"];

    const extended = extendCollectivePhasePlan(express, {
      requestId: "test-extension-express",
      authority: "runtime_materiality",
      sourceComponent: "express_expansion_gate",
      phaseIds: ["phase_2"],
      candidatePhaseIds: candidate,
      triggeringEvidence: ["hidden_materiality"],
      reason: "The intake phase revealed non-atomic materiality",
      requestedAt: new Date(0).toISOString(),
    });

    expect(extended.phaseIds).toEqual(candidate);
    expect(extended.isExpress).toBe(false);
    expect(extended.profile).toBe("analysis");
  });
});
