---
name: DG Preflight vs Plan Budget Formula Gap
description: Why genuine PAR sessions (grief/relationship) were withheld before Phase 1, and how the fix works.
---

## The Bug (FIXED)

For genuine PAR sessions (lockedRouteFamily=personal_advisory_reflection), `runDGBudgetPreflightCheck`
withheld the session before Phase 1 despite valid user prompts. Two simultaneous failures:

### Failure 1 — psychLockedRouteShadowOnly race (defense-in-depth)
The `psychLockedRouteShadowOnly` field was written **fire-and-forget** in routes.ts.
On production, the DB write hadn't committed when `getCachedSession` ran in the preflight.
Preflight read `undefined` (not `true`), so the psych-shadow bypass failed.
**Fix:** `await` the write before the phase loop starts (routes.ts ~line 15233).

### Failure 2 — Plan budget formula underestimates preflight minimum (primary fix)
`computeRouteCostEstimate` formula: `mandatoryModelCalls + SYNTHESIS_RESERVE(2) + REPAIR_RESERVE(1)`
`estimateMinimumRequiredCalls` formula: `route.length + synthesis(1) + ecpe(0|1) + retryReserve(ceil(route.length × 0.2))`

For a 24-phase PAR route (ECPE enabled): plan budget = 27, preflight minimum = 31 → 27 < 31 → WITHHOLD.

**Fix:** In `buildAndSealExecutionPlan` (`session-execution-plan.ts`), compute a preflight-aligned minimum
before calling `deriveAllocatedBudget`:
```js
const _preflightAlignedMin = route.length + 2 + Math.ceil(route.length * 0.2); // +2 = synthesis + conservative ECPE
const _alignedEstimate = _preflightAlignedMin > costEstimate.minimumRequiredModelCalls
  ? { ...costEstimate, minimumRequiredModelCalls: _preflightAlignedMin }
  : costEstimate;
budgetAllocation = deriveAllocatedBudget(_alignedEstimate, ...);
```
The conservative ECPE (+1) assumption is safe — it over-estimates by 1 when ECPE is off (harmless).

**Why:** `costEstimate` (stored for observability) is NOT changed; only the allocation derivation uses `_alignedEstimate`.

## Invariant to Maintain

Any future change to `computeRouteCostEstimate` that changes its formula must verify:
`deriveAllocatedBudget(est, preferredBudget).maxCalls >= estimateMinimumRequiredCalls(route, {evidenceAlignmentEnabled: true}).minimum`
for every realistic route. The `sealedPlanMaxCalls` in the plan is the authoritative safety net in `runDGBudgetPreflightCheck`.
