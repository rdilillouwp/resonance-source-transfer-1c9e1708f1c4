---
name: Budget-feasibility invariant (Tasks #2396, #2398)
description: Plan-seal budget raise + full runtime enforcement wired; rescue evaluator still deferred to #2397
---

# Budget-Feasibility Invariant — Implementation State

## What was built

- `phase-cost-registry.ts` — 60+ phase registrations with criticality; `getRegistryCoverage()` export
- `evaluate-generic-rescue-eligibility.ts` — pure 6-tier rescue authorizer; NOT yet wired to rescue sites
- `session-execution-plan.ts` — `computeRouteCostEstimate`, `deriveAllocatedBudget`, `buildAndSealExecutionPlan` with budget raise
- `routes.ts` — plan-seal raises budget when mandatory phase cost > preferred DG cap
- Feature flag: `executionPlanBudgetFeasibilityV1` (ON prod, OFF benchmark)
- 47 unit tests in `tests/unit/runtime/budget-feasibility.test.ts`
- `evaluateRouteAdaptationFeasibility()` wired at all 4 govAdaptRoute sites (site 1 by #2396, sites 2–4 by #2398)

## Key constants

- `SYNTHESIS_CALL_RESERVE = 2`
- `PROTECTED_REPAIR_CALL_RESERVE = 1`
- `minimumRequired = mandatory + 2 + 1`
- PAR 25-phase session: preferred=8, raised=28

## What is still deferred

- **#2397**: Wire `evaluateGenericRescueEligibility()` at rescue producer sites:
  - `phase-controller.ts:~1885` (cap_exhausted path) and `~1558` (phase_gate path)
  - `final-answer-resolver.ts`

## govAdaptRoute feasibility guard pattern (Task #2398)

All 4 govAdaptRoute IIFE sites now gate `liveRoute` mutation:
1. Sequential DG loop (~line 1919): wired by #2396
2. IIFE parallel-dispatch (~line 16461+69): added by #2398
3. IIFE main-run sequential (~line 16638+69): added by #2398
4. IIFE comparison path (~line 17607+69): added by #2398

Guard only activates when `budgetAllocation.raisedForFeasibility=true` AND new phases would be added.
Uses `completedIds.size` as conservative callsConsumed proxy (undercounts retries → more permissive).
Rejected adaptations emit `route_adaptation_rejected_for_feasibility` audit event.

## Why decision exemption at routes.ts:1776-1800 still exists

The `_isDecisionSessionForBudget` / `_shouldTerminate` pattern preserves legacy decision-session
behavior when `raisedForFeasibility=false` (C14 backward compat). When the plan was raised
(`raisedForFeasibility=true`), enforcement is always active — no exemption possible.
The exemption only fires for decision sessions where budget was already sufficient (no raise needed).

**Why:** Removing it unconditionally would break decision route delivery guarantees when the
feature flag is OFF or when the route already has enough budget.
