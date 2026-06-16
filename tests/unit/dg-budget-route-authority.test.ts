/**
 * Task #1995 — DG budget route authority tests (H15 fix)
 *
 * Verifies that getDGExecutionBudget uses lockedRouteFamily as the sole
 * authoritative route source, never the stale session routeProfile column
 * or any pre-governor classifier output.
 *
 * H15 fixed by correcting route authority resolution. No PAR-specific DG cap
 * was introduced because no authoritative cap value exists in the codebase,
 * specifications, audits, or task definitions.
 *
 * Coverage:
 *  1. PAR conflict resolution — routeProfile=decision_ethics_tradeoff but
 *     lockedRouteFamily=personal_advisory_reflection → uses tier-based budget
 *     (lockedRouteFamily authority, not routeProfile)
 *  2. Ethics session — lockedRouteFamily=decision_ethics_tradeoff → tier-based
 *     budget (no regression from existing behaviour)
 *  3. Grief/relationship PAR sessions → tier-based budget (same as PAR)
 *  4. Missing lockedRouteFamily → canonical resolver consulted, not routeProfile
 *  5. Express lockedRouteFamily → EXPRESS_BUDGET_OVERRIDE returned
 *  6. Audit log emitted with correct fields for every resolution
 *  7. Route authority drift guard — a session where routeProfile is stale
 *     (decision_ethics_tradeoff) but lockedRouteFamily is PAR receives PAR
 *     authority (tier budget), not the express shortcut
 */

import { describe, it, expect, vi, beforeEach } from "vitest";

const logSessionEventMock = vi.fn().mockResolvedValue(undefined);

vi.mock("../../server/lib/runtime/audit-logger", async () => {
  const actual = await vi.importActual<
    typeof import("../../server/lib/runtime/audit-logger")
  >("../../server/lib/runtime/audit-logger");
  return {
    ...actual,
    logSessionEvent: (...args: unknown[]) => logSessionEventMock(...args),
  };
});

import {
  getDGExecutionBudget,
  checkBudgetExceededWithResolvedBudget,
  TIER_BUDGETS,
  EXPRESS_BUDGET_OVERRIDE,
  type GovernorTier,
} from "../../server/lib/runtime/execution-governor";

async function flushAsyncLogger(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

beforeEach(() => {
  logSessionEventMock.mockClear();
});

// ─── 1. PAR conflict resolution — stale routeProfile drift ───────────────────

describe("getDGExecutionBudget — PAR conflict resolution (H15 fix)", () => {
  it("uses tier budget for PAR even when routeProfile='decision_ethics_tradeoff' (route authority drift blocked)", () => {
    const budget = getDGExecutionBudget("HIGH", "personal_advisory_reflection", {
      isDecisionSession: true,
      routeProfile: "decision_ethics_tradeoff",
    });
    // lockedRouteFamily is PAR (non-express) — must return tier budget, not express override
    expect(budget).toEqual(TIER_BUDGETS.HIGH);
    expect(budget.maxCalls).toBe(TIER_BUDGETS.HIGH.maxCalls);
    expect(budget.maxTimeMs).toBe(TIER_BUDGETS.HIGH.maxTimeMs);
  });

  it("returns the same tier budget whether routeProfile is 'decision_ethics_tradeoff' or 'standard' — lockedRouteFamily governs", () => {
    const withStaleProfile = getDGExecutionBudget("MEDIUM", "personal_advisory_reflection", {
      isDecisionSession: true,
      routeProfile: "decision_ethics_tradeoff",
    });
    const withCorrectProfile = getDGExecutionBudget("MEDIUM", "personal_advisory_reflection", {
      isDecisionSession: false,
      routeProfile: "personal_advisory_reflection",
    });
    expect(withStaleProfile).toEqual(withCorrectProfile);
    expect(withStaleProfile).toEqual(TIER_BUDGETS.MEDIUM);
  });

  it("returns a fresh copy — mutating result does not corrupt TIER_BUDGETS", () => {
    const budget = getDGExecutionBudget("HIGH", "personal_advisory_reflection");
    budget.maxCalls = 99_999;
    const budgetAgain = getDGExecutionBudget("HIGH", "personal_advisory_reflection");
    expect(budgetAgain.maxCalls).toBe(TIER_BUDGETS.HIGH.maxCalls);
    expect(TIER_BUDGETS.HIGH.maxCalls).not.toBe(99_999);
  });
});

// ─── 2. Ethics session — no regression ───────────────────────────────────────

describe("getDGExecutionBudget — ethics decision session (no regression)", () => {
  it("returns tier budget for decision_ethics_tradeoff (non-express)", () => {
    const budget = getDGExecutionBudget("HIGH", "decision_ethics_tradeoff", {
      isDecisionSession: true,
      routeProfile: "decision_ethics_tradeoff",
    });
    expect(budget).toEqual(TIER_BUDGETS.HIGH);
  });

  it("returns tier budget for strategic_decision lockedRouteFamily", () => {
    const budget = getDGExecutionBudget("MEDIUM", "strategic_decision", {
      isDecisionSession: true,
    });
    expect(budget).toEqual(TIER_BUDGETS.MEDIUM);
  });

  it("returns tier budget for personal_decision lockedRouteFamily", () => {
    const budget = getDGExecutionBudget("HIGH", "personal_decision", {
      isDecisionSession: false,
    });
    expect(budget).toEqual(TIER_BUDGETS.HIGH);
  });
});

// ─── 3. Grief and relationship PAR sessions ───────────────────────────────────

describe("getDGExecutionBudget — grief and relationship PAR sessions", () => {
  it("grief session locked to personal_advisory_reflection receives tier budget (LOW)", () => {
    const budget = getDGExecutionBudget("LOW", "personal_advisory_reflection", {
      isDecisionSession: false,
      routeProfile: "psych",
    });
    expect(budget).toEqual(TIER_BUDGETS.LOW);
  });

  it("relationship session locked to personal_advisory_reflection receives tier budget (MEDIUM)", () => {
    const budget = getDGExecutionBudget("MEDIUM", "personal_advisory_reflection", {
      isDecisionSession: false,
      routeProfile: "psych",
    });
    expect(budget).toEqual(TIER_BUDGETS.MEDIUM);
  });

  it("PAR session with HIGH tier receives HIGH tier budget", () => {
    const budget = getDGExecutionBudget("HIGH", "personal_advisory_reflection");
    expect(budget).toEqual(TIER_BUDGETS.HIGH);
  });
});

// ─── 4. Missing lockedRouteFamily — canonical resolver, not routeProfile ──────

describe("getDGExecutionBudget — missing lockedRouteFamily uses canonical resolver", () => {
  it("null lockedRouteFamily falls back to canonical resolver (not raw routeProfile)", () => {
    // Even with a stale routeProfile of "decision_ethics_tradeoff", null lockedRouteFamily
    // must consult the canonical resolver — it will derive from routeProfile as secondary
    // signal but must NOT use routeProfile as the direct budget discriminant.
    const budget = getDGExecutionBudget("MEDIUM", null, {
      isDecisionSession: false,
      routeProfile: "decision_ethics_tradeoff",
    });
    // Non-express result: tier budget (canonical resolver picks up routeProfile as secondary)
    expect(budget).toEqual(TIER_BUDGETS.MEDIUM);
  });

  it("undefined lockedRouteFamily returns tier budget (no express shortcut)", () => {
    const budget = getDGExecutionBudget("HIGH", undefined, {
      isDecisionSession: false,
    });
    expect(budget).toEqual(TIER_BUDGETS.HIGH);
  });

  it("empty-string lockedRouteFamily is treated as absent (null)", () => {
    const budget = getDGExecutionBudget("LOW", "", {
      isDecisionSession: false,
    });
    expect(budget).toEqual(TIER_BUDGETS.LOW);
  });
});

// ─── 5. Express lockedRouteFamily ────────────────────────────────────────────

describe("getDGExecutionBudget — express lockedRouteFamily", () => {
  it("lockedRouteFamily='express' returns EXPRESS_BUDGET_OVERRIDE", () => {
    const budget = getDGExecutionBudget("HIGH", "express", {
      isDecisionSession: false,
    });
    expect(budget).toEqual(EXPRESS_BUDGET_OVERRIDE);
  });

  it("express override is independent of tier", () => {
    const low = getDGExecutionBudget("LOW", "express");
    const high = getDGExecutionBudget("HIGH", "express");
    expect(low).toEqual(EXPRESS_BUDGET_OVERRIDE);
    expect(high).toEqual(EXPRESS_BUDGET_OVERRIDE);
  });
});

// ─── 6. Audit log emitted with correct fields ─────────────────────────────────

describe("getDGExecutionBudget — dg_budget_resolved audit log", () => {
  it("emits dg_budget_resolved with required fields for PAR session", async () => {
    getDGExecutionBudget("HIGH", "personal_advisory_reflection", {
      sessionId: 1001,
      isDecisionSession: true,
      routeProfile: "decision_ethics_tradeoff",
    });
    await flushAsyncLogger();

    expect(logSessionEventMock).toHaveBeenCalledTimes(1);
    const [sid, action, details] = logSessionEventMock.mock.calls[0];
    expect(sid).toBe(1001);
    expect(action).toBe("dg_budget_resolved");
    const d = details as Record<string, unknown>;
    expect(d.phase).toBe("DG");
    expect(d.lockedRouteFamily).toBe("personal_advisory_reflection");
    expect(d.routeOverrideApplied).toBe(false);
    expect(typeof (d.tierBudget as Record<string, unknown>).maxCalls).toBe("number");
    expect(typeof (d.finalBudget as Record<string, unknown>).maxCalls).toBe("number");
    expect(d.routeAuthoritySource).toBe("lockedRouteFamily");
  });

  it("emits dg_budget_resolved with routeOverrideApplied=true for express sessions", async () => {
    getDGExecutionBudget("HIGH", "express", {
      sessionId: 1002,
      isDecisionSession: false,
    });
    await flushAsyncLogger();

    expect(logSessionEventMock).toHaveBeenCalledTimes(1);
    const [, , details] = logSessionEventMock.mock.calls[0];
    const d = details as Record<string, unknown>;
    expect(d.phase).toBe("DG");
    expect(d.lockedRouteFamily).toBe("express");
    expect(d.routeOverrideApplied).toBe(true);
  });

  it("emits conflictDetected=true when PAR lockedRouteFamily contradicts stale isDecisionSession", async () => {
    getDGExecutionBudget("HIGH", "personal_advisory_reflection", {
      sessionId: 1003,
      isDecisionSession: true,
      routeProfile: "decision_ethics_tradeoff",
    });
    await flushAsyncLogger();

    const [, , details] = logSessionEventMock.mock.calls[0];
    const d = details as Record<string, unknown>;
    expect(d.conflictDetected).toBe(true);
  });

  it("does NOT emit when sessionId is absent", async () => {
    getDGExecutionBudget("MEDIUM", "personal_advisory_reflection");
    await flushAsyncLogger();
    expect(logSessionEventMock).not.toHaveBeenCalled();
  });

  it("does NOT emit when sessionId is NaN", async () => {
    getDGExecutionBudget("MEDIUM", "personal_advisory_reflection", {
      sessionId: Number.NaN,
    });
    await flushAsyncLogger();
    expect(logSessionEventMock).not.toHaveBeenCalled();
  });

  it("emits for ethics session — authority source is lockedRouteFamily", async () => {
    getDGExecutionBudget("HIGH", "decision_ethics_tradeoff", {
      sessionId: 2001,
      isDecisionSession: true,
    });
    await flushAsyncLogger();

    expect(logSessionEventMock).toHaveBeenCalledTimes(1);
    const [, , details] = logSessionEventMock.mock.calls[0];
    const d = details as Record<string, unknown>;
    expect(d.lockedRouteFamily).toBe("decision_ethics_tradeoff");
    expect(d.routeAuthoritySource).toBe("lockedRouteFamily");
    expect(d.conflictDetected).toBe(false);
  });
});

// ─── 7. checkBudgetExceededWithResolvedBudget — enforcement integration ───────

describe("checkBudgetExceededWithResolvedBudget — DG enforcement integration", () => {
  it("returns exceeded=false when within the resolved PAR budget", () => {
    const budget = getDGExecutionBudget("HIGH", "personal_advisory_reflection");
    const result = checkBudgetExceededWithResolvedBudget(budget, "HIGH", 1, 1_000, false);
    expect(result).toEqual({ exceeded: false, reason: null });
  });

  it("returns exceeded=true when callCount exceeds resolved PAR budget", () => {
    const budget = getDGExecutionBudget("LOW", "personal_advisory_reflection");
    const result = checkBudgetExceededWithResolvedBudget(budget, "LOW", budget.maxCalls + 1, 1_000, false);
    expect(result.exceeded).toBe(true);
    expect(result.reason).toContain("Call budget exceeded");
    expect(result.reason).toContain("(DG-resolved)");
  });

  it("returns exceeded=true when time exceeds resolved budget", () => {
    const budget = getDGExecutionBudget("LOW", "personal_advisory_reflection");
    const result = checkBudgetExceededWithResolvedBudget(budget, "LOW", 0, budget.maxTimeMs + 1, false);
    expect(result.exceeded).toBe(true);
    expect(result.reason).toContain("Time budget exceeded");
    expect(result.reason).toContain("(DG-resolved");
  });

  it("express route uses EXPRESS_BUDGET_OVERRIDE and isExpressRoute=true skips ETA extension", () => {
    const budget = getDGExecutionBudget("HIGH", "express");
    expect(budget).toEqual(EXPRESS_BUDGET_OVERRIDE);
    // Well within express budget
    const result = checkBudgetExceededWithResolvedBudget(budget, "HIGH", 1, 1_000, true);
    expect(result.exceeded).toBe(false);
  });

  it("PAR session with stale routeProfile gets correct enforcement — tier budget drives check", () => {
    // Simulates a PAR session where isDecisionSession was stamped true pre-governor
    // lockedRouteFamily=personal_advisory_reflection overrides — budget is MEDIUM tier
    const budget = getDGExecutionBudget("MEDIUM", "personal_advisory_reflection", {
      isDecisionSession: true,
      routeProfile: "decision_ethics_tradeoff",
    });
    expect(budget).toEqual(TIER_BUDGETS.MEDIUM);

    // Within budget
    const within = checkBudgetExceededWithResolvedBudget(budget, "MEDIUM", 5, 10_000, false);
    expect(within.exceeded).toBe(false);

    // Exceeds call budget
    const exceeded = checkBudgetExceededWithResolvedBudget(budget, "MEDIUM", budget.maxCalls + 1, 10_000, false);
    expect(exceeded.exceeded).toBe(true);
    expect(exceeded.reason).toContain("MEDIUM tier");
  });

  it("ethics session enforcement uses tier budget (no regression)", () => {
    const budget = getDGExecutionBudget("HIGH", "decision_ethics_tradeoff", {
      isDecisionSession: true,
    });
    expect(budget).toEqual(TIER_BUDGETS.HIGH);

    const result = checkBudgetExceededWithResolvedBudget(budget, "HIGH", budget.maxCalls + 1, 1_000, false);
    expect(result.exceeded).toBe(true);
    expect(result.reason).toContain("HIGH tier");
    expect(result.reason).toContain("(DG-resolved)");
  });
});

// ─── 7. Route authority drift guard ──────────────────────────────────────────

describe("getDGExecutionBudget — route authority drift guard", () => {
  it("PAR session: routeProfile=decision_ethics_tradeoff, lockedRouteFamily=personal_advisory_reflection → PAR authority (tier budget), not express", () => {
    const budget = getDGExecutionBudget("HIGH", "personal_advisory_reflection", {
      sessionId: 3001,
      isDecisionSession: true,
      routeProfile: "decision_ethics_tradeoff",
    });
    // Must NOT use express shortcut (which would come from misreading routeProfile)
    expect(budget).not.toEqual(EXPRESS_BUDGET_OVERRIDE);
    // Must use the tier-based budget
    expect(budget).toEqual(TIER_BUDGETS.HIGH);
  });

  it("ethics session: routeProfile=personal_advisory_reflection, lockedRouteFamily=decision_ethics_tradeoff → ethics authority (tier budget)", () => {
    const budget = getDGExecutionBudget("HIGH", "decision_ethics_tradeoff", {
      sessionId: 3002,
      isDecisionSession: false,
      routeProfile: "personal_advisory_reflection",
    });
    // lockedRouteFamily=decision_ethics_tradeoff is authoritative — non-express, tier budget
    expect(budget).toEqual(TIER_BUDGETS.HIGH);
  });

  it("stale isDecisionSession=true cannot override lockedRouteFamily=personal_advisory_reflection — PAR gets tier budget", () => {
    const parBudget = getDGExecutionBudget("MEDIUM", "personal_advisory_reflection", {
      isDecisionSession: true,
    });
    const decisionBudget = getDGExecutionBudget("MEDIUM", "decision_ethics_tradeoff", {
      isDecisionSession: true,
    });
    // Both receive the MEDIUM tier budget — no special PAR cap exists
    expect(parBudget).toEqual(TIER_BUDGETS.MEDIUM);
    expect(decisionBudget).toEqual(TIER_BUDGETS.MEDIUM);
    // And they are equal to each other (no PAR-specific cap)
    expect(parBudget).toEqual(decisionBudget);
  });
});
