---
name: resonance-004-decision-engine
description: Load when modifying route classification, route family logic, the execution governor, adaptive intelligence, or any decision-route-specific enforcement.
---

# RESONANCE Decision Engine

## Purpose
Governs route classification, adaptive intelligence, execution governor, and all route-family-specific enforcement.

## When To Invoke
- Modifying route classifier (`classifyRouteFamily`)
- Adding a new route family
- Changing execution governor budget or behavior
- Modifying adaptive intelligence guards
- Any ethics-route or PAR-route-specific enforcement

## When Not To Invoke
- For synthesis changes that don't affect routing
- For finalization-only changes

## Required Reading Before Action
- `.agents/memory/locked-route-family-authority.md`
- `.agents/memory/route-family-advisory-null.md`
- `.agents/memory/route-classifier-authority.md`
- `resonance-engineering-os/11_RUNTIME_REASONING_PROTOCOL.md`

## Relevant Files To Inspect
- Route classifier module (contains `classifyRouteFamily`) — NEEDS CODEBASE CONFIRMATION exact path
- `server/lib/runtime/adaptive-intelligence-guards.ts`
- `server/lib/runtime/execution-governor.ts` — NEEDS CODEBASE CONFIRMATION exact path
- `server/lib/runtime/cognitive-router.ts`
- `shared/route-shell-labels.ts`

## File Ownership Classification

| Category | Files |
|----------|-------|
| OWNED FILES | Route classifier module, `adaptive-intelligence-guards.ts`, execution governor |
| SAFE TO MODIFY | Route-specific synthesis shells, PAR budget overrides |
| READ ONLY | `shared/route-shell-labels.ts`, `shared/terminal-state.ts` |
| REQUIRES HUMAN APPROVAL | Any change to `LOCKED_ROUTE_FAMILY_DG_BUDGET_OVERRIDES` (PAR cap values), any new route family that changes patent-adjacent behavior |

## Core Invariants
1. `classifyRouteFamily` is authoritative — no runtime override of its output exists
2. `lockedRouteFamily` must override `routeProfile` at ALL enforcement points — `routeProfile` is stamped pre-governor and can be stale
3. `session.routeFamily` in the DB is null for advisory/general sessions — use `adaptiveIntelligence.lockedRouteFamily`
4. PAR cap: `maxCalls: 8`, `maxTimeMs: 120_000` using raw `lockedRouteFamily` (not `effectiveRouteFamily`)
5. When adding a new route family: update `classifyRouteFamily` AND `resolveRouteFamily()` in final-language-sharpening — missing the latter silently disables quality enforcement

## Downstream Consumers
- **Synthesis pipeline** — route family determines synthesis shell and quality enforcement
- **Final language sharpening** — `resolveRouteFamily()` must handle every family or falls through to "general"
- **Execution governor** — route family determines phase budget ceiling
- **PAR quality gate** — activated only for `personal_advisory_reflection` family
- **Ethics enforcement** — activated only for `decision_ethics_tradeoff` family
- **DB `routeFamily` column** — written for decision-route sessions only (null for advisory)
- **Adaptive intelligence** — `lockedRouteFamily` is the live effective family
- **Benchmarks** — route family affects expected output format and quality signals

## Required Search Procedure
```bash
# Find route classifier
grep -rn "classifyRouteFamily" server/ | head -10

# Confirm lockedRouteFamily vs routeProfile at enforcement points
grep -rn "lockedRouteFamily\|routeProfile" server/lib/runtime/adaptive-intelligence-guards.ts | head -20

# Find all enforcement points that check ethics route
grep -rn "decision_ethics_tradeoff\|personal_advisory_reflection" server/lib/runtime/ | head -30

# Confirm resolveRouteFamily handles all families
grep -rn "resolveRouteFamily" server/lib/runtime/ | head -10
```

## Implementation Rules
- Every ethics-route-specific check must use `lockedRouteFamily` as primary, not `routeProfile`
- When adding a new route family: update classifier AND sharpening resolver AND PAR budget overrides if applicable
- Do not add a runtime override that bypasses `classifyRouteFamily`
- When fixing route bugs, target the classifier directly

## Verification Hierarchy
```
Level 1 — COMPILATION: npx tsc --noEmit → exit 0
Level 2 — OWNED UNIT TESTS: Route classification unit tests → all pass
Level 3 — INTEGRATION TESTS: Run if adaptive intelligence modified
Level 4 — REGRESSION TESTS: Test new route family classified correctly + lockedRouteFamily used at enforcement
Level 5 — GOLDEN CASES: Run for ethics/PAR fixture types if route logic changed
Level 6 — BENCHMARKS AFFECTED: Note if route budget changed (affects session success rate)
Level 7 — DOCUMENTATION: Update resonance-engineering-os/02 Route Families section
Level 8 — COMPLETION REPORT: Document new route families and all enforcement update sites
```

## Required Documentation Updates
- Update `resonance-engineering-os/02_CANONICAL_SYSTEM_MANIFEST.md` Route Families section
- Update this skill if new budget overrides are added

## Common Wrong Fixes

❌ **Using `routeProfile` instead of `lockedRouteFamily` at enforcement points**
`routeProfile` is stamped pre-governor. A session classified as `personal_advisory_reflection` by the governor may still have `decision_ethics_tradeoff` in `routeProfile`. Using `routeProfile` applies wrong enforcement.

❌ **Adding a new route family to the classifier but not to `resolveRouteFamily()`**
This silently disables all quality enforcement for the new family — it falls through to "general" sharpening with no route-specific checks.

❌ **Adding a runtime override to bypass `classifyRouteFamily`**
The classifier is the single authority. Override mechanisms create split authority and are impossible to reason about.

❌ **Treating null `session.routeFamily` as an error**
Advisory and general sessions intentionally have `null` there. The live effective family is in `adaptiveIntelligence.lockedRouteFamily`.

❌ **Using `effectiveRouteFamily` for PAR budget override check**
The PAR DG budget override uses raw `lockedRouteFamily` intentionally — `routeProfile` must never trigger it.

## Forbidden Shortcuts
- Do not add a runtime override that bypasses the classifier
- Do not use `routeProfile` as the primary at enforcement points where `lockedRouteFamily` differs

## Completion Checklist
- [ ] New route family added to classifier AND sharpening resolver
- [ ] All enforcement points use `lockedRouteFamily` as primary
- [ ] PAR budget overrides updated if new PAR-adjacent family
- [ ] `session.routeFamily` null case handled for advisory sessions
- [ ] Tests cover new route family classification and enforcement

## Completion Report Requirements
Document any new route families added, which enforcement points were updated, and whether the sharpening resolver was updated.
