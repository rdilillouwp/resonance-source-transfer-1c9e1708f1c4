# Task #1634 — Production Verification: Canonical Failure Closure

**Verdict: ACCESS GAP + CRITICAL FINDING**

---

## Summary

Production database is accessible. However, the deploy boundary for Task #1631 cannot be
confirmed from available evidence. No post-deploy sessions exist to run the primary gate (Q2)
against a verified post-deploy window.

Additionally: the **6 most recent sessions in the production database** (created
2026-05-18 03:40:27–03:40:30 UTC — the last recorded production activity) still exhibit the
exact failure mode Task #1631 was designed to fix: `status=failed, publication_state=NULL,
failure_reason='Session stuck — cleaned up by watchdog'`. The sentinel audit action
`WATCHDOG_CANONICAL_FAILURE_CLOSURE` has **0 rows** in production `audit_logs`. These two
facts together strongly indicate that the #1631 fix was **not active** when the last batch of
production sessions ran.

This report must be re-run after a confirmed deployment of the #1631 fix and after sufficient
post-deploy traffic (≥ 24 hours, ≥ 1 watchdog-triggering session) has been recorded.

---

## Deployment Boundary

| Field | Value |
|---|---|
| Query timestamp (UTC) | 2026-05-22 ~08:00 UTC |
| Latest session `created_at` | 2026-05-18 03:40:32 UTC |
| Earliest deployment log entry | 2026-05-22 02:18:39 UTC |
| Latest deployment log boot | 2026-05-22 07:54:43 UTC |
| WATCHDOG_CANONICAL_FAILURE_CLOSURE audit rows | **0** |
| Post-deploy sessions (any) | **0** (no sessions after 2026-05-18) |
| Deploy SHA | Unverifiable from available data |

**ACCESS GAP REASON:** The `WATCHDOG_CANONICAL_FAILURE_CLOSURE` sentinel — added specifically
in #1631 and fired by the watchdog/orchestration-cap path — has 0 rows. This is the primary
evidence that either (a) #1631 has not been deployed, or (b) it was deployed after the last
production session (2026-05-18) and no sessions have been processed since. In either case,
Q2–Q5 cannot be evaluated against a confirmed post-deploy window.

---

## Q0 — Full Session Status Distribution (Pre-flight)

```sql
SELECT status, COUNT(*) AS cnt
FROM sessions
GROUP BY status
ORDER BY cnt DESC;
```

| status | cnt |
|---|---|
| completed_with_errors | 1295 |
| failed | 543 |
| completed | 402 |
| knowledge_gap | 204 |
| hardlocked | 51 |
| interrupted | 4 |
| **degraded** | **1** |

**Finding:** `degraded` appears as a session `status` with 1 row. This is the escape path
flagged by the task spec. Details: session ID 93, `status=degraded, publication_state=advisory,
failure_reason=baseline_missing_at_completion, created_at=2026-04-27`.

- The `publication_state` is set (`advisory`) so this is **not** a NULL coverage failure.
- However, `degraded` is NOT a defined runtime session status and should not appear here.
- `server/storage.ts:1551` includes `degraded` in a local `protectedTerminal` set — this
  confirms the latent inconsistency flagged in the task spec.
- **Flag for Task #1639** (terminal status set reconciliation). Does NOT cause FAIL here.

`interrupted` (4 rows) confirmed non-terminal per task spec — startup recovery transit state,
no `publication_state` required. Correct.

---

## Q1 — Historical Residual Repair Check

```sql
SELECT status, publication_state, failure_reason, COUNT(*) AS cnt
FROM sessions
WHERE publication_state IS NULL
  AND status = 'failed'
  AND failure_reason IN (
    'Session stuck — cleaned up by watchdog',
    'Session exceeded orchestration cap of 8 minutes'
  )
GROUP BY status, publication_state, failure_reason
ORDER BY cnt DESC;
```

| status | publication_state | failure_reason | cnt |
|---|---|---|---|
| failed | NULL | Session stuck — cleaned up by watchdog | 29 |
| failed | NULL | Session exceeded orchestration cap of 8 minutes | 1 |

**Total: 30 rows.** Task #1628 post-deploy audit found 24 residual rows. There are now **6
more** than at the #1628 audit.

### Q1 Detail — All NULL Watchdog Sessions

| id | failure_reason | created_at | updated_at |
|---|---|---|---|
| 2496 | Session stuck — cleaned up by watchdog | 2026-05-18 03:40:30 | 2026-05-18 03:56:21 |
| 2495 | Session stuck — cleaned up by watchdog | 2026-05-18 03:40:30 | 2026-05-18 03:56:21 |
| 2494 | Session stuck — cleaned up by watchdog | 2026-05-18 03:40:29 | 2026-05-18 03:56:22 |
| 2489 | Session stuck — cleaned up by watchdog | 2026-05-18 03:40:27 | 2026-05-18 03:56:22 |
| 2488 | Session stuck — cleaned up by watchdog | 2026-05-18 03:40:27 | 2026-05-18 03:56:22 |
| 2487 | Session stuck — cleaned up by watchdog | 2026-05-18 03:40:27 | 2026-05-18 03:56:21 |
| 2458 | Session stuck — cleaned up by watchdog | 2026-05-18 01:24:13 | 2026-05-18 01:49:16 |
| 2093 | Session stuck — cleaned up by watchdog | 2026-05-17 03:24:36 | 2026-05-17 03:45:11 |
| 2091 | Session stuck — cleaned up by watchdog | 2026-05-17 03:24:35 | 2026-05-17 03:50:12 |
| 2082 | Session stuck — cleaned up by watchdog | 2026-05-17 03:24:33 | 2026-05-17 03:50:11 |
| 2074 | Session stuck — cleaned up by watchdog | 2026-05-17 03:24:31 | 2026-05-17 04:00:28 |
| 2063 | Session stuck — cleaned up by watchdog | 2026-05-17 03:23:11 | 2026-05-17 03:45:11 |
| 2061 | Session stuck — cleaned up by watchdog | 2026-05-17 03:23:11 | 2026-05-17 03:50:12 |
| 2059 | Session stuck — cleaned up by watchdog | 2026-05-17 03:23:11 | 2026-05-17 03:50:11 |
| 2018 | Session stuck — cleaned up by watchdog | 2026-05-17 02:43:39 | 2026-05-17 02:59:59 |
| 2000 | Session stuck — cleaned up by watchdog | 2026-05-17 02:41:17 | 2026-05-17 03:09:59 |
| 1853 | Session stuck — cleaned up by watchdog | 2026-05-15 23:39:54 | 2026-05-16 00:00:15 |
| 1833 | Session stuck — cleaned up by watchdog | 2026-05-15 23:34:13 | 2026-05-16 00:00:43 |
| 1817 | Session stuck — cleaned up by watchdog | 2026-05-15 23:34:03 | 2026-05-16 00:00:43 |
| 1801 | Session stuck — cleaned up by watchdog | 2026-05-15 23:32:16 | 2026-05-16 00:00:41 |
| 1777 | Session stuck — cleaned up by watchdog | 2026-05-15 23:17:14 | 2026-05-15 23:35:41 |
| 1761 | Session stuck — cleaned up by watchdog | 2026-05-15 23:14:05 | 2026-05-15 23:52:00 |
| 1563 | Session exceeded orchestration cap of 8 min | 2026-05-13 09:29:50 | 2026-05-13 09:42:47 |
| 1289 | Session stuck — cleaned up by watchdog | 2026-05-11 15:47:27 | 2026-05-11 16:03:37 |
| 73 | Session stuck — cleaned up by watchdog | 2026-04-07 21:08:25 | 2026-04-07 21:24:24 |
| 72 | Session stuck — cleaned up by watchdog | 2026-04-07 08:40:55 | 2026-04-07 09:07:27 |
| 70 | Session stuck — cleaned up by watchdog | 2026-04-07 07:33:46 | 2026-04-07 07:53:21 |
| 69 | Session stuck — cleaned up by watchdog | 2026-04-07 06:00:41 | 2026-04-07 06:13:38 |
| 68 | Session stuck — cleaned up by watchdog | 2026-04-07 05:43:56 | 2026-04-07 06:00:17 |
| 59 | Session stuck — cleaned up by watchdog | 2026-04-05 00:56:21 | 2026-04-05 01:24:31 |

**Classification:**
- Sessions 2487–2496 and 2458 (created 2026-05-18): **6 new post-#1628-audit watchdog NULL
  rows.** These are the MOST RECENT sessions in the database. The fix was not active for them.
- Sessions 2059–2093, 2000–2018, 1761–1853 (2026-05-15 to 2026-05-17): pre-deploy rows from
  a period when the fix was not yet merged/deployed.
- Sessions 59–1289 (2026-04-05 to 2026-05-11): pre-#1628 historical rows.

All 30 rows are classified **pre-deploy** (fix not active). **HIGH** severity per task spec.
Does NOT constitute FAIL under the PASS definition, but triggers mandatory re-verification once
the fix is confirmed deployed and traffic flows.

---

## Q2 — Post-Deploy Terminal NULL Audit (PRIMARY GATE)

```sql
SELECT status, publication_state, COUNT(*) AS cnt
FROM sessions
WHERE created_at >= ':deploy_timestamp'
  AND status IN (
    'completed','completed_with_errors','knowledge_gap',
    'failed','hardlocked','hardlocked_reviewable'
  )
  AND publication_state IS NULL
GROUP BY status, publication_state
ORDER BY cnt DESC;
```

**Cannot evaluate.** Deploy timestamp is unverifiable and no post-deploy sessions exist.

For reference, the all-time terminal NULL breakdown is:

| status | total | null_pub | has_pub |
|---|---|---|---|
| completed_with_errors | 1295 | 2 | 1293 |
| failed | 543 | 55 | 488 |
| completed | 402 | 43 | 359 |
| knowledge_gap | 204 | 0 | 204 |
| hardlocked | 51 | 12 | 39 |

Additional findings on non-watchdog NULL rows:
- **completed/NULL (43 rows):** All created 2026-03-10 to 2026-04-15, predating `publication_state`
  field introduction. Pre-feature era, not a runtime defect.
- **hardlocked/NULL (12 rows):** All created 2026-03-14 to 2026-04-01, also pre-feature era.
- **failed/NULL (55 rows):** 30 are watchdog/orch-cap (Q1 above). The remaining 25 include
  15 with `failure_reason=NULL` (both `status` and `failure_reason` are NULL — likely very
  early sessions before failure tracking was implemented) and 10 other failure types.
- **completed_with_errors/NULL (2 rows):** Need investigation — may be pre-feature era but
  `completed_with_errors` typically carries `publication_state=advisory`.

**Q2 verdict: CANNOT EVALUATE — ACCESS GAP (no post-deploy sessions)**

---

## Q3 — Watchdog-Specific Post-Deploy Audit

Same ACCESS GAP applies. All-time result: 30 NULL watchdog rows (see Q1 detail above).
No `WATCHDOG_CANONICAL_FAILURE_CLOSURE` audit action exists in any row.

**Q3 verdict: CANNOT EVALUATE — ACCESS GAP**

---

## Q4 — All Post-Deploy Failed Sessions Publication Coverage

All-time failed session publication coverage:

| publication_state | failure_reason | cnt |
|---|---|---|
| failed | SessionStateTransition: Routes terminal write (route_failed) | 204 |
| failed | SessionStateTransition: [RECOVERABLE] validated_complete_synthesis_missing_watchdog | 189 |
| NULL | Session stuck — cleaned up by watchdog | 29 |
| failed | FinalizationGateFailure: terminal_failure | 23 |
| failed | invariant_violation:ADVISORY_OUTPUT_COLLAPSE | 18 |
| NULL | (no failure_reason) | 15 |
| failed | SessionStateTransition: [RECOVERABLE] long_running_stuck_watchdog | 14 |
| failed | SessionStateTransition: [RECOVERABLE] no_phase_progress_watchdog | 13 |
| advisory | Routes terminal write (route_failed) | 10 |
| failed | SessionStateTransition: [RECOVERABLE] synthesis_complete_not_finalized_watchdog | 8 |
| NULL | Session failed. 6/6 phases completed. | 4 |
| withheld | Session failed | 4 |
| NULL | Session failed | 2 |
| NULL | Session failed. 7/6 phases completed. | 2 |
| withheld | Routes terminal write (route_failed) | 2 |
| NULL | Session exceeded orchestration cap of 8 minutes | 1 |
| NULL | SYNTHESIS_FAILURE: All recovery steps failed | 1 |
| withheld | Session stuck — cleaned up by watchdog | 1 |
| failed | invariant_violation:CERTIFIED_OUTPUT_COLLAPSE | 1 |
| NULL | Session failed. 10/18 phases completed. | 1 |

**Q4 verdict: CANNOT EVALUATE against post-deploy window — ACCESS GAP**

---

## Q5 — Canonical Overwrite Audit

```sql
SELECT s.id, s.status, s.publication_state, s.failure_reason, s.updated_at, s.completed_at
FROM sessions s
WHERE publication_state IN ('certified', 'advisory', 'withheld')
  AND (failure_reason ILIKE '%watchdog%' OR ...)
ORDER BY s.updated_at DESC LIMIT 100;
```

**Result: 0 rows.** No certified/advisory/withheld session has been mutated by a watchdog
cleanup reason. Canonical state integrity is intact for all non-NULL sessions.

**Q5 verdict: PASS (all time)**

---

## Q6 — Repair Event Audit

```sql
SELECT action, COUNT(*) AS cnt, MIN(created_at), MAX(created_at)
FROM audit_logs
WHERE action IN (
  'WATCHDOG_CANONICAL_FAILURE_CLOSURE',
  'TERMINAL_PUBLICATION_STATE_REPAIRED',
  'NULL_PUBLICATION_STATE_REPAIRED',
  'ORCHESTRATION_CAP_CANONICAL_FAILURE_CLOSURE'
)
GROUP BY action;
```

**Result: 0 rows.** None of the sentinel audit actions from Task #1631 exist in production.

This is the strongest evidence that Task #1631 has not fired in production — either because
the fix has not been deployed, or because it was deployed after all production traffic stopped
(2026-05-18 03:56 UTC).

**Q6 verdict: CANNOT EVALUATE — fix sentinel absent**

**Task #1669 amendment:** The `ORCHESTRATION_CAP_CANONICAL_FAILURE_CLOSURE` action was never
emitted in any build prior to Task #1669 because it was only in a `catch` block that was
unreachable in practice (0 of 16 production cap-hit sessions triggered it). Task #1669 added
this sentinel to the active V2 happy path. For future re-runs of Q6, query both
`ORCHESTRATION_CAP_CANONICAL_FAILURE_CLOSURE` (orchestration-cap) and
`WATCHDOG_CANONICAL_FAILURE_CLOSURE` (cleanupStaleSessions / synthesis-stall / max-runtime).
See `reports/task-1644-controlled-watchdog-verification.md` → "Task #1669 Resolution" for the
full call-graph and updated SQL.

---

## Q7 — Full Status/Publication Distribution

```sql
SELECT status, publication_state, COUNT(*) AS cnt,
  ROUND(COUNT(*) * 100.0 / SUM(COUNT(*)) OVER (), 2) AS pct_of_total
FROM sessions
GROUP BY status, publication_state
ORDER BY cnt DESC;
```

| status | publication_state | cnt | pct |
|---|---|---|---|
| completed_with_errors | advisory | 1291 | 51.64% |
| failed | failed | 470 | 18.80% |
| completed | certified | 359 | 14.36% |
| knowledge_gap | withheld | 204 | 8.16% |
| failed | NULL | 55 | 2.20% |
| completed | NULL | 43 | 1.72% |
| hardlocked | withheld | 39 | 1.56% |
| hardlocked | NULL | 12 | 0.48% |
| failed | advisory | 10 | 0.40% |
| failed | withheld | 8 | 0.32% |
| interrupted | NULL | 4 | 0.16% |
| completed_with_errors | NULL | 2 | 0.08% |
| completed_with_errors | withheld | 2 | 0.08% |
| degraded | advisory | 1 | 0.04% |

**Total terminal NULL rate** (excluding `interrupted` which is non-terminal):
- failed/NULL: 55/543 = **10.1%**
- completed/NULL: 43/402 = **10.7%** (pre-feature era)
- hardlocked/NULL: 12/51 = **23.5%** (pre-feature era)

These rates are well above the 0.25% threshold defined in the PASS criteria, but all NULL rows
are attributable to pre-feature-era sessions or pre-#1631 watchdog failures. Once the fix is
confirmed deployed and pre-feature rows are excluded, post-deploy rates are expected to be 0%.

**Q7 verdict: CANNOT EVALUATE post-deploy — no post-deploy sessions**

---

## Q8 — Scanner/Repair Idempotency

```sql
SELECT DATE_TRUNC('hour', created_at) AS hour, action, COUNT(*) AS cnt
FROM audit_logs
WHERE action ILIKE '%REPAIR%'
GROUP BY hour, action
ORDER BY hour DESC, cnt DESC;
```

`REPAIR_PASS_APPLIED` is the active scanner action. Latest entry: 2026-05-18 04:00 UTC.
Pattern is consistent burst activity aligned with session runs — no runaway growth.

The repair scanner is functional and stopping when sessions stop. No leakage pattern.

**Q8 verdict: PASS (no scanner leakage)**

---

## Verdict Summary

| Query | Verdict | Notes |
|---|---|---|
| Q0 Status distribution | PASS with NOTE | `degraded` status (1 row, old) — flag for #1639 |
| Q1 Historical residual | HIGH / ACCESS GAP | 30 rows (was 24); 6 new from 2026-05-18 — pre-deploy |
| Q2 Post-deploy terminal NULL | **ACCESS GAP** | No post-deploy sessions exist |
| Q3 Post-deploy watchdog NULL | **ACCESS GAP** | No post-deploy sessions exist |
| Q4 Post-deploy failed coverage | **ACCESS GAP** | No post-deploy sessions exist |
| Q5 Canonical overwrite | PASS | 0 canonical state mutations |
| Q6 Repair events | CANNOT EVALUATE | 0 sentinel rows — fix not confirmed deployed |
| Q7 NULL ratio post-deploy | **ACCESS GAP** | No post-deploy sessions exist |
| Q8 Scanner idempotency | PASS | No leakage |

### Overall Verdict: **ACCESS GAP**

The fix from Task #1631 cannot be verified in production because:
1. The deploy boundary is unverifiable (no WATCHDOG_CANONICAL_FAILURE_CLOSURE sentinel rows).
2. No post-deploy sessions exist in production after 2026-05-18 03:40:32 UTC.
3. The 6 most recent sessions in the database still exhibit the exact failure mode.

This task must be re-run once a confirmed post-#1631 deployment is live and at least one
watchdog-triggering session has been recorded (or 24 hours of general traffic has passed).

### Critical Notes for Re-Run

- The 30 NULL watchdog rows now present (vs. 24 at #1628 audit) confirm active leakage
  continued until at least 2026-05-18. The 6 newest sessions (IDs 2487–2496) are direct
  evidence of the un-patched path still firing as of last production activity.
- `completed_with_errors/NULL` (2 rows) should be investigated — unlike `completed/NULL` and
  `hardlocked/NULL` (both clearly pre-feature era), `completed_with_errors` is the dominant
  status type (1295 rows) and the 2 NULL rows need a date/cause check.
- `degraded` session status (1 row, session 93) is a latent state-machine inconsistency;
  route to Task #1639.

---

## Relevant Files for Follow-up

- `server/storage.ts:1280,1336,1551` — three competing terminal-status sets
- `server/lib/runtime/session-state-guards.ts:11-17` — `PROTECTED_TERMINAL_STATUSES`
- `server/index.ts:974-983` — `TERMINAL_STATUSES_FOR_SCAN`, `STATUS_TO_PUBLICATION_STATE`
- `server/routes.ts:813-820` — orchestration cap catch fallback (**Task #1669**: block retained
  as error-handling fallback; now emits `ORCHESTRATION_CAP_CANONICAL_FAILURE_CLOSURE` instead
  of the previously incorrect `WATCHDOG_CANONICAL_FAILURE_CLOSURE`; active V2 path now also
  emits `ORCHESTRATION_CAP_CANONICAL_FAILURE_CLOSURE` unconditionally after success)

---

*Report generated: 2026-05-22 UTC. Queries run against Replit production read replica.*
*No secrets, credentials, or PII included in this document.*
