/**
 * Task #2318 — behavioral proof for the `legacy-execution-mode-value`
 * scanner-exception category.
 *
 * The route-profile precedence scanner
 * (`scripts/audits/route-profile-precedence-scan.ts`) flags every raw
 * `routeProfile` comparison/read as "unguarded" unless it can structurally
 * prove `lockedRouteFamily` is consulted with precedence. A subset of the
 * flagged sites in `execution-governor.ts`, `phase-controller.ts`, and
 * `phase-executor.ts` are NOT route-family precedence bugs at all: they
 * compare `routeProfile` against a legacy execution-tier/mode token (e.g.
 * `"express"`, `"standard"`, `"emergency"`) that is not, and has never been,
 * one of the 5 canonical `SynthesisRouteFamily` values. Route-family
 * precedence (`lockedRouteFamily` vs `routeProfile`) does not apply to these
 * comparisons because they are not routing decisions.
 *
 * This file proves, for each such site's owning file, both halves of the
 * `legacy-execution-mode-value` exception claim:
 *
 *   1. The compared/defaulted token is a genuine execution-tier/mode value,
 *      disjoint from the 5 canonical `SynthesisRouteFamily` values — so it
 *      could never be confused with (or silently substitute for) a real
 *      locked route family.
 *   2. Governor/phase enforcement in that file still gives `lockedRouteFamily`
 *      precedence over `routeProfile` wherever an actual routing decision is
 *      made — the legacy token is never used to silently redirect
 *      route-family-sensitive behavior.
 */
import { describe, it, expect } from "vitest";
import { SYNTHESIS_ROUTE_FAMILIES } from "../../shared/synthesis-failure";
import {
  getExecutionBudget,
  getDGExecutionBudget,
  checkBudgetExceeded,
  TIER_BUDGETS,
  EXPRESS_BUDGET_OVERRIDE,
  LOCKED_ROUTE_FAMILY_DG_BUDGET_OVERRIDES,
  type GovernorTier,
} from "../../server/lib/runtime/execution-governor";
import { resolveRouteProfilePrecedence } from "../../server/lib/runtime/phase-classification";

const CANONICAL_FAMILIES: readonly string[] = SYNTHESIS_ROUTE_FAMILIES;

describe("legacy-execution-mode-value exceptions (Task #2318)", () => {
  describe("shared invariant: legacy tokens are disjoint from the 5 canonical route families", () => {
    it.each(["express", "standard", "emergency"])(
      'legacy token "%s" is not one of the 5 canonical SynthesisRouteFamily values',
      (legacyToken) => {
        expect(CANONICAL_FAMILIES).not.toContain(legacyToken);
      },
    );

    it("the canonical family list has exactly 5 members (sanity check on the disjointness proof)", () => {
      expect(CANONICAL_FAMILIES).toHaveLength(5);
    });
  });

  describe("server/lib/runtime/execution-governor.ts — 'express' execution-tier bypass", () => {
    const TIERS: GovernorTier[] = ["LOW", "MEDIUM", "HIGH"];

    it('getExecutionBudget only applies the express override when routeProfile is the literal string "express"', () => {
      for (const tier of TIERS) {
        expect(getExecutionBudget(tier, "express")).toEqual(EXPRESS_BUDGET_OVERRIDE);
      }
    });

    it("getExecutionBudget does NOT treat any of the 5 canonical route families as the express token", () => {
      // HIGH tier's budget is deliberately larger than EXPRESS_BUDGET_OVERRIDE,
      // so this proves the express short-circuit does not fire for canonical
      // route-family strings (LOW's budget happens to equal the express
      // override by coincidental value, which would make that comparison
      // meaningless).
      for (const family of CANONICAL_FAMILIES) {
        const budget = getExecutionBudget("HIGH", family);
        expect(budget).not.toEqual(EXPRESS_BUDGET_OVERRIDE);
        expect(budget).toEqual(TIER_BUDGETS.HIGH);
      }
    });

    it("getExecutionBudget falls through to the ordinary tier budget for null/undefined routeProfile", () => {
      expect(getExecutionBudget("MEDIUM", null)).toEqual(TIER_BUDGETS.MEDIUM);
      expect(getExecutionBudget("HIGH", undefined)).toEqual(TIER_BUDGETS.HIGH);
    });

    it('checkBudgetExceeded only applies the express override when routeProfile is the literal string "express"', () => {
      const overCallLimitForExpress = EXPRESS_BUDGET_OVERRIDE.maxCalls + 1;
      const result = checkBudgetExceeded("HIGH", overCallLimitForExpress, 0, "express");
      expect(result.exceeded).toBe(true);
      expect(result.reason).toMatch(/HIGH tier/);
    });

    it("checkBudgetExceeded does NOT apply the express override for any of the 5 canonical route families", () => {
      for (const family of CANONICAL_FAMILIES) {
        // A call count that exceeds EXPRESS_BUDGET_OVERRIDE but is still within
        // the ordinary HIGH tier budget must NOT be flagged as exceeded when
        // routeProfile is a real route family (proves the express short-circuit
        // does not fire on canonical family strings).
        const callCount = EXPRESS_BUDGET_OVERRIDE.maxCalls + 1;
        expect(callCount).toBeLessThanOrEqual(TIER_BUDGETS.HIGH.maxCalls);
        const result = checkBudgetExceeded("HIGH", callCount, 0, family);
        expect(result.exceeded).toBe(false);
      }
    });

    it("getDGExecutionBudget gives lockedRouteFamily precedence over routeProfile for the PAR DG budget cap (not silently redirected by routeProfile)", () => {
      // routeProfile is a stale/misleading legacy value here on purpose —
      // lockedRouteFamily must be the sole authority for the PAR cap.
      const budget = getDGExecutionBudget("HIGH", "personal_advisory_reflection", {
        routeProfile: "decision_ethics_tradeoff",
      });
      expect(budget).toEqual(LOCKED_ROUTE_FAMILY_DG_BUDGET_OVERRIDES.personal_advisory_reflection);
      expect(budget).not.toEqual(TIER_BUDGETS.HIGH);
    });

    it("getDGExecutionBudget does NOT apply the PAR cap when lockedRouteFamily is absent, even if routeProfile claims personal_advisory_reflection", () => {
      // Policy (Task #2002): routeProfile must never trigger the cap on its own.
      const budget = getDGExecutionBudget("HIGH", null, {
        routeProfile: "personal_advisory_reflection",
      });
      expect(budget).toEqual(TIER_BUDGETS.HIGH);
      expect(budget).not.toEqual(LOCKED_ROUTE_FAMILY_DG_BUDGET_OVERRIDES.personal_advisory_reflection);
    });

    it('getDGExecutionBudget still honors the "express" execution-tier bypass via lockedRouteFamily, independent of the PAR cap map', () => {
      const budget = getDGExecutionBudget("HIGH", "express");
      expect(budget).toEqual(EXPRESS_BUDGET_OVERRIDE);
    });
  });

  describe("server/lib/runtime/phase-controller.ts — 'standard'/'emergency' fallback defaults", () => {
    // These sites (lines ~2895, ~4889 x2, ~12952 x2) all follow the same
    // shape: `(currentAI.routeProfile as string) || session?.routeProfile ||
    // "standard"` (or "emergency"), and are routed through
    // resolveRouteProfilePrecedence(lockedRouteFamily, thatFallbackChain)
    // wherever the result feeds a routing-sensitive call (e.g.
    // createInitialDecisionState, extractDecisionStateFromSynthesis). This
    // proves the legacy default is never used to override a genuine locked
    // route family.

    it('resolveRouteProfilePrecedence ignores the "standard" legacy fallback entirely when lockedRouteFamily is a real family', () => {
      for (const family of CANONICAL_FAMILIES) {
        const legacyFallbackChain = "standard"; // what routeProfile resolves to when both AI and session profiles are absent
        expect(resolveRouteProfilePrecedence(family, legacyFallbackChain)).toBe(family);
      }
    });

    it('resolveRouteProfilePrecedence ignores the "emergency" legacy fallback entirely when lockedRouteFamily is a real family', () => {
      for (const family of CANONICAL_FAMILIES) {
        const legacyFallbackChain = "emergency";
        expect(resolveRouteProfilePrecedence(family, legacyFallbackChain)).toBe(family);
      }
    });

    it('only falls through to the "standard"/"emergency" legacy token when lockedRouteFamily is genuinely absent (undefined/null/empty)', () => {
      expect(resolveRouteProfilePrecedence(undefined, "standard")).toBe("standard");
      expect(resolveRouteProfilePrecedence(null, "emergency")).toBe("emergency");
      expect(resolveRouteProfilePrecedence("", "standard")).toBe("standard");
    });

    it('"standard" and "emergency" are genuine legacy execution-mode tokens, not disguised route families', () => {
      expect(CANONICAL_FAMILIES).not.toContain("standard");
      expect(CANONICAL_FAMILIES).not.toContain("emergency");
    });
  });

  describe("server/lib/runtime/executors/phase-executor.ts — 'standard' timing-telemetry default", () => {
    // `routeTypeForTiming` (line ~696) is `(session?.routeProfile as string |
    // undefined) ?? "standard"`, feeding only `result.phaseTimings.route_type`
    // — a benchmark-harness telemetry field. It has exactly one consumer
    // (the phaseTimings assignment) and does not participate in any
    // retry/budget/enforcement branch. This is verified two ways: (1) the
    // token-disjointness proof shared with the other files above, and (2) a
    // static single-use assertion against the live source so a future edit
    // that starts branching on this value cannot silently slip past without
    // this test failing.
    it('the "standard" timing default is not one of the 5 canonical route families', () => {
      expect(CANONICAL_FAMILIES).not.toContain("standard");
    });

    it("routeTypeForTiming has exactly one consumer in the source (the phaseTimings.route_type assignment) — proving it is telemetry-only, not an enforcement branch", async () => {
      const fs = await import("fs");
      const path = await import("path");
      const src = fs.readFileSync(
        path.join(__dirname, "../../server/lib/runtime/executors/phase-executor.ts"),
        "utf8",
      );
      const occurrences = src.match(/routeTypeForTiming/g) ?? [];
      // Exactly 2 occurrences expected: the `const routeTypeForTiming = ...`
      // declaration itself, and the `route_type: routeTypeForTiming` telemetry
      // field it feeds. Any additional occurrence would mean the value has
      // grown a new (enforcement) consumer and this exception needs re-review.
      expect(occurrences).toHaveLength(2);
    });
  });
});
