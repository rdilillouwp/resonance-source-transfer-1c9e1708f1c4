# Governor-Tier-Keyed Lookups — Unknown-Key Risk Audit

**Document ID:** governor-tier-keyed-lookups-1076
**Audit Date:** 2026-04-25
**Task Reference:** Task #1076 — Audit other GovernorTier-keyed lookups for the same unknown-key risk
**Predecessor:** Task #1075 — Hardened `getSynthesisBudget` against unknown `GovernorTier` values
**Related:** Task #1072 (silent loop-skip) and Task #1073 (loop-guard audit)

---

## 1. Background

Task #1075 added a defense-in-depth clamp to `getSynthesisBudget` so that if
a non-union string ever leaks into `TIER_SYNTHESIS_BUDGETS[tier]` lookup
(today guarded only by the TS literal union `"LOW" | "MEDIUM" | "HIGH"`),
the lookup falls back to a documented safe default
(`SAFE_DEFAULT_SYNTHESIS_TIER = "LOW"`) and emits a
`synthesis_tier_normalized` audit row, instead of returning a budget with
`undefined.maxAttempts` that would silently disable every downstream
`attemptCount >= governorMaxAttempts` guard in
`final-answer-synthesizer.ts`.

`server/lib/runtime/execution-governor.ts` exposes other
`Record<GovernorTier, T>` lookups whose downstream consumers may have the
same shape of risk. This audit catalogues every such lookup, classifies
its unknown-key behavior, and applies the same clamp-and-emit pattern
only where the failure mode is "silent degrade."

---

## 2. Methodology

1. Enumerated every `Record<GovernorTier, …>` declaration and every
   `[tier]` style index expression in `server/lib/runtime/**` via
   ripgrep over `Record<GovernorTier`, `[\s*tier\s*]`,
   `[\s*governorTier\s*]`, and the static dictionary names
   (`TIER_BUDGETS`, `TIER_SYNTHESIS_BUDGETS`).
2. For each match, traced how the result is consumed:
   - whether the next field access throws on `undefined`, or
   - whether the result is spread / destructured / passed through, in
     which case the consumer might silently degrade.
3. Inspected the two `mapLegacyTier` / `mapToLegacyTier` switch
   statements (`switch (tier) { case ... default: return … }`) which are
   the other tier-driven branches in the module.
4. Classified each site as **already-safe (loud)**, **already-safe
   (default branch)**, **already-remediated (#1075)**, or
   **silent-degrade — needs hardening**.

---

## 3. Findings

### 3.1 `Record<GovernorTier, …>` dictionaries declared in the runtime

Two — both in `execution-governor.ts`:

| # | Dictionary | Type | Mutability |
|---|------------|------|------------|
| A | `TIER_BUDGETS` | `Record<GovernorTier, ExecutionBudget>` | `const` |
| B | `TIER_SYNTHESIS_BUDGETS` | `Record<GovernorTier, SynthesisBudget>` | `const` |

`TIER_SYNTHESIS_BUDGETS` is read only through `getSynthesisBudget`,
which was hardened by Task #1075. Out of scope here.

### 3.2 Inventory of `TIER_BUDGETS[tier]` reads

| # | File:Line | Site | Next op on result | On unknown tier | Class |
|---|-----------|------|-------------------|-----------------|-------|
| 1 | `execution-governor.ts:567` | `authorizeRouteAdaptation` | `budget.maxCalls` (compare) | `undefined.maxCalls` → **TypeError** | already-safe (loud) |
| 2 | `execution-governor.ts:661` | `governorDetectRoute` | `budget.maxCalls` (compare) | `undefined.maxCalls` → **TypeError** | already-safe (loud) |
| 3 | `execution-governor.ts:889` | `governorAdaptRoute` | `budget.maxCalls` (compare) | `undefined.maxCalls` → **TypeError** | already-safe (loud) |
| 4 | `execution-governor.ts:922` | `governorValidateRoute` | `budget.maxCalls` (compare) | `undefined.maxCalls` → **TypeError** | already-safe (loud) |
| 5 | `execution-governor.ts:1022` | `getExecutionBudget` | `{ ...TIER_BUDGETS[tier] }` (spread, **not** field access) | `{ ...undefined }` → **`{}`** (silent) — downstream `budget.maxCalls === undefined`, then `callCount > undefined` is always `false` → **silent budget bypass** | **silent-degrade — VULNERABLE** |
| 6 | `execution-governor.ts:1129` | `checkBudgetExceeded` | `budget.maxCalls` (compare) | `undefined.maxCalls` → **TypeError** | already-safe (loud) — but task brief flags it for the same hardening as a defense-in-depth measure |

#### Note on the task-brief description of `getExecutionBudget`

The Task #1076 brief states that `getExecutionBudget` "would spread
`undefined` and throw." Empirically, `{ ...undefined }` does **not**
throw in modern JavaScript — it evaluates to `{}`. The result is therefore
worse than a throw: it silently returns a typed-as-`ExecutionBudget`
object whose fields are all `undefined`. Any downstream comparison
(`callCount > budget.maxCalls`, `elapsedMs > budget.maxTimeMs`) becomes
`> undefined === false`, so every budget guard silently passes through.
This is exactly the #1072 / #1075 silent-skip shape and is the only
genuine "silent-degrade" instance in the audit.

### 3.3 Switch-statement tier mappers

| # | Site | Default branch | Class |
|---|------|----------------|-------|
| 7 | `mapLegacyTier(tier: "express" \| "standard" \| "deep")` | `default: return "MEDIUM"` | already-safe (default branch) |
| 8 | `mapToLegacyTier(tier: GovernorTier)` | `default: return "standard"` | already-safe (default branch) |

Both already coerce an off-union input to a sane known value via the
`default:` arm. The result is a real `GovernorTier` (or a real legacy
tier string), not `undefined`, so no downstream consumer can silently
degrade. They lack an audit emission on the coercion path, but the
coercion itself is loud-typed and self-contained, so no further action
is required.

### 3.4 Other tier-keyed dictionaries elsewhere in the runtime

`route-detection.ts:296` declares
`const tierRank: Record<ComplexityTier, number> = { express: 0,
"low-depth": 0, standard: 1, deep: 2 };`. This is keyed by
`ComplexityTier`, not `GovernorTier`, and is read locally inside the
function with both keys (`tier` and `protectedFloor`) sourced from the
same union. Out of scope for this audit.

`route-governance.ts:154` declares
`SCORING_PROFILES: Record<ComplexityTier, ScoringExpectations>`. Same
reasoning — keyed by `ComplexityTier`, not `GovernorTier`. Out of
scope.

No other `Record<GovernorTier, T>` declarations exist in the codebase
(verified by `rg -nP "Record<GovernorTier" server/`).

---

## 4. Remediation

### 4.1 Hardened sites

The single silent-degrade site (#5, `getExecutionBudget`) plus the
inline `TIER_BUDGETS[tier]` read in `checkBudgetExceeded` (#6, called
out by the task brief for parity) are now routed through a private
`normalizeExecutionTier` helper that applies the same clamp-and-emit
pattern as `getSynthesisBudget`:

- `SAFE_DEFAULT_EXECUTION_TIER: GovernorTier = "LOW"` — the most
  conservative budget (8 calls / 120 s). Failing safe means failing
  toward fewer calls, not more.
- On an unknown tier value, the normalizer
  - logs `console.warn("[GOVERNOR] execution tier normalized: …")`,
  - emits a `execution_tier_normalized` audit row (when a sessionId is
    plumbed in) analogous to `synthesis_tier_normalized` and
    `phase_retry_limit_normalized`,
  - returns the safe-default tier so the caller's
    `TIER_BUDGETS[normalized]` lookup is guaranteed to resolve to a
    real budget object with finite `maxCalls` / `maxTimeMs`.

`getExecutionBudget` and `checkBudgetExceeded` both gained an optional
`options.sessionId` parameter so the audit row carries the same session
context as `synthesis_tier_normalized`. The single in-tree caller of
`checkBudgetExceeded` (`server/routes.ts:1217`) passes its `sessionId`.

### 4.2 Sites left as-is

The four `TIER_BUDGETS[tier]` reads in `authorizeRouteAdaptation`,
`governorDetectRoute`, `governorAdaptRoute`, and `governorValidateRoute`
all dereference `.maxCalls` immediately. On an unknown tier, this
throws `TypeError: Cannot read properties of undefined (reading
'maxCalls')` — a loud, observable failure on the *very next line*. Per
the audit framework established in #1073, loud failure is acceptable;
only silent-degrade requires the clamp-and-emit pattern.

The two switch-based mappers (`mapLegacyTier`, `mapToLegacyTier`) have
explicit `default:` arms that return a real tier string. No silent
`undefined` can leak through. No change.

---

## 5. Conclusion

Out of eight `GovernorTier`-driven branches in the runtime, exactly
one was a true silent-degrade (`getExecutionBudget`'s spread of an
`undefined` lookup). One additional site (`checkBudgetExceeded`) was
flagged by the task brief for parity hardening even though it
fails-loud today. Both are now routed through a single
`normalizeExecutionTier` helper that mirrors `getSynthesisBudget`'s
clamp-and-emit semantics.

The remaining six sites are already safe — four because they deref a
field of the lookup result on the very next line (loud `TypeError`),
and two because their `switch` statements include a `default:` arm
that returns a known tier.

### 5.1 Regression coverage

`tests/unit/execution-budget-tier-clamp.test.ts` (added by this task)
covers:

- Known tiers (`"LOW" | "MEDIUM" | "HIGH"`) return their declared
  budgets unchanged and emit no audit row.
- Off-union tier values (cast through `as unknown as GovernorTier`)
  clamp to `SAFE_DEFAULT_EXECUTION_TIER` (LOW) and emit
  `execution_tier_normalized` when a sessionId is provided.
- The same clamp happens silently (no audit row) when no sessionId is
  plumbed in or when the sessionId is non-finite (`NaN`).
- `undefined`, `null`, and the empty string all clamp to the safe
  default.
- The returned budget is a fresh copy — mutating the result does not
  corrupt the module-scoped `TIER_BUDGETS` table.
- `routeProfile === "express"` continues to bypass the tier lookup
  entirely (uses `EXPRESS_BUDGET_OVERRIDE`).
- `checkBudgetExceeded` with an off-union tier returns a real
  `{ exceeded: boolean }` decision (computed against the safe-default
  budget) instead of throwing.

### 5.2 Standing recommendation

Any new `Record<GovernorTier, T>` lookup whose result is *not*
immediately field-dereferenced (e.g., spread, destructured, returned
through a coercion, or passed into another function) must route
through `normalizeExecutionTier` (or the equivalent
`getSynthesisBudget` pattern) before being consumed. Lookups whose
result is field-dereferenced on the very next line may rely on the
TypeScript literal union plus the `TypeError` fail-loud as their
defense.
