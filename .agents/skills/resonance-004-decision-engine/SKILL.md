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
- `server/lib/runtime/llm-route-classifier.ts` — route classifier (contains `classifyRouteFamily`)
- `server/lib/runtime/adaptive-intelligence-guards.ts`
- `server/lib/runtime/execution-governor.ts`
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
1. `classifyRouteFamily` selects an initial **output contract**; it never owns phase membership and cannot veto a runtime materiality extension.
2. `adaptiveIntelligence.collectivePhasePlan` plus its valid seal is the exact phase-membership authority for collective sessions.
3. A seal proves one revision. Passed-phase evidence may add future phases through `runtime_materiality`; it may never remove/reorder sealed phases or mutate completed work.
4. Every accepted phase-membership revision must reissue the collective seal, execution-plan route/hash/eligibility, and undispatched scheduler frontier together.
5. `lockedRouteFamily` is a legacy persisted field name. It may override stale `routeProfile` for output formatting, quality, certification, and route-budget attribution only.
6. PAR cap: `maxCalls: 8`, `maxTimeMs: 120_000` uses the output-contract family, but collective-selected cognition is not shed by that nominal cap.
7. When adding a new output-contract family: update `classifyRouteFamily` AND `resolveRouteFamily()` in final-language-sharpening — missing the latter silently disables quality enforcement.

## Downstream Consumers
- **Synthesis pipeline** — route family determines synthesis shell and quality enforcement
- **Final language sharpening** — `resolveRouteFamily()` must handle every family or falls through to "general"
- **Execution governor** — output family determines nominal capacity policy; collective materiality owns phase membership
- **Collective plan authority** — validates additive evidence-bearing plan revisions
- **Session execution plan** — must be reissued when collective membership advances
- **Phase scheduler** — must rebuild only the undispatched frontier in revised route order
- **PAR quality gate** — activated only for `personal_advisory_reflection` family
- **Ethics enforcement** — activated only for `decision_ethics_tradeoff` family
- **DB `routeFamily` column** — written for decision-route sessions only (null for advisory)
- **Adaptive intelligence** — `lockedRouteFamily` is the stable output-contract family; `collectivePhasePlan` is live phase authority
- **Benchmarks** — route family affects expected output format and quality signals

## Required Search Procedure
```bash
# Find route classifier
grep -rn "classifyRouteFamily" server/ | head -10

# Confirm output-contract precedence at output enforcement points
rg -n "lockedRouteFamily|routeProfile" server/lib/runtime/adaptive-intelligence-guards.ts

# Confirm phase membership/revision authority
rg -n "collectivePhasePlan|runtime_materiality|resealExecutionPlanForRouteExtension|rebuildPendingPhaseGroups" server/lib/runtime

# Find all enforcement points that check ethics route
grep -rn "decision_ethics_tradeoff\|personal_advisory_reflection" server/lib/runtime/ | head -30

# Confirm resolveRouteFamily handles all families
grep -rn "resolveRouteFamily" server/lib/runtime/ | head -10
```

## Implementation Rules
- Output-only ethics/PAR checks must use the stable output-contract family rather than stale `routeProfile`.
- Phase selection, exclusion, adaptation, and scheduling must not consult `lockedRouteFamily` as authority.
- Passed-phase prose may open only narrowly detected specialist overlays; prompt-only optional keyword rules must not be rerun over generated prose.
- An additive plan revision must persist plan + seal + execution plan before writing `session.phaseRoute`, then rebuild the pending scheduler frontier.
- When adding a new route family: update classifier AND sharpening resolver AND PAR budget overrides if applicable
- Never let an LLM classifier add, remove, exclude, or lock phases.
- When fixing phase-route bugs, trace collective plan → seal → execution plan → scheduler → finalization coverage; do not target the classifier by default.

## Verification Hierarchy
```
Level 1 — COMPILATION: npx tsc --noEmit → exit 0
Level 2 — OWNED UNIT TESTS: Route classification unit tests → all pass
Level 3 — INTEGRATION TESTS: Run if adaptive intelligence modified
Level 4 — REGRESSION TESTS: Test output-contract classification separately from additive phase revision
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
The classifier is stable output-contract metadata, not phase authority. Do not rewrite that output contract mid-run; use an evidence-bearing collective-plan revision for newly material cognition.

❌ **Treating a valid collective-plan seal as a session-long route freeze**
A seal protects the exact membership/order of one revision. Runtime materiality may issue a new additive revision with a new seal and updated downstream execution state.

❌ **Re-running prompt keyword rules over generated phase prose**
Incidental words such as "report", "platform", and "tone" can self-authorize irrelevant optional phases. Use the narrow runtime specialist detector or a structured Expo signal.

❌ **Updating only `collectivePhasePlan` and `session.phaseRoute`**
That leaves execution-plan eligibility/coverage and the in-memory group queue stale. Reissue and persist every membership consumer, then rebuild the pending frontier.

❌ **Treating null `session.routeFamily` as an error**
Advisory and general sessions intentionally have `null` there. The live effective family is in `adaptiveIntelligence.lockedRouteFamily`.

❌ **Using `effectiveRouteFamily` for PAR budget override check**
The PAR DG budget override uses raw `lockedRouteFamily` intentionally — `routeProfile` must never trigger it.

## Forbidden Shortcuts
- Do not use any classifier/domain/output-contract value to add, remove, or veto phases.
- Do not mutate a sealed plan in place; issue an additive revision and new seal.
- Do not append new groups blindly after already-queued closing phases.
- Do not use `routeProfile` as primary at output-enforcement points where the stable output contract differs.

## Completion Checklist
- [ ] Output-contract classification and phase membership remain separate
- [ ] No classifier/domain family veto exists in collective adaptation or dispatch
- [ ] Additive revision reseals collective and execution plans
- [ ] Pending scheduler frontier rebuilt in exact revised route order
- [ ] New output-contract family added to classifier AND sharpening resolver (if applicable)
- [ ] Output enforcement uses the stable output-contract family
- [ ] PAR budget overrides updated if new PAR-adjacent family
- [ ] `session.routeFamily` null case handled for advisory sessions
- [ ] Tests cover new route family classification and enforcement

## Completion Report Requirements
Document any new route families added, which enforcement points were updated, and whether the sharpening resolver was updated.
