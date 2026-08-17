import { describe, expect, it } from "vitest";
import {
  buildAndSealExecutionPlan,
  computeRouteCostEstimate,
  evaluatePhaseBudgetDispatch,
} from "../../../server/lib/runtime/session-execution-plan";

describe("collective execution-plan budget contract", () => {
  const route = ["phase_1", "phase_7", "phase_12", "psych_1", "phase_19", "phase_24"];

  it("marks every planner-selected phase required even when the legacy registry calls it optional", () => {
    const plan = buildAndSealExecutionPlan({
      sessionId: 42,
      lockedRouteFamily: "personal_advisory_reflection",
      effectiveFamily: "personal_advisory_reflection",
      isDecisionRoute: false,
      isPersonalAdvisory: true,
      routeAuthoritySource: "lockedRouteFamily",
      phaseRoute: route,
      preferredBudget: { maxCalls: 8, maxTimeMs: 120_000, source: "route_override" },
      featureEnabled: true,
      collectivePlanApplied: true,
    });

    expect(plan.budgetPolicy?.collectivePlanApplied).toBe(true);
    expect(plan.phaseEligibility.map((phase) => phase.eligibility)).toEqual(
      route.map(() => "required"),
    );
  });

  it("counts all selected collective phases as mandatory cost", () => {
    const estimate = computeRouteCostEstimate(route, true);
    expect(estimate.mandatoryModelCalls).toBe(route.length);
    expect(estimate.optionalModelCalls).toBe(0);
  });

  it("does not let aggregate call or wall-clock caps shed a selected collective phase", () => {
    const decision = evaluatePhaseBudgetDispatch({
      callsConsumed: 500,
      elapsedMs: 8 * 60 * 60 * 1000,
      planAllocation: {
        maxCalls: 8,
        maxTimeMs: 120_000,
        synthesisCallsReserved: 2,
        protectedRepairCallsReserved: 1,
        source: "route_override",
        raisedForFeasibility: false,
      },
      preferredBudget: { maxCalls: 8, maxTimeMs: 120_000 },
      isDecisionSession: false,
      collectivePlanApplied: true,
      workClass: "optional_enrichment",
    });

    expect(decision.action).toBe("proceed");
  });

  it("preserves legacy optional-phase shedding outside collective mode", () => {
    const decision = evaluatePhaseBudgetDispatch({
      callsConsumed: 7,
      elapsedMs: 1_000,
      planAllocation: {
        maxCalls: 8,
        maxTimeMs: 120_000,
        synthesisCallsReserved: 2,
        protectedRepairCallsReserved: 1,
        source: "route_override",
        raisedForFeasibility: false,
      },
      preferredBudget: { maxCalls: 8, maxTimeMs: 120_000 },
      isDecisionSession: false,
      collectivePlanApplied: false,
      workClass: "optional_enrichment",
    });

    expect(decision.action).toBe("skip_optional");
  });
});
