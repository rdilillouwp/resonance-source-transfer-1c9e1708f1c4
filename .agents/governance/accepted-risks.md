# RESONANCE — Accepted Risk Register

This file records architectural risks that have been investigated, determined to be real but bounded, and formally accepted. Each entry includes the risk, its impact boundary, the mitigations in place, and the conditions under which the risk should be revisited.

Entries are append-only. Resolved risks are marked RESOLVED with the resolving task number.

---

## Non-Impacting Items (Closed — No Code Change Required)

The following items were originally flagged as deferred. Code investigation confirmed each is non-impacting under the current architecture.

| ID | Finding | Code Evidence |
|----|---------|---------------|
| C3/H26 | NORMALIZATION_UNKNOWN does not loop — it exits immediately | `absolute-decision-enforcer.ts` line 2330: `return { output: "ADES HARD FAIL — DECISION NORMALIZATION UNKNOWN", enforcement: enforcementResult };` — function-level `return` inside `while (attempts < ADES_HARD_FAIL_CAP)` (cap = 3, line 18). This exits the entire function, not just an iteration. |
| H9/H10 | Phase-classification unknown-phase defaults are fail-closed | `phase-classification.ts` lines 196–201: `getPhaseClassification` returns `"REQUIRED_ENFORCEMENT_PHASE"` for any unregistered phase (strictest classification). Lines 976–986: `validateAndThrowOnUnknownPhaseRoute` throws at route-build/startup time for any unregistered phase ID, so no unknown phase can enter a live session. |
| H15 | All 6 stale routeProfile read sites confirmed fixed | `execution-governor.ts` lines 1922–1952: `getDGExecutionBudget` uses `resolveCanonicalRouteAuthority`; `routeProfile_derived` source guard prevents PAR cap trigger. `phase-executor.ts` line 318: `resolveRouteProfilePrecedence(lockedRouteFamily, routeProfile)`. `emergence-detector.ts` line 19: `resolveEffectiveRouteProfile` applies `lockedRouteFamily` precedence. |
| H21 | Phase reuse cache cannot have concurrent same-phase misses | `phase-controller.ts` lines 830–837: `_sessionInFlightPhases` (Map<number, Set<string>>) — "Prevents two concurrent advanceSession calls from executing the same phase simultaneously (concurrent in-process duplicate). Each phaseId is added to the Set just before execution begins." This eliminates the concurrent-miss scenario entirely: no two concurrent executions of the same (sessionId, phaseId) pair can occur. |

---

## RESOLVED Items

### AR-001 — Credit Double-Spend Race (C4) — RESOLVED

**Status:** RESOLVED (fixed)
**Resolved:** 2026-07-25
**Resolution:** User directed fix. `atomicReserveAccountRun` method added to `DatabaseStorage` (server/storage.ts). The method combines the balance check and deduction in a single `UPDATE accounts SET runBalance = runBalance - $amount WHERE id = $accountId AND runBalance >= $amount RETURNING runBalance` conditional UPDATE, plus the token claim (`UPDATE userSessions SET hasRun = true WHERE sessionToken = $token AND hasRun = false`) in the same DB transaction. Two concurrent callers can never both commit: PostgreSQL serializes row-level updates and the second UPDATE's WHERE clause returns 0 rows. Both routes.ts call sites (lines 15103 and 17468) migrated from the separate `tryMarkSessionTokenUsed` + `deductAccountRun` pair to the new atomic method.
**Tests:** `tests/unit/credit-atomicity.test.ts` — 10 deterministic tests covering concurrent race, insufficient balance, token-already-claimed rollback, negative-balance prevention, retry double-charge prevention, and settlement lifecycle.

---

## Accepted Risk Items

### AR-002 — purgeSession TX-2 Row-Lock Span (M9)

**Status:** ACCEPTED
**Accepted:** 2026-07-25
**Sign-off:** User-confirmed 2026-07-25 ("AR-002 may be documented as a bounded residual risk if current code and tests confirm it affects only rows for the single purged session, does not block unrelated sessions, and has no demonstrated user impact at current scale.")

### Risk

`purgeSession` (`server/storage.ts`, ~line 6683) is split into four separate transactions (TX-1 through TX-4). TX-2 performs DELETE operations across 20+ child tables in a single transaction, each scoped to `WHERE session_id = ${sid}` (or equivalent FK column). This holds row-level locks across 20+ tables for the duration of TX-2.

### Confirmed Scope

- All row locks are scoped to the target session's rows only (`WHERE session_id = ${sid}`). No table-level locks are acquired.
- Lock contention applies only to that specific session's data. Concurrent queries on other sessions are not blocked.
- Purge is triggered post-completion or by admin action; it does not race with active session writes on the same session.
- No demonstrated user impact at current scale.

### Mitigations In Place

1. `purgeSession` is already split into four separate transactions; it is not a single long transaction.
2. Purge is an admin-initiated or post-completion operation, not in the hot path.
3. A code comment in `purgeSession` documents the simplification path: once FK cascades are confirmed end-to-end, TX-2 collapses to a single `DELETE FROM sessions WHERE id = ${sid}`, cascading all child rows automatically.

### Conditions for Revisit

- If purge operations are observed to cause measurable lock-wait latency on concurrent queries.
- When FK cascade migrations are complete and verified — at that point, TX-2 should be collapsed to a single DELETE.
- Fix path: confirm all child tables have `ON DELETE CASCADE` on their `session_id` FK, then replace TX-2's 20+ DELETEs with a single `DELETE FROM sessions WHERE id = ${sid}`.
