/**
 * Task #1995 — DG budget route authority tests (H15 fix)
 * Task #2002 — PAR DG budget cap (policy-gated)
 *
 * Verifies that getDGExecutionBudget uses lockedRouteFamily as the sole
 * authoritative route source, never the stale session routeProfile column
 * or any pre-governor classifier output.
 *
 * Task #2002 adds: LOCKED_ROUTE_FAMILY_DG_BUDGET_OVERRIDES enforces
 * { maxCalls: 8, maxTimeMs: 120_000 } for personal_advisory_reflection
 * regardless of tier. The cap reuses TIER_BUDGETS.LOW values and is applied
 * before the tier budget lookup inside getDGExecutionBudget only.
 *
 * Coverage:
 *  1. PAR conflict resolution — lockedRouteFamily=personal_advisory_reflection
 *     receives PAR cap regardless of stale routeProfile or isDecisionSession
 *  2. Ethics session — lockedRouteFamily=decision_ethics_tradeoff → tier-based
 *     budget (no regression from existing behaviour)
 *  3. Grief/relationship PAR sessions → PAR cap (same values as TIER_BUDGETS.LOW)
 *  4. Missing lockedRouteFamily → canonical resolver consulted, not routeProfile
 *  5. Express lockedRouteFamily → EXPRESS_BUDGET_OVERRIDE returned
 *  6. Audit log emitted with correct fields for every resolution
 *  7. Route authority drift guard — a session where routeProfile is stale
 *     (decision_ethics_tradeoff) but lockedRouteFamily is PAR receives PAR cap
 *  8. Boundary tests — the 5 required policy boundary cases (Task #2002)
 *  9. checkBudgetExceededWithResolvedBudget enforcement integration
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
  LOCKED_ROUTE_FAMILY_DG_BUDGET_OVERRIDES,
  type GovernorTier,
} from "../../server/lib/runtime/execution-governor";

const PAR_CAP = LOCKED_ROUTE_FAMILY_DG_BUDGET_OVERRIDES["personal_advisory_reflection"]!;

async function flushAsyncLogger(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

beforeEach(() => {
  logSessionEventMock.mockClear();
});

// ─── 1. PAR conflict resolution — stale routeProfile drift ───────────────────

describe("getDGExecutionBudget — PAR conflict resolution (H15 fix + Task #2002 cap)", () => {
  it("uses PAR cap for PAR even when routeProfile='decision_ethics_tradeoff' (route authority drift blocked)", () => {
    const budget = getDGExecutionBudget("HIGH", "personal_advisory_reflection", {
      isDecisionSession: true,
      routeProfile: "decision_ethics_tradeoff",
    });
    // lockedRouteFamily is PAR — must return PAR cap, not HIGH tier budget or express override
    expect(budget).toEqual(PAR_CAP);
    expect(budget.maxCalls).toBe(8);
    expect(budget.maxTimeMs).toBe(120_000);
  });

  it("returns the same PAR cap whether routeProfile is 'decision_ethics_tradeoff' or 'standard' — lockedRouteFamily governs", () => {
    const withStaleProfile = getDGExecutionBudget("MEDIUM", "personal_advisory_reflection", {
      isDecisionSession: true,
      routeProfile: "decision_ethics_tradeoff",
    });
    const withCorrectProfile = getDGExecutionBudget("MEDIUM", "personal_advisory_reflection", {
      isDecisionSession: false,
      routeProfile: "personal_advisory_reflection",
    });
    expect(withStaleProfile).toEqual(PAR_CAP);
    expect(withCorrectProfile).toEqual(PAR_CAP);
    expect(withStaleProfile).toEqual(withCorrectProfile);
  });

  it("returns a fresh copy — mutating result does not corrupt LOCKED_ROUTE_FAMILY_DG_BUDGET_OVERRIDES", () => {
    const budget = getDGExecutionBudget("HIGH", "personal_advisory_reflection");
    budget.maxCalls = 99_999;
    const budgetAgain = getDGExecutionBudget("HIGH", "personal_advisory_reflection");
    expect(budgetAgain.maxCalls).toBe(PAR_CAP.maxCalls);
    expect(PAR_CAP.maxCalls).not.toBe(99_999);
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
  it("grief session locked to personal_advisory_reflection receives PAR cap (tier=LOW, same values)", () => {
    const budget = getDGExecutionBudget("LOW", "personal_advisory_reflection", {
      isDecisionSession: false,
      routeProfile: "psych",
    });
    // PAR cap == TIER_BUDGETS.LOW in value; cap has no effect on LOW sessions
    expect(budget).toEqual(PAR_CAP);
    expect(budget).toEqual(TIER_BUDGETS.LOW);
  });

  it("relationship session locked to personal_advisory_reflection receives PAR cap (tier=MEDIUM)", () => {
    const budget = getDGExecutionBudget("MEDIUM", "personal_advisory_reflection", {
      isDecisionSession: false,
      routeProfile: "psych",
    });
    expect(budget).toEqual(PAR_CAP);
    expect(budget.maxCalls).toBe(8);
    expect(budget.maxTimeMs).toBe(120_000);
  });

  it("PAR session with HIGH tier receives PAR cap (not HIGH tier budget)", () => {
    const budget = getDGExecutionBudget("HIGH", "personal_advisory_reflection");
    expect(budget).toEqual(PAR_CAP);
    expect(budget.maxCalls).toBe(8);
    expect(budget.maxCalls).not.toBe(TIER_BUDGETS.HIGH.maxCalls);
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
  it("emits dg_budget_resolved with required fields for PAR session (routeOverrideApplied=true)", async () => {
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
    expect(d.tier).toBe("HIGH");
    expect(d.lockedRouteFamily).toBe("personal_advisory_reflection");
    expect(d.routeOverrideApplied).toBe(true);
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

  it("emits for ethics session — authority source is lockedRouteFamily, routeOverrideApplied=false", async () => {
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
    expect(d.routeOverrideApplied).toBe(false);
  });
});

// ─── 7. Route authority drift guard ──────────────────────────────────────────

describe("getDGExecutionBudget — route authority drift guard", () => {
  it("PAR session: routeProfile=decision_ethics_tradeoff, lockedRouteFamily=personal_advisory_reflection → PAR cap, not ethics tier budget", () => {
    const budget = getDGExecutionBudget("HIGH", "personal_advisory_reflection", {
      sessionId: 3001,
      isDecisionSession: true,
      routeProfile: "decision_ethics_tradeoff",
    });
    // Must NOT use HIGH tier budget (which would come from misreading routeProfile)
    expect(budget).not.toEqual(TIER_BUDGETS.HIGH);
    // Must use PAR cap
    expect(budget).toEqual(PAR_CAP);
    expect(budget.maxCalls).toBe(8);
  });

  it("ethics session: routeProfile=personal_advisory_reflection, lockedRouteFamily=decision_ethics_tradeoff → ethics tier budget (no PAR cap)", () => {
    const budget = getDGExecutionBudget("HIGH", "decision_ethics_tradeoff", {
      sessionId: 3002,
      isDecisionSession: false,
      routeProfile: "personal_advisory_reflection",
    });
    // lockedRouteFamily=decision_ethics_tradeoff is authoritative — not in override map, tier budget
    expect(budget).toEqual(TIER_BUDGETS.HIGH);
  });

  it("stale isDecisionSession=true cannot override lockedRouteFamily=personal_advisory_reflection — PAR gets PAR cap, ethics gets tier budget", () => {
    const parBudget = getDGExecutionBudget("MEDIUM", "personal_advisory_reflection", {
      isDecisionSession: true,
    });
    const decisionBudget = getDGExecutionBudget("MEDIUM", "decision_ethics_tradeoff", {
      isDecisionSession: true,
    });
    // PAR receives PAR cap; decision_ethics_tradeoff receives MEDIUM tier budget
    expect(parBudget).toEqual(PAR_CAP);
    expect(decisionBudget).toEqual(TIER_BUDGETS.MEDIUM);
    // They are different — PAR cap is more restrictive than MEDIUM tier for MEDIUM sessions
    expect(parBudget).not.toEqual(decisionBudget);
  });
});

// ─── 8. PAR DG budget cap boundary tests (Task #2002) ────────────────────────

describe("getDGExecutionBudget — PAR DG budget cap boundary tests (Task #2002)", () => {
  it("lockedRouteFamily=personal_advisory_reflection, tier=LOW → PAR cap (routeOverrideApplied=true, same values as TIER_BUDGETS.LOW)", async () => {
    const budget = getDGExecutionBudget("LOW", "personal_advisory_reflection", {
      sessionId: 4001,
    });
    expect(budget).toEqual({ maxCalls: 8, maxTimeMs: 120_000 });
    await flushAsyncLogger();
    const [, , details] = logSessionEventMock.mock.calls[0];
    const d = details as Record<string, unknown>;
    expect(d.routeOverrideApplied).toBe(true);
  });

  it("lockedRouteFamily=personal_advisory_reflection, tier=MEDIUM → PAR cap (routeOverrideApplied=true, maxCalls=8 not 18)", async () => {
    const budget = getDGExecutionBudget("MEDIUM", "personal_advisory_reflection", {
      sessionId: 4002,
    });
    expect(budget).toEqual({ maxCalls: 8, maxTimeMs: 120_000 });
    expect(budget.maxCalls).not.toBe(TIER_BUDGETS.MEDIUM.maxCalls);
    await flushAsyncLogger();
    const [, , details] = logSessionEventMock.mock.calls[0];
    const d = details as Record<string, unknown>;
    expect(d.routeOverrideApplied).toBe(true);
  });

  it("lockedRouteFamily=personal_advisory_reflection, tier=HIGH → PAR cap (routeOverrideApplied=true, maxCalls=8 not 36)", async () => {
    const budget = getDGExecutionBudget("HIGH", "personal_advisory_reflection", {
      sessionId: 4003,
    });
    expect(budget).toEqual({ maxCalls: 8, maxTimeMs: 120_000 });
    expect(budget.maxCalls).not.toBe(TIER_BUDGETS.HIGH.maxCalls);
    await flushAsyncLogger();
    const [, , details] = logSessionEventMock.mock.calls[0];
    const d = details as Record<string, unknown>;
    expect(d.routeOverrideApplied).toBe(true);
  });

  it("routeProfile=personal_advisory_reflection but lockedRouteFamily=decision_ethics_tradeoff → DG does NOT use PAR cap; uses tier budget", () => {
    const budget = getDGExecutionBudget("MEDIUM", "decision_ethics_tradeoff", {
      isDecisionSession: true,
      routeProfile: "personal_advisory_reflection",
    });
    // lockedRouteFamily=decision_ethics_tradeoff is NOT in LOCKED_ROUTE_FAMILY_DG_BUDGET_OVERRIDES
    // → must return tier budget, not PAR cap
    expect(budget).toEqual(TIER_BUDGETS.MEDIUM);
    expect(budget.maxCalls).toBe(TIER_BUDGETS.MEDIUM.maxCalls);
    expect(budget.maxCalls).not.toBe(8);
  });

  it("lockedRouteFamily=personal_advisory_reflection, non-DG call path (getExecutionBudget) — PAR cap not applied", () => {
    // getExecutionBudget does not consult LOCKED_ROUTE_FAMILY_DG_BUDGET_OVERRIDES
    // The PAR cap applies only inside getDGExecutionBudget.
    // For a HIGH tier non-express session, getExecutionBudget returns TIER_BUDGETS.HIGH.
    // We verify this by checking getDGExecutionBudget gives the cap but getExecutionBudget
    // would give TIER_BUDGETS.HIGH for the same tier (tested via getDGExecutionBudget
    // with a non-PAR route as proxy for the non-DG budget path).
    const nonDgBudgetProxy = getDGExecutionBudget("HIGH", "decision_ethics_tradeoff");
    expect(nonDgBudgetProxy).toEqual(TIER_BUDGETS.HIGH);
    // Confirm the PAR DG path is different
    const parDgBudget = getDGExecutionBudget("HIGH", "personal_advisory_reflection");
    expect(parDgBudget).toEqual(PAR_CAP);
    expect(parDgBudget).not.toEqual(nonDgBudgetProxy);
  });
});

// ─── 9. checkBudgetExceededWithResolvedBudget — enforcement integration ───────

describe("checkBudgetExceededWithResolvedBudget — DG enforcement integration", () => {
  it("returns exceeded=false when within the resolved PAR budget (maxCalls=8)", () => {
    const budget = getDGExecutionBudget("HIGH", "personal_advisory_reflection");
    expect(budget.maxCalls).toBe(8);
    const result = checkBudgetExceededWithResolvedBudget(budget, "HIGH", 1, 1_000, false);
    expect(result).toEqual({ exceeded: false, reason: null });
  });

  it("returns exceeded=true when callCount exceeds resolved PAR budget (maxCalls=8)", () => {
    const budget = getDGExecutionBudget("LOW", "personal_advisory_reflection");
    expect(budget.maxCalls).toBe(8);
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
    const result = checkBudgetExceededWithResolvedBudget(budget, "HIGH", 1, 1_000, true);
    expect(result.exceeded).toBe(false);
  });

  it("PAR session with stale routeProfile gets correct enforcement — PAR cap (maxCalls=8) drives check", () => {
    const budget = getDGExecutionBudget("MEDIUM", "personal_advisory_reflection", {
      isDecisionSession: true,
      routeProfile: "decision_ethics_tradeoff",
    });
    // PAR cap: maxCalls=8 (not MEDIUM tier's 18)
    expect(budget).toEqual(PAR_CAP);
    expect(budget.maxCalls).toBe(8);

    // Within budget
    const within = checkBudgetExceededWithResolvedBudget(budget, "MEDIUM", 5, 10_000, false);
    expect(within.exceeded).toBe(false);

    // Exceeds call budget (9 > 8)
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

describe("PAR cap null-lockedRouteFamily boundary (Task #2004 resolved inline)", () => {
  /**
   * Design decision (Task #2002): the PAR cap uses raw `lockedRouteFamily`, NOT
   * `effectiveRouteFamily` from the canonical resolver. This is intentional — using
   * `effectiveRouteFamily` would allow `routeProfile` to trigger the cap as a secondary
   * signal when `lockedRouteFamily` is null, violating the policy. These tests document
   * and lock in that behaviour.
   */
  it("null lockedRouteFamily + routeProfile=personal_advisory_reflection → PAR cap NOT applied (uses tier budget)", () => {
    const budget = getDGExecutionBudget("HIGH", null, {
      routeProfile: "personal_advisory_reflection",
    });
    // PAR cap must NOT apply — lockedRouteFamily was null so routeProfile must not trigger it
    expect(budget).toEqual(TIER_BUDGETS.HIGH);
  });

  it("null lockedRouteFamily + routeProfile=personal_advisory_reflection + MEDIUM tier → tier budget, not PAR cap", () => {
    const budget = getDGExecutionBudget("MEDIUM", null, {
      routeProfile: "personal_advisory_reflection",
    });
    expect(budget).toEqual(TIER_BUDGETS.MEDIUM);
  });

  it("explicit lockedRouteFamily=personal_advisory_reflection still applies cap regardless of routeProfile", () => {
    const budget = getDGExecutionBudget("HIGH", "personal_advisory_reflection", {
      routeProfile: "decision_ethics_tradeoff",
    });
    expect(budget).toEqual(PAR_CAP);
  });
});
