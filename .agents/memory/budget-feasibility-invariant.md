---
name: Budget-feasibility invariant — enforcement active
description: Budget feasibility enforcement is fully wired; evaluateRouteAdaptationFeasibility active at routes.ts:16891,17069,18040; any new phase-budget mutation must pass this check.
---

# Budget-Feasibility Invariant

## What was built

- `phase-cost-registry.ts` — 60+ phase registrations with criticality; `getRegistryCoverage()` export
- `evaluate-generic-rescue-eligibility.ts` — pure 6-tier rescue authorizer
- `session-execution-plan.ts` — `computeRouteCostEstimate`, `deriveAllocatedBudget`, `buildAndSealExecutionPlan` with budget raise
- `routes.ts` — plan-seal raises budget when mandatory phase cost > preferred DG cap
- Feature flag: `executionPlanBudgetFeasibilityV1` (ON prod, OFF benchmark)
- 47 unit tests in `tests/unit/runtime/budget-feasibility.test.ts`
- `evaluateRouteAdaptationFeasibility()` wired at all 4 govAdaptRoute sites (routes.ts:16891, 17069, 18040 and the sequential DG loop)

## Key constants

- `SYNTHESIS_CALL_RESERVE = 2`
- `PROTECTED_REPAIR_CALL_RESERVE = 1`
- `minimumRequired = mandatory + 2 + 1`
- PAR 25-phase session: preferred=8, raised=28

## govAdaptRoute feasibility guard pattern

All 4 govAdaptRoute IIFE sites gate `liveRoute` mutation:
1. Sequential DG loop (~line 1919)
2. IIFE parallel-dispatch (~line 16461+69)
3. IIFE main-run sequential (~line 16638+69)
4. IIFE comparison path (~line 17607+69)

Guard only activates when `budgetAllocation.raisedForFeasibility=true` AND new phases would be added.
Uses `completedIds.size` as conservative callsConsumed proxy (undercounts retries → more permissive).
Rejected adaptations emit `route_adaptation_rejected_for_feasibility` audit event.

## Invariant

Any new phase-budget mutation or route adaptation site MUST call `evaluateRouteAdaptationFeasibility()` before adding phases to a live route. Adding phases without this check can push a session past its budget ceiling, causing silent DG exhaustion.

## Why decision exemption at routes.ts:1776-1800 still exists

The `_isDecisionSessionForBudget` / `_shouldTerminate` pattern preserves legacy decision-session
behavior when `raisedForFeasibility=false` (C14 backward compat). When the plan was raised
(`raisedForFeasibility=true`), enforcement is always active — no exemption possible.
