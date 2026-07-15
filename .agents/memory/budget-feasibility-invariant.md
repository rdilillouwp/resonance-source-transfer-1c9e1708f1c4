---
name: Budget-feasibility invariant (Task #2396)
description: Plan-seal budget raise for PAR sessions; rescue evaluator and runtime enforcement layer deferred to #2397/#2398
---

# Budget-Feasibility Invariant — Implementation State

## What was built

- `phase-cost-registry.ts` — 60+ phase registrations with criticality; `getRegistryCoverage()` export
- `evaluate-generic-rescue-eligibility.ts` — pure 6-tier rescue authorizer; NOT yet wired to rescue sites
- `session-execution-plan.ts` — `computeRouteCostEstimate`, `deriveAllocatedBudget`, `buildAndSealExecutionPlan` with budget raise
- `routes.ts` — plan-seal raises budget when mandatory phase cost > preferred DG cap
- Feature flag: `executionPlanBudgetFeasibilityV1` (ON prod, OFF benchmark)
- 47 unit tests in `tests/unit/runtime/budget-feasibility.test.ts`

## Key constants

- `SYNTHESIS_CALL_RESERVE = 2`
- `PROTECTED_REPAIR_CALL_RESERVE = 1`
- `minimumRequired = mandatory + 2 + 1`
- PAR 25-phase session: preferred=8, raised=28

## What is deferred (follow-up tasks #2397, #2398)

- **#2397**: Wire `evaluateGenericRescueEligibility()` at rescue producer sites:
  - `phase-controller.ts:~1885` (cap_exhausted path) and `~1558` (phase_gate path)
  - `final-answer-resolver.ts`
- **#2398**: `evaluatePhaseBudgetDispatch()` typed dispatcher, `ExecutionBudgetLedger` tracking,
  `evaluateRouteAdaptationFeasibility()` at 4 govAdaptRoute sites (routes.ts:1839, 16344, 16493, 17439)
- Live session verification for car-01/eth-02 (requires providers + feature flag ON)

## Why decision exemption at routes.ts:1776-1800 still exists

The `_isDecisionSessionForBudget` / `_shouldTerminate` pattern preserves legacy decision-session
behavior when `raisedForFeasibility=false` (C14 backward compat). When the plan was raised
(`raisedForFeasibility=true`), enforcement is always active — no exemption possible.
The exemption only fires for decision sessions where budget was already sufficient (no raise needed).

**Why:** Removing it unconditionally would break decision route delivery guarantees when the
feature flag is OFF or when the route already has enough budget.
