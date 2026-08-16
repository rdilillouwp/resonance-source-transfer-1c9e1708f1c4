import { describe, expect, it } from "vitest";
import { buildCollectivePhasePlan } from "../../../server/lib/runtime/collective-phase-plan";
import {
  createCollectivePlanSeal,
  deriveCollectiveExecutionFacts,
  hashCollectivePhaseIds,
  readCollectivePlanSeal,
  recoverCollectivePhasePlanFromRoute,
  verifyCollectivePlanSeal,
} from "../../../server/lib/runtime/collective-plan-authority";

describe("collective plan sealing", () => {
  const prompt = "Should I accept the acquisition offer or remain independent?";

  it("creates a stable ID/hash for exact ordered membership", () => {
    const plan = buildCollectivePhasePlan({ input: prompt });
    const seal = createCollectivePlanSeal(plan, "session_creation", "2026-08-16T00:00:00.000Z");

    expect(seal.planId).toBe(`cplan:${hashCollectivePhaseIds(plan.phaseIds)}`);
    expect(seal.phaseCount).toBe(plan.phaseIds.length);
    expect(verifyCollectivePlanSeal(plan, seal)).toEqual({ valid: true, errors: [] });
    expect(readCollectivePlanSeal({ collectivePlanSeal: seal })).toEqual(seal);
  });

  it("fails closed when the plan or seal is missing", () => {
    const plan = buildCollectivePhasePlan({ input: prompt });
    expect(verifyCollectivePlanSeal(plan, null)).toEqual({
      valid: false,
      errors: ["collective plan seal is missing"],
    });
    expect(verifyCollectivePlanSeal(null, createCollectivePlanSeal(plan, "session_creation"))).toEqual({
      valid: false,
      errors: ["collective phase plan is missing"],
    });
  });

  it("fails verification on order drift even when membership is unchanged", () => {
    const plan = buildCollectivePhasePlan({ input: prompt });
    const seal = createCollectivePlanSeal(plan, "session_creation");
    const reordered = { ...plan, phaseIds: [...plan.phaseIds] };
    [reordered.phaseIds[0], reordered.phaseIds[1]] = [reordered.phaseIds[1], reordered.phaseIds[0]];

    const result = verifyCollectivePlanSeal(reordered, seal);
    expect(result.valid).toBe(false);
    expect(result.errors.join(" ")).toMatch(/planId mismatch|phaseIdsSha256 mismatch/);
  });

  it("recovers legacy phase_route without adding, dropping, deduplicating, or reordering", () => {
    const exactRoute = ["phase_1", "phase_2", "phase_9", "ethics_phase_1", "phase_24"];
    const plan = recoverCollectivePhasePlanFromRoute({ phaseIds: exactRoute, userInput: prompt });
    const seal = createCollectivePlanSeal(plan, "legacy_phase_route_recovery");

    expect(plan.phaseIds).toEqual(exactRoute);
    expect(plan.decisionOverlayApplied).toBe(true);
    expect(verifyCollectivePlanSeal(plan, seal).valid).toBe(true);
  });

  it("rejects duplicate IDs rather than silently normalizing a plan", () => {
    expect(() => recoverCollectivePhasePlanFromRoute({
      phaseIds: ["phase_1", "phase_1", "phase_24"],
      userInput: prompt,
    })).toThrow(/duplicate phase ID/);
  });

  it("records executor-degraded phase_passed evidence only after completion authority exists", () => {
    const facts = deriveCollectiveExecutionFacts(
      [],
      [
        { action: "phase_passed", details: { phaseId: "phase_10", phaseStatus: "degraded", retries: 2 } },
        { action: "phase_completion_signal", details: { phaseId: "phase_10", status: "PASS" } },
      ],
    );

    expect(facts.completedPhaseIds).toEqual(["phase_10"]);
    expect(facts.degradedPhaseIds).toEqual(["phase_10"]);
    expect(facts.failedPhaseIds).toEqual([]);
  });
});
