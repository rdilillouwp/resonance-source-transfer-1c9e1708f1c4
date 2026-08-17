/**
 * psych-shadow-budget-guard.test.ts
 *
 * Regression coverage for the psych-shadow-lock + sealed-plan authority fixes
 * that corrected the false budget-insufficient-for-route terminations on the
 * fp-biz-01, fp-rel-01, and fp-grief-01 official-benchmark pilot fixtures.
 *
 * Root cause: sessions with lockedRouteFamily=personal_advisory_reflection set
 * by a read-only shadow-capability assessment (no psych phases actually added
 * to the execution plan) were incorrectly killed by the PAR DG budget cap
 * (maxCalls=8) before any phase executed, leaving zero phase_passed events
 * and causing invalid_model_attribution in the benchmark collector.
 *
 * Three correctness axes verified here:
 *  1. Shadow-only lock   — PAR cap skipped, preflight returns "pass"
 *  2. Genuine PAR lock   — PAR cap still applies, preflight withholds when needed
 *  3. Sealed plan budget — plan's raised budgetAllocation.maxCalls is authoritative;
 *     sessions approved at plan-seal time are never false-killed at preflight
 */

import { describe, it, expect, vi } from "vitest";
import {
  runDGBudgetPreflightCheck,
} from "../../server/lib/runtime/execution-governor";
import type { DGBudgetPreflightParams } from "../../server/lib/runtime/execution-governor";
import type { ExecutionBudget } from "../../server/lib/runtime/types";

// ── Shared helpers ────────────────────────────────────────────────────────────

/** Minimal phase route that exceeds the PAR cap (maxCalls=8) so the preflight
 *  would terminate the session if the PAR cap were applied. */
const LONG_PAR_ROUTE = [
  "phase_1","phase_2","phase_3","phase_4","phase_5",
  "phase_6","phase_9","phase_10","phase_11","phase_13",
  "phase_14","phase_15","phase_16","phase_17","phase_18",
  "phase_19","phase_20","phase_21","phase_22","phase_23",
  "phase_24","psych_1","psych_2","psych_3","synthesis",
];

/** Phase route that fits inside the PAR cap (≤8 phases + overhead). */
const SHORT_PAR_ROUTE = ["phase_1","phase_2","phase_3","synthesis"];

function makeDeps(overrides: Partial<DGBudgetPreflightParams["deps"]> = {}): DGBudgetPreflightParams["deps"] {
  return {
    createAuditLog: vi.fn().mockResolvedValue(undefined),
    terminateSession: vi.fn().mockResolvedValue(undefined),
    patchAdaptiveIntelligence: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

/** Real getDGExecutionBudget — return the tier budget directly so tests don't
 *  depend on the full governor implementation detail.  We inject a stub only
 *  when testing the bypass paths. */
function makeComputeBudget(maxCalls: number): (
  tier: string,
  family: string | null | undefined,
  opts?: Record<string, unknown>,
) => ExecutionBudget {
  return () => ({
    maxCalls,
    maxTimeMs: 600_000,
    source: "tier_budget" as const,
    synthesisCallsReserved: 2,
    protectedRepairCallsReserved: 2,
    raisedForFeasibility: false,
  });
}

// ── 1. Shadow-only lock bypass ─────────────────────────────────────────────

describe("runDGBudgetPreflightCheck — shadow-only psych lock", () => {
  it("returns 'pass' when psychShadowOnlyLock=true even though PAR cap < required minimum", async () => {
    // MEDIUM tier gives ~18 calls; that's enough for LONG_PAR_ROUTE's mandatory phases
    // once the PAR cap (8) is bypassed via psychShadowOnlyLock.
    const deps = makeDeps();
    const result = await runDGBudgetPreflightCheck({
      sessionId: 9001,
      tier: "MEDIUM",
      lockedRouteFamily: "personal_advisory_reflection",
      domainFamily: null,
      routeProfile: null,
      isDecisionSession: false,
      enabledFeatures: { evidenceAlignmentEnabled: false },
      phaseRoute: SHORT_PAR_ROUTE, // short enough that MEDIUM tier (18) covers it
      psychShadowOnlyLock: true,
      deps: {
        ...deps,
        computeBudget: makeComputeBudget(18), // MEDIUM tier after bypassing PAR cap
      },
    } satisfies DGBudgetPreflightParams);

    expect(result.verdict).toBe("pass");
    expect(deps.terminateSession).not.toHaveBeenCalled();
  });

  it("emits dg_budget_preflight_bypass audit event with bypassReason=psych_shadow_only_lock", async () => {
    const createAuditLog = vi.fn().mockResolvedValue(undefined);
    await runDGBudgetPreflightCheck({
      sessionId: 9002,
      tier: "MEDIUM",
      lockedRouteFamily: "personal_advisory_reflection",
      domainFamily: null,
      routeProfile: null,
      isDecisionSession: false,
      enabledFeatures: { evidenceAlignmentEnabled: false },
      phaseRoute: SHORT_PAR_ROUTE,
      psychShadowOnlyLock: true,
      deps: {
        createAuditLog,
        terminateSession: vi.fn().mockResolvedValue(undefined),
        patchAdaptiveIntelligence: vi.fn().mockResolvedValue(undefined),
        computeBudget: makeComputeBudget(18),
      },
    });

    const bypassCall = (createAuditLog.mock.calls as Array<[{ action: string; details: Record<string, unknown> }]>)
      .find(([a]) => a.action === "dg_budget_preflight_bypass");
    expect(bypassCall).toBeDefined();
    expect(bypassCall?.[0].details.bypassReason).toBe("psych_shadow_only_lock");
    expect(bypassCall?.[0].details.psychShadowOnlyLock).toBe(true);
  });

  it("does NOT bypass for non-PAR lockedRouteFamily even with psychShadowOnlyLock=true", async () => {
    // lockedRouteFamily=decision_ethics_tradeoff — flag must be ignored
    const terminateSession = vi.fn().mockResolvedValue(undefined);
    const result = await runDGBudgetPreflightCheck({
      sessionId: 9003,
      tier: "LOW",
      lockedRouteFamily: "decision_ethics_tradeoff",
      domainFamily: null,
      routeProfile: null,
      isDecisionSession: true,
      enabledFeatures: { evidenceAlignmentEnabled: false },
      phaseRoute: LONG_PAR_ROUTE, // exceeds LOW (8) budget
      psychShadowOnlyLock: true, // flag set but irrelevant for non-PAR
      deps: {
        createAuditLog: vi.fn().mockResolvedValue(undefined),
        terminateSession,
        patchAdaptiveIntelligence: vi.fn().mockResolvedValue(undefined),
        computeBudget: makeComputeBudget(8), // LOW tier — insufficient for LONG_PAR_ROUTE
      },
    });

    // Should NOT bypass — lockedRouteFamily is not PAR
    expect(result.verdict).toBe("withheld");
    expect(terminateSession).toHaveBeenCalled();
  });
});

// ── 2. Genuine PAR lock — cap still enforced ──────────────────────────────

describe("runDGBudgetPreflightCheck — genuine PAR lock enforcement", () => {
  it("returns 'withheld' for genuine PAR session with budget < minimum and no bypass flags", async () => {
    const terminateSession = vi.fn().mockResolvedValue(undefined);
    const result = await runDGBudgetPreflightCheck({
      sessionId: 9010,
      tier: "LOW",
      lockedRouteFamily: "personal_advisory_reflection",
      domainFamily: null,
      routeProfile: null,
      isDecisionSession: false,
      enabledFeatures: { evidenceAlignmentEnabled: false },
      phaseRoute: LONG_PAR_ROUTE, // exceeds LOW (8) budget
      psychShadowOnlyLock: false, // explicit: genuine lock
      deps: {
        createAuditLog: vi.fn().mockResolvedValue(undefined),
        terminateSession,
        patchAdaptiveIntelligence: vi.fn().mockResolvedValue(undefined),
        computeBudget: makeComputeBudget(8), // PAR cap — insufficient
      },
    });

    expect(result.verdict).toBe("withheld");
    expect(terminateSession).toHaveBeenCalledOnce();
  });

  it("returns 'pass' for genuine PAR session that fits within budget", async () => {
    const terminateSession = vi.fn().mockResolvedValue(undefined);
    const result = await runDGBudgetPreflightCheck({
      sessionId: 9011,
      tier: "LOW",
      lockedRouteFamily: "personal_advisory_reflection",
      domainFamily: null,
      routeProfile: null,
      isDecisionSession: false,
      enabledFeatures: { evidenceAlignmentEnabled: false },
      phaseRoute: SHORT_PAR_ROUTE, // fits inside LOW (8) budget
      psychShadowOnlyLock: false,
      deps: {
        createAuditLog: vi.fn().mockResolvedValue(undefined),
        terminateSession,
        patchAdaptiveIntelligence: vi.fn().mockResolvedValue(undefined),
        computeBudget: makeComputeBudget(8),
      },
    });

    expect(result.verdict).toBe("pass");
    expect(terminateSession).not.toHaveBeenCalled();
  });

  it("does NOT emit dg_budget_preflight_bypass when no bypass is applied", async () => {
    const createAuditLog = vi.fn().mockResolvedValue(undefined);
    await runDGBudgetPreflightCheck({
      sessionId: 9012,
      tier: "LOW",
      lockedRouteFamily: "personal_advisory_reflection",
      domainFamily: null,
      routeProfile: null,
      isDecisionSession: false,
      enabledFeatures: { evidenceAlignmentEnabled: false },
      phaseRoute: SHORT_PAR_ROUTE,
      // no bypass flags
      deps: {
        createAuditLog,
        terminateSession: vi.fn().mockResolvedValue(undefined),
        patchAdaptiveIntelligence: vi.fn().mockResolvedValue(undefined),
        computeBudget: makeComputeBudget(8),
      },
    });

    const bypassCall = (createAuditLog.mock.calls as Array<[{ action: string }]>)
      .find(([a]) => a.action === "dg_budget_preflight_bypass");
    expect(bypassCall).toBeUndefined();
  });
});

// ── 3. Sealed plan budget authority ───────────────────────────────────────

describe("runDGBudgetPreflightCheck — sealed plan budget is authoritative", () => {
  it("returns 'pass' when sealedPlanMaxCalls covers the route minimum even if tier cap does not", async () => {
    // Scenario: fp-rel-01 / fp-grief-01 style — genuine PAR, 25-phase route,
    // plan raised budget from 8 → 32 during buildAndSealExecutionPlan.
    // The PAR cap (8) is far below the route minimum; the plan max (32) covers it.
    const terminateSession = vi.fn().mockResolvedValue(undefined);
    const result = await runDGBudgetPreflightCheck({
      sessionId: 9020,
      tier: "MEDIUM",
      lockedRouteFamily: "personal_advisory_reflection",
      domainFamily: null,
      routeProfile: null,
      isDecisionSession: false,
      enabledFeatures: { evidenceAlignmentEnabled: false },
      phaseRoute: LONG_PAR_ROUTE,
      psychShadowOnlyLock: false,  // genuine lock
      sealedPlanMaxCalls: 32,      // plan raised the budget
      deps: {
        createAuditLog: vi.fn().mockResolvedValue(undefined),
        terminateSession,
        patchAdaptiveIntelligence: vi.fn().mockResolvedValue(undefined),
        computeBudget: makeComputeBudget(8), // PAR cap — insufficient on its own
      },
    });

    expect(result.verdict).toBe("pass");
    expect(terminateSession).not.toHaveBeenCalled();
  });

  it("emits dg_budget_preflight_bypass with bypassReason=sealed_plan_authoritative", async () => {
    const createAuditLog = vi.fn().mockResolvedValue(undefined);
    await runDGBudgetPreflightCheck({
      sessionId: 9021,
      tier: "MEDIUM",
      lockedRouteFamily: "personal_advisory_reflection",
      domainFamily: null,
      routeProfile: null,
      isDecisionSession: false,
      enabledFeatures: { evidenceAlignmentEnabled: false },
      phaseRoute: LONG_PAR_ROUTE,
      psychShadowOnlyLock: false,
      sealedPlanMaxCalls: 32,
      deps: {
        createAuditLog,
        terminateSession: vi.fn().mockResolvedValue(undefined),
        patchAdaptiveIntelligence: vi.fn().mockResolvedValue(undefined),
        computeBudget: makeComputeBudget(8),
      },
    });

    const bypassCall = (createAuditLog.mock.calls as Array<[{ action: string; details: Record<string, unknown> }]>)
      .find(([a]) => a.action === "dg_budget_preflight_bypass");
    expect(bypassCall).toBeDefined();
    expect(bypassCall?.[0].details.bypassReason).toBe("sealed_plan_authoritative");
    expect(bypassCall?.[0].details.sealedPlanMaxCalls).toBe(32);
  });

  it("still withholds when sealedPlanMaxCalls is present but below the route minimum", async () => {
    // A sealed plan with an insufficient budget should still terminate — the plan
    // may have been sealed for a shorter route that later expanded.
    const terminateSession = vi.fn().mockResolvedValue(undefined);
    const result = await runDGBudgetPreflightCheck({
      sessionId: 9022,
      tier: "LOW",
      lockedRouteFamily: null,
      domainFamily: null,
      routeProfile: null,
      isDecisionSession: false,
      enabledFeatures: { evidenceAlignmentEnabled: false },
      phaseRoute: LONG_PAR_ROUTE,
      sealedPlanMaxCalls: 5, // way too low
      deps: {
        createAuditLog: vi.fn().mockResolvedValue(undefined),
        terminateSession,
        patchAdaptiveIntelligence: vi.fn().mockResolvedValue(undefined),
        computeBudget: makeComputeBudget(5),
      },
    });

    expect(result.verdict).toBe("withheld");
    expect(terminateSession).toHaveBeenCalled();
  });

  it("ignores sealedPlanMaxCalls=0 or null", async () => {
    const terminateSession = vi.fn().mockResolvedValue(undefined);
    const result = await runDGBudgetPreflightCheck({
      sessionId: 9023,
      tier: "LOW",
      lockedRouteFamily: null,
      domainFamily: null,
      routeProfile: null,
      isDecisionSession: false,
      enabledFeatures: { evidenceAlignmentEnabled: false },
      phaseRoute: LONG_PAR_ROUTE,
      sealedPlanMaxCalls: null, // absent
      deps: {
        createAuditLog: vi.fn().mockResolvedValue(undefined),
        terminateSession,
        patchAdaptiveIntelligence: vi.fn().mockResolvedValue(undefined),
        computeBudget: makeComputeBudget(5), // insufficient
      },
    });

    expect(result.verdict).toBe("withheld");
  });
});

// ── 4. Combined: shadow lock + sealed plan ────────────────────────────────

describe("runDGBudgetPreflightCheck — combined bypass signals", () => {
  it("passes when both psychShadowOnlyLock and sealedPlanMaxCalls are set (session-2968 shape)", async () => {
    // Session 2968: lockedRouteFamily=PAR (shadow), DB routeFamily=decision_ethics_tradeoff,
    // plan sealed with PAR cap (8 → raised to cover mandatory phases).
    const terminateSession = vi.fn().mockResolvedValue(undefined);
    const result = await runDGBudgetPreflightCheck({
      sessionId: 9030,
      tier: "MEDIUM",
      lockedRouteFamily: "personal_advisory_reflection",
      domainFamily: null,
      routeProfile: null,
      isDecisionSession: false,
      enabledFeatures: { evidenceAlignmentEnabled: false },
      phaseRoute: SHORT_PAR_ROUTE,
      psychShadowOnlyLock: true,
      sealedPlanMaxCalls: 10, // plan raised budget above the PAR cap
      deps: {
        createAuditLog: vi.fn().mockResolvedValue(undefined),
        terminateSession,
        patchAdaptiveIntelligence: vi.fn().mockResolvedValue(undefined),
        computeBudget: makeComputeBudget(18), // MEDIUM tier after shadow bypass
      },
    });

    expect(result.verdict).toBe("pass");
    expect(terminateSession).not.toHaveBeenCalled();
  });
});

// ── 5. terminateSession failure propagates withheld verdict ───────────────

describe("runDGBudgetPreflightCheck — terminateSession error handling", () => {
  it("returns 'withheld' even when terminateSession throws", async () => {
    const result = await runDGBudgetPreflightCheck({
      sessionId: 9040,
      tier: "LOW",
      lockedRouteFamily: "personal_advisory_reflection",
      domainFamily: null,
      routeProfile: null,
      isDecisionSession: false,
      enabledFeatures: { evidenceAlignmentEnabled: false },
      phaseRoute: LONG_PAR_ROUTE,
      psychShadowOnlyLock: false,
      deps: {
        createAuditLog: vi.fn().mockResolvedValue(undefined),
        terminateSession: vi.fn().mockRejectedValue(new Error("CPA-V1: no canonicalPublicationDecisionId")),
        patchAdaptiveIntelligence: vi.fn().mockResolvedValue(undefined),
        computeBudget: makeComputeBudget(8), // insufficient
      },
    });

    // Must still return withheld — never throw out of runDGBudgetPreflightCheck
    expect(result.verdict).toBe("withheld");
  });
});
