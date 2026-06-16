---
name: PAR DG budget cap
description: Policy values and enforcement location for the personal_advisory_reflection DG phase budget cap.
---

# PAR DG Budget Cap

## The Rule
`LOCKED_ROUTE_FAMILY_DG_BUDGET_OVERRIDES` in `server/lib/runtime/execution-governor.ts` maps `personal_advisory_reflection → { maxCalls: 8, maxTimeMs: 120_000 }`. This cap is applied in `getDGExecutionBudget` only, before the tier budget lookup, after the express check.

**Why:** Prevents MEDIUM/HIGH PAR sessions from inheriting ethics-sized DG budgets. LOW sessions already receive this budget so the cap is a no-op for them (same values). Policy is locked; any change requires a new policy decision.

**How to apply:** The lookup uses the raw `lockedRouteFamily` parameter (not `effectiveRouteFamily`, not `routeProfile`). `routeProfile` must never trigger this cap. `routeOverrideApplied=true` in the `dg_budget_resolved` audit log marks when the cap fired.

## Values (project-owner confirmed)
- `maxCalls`: 8
- `maxTimeMs`: 120_000 (120 seconds)
- Same as `TIER_BUDGETS.LOW` and `EXPRESS_BUDGET_OVERRIDE` in numeric value, but reached via a distinct code path.

## Scope
- Applies: `getDGExecutionBudget`, DG phase only, all tiers (LOW/MEDIUM/HIGH)
- Does NOT apply: `getExecutionBudget`, `getSynthesisBudget`, non-DG phases, other route families
