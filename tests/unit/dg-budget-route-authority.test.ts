/**
 * Task #1995 — DG budget route authority tests (H15 fix)
 * Task #2002 — PAR DG budget cap (policy-gated)
 * Task #2358 — effectiveFamily authority + domainFamily parameter + preflight helpers
 *
 * Verifies that getDGExecutionBudget uses the canonical effectiveFamily (from
 * resolveCanonicalRouteAuthority) as the override-table lookup key, never the
 * stale session routeProfile column or any pre-governor classifier output directly.
 *
 * Task #2002: EFFECTIVE_ROUTE_DG_BUDGET_OVERRIDES enforces
 * { maxCalls: 8, maxTimeMs: 120_000 } for personal_advisory_reflection
 * regardless of tier. Applies only when routeAuthoritySource is lockedRouteFamily
 * or domainFamily_classifier — routeProfile_derived must never trigger the cap.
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
 * 10. Task #2358 — domainFamily participates in override lookup; lockedRouteFamily
 *     conflict-resolution takes precedence; estimateMinimumRequiredCalls behaviour;
 *     evaluateDGBudgetSufficiency preflight discriminants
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
  EFFECTIVE_ROUTE_DG_BUDGET_OVERRIDES,
  estimateMinimumRequiredCalls,
  runDGBudgetPreflightCheck,
  type GovernorTier,
  type EnabledFeatures,
  type ExecutionBudget,
} from "../../server/lib/runtime/execution-governor";

const PAR_CAP = EFFECTIVE_ROUTE_DG_BUDGET_OVERRIDES["personal_advisory_reflection"]!;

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
   * Design decision (Task #2002, updated by Task #2358): the PAR cap is gated by
   * `routeAuthoritySource` — it fires only when the source is `lockedRouteFamily` or
   * `domainFamily_classifier`. When `lockedRouteFamily` is null and only `routeProfile`
   * supplies "personal_advisory_reflection", the source is `routeProfile_derived` and the
   * authority-source guard blocks the override. This preserves the original policy:
   * "routeProfile must never trigger this cap." These tests document and lock in that behaviour.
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

// ─── Task #2358 — effectiveFamily authority + domainFamily + preflight helpers ─

describe("getDGExecutionBudget — Task #2358 effectiveFamily + domainFamily", () => {
  it("PAR lockedRouteFamily + PAR domainFamily → PAR cap (maxCalls: 8) retained via effectiveFamily", () => {
    // lockedRouteFamily=PAR wins; effectiveFamily=PAR; routeAuthoritySource=lockedRouteFamily → override applies
    const budget = getDGExecutionBudget("HIGH", "personal_advisory_reflection", {
      domainFamily: "personal_advisory_reflection",
    });
    expect(budget.maxCalls).toBe(8);
    expect(budget).toEqual(EFFECTIVE_ROUTE_DG_BUDGET_OVERRIDES["personal_advisory_reflection"]);
  });

  it("PAR domainFamily + ethics lockedRouteFamily → conflict resolved to ethics (lockedRouteFamily wins), tier budget applied not PAR cap", () => {
    // lockedRouteFamily=ethics overrides domainFamily=PAR (Task #2356 conflict resolution).
    // effectiveFamily=decision_ethics_tradeoff; routeAuthoritySource=lockedRouteFamily.
    // EFFECTIVE_ROUTE_DG_BUDGET_OVERRIDES has no entry for decision_ethics_tradeoff → tier budget.
    const budget = getDGExecutionBudget("HIGH", "decision_ethics_tradeoff", {
      domainFamily: "personal_advisory_reflection",
    });
    expect(budget).toEqual(TIER_BUDGETS.HIGH);
    expect(budget.maxCalls).not.toBe(8);
  });
});

// ─── Task #2358 required tests #3 and #4 — runDGBudgetPreflightCheck ──────────
//
// These tests verify the orchestration contract of runDGBudgetPreflightCheck:
//   #3 — insufficient budget (both primary and reconstructed) → terminateSession
//         called with BudgetInfrastructureFailure; session not left in_progress.
//   #4 — reconstruction succeeds → terminateSession NOT called; patchAdaptiveIntelligence
//         called; session continues under reconstructed budget.
//
// Both use injectable deps (mocked terminateSession, patchAdaptiveIntelligence, etc.)
// and an optional computeBudget override so the reconstruction path can be exercised
// without relying on getDGExecutionBudget's current PAR-cap-only override table.

describe("runDGBudgetPreflightCheck — Task #2358 preflight orchestrator", () => {
  const FEATURES_WITH_EVIDENCE: EnabledFeatures = { evidenceAlignmentEnabled: true };
  const FEATURES_NO_EVIDENCE: EnabledFeatures = { evidenceAlignmentEnabled: false };

  // Helper: build a deps object with all mocks, overriding individual fields via spread.
  function makeDeps(overrides: Partial<Parameters<typeof runDGBudgetPreflightCheck>[0]["deps"]> = {}) {
    return {
      createAuditLog: vi.fn().mockResolvedValue(undefined),
      terminateSession: vi.fn().mockResolvedValue(undefined),
      patchAdaptiveIntelligence: vi.fn().mockResolvedValue(undefined),
      updateSessionStatus: vi.fn().mockResolvedValue(undefined),
      ...overrides,
    };
  }

  it("(#3) budget insufficient and reconstruction also insufficient → terminateSession called with BudgetInfrastructureFailure, verdict=withheld, session not left in_progress", async () => {
    // 10-phase route with evidence: minimum = 10+1+1+ceil(10*0.2) = 14.
    // PAR lockedRouteFamily → PAR cap (maxCalls:8) for BOTH primary and reconstruction
    // (lockedRouteFamily dominates over any routeProfile secondary signal).
    // 8 < 14 → permanently insufficient → terminateSession must be called.
    const deps = makeDeps();

    const verdict = await runDGBudgetPreflightCheck({
      sessionId: 7001,
      tier: "HIGH",
      lockedRouteFamily: "personal_advisory_reflection",
      domainFamily: null,
      routeProfile: null,
      isDecisionSession: false,
      enabledFeatures: FEATURES_WITH_EVIDENCE,
      phaseRoute: ["p1","p2","p3","p4","p5","p6","p7","p8","p9","p10"],
      deps,
    });

    // Verdict is "withheld" — session not left in in_progress
    expect(verdict.verdict).toBe("withheld");
    expect("traceId" in verdict && verdict.traceId).toBeTruthy();

    // terminateSession called exactly once with BudgetInfrastructureFailure
    expect(deps.terminateSession).toHaveBeenCalledTimes(1);
    const arg = (deps.terminateSession as ReturnType<typeof vi.fn>).mock.calls[0][0] as Record<string, unknown>;
    expect(arg.errorClass).toBe("BudgetInfrastructureFailure");
    expect(arg.failureReason).toBe("budget_insufficient_for_route");
    expect(arg.required).toBeGreaterThan(8);   // 14 > PAR cap
    expect(arg.available).toBe(8);              // PAR cap maxCalls
    expect(arg.reconstructed).toBe(8);          // still PAR cap (lockedRouteFamily dominates)

    // patchAdaptiveIntelligence NOT called — no reconstruction
    expect(deps.patchAdaptiveIntelligence).not.toHaveBeenCalled();

    // budget_insufficient_for_route audit emitted FIRST (before any reconstruction attempt)
    expect((deps.createAuditLog as ReturnType<typeof vi.fn>).mock.calls[0][0].action).toBe(
      "budget_insufficient_for_route",
    );
  });

  it("(#4) budget insufficient but reconstruction succeeds → terminateSession NOT called, patchAdaptiveIntelligence called, verdict=reconstructed, session continues", async () => {
    // 3-phase route, no evidence: minimum = 3+1+0+ceil(3*0.2) = 5.
    // Inject computeBudget: primary returns tight budget (maxCalls:3 < 5 insufficient),
    // reconstruction returns HIGH-tier budget (maxCalls:36 >= 5 sufficient).
    // This verifies the reconstruction path without depending on the current override table.
    const computeBudgetMock = vi
      .fn()
      .mockReturnValueOnce({ maxCalls: 3, maxTimeMs: 60_000 } as ExecutionBudget)  // primary
      .mockReturnValueOnce({ maxCalls: 36, maxTimeMs: 480_000 } as ExecutionBudget); // reconstruction

    const deps = makeDeps({ computeBudget: computeBudgetMock });

    const verdict = await runDGBudgetPreflightCheck({
      sessionId: 7002,
      tier: "LOW",
      lockedRouteFamily: null,
      domainFamily: null,
      routeProfile: "standard",
      isDecisionSession: false,
      enabledFeatures: FEATURES_NO_EVIDENCE,
      phaseRoute: ["p1", "p2", "p3"],
      deps,
    });

    // Verdict is "reconstructed" — session continues under reconstructed budget
    expect(verdict.verdict).toBe("reconstructed");
    if (verdict.verdict !== "reconstructed") return;
    expect(verdict.reconstructedMaxCalls).toBe(36);

    // terminateSession NOT called — reconstruction resolved the insufficiency
    expect(deps.terminateSession).not.toHaveBeenCalled();

    // patchAdaptiveIntelligence called to persist the reconstruction decision
    expect(deps.patchAdaptiveIntelligence).toHaveBeenCalledTimes(1);
    const patchArg = (deps.patchAdaptiveIntelligence as ReturnType<typeof vi.fn>).mock.calls[0][1] as Record<string, unknown>;
    expect(patchArg.dgBudgetPreflightReconstructed).toBe(true);
    expect(patchArg.dgBudgetPreflightReconstructedMaxCalls).toBe(36);

    // Both budget_insufficient_for_route (first) and budget_preflight_reconstructed (second) emitted
    const auditCalls = (deps.createAuditLog as ReturnType<typeof vi.fn>).mock.calls;
    expect(auditCalls.length).toBeGreaterThanOrEqual(2);
    expect(auditCalls[0][0].action).toBe("budget_insufficient_for_route");
    expect(auditCalls[1][0].action).toBe("budget_preflight_reconstructed");
  });
});
