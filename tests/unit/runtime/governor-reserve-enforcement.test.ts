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
import { evaluatePhaseBudgetDispatch } from "../../../server/lib/runtime/session-execution-plan";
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

  it("falls back to preferredBudget when no plan allocation", () => {
    const result = evaluatePhaseBudgetDispatch({
      callsConsumed: 9,
      elapsedMs: 10_000,
      planAllocation: null,
      preferredBudget: BASE_PREFERRED,
      isDecisionSession: false,
      workClass: "mandatory_pre_synthesis",
    });
    // preferredBudget.maxCalls=8, consumed=9 → exceeded
    expect(["halt_mandatory_budget_exhausted", "compatibility_mode"]).toContain(result.action);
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
