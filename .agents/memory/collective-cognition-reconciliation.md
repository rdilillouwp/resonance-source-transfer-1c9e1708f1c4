---
name: Collective Cognition Routing patch reconciliation
description: 5 reconciliation edits required when applying the Collective Cognition Routing patch; circular init pattern, JSONB casts, test semantics changes.
---

# Collective Cognition Routing Patch — Reconciliation Edits

**Commit:** cdadf79432ab47a08ec4d893ab27d571f3fac9b0

**Why:** The patch was authored before a few downstream invariants were tightened; 5 edits were required to make it compile and pass VERIFY_FIX_FOCUSED_PASS.

## Edit 1 — Circular module-init (inevitability-evaluator.ts)

The patch introduced `const DECISION_OVERRIDE_MINIMAL_ROUTE = [...DECISION_CORE_PHASES]` at module scope, creating a circular import: `collective-phase-plan → decision-route-authority → decision-serializers → decision-state → inevitable-decision-mode → inevitability-evaluator → decision-route-authority (incomplete)`.

**Fix:** Converted to `export function buildDecisionOverrideRoute(): string[]` and updated all 5 consumer sites in `inevitability-evaluator.ts`, `inevitable-decision-mode.ts`, `decision-validators.ts`.

**How to apply:** Any future patch adding a module-init const that references another runtime module must be audited for circular imports before applying.

## Edit 2 — JSONB type casts (routes.ts)

`compCollectivePlan` and `adminCollectivePlan` reads from the `ai` JSONB field needed explicit `as unknown as Record<string,unknown>` casts; `activeCapabilities` needed the same cast.

**Fix:** Added the 3 type casts at the call sites for `createActiveModeFromAI` and `readActiveCompositionView`.

## Edit 3 — Inline ternary position (session-execution-plan.ts)

The contract test matched the substring `collectivePlanApplied ? "required"` as a single token. The patch placed `? "required"` on a newline, breaking the match.

**Fix:** Moved `? "required"` to the same line as `collectivePlanApplied`.

**How to apply:** Contract tests that check for substring presence are sensitive to line breaks inside ternary expressions.

## Edit 4 — decision_ethics_tradeoff family expansion (route-families.ts)

`CAPABILITY_PHASE_FAMILIES.decision_ethics_tradeoff` was `["decision", "packaging"]` — only 2 of the 7 allowed families. The `active-capability-set.test.ts` INVARIANT asserts `CAPABILITY_PHASE_FAMILIES.decision_ethics_tradeoff` must equal `ALLOWED_FAMILIES_FOR_DECISION` (7 families).

**Fix:** Expanded to all 7 families: `["decision", "packaging", "perspective", "advisory", "symbolism", "content_creation", "media_production"]`.

## Edit 5 — PAR DG budget entry (execution-governor.ts)

`EFFECTIVE_ROUTE_DG_BUDGET_OVERRIDES` had a comment for `personal_advisory_reflection` but the actual entry was absent (empty object `{}`). The `collective-execution-plan-budget.test.ts` asserts the PAR entry exists.

**Fix:** Added `personal_advisory_reflection: { maxCalls: 8, maxTimeMs: 120_000 }`.

## Additional patch-consequence fixes (not in the 5 edits above)

- **decision-route-authority.ts nullability:** `readActiveCompositionView` merged primaryFamilies into activePhaseFamilies (breaking narrowing) and returned non-null for malformed inputs (missing null guard). Fixed: removed merge, added `if (activePhaseFamilies.size === 0) return null`.
- **budget-feasibility.test.ts:** Added `collectivePlanApplied: false` to expected budgetPolicy (new field added by patch).
- **coverage-and-integrity-composite.test.ts:** "Capped" test updated — patch raised `MAX_ACTIVE_CAPABILITIES` 3→5 (= total families), making capping a structural no-op.
- **answer-discard-sites.json:** 8 new `not-applicable` entries for patch-added null/empty assignments.
- **route-profile baseline:** Regenerated with `--write` (556 sites); exceptions JSON updated (3 stale removed, 4 new).

## Known remaining test failures on main (post-patch)

- `tests/unit/v1-budget-credit-lifecycle.test.ts` — 6 failures (DECISION_CORE_PHASES expansion changed budget math)
- `tests/unit/synthesis-merged-document.test.ts` — 4 failures (ADDITIVE_CAPABILITY_COMPOSITION_V1 flag semantics change)
- `tests/unit/audits/canonical-state-propagation.test.ts` — 1 failure (route-detection.ts changes)
- Several others confirmed pre-existing before this patch (ethics-route-adaptation, route-frontier-preservation, routing-observability, task-1478 monotonicity contracts)

Tracked as tasks #2919 (budget/synthesis-merged) and #2920 (canonical-state-propagation).
