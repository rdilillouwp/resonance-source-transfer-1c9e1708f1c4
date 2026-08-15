import { describe, expect, it } from "vitest";
import {
  applyDecisionExecutionOverride,
  DECISION_OVERRIDE_ALLOWED_FAMILIES,
  DECISION_OVERRIDE_ROUTE_PROFILE,
  type InevitabilityEvaluation,
} from "../../../server/lib/runtime/inevitability-evaluator";
import {
  createActiveModeFromAI,
  shouldEnforceForbiddenFamilies,
  shouldSkipEcpe,
  shouldSkipEcpeIntake,
  shouldSkipGoalValidation,
  shouldSkipInvariantStructure,
  shouldSkipPreExecutionTransforms,
  shouldSkipRouteAdaptation,
  shouldSkipSpineExtraction,
} from "../../../server/lib/runtime/inevitable-decision-mode";
import {
  validateExecutionOverride,
  validateOriginalRouteDiscarded,
  type InevitabilityValidationContext,
} from "../../../server/lib/runtime/decision-validators";
import { DECISION_CORE_PHASES } from "../../../server/lib/runtime/decision-route-authority";

const inevitable: InevitabilityEvaluation = {
  decisionInevitable: true,
  inevitabilityReason: "dominant safety constraint",
  ambiguityReason: null,
  criteria: {
    dominantConstraintIdentifiable: true,
    nonRecoverableDownside: true,
    timeSensitive: true,
    noCompetingFactorOutranks: true,
    isDecisionRequest: true,
  },
};

describe("inevitable decision mode is an additive overlay", () => {
  it("preserves every original phase and adds missing decision core", () => {
    const original = ["phase_1", "phase_12", "psych_1", "phase_19", "phase_24"];
    const result = applyDecisionExecutionOverride(inevitable, original);

    expect(result.overrideApplied).toBe(true);
    expect(result.originalRouteDiscarded).toBe(false);
    for (const phaseId of original) expect(result.injectedRoute).toContain(phaseId);
    for (const phaseId of DECISION_CORE_PHASES) expect(result.injectedRoute).toContain(phaseId);
    expect(result.skippedPhaseIds).toEqual([]);
    expect(result.skippedFamilies).toEqual([]);
    expect(result.allowedPhaseFamilies).toEqual(expect.arrayContaining([...DECISION_OVERRIDE_ALLOWED_FAMILIES]));
  });

  it("does not activate any cognition-bypass or forbidden-family gate", () => {
    const mode = createActiveModeFromAI({
      decisionInevitable: true,
      executionOverrideApplied: true,
      originalRouteDiscarded: false,
    });

    expect(shouldSkipGoalValidation(mode)).toBe(false);
    expect(shouldSkipEcpe(mode)).toBe(false);
    expect(shouldSkipEcpeIntake(mode)).toBe(false);
    expect(shouldSkipSpineExtraction(mode)).toBe(false);
    expect(shouldSkipRouteAdaptation(mode)).toBe(false);
    expect(shouldSkipInvariantStructure(mode)).toBe(false);
    expect(shouldSkipPreExecutionTransforms(mode)).toBe(false);
    expect(shouldEnforceForbiddenFamilies(mode)).toBe(false);
  });

  it("validators accept a superset route and reject any route discard", () => {
    const original = ["phase_1", "phase_12", "psych_1", "phase_19", "phase_24"];
    const override = applyDecisionExecutionOverride(inevitable, original);
    const base: InevitabilityValidationContext = {
      inevitabilityGateRan: true,
      decisionInevitable: true,
      inevitabilityReason: "dominant safety constraint",
      ambiguityReason: null,
      executedPhaseFamilies: [],
      executedPhaseIds: [],
      directDecisionPathUsed: true,
      isDecisionSession: true,
      executionOverrideApplied: true,
      originalRouteDiscarded: false,
      originalRoute: original,
      injectedRoute: override.injectedRoute,
      routeProfile: DECISION_OVERRIDE_ROUTE_PROFILE,
    };

    expect(validateExecutionOverride(base).valid).toBe(true);
    expect(validateOriginalRouteDiscarded(base).valid).toBe(true);
    expect(validateExecutionOverride({ ...base, originalRouteDiscarded: true }).valid).toBe(false);
  });
});
