/**
 * Task #2399 — Governor reserve enforcement unit tests.
 *
 * Tests for evaluatePhaseBudgetDispatch with the three Bug 1 fixes:
 *   Req 1: Reserve enforcement applies to every sealed plan (no raisedForFeasibility gate).
 *   Req 2: enter_synthesis (not halt) at reserve boundary for mandatory phases.
 *   Req 5: Optional-phase skip includes remainingMandatoryModelCalls protection.
 *   Req 6: Synthesis ceiling check per mandatory-phase minimumFreshModelCalls.
 */

import { describe, it, expect } from "vitest";
import {
  evaluatePhaseBudgetDispatch,
  evaluateRouteAdaptationFeasibility,
} from "../../../server/lib/runtime/session-execution-plan";
import { getPhaseCostRegistry } from "../../../server/lib/runtime/phase-cost-registry";
import type { ExecutionBudgetAllocation } from "../../../server/lib/runtime/types";

const BASE_ALLOCATION: ExecutionBudgetAllocation = {
  maxCalls: 20,
  maxTimeMs: 600_000,
  synthesisCallsReserved: 2,
  protectedRepairCallsReserved: 1,
  source: "route_override",
  raisedForFeasibility: false,
};

const BASE_PREFERRED = { maxCalls: 8, maxTimeMs: 300_000 };

// ── Req 1: Plan allocation drives budget regardless of raisedForFeasibility ──

describe("Req 1 — reserve enforcement unconditional on plan presence", () => {
  it("uses planAllocation.maxCalls when raisedForFeasibility=false", () => {
    const result = evaluatePhaseBudgetDispatch({
      callsConsumed: 9,
      elapsedMs: 10_000,
      planAllocation: { ...BASE_ALLOCATION, maxCalls: 20, raisedForFeasibility: false },
      preferredBudget: BASE_PREFERRED,
      isDecisionSession: false,
      workClass: "mandatory_pre_synthesis",
    });
    // With maxCalls=20 from plan, 9 calls consumed is well within budget → proceed
    expect(result.action).toBe("proceed");
  });

  it("halts when callsConsumed exceeds planAllocation.maxCalls (not preferredBudget)", () => {
    const result = evaluatePhaseBudgetDispatch({
      callsConsumed: 21,
      elapsedMs: 10_000,
      planAllocation: { ...BASE_ALLOCATION, maxCalls: 20, raisedForFeasibility: false },
      preferredBudget: BASE_PREFERRED,
      isDecisionSession: false,
      workClass: "mandatory_pre_synthesis",
    });
    // 21 consumed, maxCalls=20 → budget exceeded
    expect(result.action).not.toBe("proceed");
  });

  it("returns enter_synthesis (not halt/compat) when no plan allocation and new session (Fix 2 semantics)", () => {
    // After Fix 2: a new post-2399 session (isLegacyOrResumedSession=false) with a
    // missing plan returns enter_synthesis. The function short-circuits on the missing-plan
    // path before reaching the budget-exhaustion check — decision classification does NOT
    // grant an exemption.
    const result = evaluatePhaseBudgetDispatch({
      callsConsumed: 9,
      elapsedMs: 10_000,
      planAllocation: null,
      preferredBudget: BASE_PREFERRED,
      isDecisionSession: false,
      workClass: "mandatory_pre_synthesis",
      isLegacyOrResumedSession: false,
    });
    expect(result.action).toBe("enter_synthesis");
  });
});

// ── Req 2: enter_synthesis at reserve boundary for mandatory phase ────────────

describe("Req 2 — enter_synthesis at reserve boundary for mandatory phase", () => {
  it("returns enter_synthesis when phaseMinimumCalls breaches synthesis ceiling", () => {
    // maxCalls=20, synthesisReserved=2, nonSynthesisCapacity=18
    // consumed=17, phaseMin=2 → 17+2=19 > 18 → enter_synthesis
    const result = evaluatePhaseBudgetDispatch({
      callsConsumed: 17,
      elapsedMs: 10_000,
      planAllocation: { ...BASE_ALLOCATION, maxCalls: 20, synthesisCallsReserved: 2 },
      preferredBudget: BASE_PREFERRED,
      isDecisionSession: false,
      workClass: "mandatory_pre_synthesis",
      phaseMinimumCalls: 2,
    });
    expect(result.action).toBe("enter_synthesis");
    if (result.action === "enter_synthesis") {
      expect(result.degradation.kind).toBe("bounded_safe_response");
      expect(typeof result.degradation.reason).toBe("string");
    }
  });

  it("does NOT return enter_synthesis when phaseMinimumCalls fits within non-synthesis capacity", () => {
    // maxCalls=20, synthesisReserved=2, nonSynthesisCapacity=18
    // consumed=15, phaseMin=2 → 15+2=17 <= 18 → proceed
    const result = evaluatePhaseBudgetDispatch({
      callsConsumed: 15,
      elapsedMs: 10_000,
      planAllocation: { ...BASE_ALLOCATION, maxCalls: 20, synthesisCallsReserved: 2 },
      preferredBudget: BASE_PREFERRED,
      isDecisionSession: false,
      workClass: "mandatory_pre_synthesis",
      phaseMinimumCalls: 2,
    });
    expect(result.action).toBe("proceed");
  });

  it("halt (not enter_synthesis) when callsExceeded and no phaseMin ceiling issue", () => {
    // Calls fully exhausted past synthesis reserve → halt
    const result = evaluatePhaseBudgetDispatch({
      callsConsumed: 23,
      elapsedMs: 10_000,
      planAllocation: { ...BASE_ALLOCATION, maxCalls: 20, synthesisCallsReserved: 2 },
      preferredBudget: BASE_PREFERRED,
      isDecisionSession: false,
      workClass: "mandatory_pre_synthesis",
    });
    expect(result.action).toBe("halt_synthesis_reserve_exhausted");
  });
});

// ── Req 5: Optional skip includes remainingMandatoryModelCalls ────────────────

describe("Req 5 — optional skip protects mandatory + synthesis + repair reserves", () => {
  it("skips optional phase when callsRemaining would crowd out mandatory + synthesis", () => {
    // maxCalls=20, consumed=14, callsRemaining=6
    // synthesisReserved=2, repairReserved=1, remainingMandatory=4
    // totalProtected = 2+1+4 = 7, 6 <= 7 → skip_optional
    const result = evaluatePhaseBudgetDispatch({
      callsConsumed: 14,
      elapsedMs: 10_000,
      planAllocation: { ...BASE_ALLOCATION, maxCalls: 20, synthesisCallsReserved: 2, protectedRepairCallsReserved: 1 },
      preferredBudget: BASE_PREFERRED,
      isDecisionSession: false,
      workClass: "optional_enrichment",
      remainingMandatoryModelCalls: 4,
    });
    expect(result.action).toBe("skip_optional");
  });

  it("proceeds with optional phase when enough calls remain for all protected work", () => {
    // maxCalls=20, consumed=8, callsRemaining=12
    // synthesisReserved=2, repairReserved=1, remainingMandatory=4
    // totalProtected = 7, 12 > 7 → proceed
    const result = evaluatePhaseBudgetDispatch({
      callsConsumed: 8,
      elapsedMs: 10_000,
      planAllocation: { ...BASE_ALLOCATION, maxCalls: 20, synthesisCallsReserved: 2, protectedRepairCallsReserved: 1 },
      preferredBudget: BASE_PREFERRED,
      isDecisionSession: false,
      workClass: "optional_enrichment",
      remainingMandatoryModelCalls: 4,
    });
    expect(result.action).toBe("proceed");
  });

  it("skips optional even without remainingMandatory when synthesis reserve boundary hit", () => {
    // maxCalls=20, consumed=18, callsRemaining=2, synthesisReserved=2
    // 2 <= 2 → skip_optional (synthesis-only reserve check)
    const result = evaluatePhaseBudgetDispatch({
      callsConsumed: 18,
      elapsedMs: 10_000,
      planAllocation: { ...BASE_ALLOCATION, maxCalls: 20, synthesisCallsReserved: 2 },
      preferredBudget: BASE_PREFERRED,
      isDecisionSession: false,
      workClass: "optional_enrichment",
      remainingMandatoryModelCalls: 0,
    });
    expect(result.action).toBe("skip_optional");
  });
});

// ── Time budget always halts ──────────────────────────────────────────────────

describe("Time budget — always halts regardless of call count", () => {
  it("halts when time exceeded even if calls remain", () => {
    const result = evaluatePhaseBudgetDispatch({
      callsConsumed: 1,
      elapsedMs: 700_000,
      planAllocation: { ...BASE_ALLOCATION, maxTimeMs: 600_000 },
      preferredBudget: BASE_PREFERRED,
      isDecisionSession: false,
      workClass: "mandatory_pre_synthesis",
    });
    expect(result.action).toBe("halt_mandatory_budget_exhausted");
  });
});

// ── Backward compatibility with currentPhaseIsOptional ───────────────────────

describe("backward compat — currentPhaseIsOptional still works when workClass absent", () => {
  it("skips optional phase when using deprecated currentPhaseIsOptional=true", () => {
    const result = evaluatePhaseBudgetDispatch({
      callsConsumed: 19,
      elapsedMs: 10_000,
      planAllocation: { ...BASE_ALLOCATION, maxCalls: 20, synthesisCallsReserved: 2 },
      preferredBudget: BASE_PREFERRED,
      isDecisionSession: false,
      currentPhaseIsOptional: true,
    });
    // callsRemaining=1 <= synthesisReserved=2 → skip_optional
    expect(result.action).toBe("skip_optional");
  });
});

// ── Fix 1+2: Missing-plan dispatch guard and session-generation routing ────────

describe("Fix 1+2 — missing-plan guard: new session gets enter_synthesis, not compatibility_mode", () => {
  it("new session with missing plan returns enter_synthesis (not compatibility_mode)", () => {
    // A new post-2399 session (isLegacyOrResumedSession=false) must not receive
    // compatibility_mode. Missing plan forces synthesis with typed degradation.
    const result = evaluatePhaseBudgetDispatch({
      callsConsumed: 31,
      elapsedMs: 10_000,
      planAllocation: null,
      preferredBudget: { maxCalls: 30, maxTimeMs: 600_000 },
      isDecisionSession: true,
      workClass: "mandatory_pre_synthesis",
      isLegacyOrResumedSession: false,
    });
    expect(result.action).toBe("enter_synthesis");
    expect(result.action).not.toBe("compatibility_mode");
    if (result.action === "enter_synthesis") {
      expect(result.degradation.kind).toBe("bounded_safe_response");
      expect(result.reason).toContain("No sealed plan for new session");
    }
  });

  it("legacy session (isLegacyOrResumedSession=true) with missing plan returns compatibility_mode", () => {
    // Sessions predating route locking have no plan sealing guarantee.
    // They may use the bounded compatibility path.
    const result = evaluatePhaseBudgetDispatch({
      callsConsumed: 31,
      elapsedMs: 10_000,
      planAllocation: null,
      preferredBudget: { maxCalls: 30, maxTimeMs: 600_000 },
      isDecisionSession: false,
      workClass: "mandatory_pre_synthesis",
      isLegacyOrResumedSession: true,
    });
    expect(result.action).toBe("compatibility_mode");
  });

  it("decision session with missing plan is NOT exempt from plan enforcement (Fix 2)", () => {
    // isDecisionSession=true is no longer authority for compatibility_mode.
    // A decision-classified session is still a new post-2399 session if
    // isLegacyOrResumedSession is false — it must get enter_synthesis.
    const decision = evaluatePhaseBudgetDispatch({
      callsConsumed: 31,
      elapsedMs: 10_000,
      planAllocation: null,
      preferredBudget: { maxCalls: 30, maxTimeMs: 600_000 },
      isDecisionSession: true,
      workClass: "mandatory_pre_synthesis",
      isLegacyOrResumedSession: false,
    });
    expect(decision.action).not.toBe("compatibility_mode");
    expect(decision.action).toBe("enter_synthesis");
  });
});

// ── Fix 3: Route-adaptation feasibility unconditional on raisedForFeasibility ──

describe("Fix 3 — evaluateRouteAdaptationFeasibility: unconditional on raisedForFeasibility", () => {
  it("detects infeasible adaptation for session that would have had raisedForFeasibility=false", () => {
    // This simulates a session with a comfortable preferred budget (no raise needed).
    // Under the old guard (raisedForFeasibility gate), feasibility was skipped for these.
    // The function itself is called unconditionally — it correctly rejects infeasible adaptations.
    // callsConsumed=25, maxCalls=30, synthesisReserved=2 → available=3 non-synthesis calls
    // addedPhaseIds has 5 phases, each requiring 1 expected call → 5 > 3 → infeasible
    const result = evaluateRouteAdaptationFeasibility({
      callsConsumed: 25,
      resolvedMaxCalls: 30,
      synthesisCallsReserved: 2,
      addedPhaseIds: ["phase_10", "phase_11", "phase_12", "phase_13", "phase_14"],
    });
    expect(result.feasible).toBe(false);
    expect(result.callsRequiredByAddedPhases).toBeGreaterThan(0);
    // Verifies the function correctly signals rejection — previously the caller would not
    // have run this check at all when raisedForFeasibility=false.
  });

  it("rejects infeasible adaptation atomically before route mutation (feasible=false)", () => {
    // callsConsumed=27, maxCalls=30, synthesisReserved=2 → 1 non-synthesis call available
    // 2 added phases requiring 1 call each → 2 > 1 → infeasible
    const result = evaluateRouteAdaptationFeasibility({
      callsConsumed: 27,
      resolvedMaxCalls: 30,
      synthesisCallsReserved: 2,
      addedPhaseIds: ["phase_10", "phase_11"],
    });
    expect(result.feasible).toBe(false);
    expect(result.callsRequiredByAddedPhases).toBeGreaterThanOrEqual(2);
    expect(typeof result.reason).toBe("string");
  });

  it("allows feasible adaptation when budget has sufficient non-synthesis headroom", () => {
    // callsConsumed=10, maxCalls=30, synthesisReserved=2 → 18 non-synthesis calls available
    // 2 added phases → 2 <= 18 → feasible
    const result = evaluateRouteAdaptationFeasibility({
      callsConsumed: 10,
      resolvedMaxCalls: 30,
      synthesisCallsReserved: 2,
      addedPhaseIds: ["phase_10", "phase_11"],
    });
    expect(result.feasible).toBe(true);
  });
});

// ── Fix 4a: Completion claim accuracy — reactive reserve under zero-minimum registry ──

describe("Fix 4a — remainingMandatoryModelCalls is structurally zero under current registry", () => {
  it("all registered mandatory LLM phases have minimumFreshModelCalls=0", () => {
    // The claim that #2399 provides proactive mandatory-phase lookahead requires
    // minimumFreshModelCalls > 0 for at least some mandatory phases. This test verifies
    // the truthful completion claim: the registry reports 0 for all LLM phases.
    // Synthesis protection is therefore reactive (boundary check), not proactive (lookahead).
    const registry = getPhaseCostRegistry();
    const mandatoryPhases = Object.values(registry).filter(
      (cost) => cost.criticality === "mandatory_pre_synthesis",
    );
    expect(mandatoryPhases.length).toBeGreaterThan(0); // registry is non-empty
    const allZeroMinimum = mandatoryPhases.every(
      (cost) => cost.minimumFreshModelCalls === 0,
    );
    expect(allZeroMinimum).toBe(true);
    // Consequence: remainingMandatoryModelCalls in the DG loop is always 0,
    // so the protect-remaining-mandatory-phases lookahead adds no additional protection
    // beyond the basic synthesisCallsReserved boundary that existed before #2399.
  });
});
