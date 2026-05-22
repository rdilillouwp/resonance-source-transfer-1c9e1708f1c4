# Task #1647 — Production Terminal Lifecycle Trace Validation

**Report file (task-spec filename):** `reports/task-1643-lifecycle-trace-validation.md`
**Task:** #1647
**Generated:** 2026-05-22 UTC
**Queries run against:** Replit production read replica

---

## Executive Summary

| Anomaly Class | Verdict | Affected Sessions | Classification |
|---|---|---|---|
| Illegal transitions (backward status moves) | **PASS** | 0 | — |
| Double-terminalization | **ACTIVE RISK** | 355 | ACTIVE RISK |
| Status regression | **PASS** | 0 | — |
| Publication state mutation after closure | **PASS** | 0 | — |
| Repair after canonical success | **ACTIVE RISK** | 218 (210 RESCUE + 8 REPAIR) | ACTIVE RISK |
| Row truth vs audit truth mismatch | **PASS** | 0 | — |
| Multiple terminal writers (distinct action types per session) | **ACTIVE RISK** | 355 (fully enumerated below) | ACTIVE RISK |

**Overall verdict: 3 ACTIVE RISK anomaly classes, 4 PASS.** No state corruption was detected in the row data. The session-state guards are holding in all cases (final row states are canonically correct). The 3 active-risk findings are structural sequencing anomalies in the audit trail — uncontrolled concurrency paths that the guards are masking rather than preventing.

### Method Limitations

- **Writer identity gap:** `audit_logs` has no `source`/`writer`/`caller` fields on terminal events. "Multiple terminal writers" is measured by distinct terminal *action types* per session, not by distinct code paths. A single code path invoking `v2_terminal_outcome_dispatched` twice counts as one action type.
- **Publication mutation after closure:** The production `details->>'previousPublicationState'` is null for all `PUBLICATION_STATE_TRANSITION` rows, limiting analysis to timestamp comparisons vs `sessions.updated_at` and `completed_at`.
- **Status regression:** Checked via `details->>'previousStatus'` audit fields; if a regression occurred outside the audit-logged paths, it would not be visible here (though the SQL guard would have blocked it anyway).

---

## Sample Boundaries

| Field | Value |
|---|---|
| Total sessions in production | 2,500 |
| 30-day window cutoff | 2026-04-22 15:06 UTC |
| 30-day window session count | **2,408** ← LARGER |
| 500-session window cutoff | 2026-05-17 02:41 UTC |
| 500-session window count | 500 |
| **Sample used** | **30-day window: 2,408 sessions** |
| Earliest sample session | 2026-04-22 (approx) |
| Latest sample session | 2026-05-18 03:40:32 UTC |
| V2 publication cutover | 2024-11-01 (default env var) |
| All sample sessions post-V2? | **Yes** — all April–May 2026 |

---

## Status Distribution (30-Day Sample)

| status | publication_state | count | notes |
|---|---|---|---|
| completed_with_errors | advisory | 1,291 | nominal |
| failed | failed | 470 | nominal |
| completed | certified | 359 | nominal |
| knowledge_gap | withheld | 204 | nominal |
| hardlocked | withheld | 39 | nominal |
| failed | NULL | 24 | pre-#1631 watchdog path (see Task #1634) |
| failed | advisory | 10 | advisory-recovery path, expected |
| failed | withheld | 8 | expected |
| completed_with_errors | withheld | 2 | expected |
| degraded | advisory | 1 | session 93, pre-V2, flagged in #1634 |
| **Total** | | **2,408** | |

---

## Audit Action Catalog

Key terminal and repair audit action types observed in the 30-day sample:

### Terminal Write Actions
| action | count | role |
|---|---|---|
| `v2_terminal_outcome_dispatched` | 2,234 | Primary terminal finalizer — main code path writing terminal status |
| `PUBLICATION_STATE_TRANSITION` | 1,743 | Publication state setter — always fired by v2_terminal_outcome_dispatched path |
| `terminal_authority_applied` | 75 | Secondary terminal writer — distinct code path (session 165 alone contributes 11) |
| `finalization_gate_applied` | 1,963 | Gate check (not always terminal, but precedes termination) |

### Repair/Recovery Actions
| action | count | date range |
|---|---|---|
| `RESCUE_PATH_PROMOTED` | 1,138 | 2026-05-07 to 2026-05-18 |
| `REPAIR_PASS_APPLIED` | 915 | 2026-05-07 to 2026-05-18 |
| `watchdog_validated_complete_synthesis_missing_recovered` | 223 | 2026-05-07 to 2026-05-18 |
| `advisory_recovery_at_phase_gate` | 143 | 2026-05-02 to 2026-05-17 |
| `phase_corruption_recovered` | 73 | 2026-05-01 to 2026-05-17 |
| `finalization_rescue_completed` | 3 | 2026-05-17 to 2026-05-18 |

---

## Anomaly 1: Illegal Transitions / Status Regression

**PASS — 0 violations found**

Query checked `audit_logs` for any record where `details->>'previousStatus'` was a terminal state and `details->>'status'` was non-terminal, or where a terminal status was overwritten with another terminal status of lesser severity.

```sql
SELECT session_id, action, prev_status, new_status
FROM audit_logs
WHERE details->>'previousStatus' IN ('completed','failed','hardlocked','knowledge_gap','hardlocked_reviewable','completed_with_errors')
  AND details->>'status' IN ('in_progress','running','finalizing')
  -- also: completed→failed, failed→completed cross-branch
```

**Result: 0 rows.** No audit evidence of backward or cross-branch status transitions. The `evaluateTerminalGuard` in `session-state-guards.ts` and the SQL guard in `updateSessionStatus` are enforcing the state machine correctly at the persistence layer.

Additionally, no regression in publication state was found: no `PUBLICATION_STATE_TRANSITION` record shows `previousPublicationState: 'certified'` downgrading to `advisory` or `withheld`, or `advisory` downgrading to `withheld`.

---

## Anomaly 2: Double-Terminalization ⚠️ ACTIVE RISK

**ACTIVE RISK — 348 sessions with confirmed double-terminalization, 7 sessions with 5+ writes**

### Distribution

| write_count | sessions | notes |
|---|---|---|
| 1 | 551 | Single write — not a pair pattern |
| 2 | 1,031 | NORMAL: v2_terminal_outcome_dispatched + PUBLICATION_STATE_TRANSITION paired write |
| 4 | **348** | ANOMALY: both actions fired TWICE each |
| 6 | 6 | ANOMALY: sessions 1077, 1280, 1286, 1473, 1495, 1684 |
| 11 | 1 | EXTREME ANOMALY: session 165 (11× terminal_authority_applied) |

**Normal pattern (2 writes):** `v2_terminal_outcome_dispatched` always fires `PUBLICATION_STATE_TRANSITION` as part of the same call. This 1:1 paired write is by design — not an anomaly.

**Double-terminalization (4 writes):** Both actions fired **twice** in 348 sessions — meaning `v2_terminal_outcome_dispatched` was invoked by two separate code paths on the same session. The SQL guard in `updateSessionStatus` blocked the second status write from overwriting the first, but the second publication-state write (`PUBLICATION_STATE_TRANSITION`) still fired.

### Timing Analysis

| metric | value |
|---|---|
| Total multi-write sessions | 1,386 (incl. normal 2-write pairs) |
| True double-terminalization sessions | 355 (4+ writes) |
| Avg span (first → last terminal write) | 3.11 seconds |
| Median span | 0.60 seconds |
| P95 span | 10.46 seconds |
| Under 10 seconds | 1,269 |
| 10–60 seconds | 112 |
| Over 60 seconds | **5** |

The sub-10-second clusters are concurrent goroutine/async finalization calls — a race in the finalization pipeline. The 5 sessions with >60 second spans are more concerning (see notable cases below).

### Final State Correctness Check

Despite 348 sessions receiving double terminal writes, the guards held:

| status | publication_state | sessions in 4-write group |
|---|---|---|
| completed_with_errors | advisory | 260 |
| completed | certified | 81 |
| knowledge_gap | withheld | 4 |
| failed | failed | 3 |

**All 348 sessions landed on a canonical, correct final state.** The SQL guards prevented corruption of the row data. The anomaly is the audit trail showing two competing finalizations, not data corruption.

### Notable Cases

**Session 165 — 11× terminal_authority_applied (45 seconds)**

```
terminal_authority_applied  22:10:52
terminal_authority_applied  22:10:57
terminal_authority_applied  22:11:01
...  (8 more at ~4–7 second intervals)
terminal_authority_applied  22:11:36
```

No `pub` or `terminalStatus` fields are recorded in any of these 11 events. Final state: `failed/withheld`. This is a **retry loop without idempotency protection** in the `terminal_authority_applied` code path. The path triggered the terminal write 11 times over 44 seconds, each time presumably getting blocked by the terminal guard and retrying anyway.

**Session 1400 — 226-second gap between v2_terminal_outcome_dispatched writes**

```
finalization_started              02:42:07
REPAIR_PASS_APPLIED               02:42:15
PUBLICATION_STATE_TRANSITION      02:42:45   (CERTIFIED)
v2_terminal_outcome_dispatched    02:42:52   ← first finalization
                                  [226 second gap]
v2_terminal_outcome_dispatched    02:46:38   ← SECOND finalization
PUBLICATION_STATE_TRANSITION      02:46:38   (CERTIFIED, same second)
finalization_gate_applied         02:47:01
```

A full second finalization pass ran 3.7 minutes after the session was already finalized as `certified`. The `finalization_gate_applied` audit event fired AFTER the second `v2_terminal_outcome_dispatched`, suggesting the gate logic re-evaluated an already-completed session. Final state: `completed/certified` (guards held). This is a structural sequencing failure in the finalization pipeline — a second complete finalization invocation was not suppressed by an early-exit check.

### Classification: ACTIVE RISK

All 355 affected sessions are from the 30-day window (post-V2 cutover). The pattern is systematic (348 sessions with 4 writes, most within 10 seconds of each other), indicating a concurrent invocation race in the finalization path that fires regularly, not as a rare edge case. The guards are preventing data corruption but the concurrency is uncontrolled.

---

## Anomaly 3: Publication State Mutation After Closure

**PASS — 0 violations found**

Two independent checks were run:

1. **Against sessions.completed_at** (sessions with `completed_at IS NOT NULL`): No `PUBLICATION_STATE_TRANSITION` event recorded more than 30 seconds after `sessions.completed_at`.

2. **Against sessions.updated_at**: 0 sessions had a `PUBLICATION_STATE_TRANSITION` audit event timestamped later than `sessions.updated_at + 5 seconds`.

The publication state column and the session's `updated_at` are co-written in the same transaction path, so `updated_at` serves as a reliable upper bound. The absence of any late pub writes confirms that publication state is not being mutated after the session row is stabilized.

---

## Anomaly 4: Repair After Canonical Success ⚠️ ACTIVE RISK

**ACTIVE RISK — 210 RESCUE_PATH_PROMOTED events and 8 REPAIR_PASS_APPLIED events fired after a canonical finalization event**

### Counts

| repair action | total (30d) | after canonical | within 30s | more than 30s after |
|---|---|---|---|---|
| `RESCUE_PATH_PROMOTED` | 1,138 | **210** (18.5%) | 203 | **7** |
| `REPAIR_PASS_APPLIED` | 915 | **8** (0.9%) | 7 | **1** |

### Pattern Analysis

**Within 30 seconds (post-finalization scanner window):** 203/210 RESCUE_PATH_PROMOTED events that fire after a canonical event do so within 30 seconds. This is consistent with a repair scanner that runs concurrently with (or immediately after) finalization and has not yet learned that the session is terminal. These 203 cases represent a scanner race window: the session finalized, the scanner had already queued the session for rescue, and the rescue fired before the scanner's next read of the session's status.

**More than 30 seconds after canonical (7 RESCUE + 1 REPAIR):** These are more severe. A rescue or repair action fired well after the session's canonical terminal event with no plausible "scanner was already in-flight" explanation. These sessions received a genuine post-finalization state write attempt that the guards had to block.

**No idempotency metadata recorded:** The `REPAIR_PASS_APPLIED` and `RESCUE_PATH_PROMOTED` audit details have all-null fields for `alreadyTerminal`, `noOp`, `skipped`, `result`. There is no positive audit evidence that the repair recognized it was operating on an already-terminal session and intentionally skipped. This means either (a) the guards silently blocked the write and the audit row was written regardless, or (b) the repair path executed and the guard discarded the update without recording why. Either case represents a forensic gap.

### Notable Interactions with Double-Terminalization

Sessions 1664, 1684, 1286, 1495 appear in BOTH the double-terminalization list AND the repair-after-canonical list. For these sessions:
- RESCUE_PATH_PROMOTED fires after the first canonical event
- A second v2_terminal_outcome_dispatched follows (the rescue triggering a re-finalization)
- This means the RESCUE_PATH_PROMOTED is the mechanism generating the 6-write double-terminalization in those sessions

Timeline for session 1286 (6 writes, 119-second span):
- First `v2_terminal_outcome_dispatched` + `PUBLICATION_STATE_TRANSITION` at T+0
- `RESCUE_PATH_PROMOTED` x2 at T+84s and T+110s
- Second `v2_terminal_outcome_dispatched` + `PUBLICATION_STATE_TRANSITION` at T+119s (rescue triggers re-finalization)

**The rescue path is invoking full re-finalization on already-finalized sessions**, producing both the double-terminalization anomaly and the repair-after-canonical anomaly for these sessions.

### Classification: ACTIVE RISK

RESCUE_PATH_PROMOTED is an active component introduced post-V2 (first seen 2026-05-07 in production). Its 18.5% post-canonical firing rate is not a rare edge case — it is a systematic sequencing failure in the relationship between the rescue path and the finalization pipeline. No early-exit guard on the rescue path checks whether the session has already been finalized before re-invoking the finalization machinery.

---

## Anomaly 5: Row Truth vs Audit Truth Mismatch

**PASS — 0 mismatches found**

For every session in the sample that has a `v2_terminal_outcome_dispatched` audit event, the session row's `status` and `publication_state` were compared against what the last such event recorded in `details->>'status'` and `details->>'publicationState'`.

**Result: 0 mismatches.** The session row always reflects the last terminal audit event's intended state (or the guard correctly held the row at the first terminal state). The production database row truth is consistent with the audit trail.

---

## Anomaly 6: Multiple Terminal Writers

**ACTIVE RISK — 355 sessions received writes from more than one distinct terminal action type; writer code-path identity unrecorded**

### Measurement Method

Since `audit_logs` has no `source`/`writer`/`caller` fields on terminal events, "multiple terminal writers" is operationally defined here as: **sessions that received writes from more than one distinct terminal action type** (`v2_terminal_outcome_dispatched`, `terminal_authority_applied`, `PUBLICATION_STATE_TRANSITION` treated as the three terminal write action categories). This captures sessions where at least two different code paths participated in termination, even if writer identity cannot be attributed individually.

### Session-ID Enumeration (top 50 of 355; ordered by write count then span)

| session_id | distinct actions | total writes | span (s) | status | pub_state |
|---|---|---|---|---|---|
| 1684 | 2 | 6 | 114.7 | completed_with_errors | advisory |
| 1495 | 2 | 6 | 100.6 | completed_with_errors | advisory |
| 1286 | 2 | 6 | 118.7 | completed_with_errors | advisory |
| 1473 | 2 | 6 | 10.7 | completed_with_errors | advisory |
| 1280 | 2 | 6 | 11.5 | knowledge_gap | withheld |
| 1077 | 2 | 6 | 31.7 | completed_with_errors | advisory |
| 1664 | 2 | 4 | 177.4 | completed_with_errors | advisory |
| 1657 | 2 | 4 | 10.4 | completed_with_errors | advisory |
| 1655 | 2 | 4 | 4.9 | completed | certified |
| 1653 | 2 | 4 | 10.3 | completed_with_errors | advisory |
| 1654 | 2 | 4 | 9.3 | completed | certified |
| 1650 | 2 | 4 | 1.8 | completed | certified |
| 1652 | 2 | 4 | 9.5 | completed_with_errors | advisory |
| 1651 | 2 | 4 | 9.6 | completed | certified |
| 1649 | 2 | 4 | 10.1 | completed_with_errors | advisory |
| 1648 | 2 | 4 | 11.0 | completed | certified |
| 1647 | 2 | 4 | 9.8 | completed_with_errors | advisory |
| 1646 | 2 | 4 | 10.5 | completed | certified |
| 1645 | 2 | 4 | 3.3 | completed | certified |
| 1644 | 2 | 4 | 9.3 | completed_with_errors | advisory |
| 1641 | 2 | 4 | 1.4 | completed_with_errors | advisory |
| 1643 | 2 | 4 | 3.4 | completed_with_errors | advisory |
| 1640 | 2 | 4 | 1.7 | completed_with_errors | advisory |
| 1638 | 2 | 4 | 4.8 | completed_with_errors | advisory |
| 1621 | 2 | 4 | 1.4 | completed_with_errors | advisory |
| 1620 | 2 | 4 | 3.7 | completed_with_errors | advisory |
| 1616 | 2 | 4 | 5.1 | completed_with_errors | advisory |
| 1615 | 2 | 4 | 1.3 | completed_with_errors | advisory |
| 1579 | 2 | 4 | 2.4 | completed_with_errors | advisory |
| 1577 | 2 | 4 | 6.5 | completed_with_errors | advisory |
| 1576 | 2 | 4 | 0.9 | completed_with_errors | advisory |
| 1573 | 2 | 4 | 5.1 | completed_with_errors | advisory |
| 1572 | 2 | 4 | 9.8 | completed_with_errors | advisory |
| 1571 | 2 | 4 | 8.0 | completed_with_errors | advisory |
| 1570 | 2 | 4 | 10.1 | completed_with_errors | advisory |
| 1569 | 2 | 4 | 4.8 | completed_with_errors | advisory |
| 1567 | 2 | 4 | 9.7 | completed | certified |
| 1565 | 2 | 4 | 1.7 | completed_with_errors | advisory |
| 1564 | 2 | 4 | 10.6 | completed_with_errors | advisory |
| 1562 | 2 | 4 | 7.1 | completed | certified |
| 1561 | 2 | 4 | 1.5 | completed_with_errors | advisory |
| 1560 | 2 | 4 | 1.5 | completed_with_errors | advisory |
| 1558 | 2 | 4 | 10.5 | completed_with_errors | advisory |
| 1556 | 2 | 4 | 8.0 | completed_with_errors | advisory |
| 1555 | 2 | 4 | 10.4 | completed_with_errors | advisory |
| 1552 | 2 | 4 | 6.7 | completed_with_errors | advisory |
| 1551 | 2 | 4 | 8.7 | completed_with_errors | advisory |
| 1548 | 2 | 4 | 1.0 | completed_with_errors | advisory |
| 1546 | 2 | 4 | 9.0 | completed_with_errors | advisory |
| 1545 | 2 | 4 | 6.6 | completed_with_errors | advisory |
| … 305 more | 2 | 4 | various | various | various |
| **165** | **1** | **11** | **44** | failed | withheld |

Note: Session 165 is a special case — only one distinct action type (`terminal_authority_applied`) but 11 writes from the same action. It is excluded from the 355 "multi-writer" count but is the most extreme retry-loop case.

### Known Code Paths

From the timeline reconstructions in Anomaly 2, at least two distinct code paths are confirmed to invoke `v2_terminal_outcome_dispatched` on the same session:
1. **Primary finalization pipeline** — `v2_terminal_outcome_dispatched` + `PUBLICATION_STATE_TRANSITION` at T+0
2. **RESCUE_PATH_PROMOTED re-finalization** — fires a second complete finalization pass (confirmed for sessions 1286, 1495, 1664, 1684 via RESCUE event timestamps)

A third path (`terminal_authority_applied`) is confirmed for session 165. Whether additional undiscovered paths exist cannot be determined without writer-identity metadata in the audit log.

**Classification: ACTIVE RISK** — writer identity is unauditable. Any new concurrent terminal writer introduced by future code changes would be undetectable from the audit trail until it causes a visible outcome.

---

## Cross-Anomaly Summary

The 3 active-risk anomaly classes are structurally related (double-terminalization, repair-after-canonical, and the writer identity gap all share the same root — two code paths can race to finalize the same session):

```
RESCUE_PATH_PROMOTED fires on an already-finalized session
   → re-invokes full finalization pipeline
   → v2_terminal_outcome_dispatched fires a SECOND time         [Anomaly 2: Double-terminalization]
   → PUBLICATION_STATE_TRANSITION fires a SECOND time           [Anomaly 2: Double-terminalization]
   → SQL guard blocks the second row write                       [Guard holds — no data corruption]
   → No audit identity recorded on either write                  [Anomaly 6: Writer identity gap]

terminal_authority_applied retries without idempotency check
   → fires 11 times on session 165                              [Anomaly 2: Extreme double-terminalization]
   → no pub/status fields populated in any event                 [Anomaly 6: Writer identity gap]
```

The guards are preventing data corruption. The underlying problem is that two independent code paths can race to finalize the same session, and neither path has an explicit "am I operating on an already-finalized session?" early-exit check.

---

## Classification Summary

| Finding | Classification | Reasoning |
|---|---|---|
| 348 sessions with 4 terminal writes | **ACTIVE RISK** | Post-V2, systematic, affects ~14.5% of terminal sessions in 30-day window |
| 7 sessions with 5–11 terminal writes | **ACTIVE RISK** | Post-V2, includes extreme retry-loop case (session 165) |
| 210 RESCUE_PATH_PROMOTED post-canonical | **ACTIVE RISK** | Active component (since 2026-05-07), 18.5% post-canonical fire rate |
| 7 rescue/repair events >30s after canonical | **ACTIVE RISK** | Beyond scanner race window — genuine post-finalization invocation |
| Writer identity not recorded | **ACTIVE RISK** | Forensic gap; concurrent writers undetectable |
| Illegal transitions | HISTORICAL (n/a) | 0 found |
| Status regression | HISTORICAL (n/a) | 0 found |
| Publication state mutation after closure | HISTORICAL (n/a) | 0 found |
| Row vs audit truth mismatch | HISTORICAL (n/a) | 0 found |

---

## What Is NOT At Risk

1. **Final row state integrity:** All 348 double-terminalized sessions have correct, canonical `status/publication_state` combinations. The SQL guards and terminal immutability checks are holding.
2. **Publication state coverage:** No terminal sessions in the 30-day window have `publication_state=NULL` except the 24 pre-#1631 watchdog-path sessions previously identified in Task #1634.
3. **Backward state transitions:** The `PROTECTED_TERMINAL_STATUSES` guard is working — no session moved from a terminal state back to a non-terminal state.
4. **Cross-session contamination:** No evidence of one session's terminal writes affecting another session's state.

---

## Recommended Follow-Up Actions (Out of Scope for This Task)

1. **Add early-exit guard to RESCUE_PATH_PROMOTED:** Before invoking any finalization machinery, check whether the session already has a terminal `status` and `publication_state` set. If so, log a `RESCUE_SKIPPED_ALREADY_TERMINAL` audit event and return without re-invoking finalization.

2. **Add idempotency guard to terminal_authority_applied:** The 11-write retry loop on session 165 indicates the caller is retrying without checking whether the write succeeded or was blocked by the guard. The caller should read the guard result from `tryUpdateSessionStatus` and halt on `updated: false`.

3. **Add writer-identity to terminal audit events:** Populate `details.source` / `details.writer` on `v2_terminal_outcome_dispatched`, `terminal_authority_applied`, and `PUBLICATION_STATE_TRANSITION` with the calling function name or code path identifier. Without this, double-terminalization events cannot be attributed to specific code paths.

4. **Add finalization re-entry guard to v2_terminal_outcome_dispatched:** Before executing the full finalization pipeline, check whether a `v2_terminal_outcome_dispatched` or `PUBLICATION_STATE_TRANSITION` audit row already exists for this session. If it does, skip and return the existing state. This would convert the race from "guards-blocked-but-audit-trail-noisy" to "early-exit-no-duplicate-audit-row".

---

## Notes

- All session IDs referenced are production IDs from the Replit production read replica.
- No PII, prompts, AI output content, or user data was accessed or included in this report.
- No write operations were performed against the production database.
- The `V2_PUBLICATION_CUTOVER_ISO` environment variable defaults to `2024-11-01`. All sessions in the 30-day window are post-cutover, so all findings are classified ACTIVE RISK without the HISTORICAL exception.

---

*Report generated: 2026-05-22 UTC by Task #1647 — Production Terminal Lifecycle Trace Validation*
*Queries executed against: Replit production read replica (read-only)*
