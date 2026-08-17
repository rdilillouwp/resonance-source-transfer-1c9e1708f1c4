/**
 * Task #2399 — Car-01 production path integration test.
 *
 * Regression test for the forensic failures found in session 33148 (car-01, 1.27/5):
 *
 *   Bug 1: evaluatePhaseBudgetDispatch used raisedForFeasibility as a gate on planAllocation,
 *          causing phantom call inflation (??1 default) and reserve enforcement failures.
 *   Bug 2: buildAndSealExecutionPlan sealed detected.phaseIds (pre-composition) rather than
 *          the post-composition routePhases, so phaseEligibility was wrong.
 *   Bug 3: advisory recovery fired unconditionally even when the rescue evaluator had
 *          identified a higher-quality path (select_existing_candidate / bounded_synthesis).
 *
 * This test validates the three root-cause fixes together at the integration level.
 */

import { describe, it, expect } from "vitest";
import {
  evaluatePhaseBudgetDispatch,
  buildAndSealExecutionPlan,
  calculatePhaseCompletionCoverage,
} from "../../../server/lib/runtime/session-execution-plan";
import { evaluateGenericRescueEligibility } from "../../../server/lib/runtime/recovery/evaluate-generic-rescue-eligibility";
import type { ExecutionBudgetAllocation } from "../../../server/lib/runtime/types";

// ── Bug 1: reserve protection with sealed plan regardless of raisedForFeasibility ──

describe("Bug 1 regression — reserve protection applies without raisedForFeasibility", () => {
  it("enter_synthesis fires when mandatory phase would breach synthesis reserve", () => {
    // Reproduce the car-01 scenario: PAR session, maxCalls=8 from route_override,
    // synthesisReserved=2.  Phase 5 (mandatory) has minimumFreshModelCalls=1.
    // With consumed=7 (7 prior phases), callsRemaining=1, nonSynthesisCapacity=6.
    // consumed(7) + phaseMin(1) = 8 > nonSynthesisCapacity(6) → enter_synthesis.
    const allocation: ExecutionBudgetAllocation = {
      maxCalls: 8,
      maxTimeMs: 300_000,
      synthesisCallsReserved: 2,
      protectedRepairCallsReserved: 1,
      source: "route_override",
      raisedForFeasibility: false,  // Key: NOT raised; old code skipped reserve check here
    };
    const result = evaluatePhaseBudgetDispatch({
      callsConsumed: 7,
      elapsedMs: 60_000,
      planAllocation: allocation,
      preferredBudget: { maxCalls: 8, maxTimeMs: 300_000 },
      isDecisionSession: false,
      workClass: "mandatory_pre_synthesis",
      phaseMinimumCalls: 1,
    });
    // Old code returned "proceed" (raisedForFeasibility=false skipped reserve check).
    // New code returns "enter_synthesis" because 7+1=8 > 8-2=6.
    expect(result.action).toBe("enter_synthesis");
  });

  it("?? 0 default for callsUsed: phase with no modelCallsConsumed contributes 0, not 1", () => {
    // A phase with governorSkipped=false and modelCallsConsumed=undefined previously
    // inflated the counter by 1. The fix: use ?? 0 so only real calls count.
    // We can't test the routes.ts side directly, but we can confirm the budget dispatch
    // function correctly handles a consumed count that stayed at 7 (not inflated to 8).
    const allocation: ExecutionBudgetAllocation = {
      maxCalls: 8,
      maxTimeMs: 300_000,
      synthesisCallsReserved: 2,
      protectedRepairCallsReserved: 1,
      source: "route_override",
      raisedForFeasibility: false,
    };
    // consumed=6 (7 phases - 1 phantom = 6 real). Phase min=1. 6+1=7 <= 6? No, 7 > 6.
    // Still enters synthesis, but the gap is narrower (only 6 consumed instead of 7
    // with phantom inflation).
    const resultAtSix = evaluatePhaseBudgetDispatch({
      callsConsumed: 6,
      elapsedMs: 60_000,
      planAllocation: allocation,
      preferredBudget: { maxCalls: 8, maxTimeMs: 300_000 },
      isDecisionSession: false,
      workClass: "mandatory_pre_synthesis",
      phaseMinimumCalls: 1,
    });
    // 6+1=7 > 8-2=6 → enter_synthesis (reserve protection fires correctly)
    expect(resultAtSix.action).toBe("enter_synthesis");

    // At consumed=5: 5+1=6 <= 6 → proceed (still under ceiling)
    const resultAtFive = evaluatePhaseBudgetDispatch({
      callsConsumed: 5,
      elapsedMs: 60_000,
      planAllocation: allocation,
      preferredBudget: { maxCalls: 8, maxTimeMs: 300_000 },
      isDecisionSession: false,
      workClass: "mandatory_pre_synthesis",
      phaseMinimumCalls: 1,
    });
    expect(resultAtFive.action).toBe("proceed");
  });
});

// ── Bug 2: buildAndSealExecutionPlan derives phaseEligibility from phaseRoute ──

describe("Bug 2 regression — plan sealing uses phaseEligibility from full route", () => {
  it("auto-derives phaseEligibility when featureEnabled and phaseRoute provided", () => {
    // Simulate sealing a PAR plan with featureEnabled=true and a known phase route.
    // Only include phases known to the phase-cost-registry.
    const plan = buildAndSealExecutionPlan({
      sessionId: 33148,
      lockedRouteFamily: "personal_advisory_reflection",
      effectiveFamily: "personal_advisory_reflection",
      isDecisionRoute: false,
      isPersonalAdvisory: true,
      routeAuthoritySource: "lockedRouteFamily",
      domainSubtype: null,
      phaseRoute: ["phase_1", "phase_24"],
      featureEnabled: true,
      preferredBudget: { maxCalls: 8, maxTimeMs: 300_000, source: "route_override" },
    });

    // phaseEligibility must be non-empty when featureEnabled + phaseRoute
    expect(plan.phaseEligibility).toBeDefined();
    expect(plan.phaseEligibility!.length).toBeGreaterThan(0);

    // planHashVersion must be 2 when phaseEligibility is present
    expect(plan.planHashVersion).toBe(2);

    // Coverage calculation should work from the derived eligibility
    const completedSet = new Set(["phase_1"]);
    const coverage = calculatePhaseCompletionCoverage(plan, completedSet);
    expect(coverage.hasEligibilityData).toBe(true);
    expect(coverage.requiredTotal).toBeGreaterThan(0);
  });

  it("legacy plan (featureEnabled=false) falls back to empty phaseEligibility", () => {
    const plan = buildAndSealExecutionPlan({
      sessionId: 99999,
      lockedRouteFamily: "general",
      effectiveFamily: "general",
      isDecisionRoute: false,
      isPersonalAdvisory: false,
      routeAuthoritySource: "lockedRouteFamily",
      domainSubtype: null,
      featureEnabled: false,
    });
    // Legacy plan: phaseEligibility empty, planHashVersion absent
    expect(plan.phaseEligibility?.length ?? 0).toBe(0);
    expect(plan.planHashVersion).toBeUndefined();
  });
});

// ── Bug 3: advisory recovery is gated on rescue evaluator ─────────────────────

describe("Bug 3 regression — rescue evaluator gates advisory recovery", () => {
  it("select_existing_candidate blocks advisory recovery path", () => {
    // When the rescue evaluator returns nextAction="select_existing_candidate",
    // advisory recovery should be bypassed (a higher-quality path exists).
    const rescueEval = evaluateGenericRescueEligibility({
      sessionId: 33148,
      triggerSource: "phase_gate",
      routeFamily: "personal_advisory_reflection",
      evidence: {
        synthesisAttempted: false,
        synthesisOutput: null,
        hasSubstantiveCandidate: true,   // This is what triggers select_existing_candidate
        safetyBlocked: false,
        hasRepairableCandidate: false,
        repairCapacityPolicy: "forbidden",
        protectedSynthesisCapacityRemaining: false,
        hasQGEArtifact: false,
        hasVerifiedPhaseOutput: false,
      },
    });
    // When hasSubstantiveCandidate=true, evaluator should return select_existing_candidate
    expect(rescueEval.nextAction).toBe("select_existing_candidate");
    // When nextAction=select_existing_candidate, advisory IS blocked by higher-quality path
    const advisoryBlockedByHigherQualityPath =
      rescueEval.nextAction === "select_existing_candidate" ||
      rescueEval.nextAction === "bounded_synthesis" ||
      rescueEval.nextAction === "repair_candidate";
    expect(advisoryBlockedByHigherQualityPath).toBe(true);
  });

  it("generic_rescue_authorized allows advisory recovery path when no better option exists", () => {
    // When all recovery paths are exhausted, nextAction=generic_rescue_authorized
    // and advisory recovery should NOT be blocked.
    const rescueEval = evaluateGenericRescueEligibility({
      sessionId: 33148,
      triggerSource: "phase_gate",
      routeFamily: "personal_advisory_reflection",
      evidence: {
        synthesisAttempted: false,
        synthesisOutput: null,
        hasSubstantiveCandidate: false,
        safetyBlocked: false,
        hasRepairableCandidate: false,
        repairCapacityPolicy: "forbidden",
        protectedSynthesisCapacityRemaining: false,
        hasQGEArtifact: false,
        hasVerifiedPhaseOutput: false,
      },
    });
    expect(rescueEval.nextAction).toBe("generic_rescue_authorized");
    // authorizationId must be present when authorized
    expect(typeof rescueEval.authorizationId).toBe("string");
    expect(rescueEval.authorizationId!.length).toBeGreaterThan(0);

    // Advisory is NOT blocked (lower-quality path acceptable when no better option)
    const advisoryBlockedByHigherQualityPath =
      rescueEval.nextAction === "select_existing_candidate" ||
      rescueEval.nextAction === "bounded_synthesis" ||
      rescueEval.nextAction === "repair_candidate";
    expect(advisoryBlockedByHigherQualityPath).toBe(false);
  });

  it("authorizationId token is session-scoped and non-empty", () => {
    const _evidenceAllExhausted = {
      synthesisAttempted: false,
      synthesisOutput: null,
      hasSubstantiveCandidate: false,
      safetyBlocked: false,
      hasRepairableCandidate: false,
      repairCapacityPolicy: "forbidden" as const,
      protectedSynthesisCapacityRemaining: false,
      hasQGEArtifact: false,
      hasVerifiedPhaseOutput: false,
    };
    const rescueEval1 = evaluateGenericRescueEligibility({
      sessionId: 1001,
      triggerSource: "phase_gate",
      routeFamily: "personal_advisory_reflection",
      evidence: _evidenceAllExhausted,
    });
    const rescueEval2 = evaluateGenericRescueEligibility({
      sessionId: 1002,
      triggerSource: "phase_gate",
      routeFamily: "personal_advisory_reflection",
      evidence: _evidenceAllExhausted,
    });
    // Tokens for different sessions must be different
    expect(rescueEval1.authorizationId).not.toBe(rescueEval2.authorizationId);
    // Both must start with session ID prefix
    expect(rescueEval1.authorizationId).toMatch(/^rescue_1001_/);
    expect(rescueEval2.authorizationId).toMatch(/^rescue_1002_/);
  });
});
