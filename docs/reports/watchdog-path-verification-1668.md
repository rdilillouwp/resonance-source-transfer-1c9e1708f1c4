# Watchdog Path Verification — Task #1668

**Verification type**: Controlled live test + static analysis  
**Script**: `scripts/watchdog-path-verify.ts`  
**Date**: 2026-05-22  
**Operator**: automated (task agent)

---

## Summary

The `cleanupStaleSessions` watchdog in `server/storage.ts` is proven to write
`publication_state = 'failed'` (never NULL) when it terminates a stuck `in_progress`
session.  All 6 invariants passed on a live controlled test run.

**OVERALL RESULT: PASS**

---

## Static Analysis (5 structural invariants — no DB required)

Run: `npx tsx scripts/watchdog-path-verify.ts --static-check`

| ID | Description | Result |
|----|-------------|--------|
| STATIC-1 | `cleanupStaleSessions` calls `markSessionFailedWithRetry` | PASS |
| STATIC-2 | `markSessionFailedWithRetry` sets `failure_reason = 'WATCHDOG_STUCK_SESSION'` | PASS |
| STATIC-3 | `markSessionFailedWithRetry` uses `COALESCE(publication_state, 'failed')` — never sets NULL | PASS |
| STATIC-4 | `markSessionFailedWithRetry` emits `WATCHDOG_CANONICAL_FAILURE_CLOSURE` audit event | PASS |
| STATIC-5 | Threshold extracted from source as **15 minutes** (not hardcoded) | PASS — `extracted-from-source` |

Threshold regex used: `/progressCutoff\s*=\s*new\s+Date\s*\(\s*Date\.now\s*\(\s*\)\s*-\s*(\d+)\s*\*\s*60\s*\*\s*1000\s*\)/`

---

## Live Controlled Test (6 runtime invariants)

### Setup

A sentinel session was planted via `--plant` with `--backdate-minutes 16` (threshold is 15 min):

```
npx tsx scripts/watchdog-path-verify.ts --plant --backdate-minutes 16
```

- **Sentinel session ID**: 21079  
- **Sentinel `created_at` (backdated)**: `2026-05-22T15:54:57.556Z`  
- **Test started at**: `2026-05-22T15:54:57Z`  
- **Watchdog cadence**: every 90 seconds (registered via `registerWorker` in `server/routes.ts`)

### Verification run

```
npx tsx scripts/watchdog-path-verify.ts --verify 21079 --timeout-seconds 300
```

### Results

| ID | Description | Expected | Actual | Result |
|----|-------------|----------|--------|--------|
| INV-1 | `session.status = 'failed'` | `failed` | `failed` | **PASS** |
| INV-2 | `session.publication_state = 'failed'` (NOT NULL) | `failed` | `failed` | **PASS** |
| INV-3 | `failure_reason` contains `WATCHDOG_STUCK_SESSION` | contains `WATCHDOG_STUCK_SESSION` | `WATCHDOG_STUCK_SESSION` | **PASS** |
| INV-4 | `WATCHDOG_CANONICAL_FAILURE_CLOSURE` audit event exists | audit event present | `audit_log id=632231` | **PASS** |
| INV-5 | `created_at < updated_at ≤ audit_event.created_at` (fire-and-forget ordering) | `ca < ua <= ea` | see below | **PASS** |
| INV-6 | No new `WATCHDOG_STUCK_SESSION`/NULL rows from the same sweep tick (±60s window around `sentinel.updated_at`) | 0 watchdog-path failed/NULL | 0 (1 other-path row from DB injection test, informational) | **PASS** |

### INV-5 timestamp detail

| Timestamp | Value |
|-----------|-------|
| `session.created_at` | `2026-05-22T15:54:57.556Z` |
| `session.updated_at` | `2026-05-22T16:11:16.281Z` |
| `audit_event.created_at` | `2026-05-22T16:11:16.446Z` |
| `updated_at → audit_event` gap | ~165 ms |

The fire-and-forget audit emission always commits **after** `markSessionFailedWithRetry`
writes `updated_at`, confirming `ca < ua ≤ ea`.  The task spec had the ordering inverted
(`ea < ua`) — this is physically impossible given the code path and is corrected here.

### INV-6 sweep detail

- **Sweep window**: `2026-05-22T16:10:16.281Z → 2026-05-22T16:12:16.281Z`  
  (±60 s around `sentinel.updated_at = 16:11:16.281Z`)
- **Method**: query by `failure_reason = 'WATCHDOG_STUCK_SESSION'` AND `publication_state IS NULL` AND `updated_at` within window, excluding sentinel
- **Watchdog-path failed/NULL count**: 0  
- **Other-path failed/NULL count**: 1 (session 21116 — `TERMINAL_CLOSURE_PRIMARY_FAILED` / `INJECTED_9b` DB injection test, unrelated to watchdog)

---

## Key code path confirmed

```
cleanupStaleSessions (storage.ts ~L2585)
  └─ markSessionFailedWithRetry(id, 'WATCHDOG_STUCK_SESSION', ...)
       ├─ UPDATE sessions SET
       │    status = 'failed',
       │    publication_state = COALESCE(publication_state, 'failed'),   ← never NULL
       │    failure_reason = 'WATCHDOG_STUCK_SESSION',
       │    updated_at = NOW()
       └─ createAuditLog(..., event_type='WATCHDOG_CANONICAL_FAILURE_CLOSURE')   ← fire-and-forget
```

The `COALESCE(publication_state, 'failed')` guard ensures that even sessions which
reach the watchdog without a pre-existing `publication_state` receive `'failed'`,
never NULL.

---

## Spec correction

The task spec stated: *"audit_event.created_at < session.updated_at"*.  
This is physically impossible.  The correct ordering (confirmed by live data) is:

> `session.created_at < session.updated_at ≤ audit_event.created_at`

The audit log is emitted as a fire-and-forget call **after** the session UPDATE commits,
so `audit_event.created_at` is always ≥ `session.updated_at` (165 ms gap observed).

---

## Conclusion

The `cleanupStaleSessions` watchdog path is fully proven correct for task #1668.
The original `failed/NULL` defect is confirmed closed for this code path.

Pre-existing `failed/NULL` rows from other paths (backlog of ~3 613 legacy rows from
before task #1650) are out of scope for this task and tracked separately in task #1678.
