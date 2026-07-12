---
name: PAR DG budget cap
description: Policy values and enforcement location for the personal_advisory_reflection DG phase budget cap; updated for effectiveFamily authority mechanism.
---

# PAR DG Budget Cap

## The Rule
`EFFECTIVE_ROUTE_DG_BUDGET_OVERRIDES` (formerly `LOCKED_ROUTE_FAMILY_DG_BUDGET_OVERRIDES` — backward-compat alias kept) in `server/lib/runtime/execution-governor.ts` maps `personal_advisory_reflection → { maxCalls: 8, maxTimeMs: 120_000 }`. This cap is applied in `getDGExecutionBudget` only, before the tier budget lookup, after the express check.

**Why:** Prevents MEDIUM/HIGH PAR sessions from inheriting ethics-sized DG budgets. LOW sessions already receive this budget so the cap is a no-op for them (same values). Policy is locked; any change requires a new policy decision.

**How to apply:** The lookup uses `authority.effectiveFamily` from `resolveCanonicalRouteAuthority`, guarded by `routeAuthoritySource === "lockedRouteFamily" || routeAuthoritySource === "domainFamily_classifier"`. The `routeProfile_derived` source is explicitly excluded — `routeProfile` must NEVER trigger this cap. `routeOverrideApplied=true` in the `dg_budget_resolved` audit log marks when the cap fired.

The optional `domainFamily` parameter to `getDGExecutionBudget` is passed into `resolveCanonicalRouteAuthority` so domainFamily-derived classification can participate, but only when lockedRouteFamily is absent.

## Values (project-owner confirmed)
- `maxCalls`: 8
- `maxTimeMs`: 120_000 (120 seconds)
- Same as `TIER_BUDGETS.LOW` and `EXPRESS_BUDGET_OVERRIDE` in numeric value, but reached via a distinct code path.

## Scope
- Applies: `getDGExecutionBudget`, DG phase only, all tiers (LOW/MEDIUM/HIGH)
- Does NOT apply: `getExecutionBudget`, `getSynthesisBudget`, non-DG phases, other route families

## Preflight helpers (added by Task #2358)
- `estimateMinimumRequiredCalls(route, features)` — pure; returns minimum calls needed for a route
- `assertRouteBudgetCompatibility(budget, route, features)` — non-throwing audit helper
- `evaluateDGBudgetSufficiency(budget, reconstructedBudget, route, features)` — discriminated union preflight: `{ok:true}` | `{ok:false,reconstructed:true,budget}` | `{ok:false,reconstructed:false,errorClass:"BudgetInfrastructureFailure"}`
- Preflight wired at `_basePhaseIndex===0` in `runSessionToCompletionInner` (phase-controller.ts)
