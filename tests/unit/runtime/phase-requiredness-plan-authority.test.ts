import { describe, expect, it } from "vitest";
import { isRequiredPhaseForExecutionPlan } from "../../../server/lib/runtime/phase-classification";
import {
  buildAndSealExecutionPlan,
  computeExecutionPlanHash,
} from "../../../server/lib/runtime/session-execution-plan";

function sealedParPlan() {
  return buildAndSealExecutionPlan({
    sessionId: 91002,
    lockedRouteFamily: "personal_advisory_reflection",
    effectiveFamily: "personal_advisory_reflection",
    isDecisionRoute: false,
    isPersonalAdvisory: true,
    routeAuthoritySource: "lockedRouteFamily",
    domainSubtype: null,
    phaseRoute: ["phase_1", "phase_7", "phase_24"],
    featureEnabled: true,
  });
}

describe("sealed phaseEligibility requiredness authority", () => {
  it("uses the sealed per-phase eligibility for required and optional phases", () => {
    const plan = sealedParPlan();
    expect(isRequiredPhaseForExecutionPlan("phase_1", plan, null)).toBe(true);
    expect(isRequiredPhaseForExecutionPlan("phase_7", plan, null)).toBe(false);
    expect(isRequiredPhaseForExecutionPlan("phase_24", plan, null)).toBe(true);
  });

  it("lets sealed eligibility override the legacy static classification", () => {
    const original = sealedParPlan();
    const phase7 = original.phaseEligibility.find((phase) => phase.phaseId === "phase_7")!;
    const withoutHash = {
      ...original,
      phaseEligibility: original.phaseEligibility.map((phase) =>
        phase.phaseId === "phase_7"
          ? { ...phase7, eligibility: "required" as const }
          : phase
      ),
    };
    const { planHash: _discarded, ...hashable } = withoutHash;
    const overridden = {
      ...withoutHash,
      planHash: computeExecutionPlanHash(hashable),
    };

    expect(isRequiredPhaseForExecutionPlan("phase_7", null, null)).toBe(false);
    expect(isRequiredPhaseForExecutionPlan("phase_7", overridden, null)).toBe(true);
  });

  it("fails closed for a dispatched phase absent from a valid non-empty plan", () => {
    expect(isRequiredPhaseForExecutionPlan("phase_8", sealedParPlan(), null)).toBe(true);
  });

  it("falls back to legacy route/static requiredness only without a valid plan", () => {
    expect(isRequiredPhaseForExecutionPlan("phase_7", null, null)).toBe(false);
  });
});