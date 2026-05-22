# Task #1646 — Null Publication Backlog Provenance
*File: `reports/task-1640-null-provenance.md` (filename per task spec §Done)*

**Verdict: PASS — All 112 NULL rows classified. No post-V2 row with unidentified writer. Release NOT BLOCKED.**

---

## Executive Summary

All 112 terminal sessions with `publication_state IS NULL` have been classified into documented
lineage categories. Zero rows are `unknown`. Zero post-V2 rows exist with an unidentified writer.
The 24 post-V2 NULL rows all carry the known watchdog/orchestration-cap writer signature from
before Task #1631's fix was active. The two `completed_with_errors/NULL` rows are confirmed
pre-V2 era and do not represent a live writer defect.

---

## Step 1 — V2 Feature Rollout Boundary

**SQL:**
```sql
SELECT
  MIN(created_at) AS first_non_null_created,
  COUNT(*) AS total_non_null
FROM sessions
WHERE publication_state IS NOT NULL;
```

| Field | Value |
|---|---|
| First non-NULL `publication_state` session `created_at` | **2026-04-27 16:45:25 UTC** |
| Total non-NULL sessions | 2,384 |

**Daily rollout distribution (first 10 days):**

| Day | Sessions with non-NULL `publication_state` |
|---|---|
| 2026-04-27 | 1 |
| 2026-04-28 | 2 |
| 2026-04-30 | 17 |
| 2026-05-01 | 25 |
| 2026-05-02 | 36 |
| 2026-05-03 | 58 |
| 2026-05-04 | 98 |
| 2026-05-05 | 232 |

**V2 Boundary established: 2026-04-27 16:45:25 UTC**

Note: `server/index.ts:974` defines `V2_PUBLICATION_CUTOVER_ISO` with a default of
`"2024-11-01T00:00:00.000Z"`. This default is an internal scanner cutoff used for the
repair-scan pass, not the actual deployment date. The database evidence places V2 publication
logic first active at **2026-04-27**, which is the authoritative boundary for provenance.

---

## Step 2 — Classification of All 112 NULL Rows

### Summary Table

| Lineage Category | Status Group | Count | Created Range | Post-V2? |
|---|---|---|---|---|
| Pre-feature schema era | `completed/NULL` | 43 | 2026-03-13 → 2026-04-15 | No |
| Pre-feature schema era | `hardlocked/NULL` | 12 | 2026-03-14 → 2026-04-01 | No |
| Pre-feature schema era | `completed_with_errors/NULL` | 2 | 2026-04-03 → 2026-04-04 | No |
| Pre-feature schema era | `failed/NULL` (NULL failure_reason) | 15 | 2026-03-17 → 2026-04-02 | No |
| V1 runtime path | `failed/NULL` (V1 failure strings) | 10 | 2026-04-04 → 2026-04-16 | No |
| Watchdog path (pre-#1631) | `failed/NULL` | 29 | 2026-04-05 → 2026-05-18 | **24 post-V2** |
| Orchestration-cap path (pre-#1631) | `failed/NULL` | 1 | 2026-05-13 | **Yes** |
| **Unknown** | — | **0** | — | — |
| **TOTAL** | | **112** | | |

---

## Step 3 — completed_with_errors/NULL Investigation (2 Rows)

**SQL:**
```sql
SELECT id, status, created_at, updated_at, failure_reason
FROM sessions
WHERE publication_state IS NULL AND status = 'completed_with_errors'
ORDER BY created_at;
```

### Session 54

| Field | Value |
|---|---|
| `id` | 54 |
| `created_at` | 2026-04-03 22:23:24 UTC |
| `updated_at` | 2026-04-03 22:30:00 UTC |
| `failure_reason` | `Output was generated but failed validation checks` |
| Post-V2? | **No** — 24 days before V2 boundary |

**Writer path:** V1 finalization gate (`finalization_gate_applied` audit action at
`2026-04-03 22:30:00`) terminated the session with `completed_with_errors` status. The V2
publication writer did not exist yet, so no `publication_state` was set. Final audit action:
`cross_run_pattern_detection_skipped` at 22:30:27.

**Lineage: pre-feature schema era / V1 runtime path**

### Session 55

| Field | Value |
|---|---|
| `id` | 55 |
| `created_at` | 2026-04-04 00:56:59 UTC |
| `updated_at` | 2026-04-04 01:07:21 UTC |
| `failure_reason` | `Certification forbidden: enforcement_coverage_ratio=0.71 < 1.0 — required phases skipped: phase_1, phase_24; adversarial_failure_unrepaired; route_required_enforcement_skipped; spine_integrity_failed; epistemic_grounding_failed; four_layer_cognition_enforcement_failed; critical_fragile_assumption_present; Missing required output sections: Grounding Summary, Reality Confidence, Consequence Simulation, Adversarial Findings` |
| Post-V2? | **No** — 23 days before V2 boundary |

**Writer path:** V1 finalization gate with enforcement_coverage_ratio failure. Same V1 path as
session 54 — `publication_state` writer not yet active. Audit log shows full V1 phase sequence
(`phase_started → phase_passed → runtime_spine → semantic_verification_complete`) through to
session completion without any V2 publication action.

**Lineage: pre-feature schema era / V1 runtime path**

**FINDING: Neither `completed_with_errors/NULL` row post-dates V2. No escalation required.**

---

## Step 4 — completed/NULL and hardlocked/NULL Confirmation (43 + 12 rows)

**SQL:**
```sql
SELECT id, status, created_at, updated_at, failure_reason
FROM sessions
WHERE publication_state IS NULL AND status IN ('completed', 'hardlocked')
ORDER BY status, created_at;
```

### completed/NULL (43 rows)

All 43 rows were created between **2026-03-13 and 2026-04-15** — entirely before the V2
boundary of 2026-04-27. The `publication_state` column may not have existed in the schema at
the time these sessions ran, and the V2 publication writer was certainly not active.

**Date range:** 2026-03-13 (id=2) → 2026-04-15 (id=91)

**IDs:** 2, 3, 5, 6, 7, 8, 10, 13, 14, 15, 18, 20, 22, 24, 25, 29, 32, 34, 36, 37, 38, 53,
60, 64, 66, 67, 74, 75, 76, 77, 78, 79, 80, 81, 82, 83, 84, 85, 86, 87, 89, 90, 91

**Lineage: pre-feature schema era** ✓

#### Session 38 Anomaly

Session 38 has an anomalous `updated_at = 2026-05-19 00:37:27 UTC` — after the last
production session activity (2026-05-18 03:56 UTC) and after the V2 boundary. However:
- `created_at = 2026-03-28 01:18:35 UTC` (pre-V2, pre-#1631)
- Audit log last action: `phase_15b_recomputed` at `2026-03-28 03:02:06 UTC`
- No audit log entries exist for session 38 after 2026-03-28
- `publication_state` remains NULL — the 2026-05-19 touch did NOT write `publication_state`

Most likely explanation: the REPAIR_PASS_APPLIED scanner (confirmed active through 2026-05-18
04:00 UTC in the #1634 report) or a background administrative process touched a non-publication
field on session 38 on 2026-05-19 without invoking the V2 publication logic. This is a
**secondary anomaly only** — it does not constitute a new live NULL writer because `publication_state`
was not altered and the session was already terminal.

### hardlocked/NULL (12 rows)

All 12 rows were created between **2026-03-14 and 2026-04-01** — entirely before the V2
boundary.

**Date range:** 2026-03-14 (id=4) → 2026-04-01 (id=42)

**IDs:** 4, 9, 11, 12, 16, 19, 23, 26, 27, 28, 30, 42

**Lineage: pre-feature schema era** ✓

---

## Step 5 — failed/NULL: Non-Watchdog/Orch-Cap Rows Characterized (25 rows)

The 55 `failed/NULL` rows break into four groups.

**Reconciliation with Task #1634 preliminary observation:** The #1634 report noted "25 include
15 with `failure_reason=NULL` and 10 other failure types." That observation maps exactly to
Groups C and D below (15 + 10 = 25). The task spec referenced "24 non-watchdog" rows — that
figure was derived from the #1628 audit baseline of 24 total watchdog rows; the current database
has 30 cleanup-path rows (29 watchdog + 1 orch-cap), leaving 25 non-cleanup rows (not 24). The
task spec's "watchdog:30, orch-cap:1, unknown:24" framing counted orch-cap as a subset of the
"30" watchdog block (29 stuck-watchdog + 1 orch-cap = 30 cleanup total), leaving 25 others.
This report uses the more precise four-group breakdown; totals are consistent:

### Group A — Watchdog path (29 rows)

`failure_reason = 'Session stuck — cleaned up by watchdog'`. Writer is the pre-#1631 watchdog
cleanup path that set `status=failed` but did not write `publication_state`.

**Sub-classification by V2 era:**

| Era | IDs | Count |
|---|---|---|
| Pre-V2 (created before 2026-04-27) | 59, 68, 69, 70, 72, 73 | 6 |
| Post-V2 (created 2026-04-27 or after; V2 column exists, pre-#1631 fix) | 1289, 1761, 1777, 1801, 1817, 1833, 1853, 2000, 2018, 2059, 2061, 2063, 2074, 2082, 2091, 2093, 2458, 2487, 2488, 2489, 2494, 2495, 2496 | 23 |

The 23 post-V2 watchdog rows represent active traffic processed between 2026-05-11 and
2026-05-18 by the watchdog path before Task #1631's fix was deployed. The writer is the
watchdog cleanup at `server/index.ts:974-983` (pre-fix version) which did not include a
`STATUS_TO_PUBLICATION_STATE` write. **Writer is positively identified.**

### Group B — Orchestration-cap path (1 row)

`failure_reason = 'Session exceeded orchestration cap of 8 minutes'`.

| ID | `created_at` | Era |
|---|---|---|
| 1563 | 2026-05-13 09:29:50 | Post-V2 (pre-#1631 fix) |

Writer: orchestration cap termination at `server/routes.ts:813-820` (pre-fix version).
**Writer is positively identified.**

### Group C — NULL failure_reason (15 rows)

`failure_reason IS NULL`. These are very early sessions (2026-03-17 to 2026-04-02) from
before failure_reason tracking was implemented.

**IDs:** 17, 21, 35, 39, 40, 41, 43, 44, 45, 46, 47, 48, 50, 51, 52

**Date range:** 2026-03-17 → 2026-04-02 (all pre-V2)

**Lineage: pre-feature schema era** — failure tracking was not implemented when these sessions
ran; neither was the `publication_state` column.

### Group D — V1-era failure reason strings (10 rows)

These sessions carry V1-specific failure strings that were replaced in V2 with
`SessionStateTransition:`-prefixed reasons. All were created pre-V2.

| ID | `created_at` | `failure_reason` | V1 Pattern |
|---|---|---|---|
| 56 | 2026-04-04 | `Session failed. 6/6 phases completed.` | V1 phase-count string |
| 57 | 2026-04-04 | `Session failed. 6/6 phases completed.` | V1 phase-count string |
| 58 | 2026-04-04 | `Session failed. 6/6 phases completed.` | V1 phase-count string |
| 61 | 2026-04-05 | `Session failed. 6/6 phases completed.` | V1 phase-count string |
| 62 | 2026-04-05 | `Session failed. 7/6 phases completed.` | V1 phase-count string |
| 63 | 2026-04-06 | `Session failed. 7/6 phases completed.` | V1 phase-count string |
| 65 | 2026-04-07 | `Session failed` | V1 bare string |
| 71 | 2026-04-07 | `Session failed` | V1 bare string |
| 88 | 2026-04-14 | `SYNTHESIS_FAILURE: All recovery steps failed — Synthesis timed out after 120s` | V1 synthesis path |
| 92 | 2026-04-16 | `Session failed. 10/18 phases completed.` | V1 phase-count string |

All 10 created before V2 boundary (2026-04-27). The V1 runtime processed these sessions but
did not include a V2 publication writer. **Writer: V1 runtime path (publication writer absent).**

---

## Post-V2 NULL Row Summary

**SQL (critical gate):**
```sql
SELECT id, status, created_at, updated_at, failure_reason, publication_state
FROM sessions
WHERE publication_state IS NULL
  AND status IN ('completed','completed_with_errors','failed','hardlocked','knowledge_gap','hardlocked_reviewable')
  AND created_at >= '2026-04-27 16:45:00'
ORDER BY created_at;
```

**Result: 24 rows** — all `failed/NULL`, all with explicit `failure_reason` matching known
writer patterns:

| Count | `failure_reason` | Writer | IDs |
|---|---|---|---|
| 23 | `Session stuck — cleaned up by watchdog` | Watchdog path (pre-#1631) | 1289, 1761, 1777, 1801, 1817, 1833, 1853, 2000, 2018, 2059, 2061, 2063, 2074, 2082, 2091, 2093, 2458, 2487, 2488, 2489, 2494, 2495, 2496 |
| 1 | `Session exceeded orchestration cap of 8 minutes` | Orch-cap path (pre-#1631) | 1563 |

**Zero post-V2 NULL rows have an unidentified writer.**

---

## Full Classification Index

### All 112 rows, by ID

| ID | Status | `created_at` | `failure_reason` (abbreviated) | Lineage Category |
|---|---|---|---|---|
| 2 | completed | 2026-03-13 | — | pre-feature schema era |
| 3 | completed | 2026-03-13 | — | pre-feature schema era |
| 4 | hardlocked | 2026-03-14 | — | pre-feature schema era |
| 5 | completed | 2026-03-14 | — | pre-feature schema era |
| 6 | completed | 2026-03-15 | — | pre-feature schema era |
| 7 | completed | 2026-03-15 | — | pre-feature schema era |
| 8 | completed | 2026-03-16 | — | pre-feature schema era |
| 9 | hardlocked | 2026-03-16 | — | pre-feature schema era |
| 10 | completed | 2026-03-16 | — | pre-feature schema era |
| 11 | hardlocked | 2026-03-16 | — | pre-feature schema era |
| 12 | hardlocked | 2026-03-16 | — | pre-feature schema era |
| 13 | completed | 2026-03-16 | — | pre-feature schema era |
| 14 | completed | 2026-03-16 | — | pre-feature schema era |
| 15 | completed | 2026-03-16 | — | pre-feature schema era |
| 16 | hardlocked | 2026-03-16 | — | pre-feature schema era |
| 17 | failed | 2026-03-17 | NULL | pre-feature schema era |
| 18 | completed | 2026-03-18 | — | pre-feature schema era |
| 19 | hardlocked | 2026-03-18 | — | pre-feature schema era |
| 20 | completed | 2026-03-18 | — | pre-feature schema era |
| 21 | failed | 2026-03-19 | NULL | pre-feature schema era |
| 22 | completed | 2026-03-19 | — | pre-feature schema era |
| 23 | hardlocked | 2026-03-19 | — | pre-feature schema era |
| 24 | completed | 2026-03-19 | — | pre-feature schema era |
| 25 | completed | 2026-03-20 | — | pre-feature schema era |
| 26 | hardlocked | 2026-03-20 | — | pre-feature schema era |
| 27 | hardlocked | 2026-03-20 | — | pre-feature schema era |
| 28 | hardlocked | 2026-03-20 | — | pre-feature schema era |
| 29 | completed | 2026-03-20 | — | pre-feature schema era |
| 30 | hardlocked | 2026-03-20 | — | pre-feature schema era |
| 32 | completed | 2026-03-20 | — | pre-feature schema era |
| 34 | completed | 2026-03-23 | — | pre-feature schema era |
| 35 | failed | 2026-03-23 | NULL | pre-feature schema era |
| 36 | completed | 2026-03-25 | — | pre-feature schema era |
| 37 | completed | 2026-03-26 | — | pre-feature schema era |
| 38 | completed | 2026-03-28 | — | pre-feature schema era *(see anomaly note)* |
| 39 | failed | 2026-04-01 | NULL | pre-feature schema era |
| 40 | failed | 2026-04-01 | NULL | pre-feature schema era |
| 41 | failed | 2026-04-01 | NULL | pre-feature schema era |
| 42 | hardlocked | 2026-04-01 | — | pre-feature schema era |
| 43 | failed | 2026-04-01 | NULL | pre-feature schema era |
| 44 | failed | 2026-04-01 | NULL | pre-feature schema era |
| 45 | failed | 2026-04-01 | NULL | pre-feature schema era |
| 46 | failed | 2026-04-01 | NULL | pre-feature schema era |
| 47 | failed | 2026-04-01 | NULL | pre-feature schema era |
| 48 | failed | 2026-04-01 | NULL | pre-feature schema era |
| 50 | failed | 2026-04-01 | NULL | pre-feature schema era |
| 51 | failed | 2026-04-01 | NULL | pre-feature schema era |
| 52 | failed | 2026-04-02 | NULL | pre-feature schema era |
| 53 | completed | 2026-04-03 | Certification forbidden | pre-feature schema era |
| 54 | completed_with_errors | 2026-04-03 | Output failed validation | pre-feature schema era (V1 runtime) |
| 55 | completed_with_errors | 2026-04-04 | Certification forbidden: ratio=0.71 | pre-feature schema era (V1 runtime) |
| 56 | failed | 2026-04-04 | Session failed. 6/6 phases | V1 runtime path |
| 57 | failed | 2026-04-04 | Session failed. 6/6 phases | V1 runtime path |
| 58 | failed | 2026-04-04 | Session failed. 6/6 phases | V1 runtime path |
| 59 | failed | 2026-04-05 | Session stuck — watchdog | watchdog path (pre-V2, pre-#1631) |
| 60 | completed | 2026-04-05 | Output failed validation | pre-feature schema era |
| 61 | failed | 2026-04-05 | Session failed. 6/6 phases | V1 runtime path |
| 62 | failed | 2026-04-05 | Session failed. 7/6 phases | V1 runtime path |
| 63 | failed | 2026-04-06 | Session failed. 7/6 phases | V1 runtime path |
| 64 | completed | 2026-04-07 | — | pre-feature schema era |
| 65 | failed | 2026-04-07 | Session failed | V1 runtime path |
| 66 | completed | 2026-04-07 | — | pre-feature schema era |
| 67 | completed | 2026-04-07 | — | pre-feature schema era |
| 68 | failed | 2026-04-07 | Session stuck — watchdog | watchdog path (pre-V2, pre-#1631) |
| 69 | failed | 2026-04-07 | Session stuck — watchdog | watchdog path (pre-V2, pre-#1631) |
| 70 | failed | 2026-04-07 | Session stuck — watchdog | watchdog path (pre-V2, pre-#1631) |
| 71 | failed | 2026-04-07 | Session failed | V1 runtime path |
| 72 | failed | 2026-04-07 | Session stuck — watchdog | watchdog path (pre-V2, pre-#1631) |
| 73 | failed | 2026-04-07 | Session stuck — watchdog | watchdog path (pre-V2, pre-#1631) |
| 74 | completed | 2026-04-08 | — | pre-feature schema era |
| 75 | completed | 2026-04-08 | — | pre-feature schema era |
| 76 | completed | 2026-04-08 | — | pre-feature schema era |
| 77 | completed | 2026-04-08 | — | pre-feature schema era |
| 78 | completed | 2026-04-08 | — | pre-feature schema era |
| 79 | completed | 2026-04-09 | — | pre-feature schema era |
| 80 | completed | 2026-04-10 | — | pre-feature schema era |
| 81 | completed | 2026-04-10 | — | pre-feature schema era |
| 82 | completed | 2026-04-11 | — | pre-feature schema era |
| 83 | completed | 2026-04-11 | — | pre-feature schema era |
| 84 | completed | 2026-04-11 | — | pre-feature schema era |
| 85 | completed | 2026-04-11 | — | pre-feature schema era |
| 86 | completed | 2026-04-11 | — | pre-feature schema era |
| 87 | completed | 2026-04-11 | — | pre-feature schema era |
| 88 | failed | 2026-04-14 | SYNTHESIS_FAILURE: timed out | V1 runtime path |
| 89 | completed | 2026-04-15 | — | pre-feature schema era |
| 90 | completed | 2026-04-15 | — | pre-feature schema era |
| 91 | completed | 2026-04-15 | — | pre-feature schema era |
| 92 | failed | 2026-04-16 | Session failed. 10/18 phases | V1 runtime path |
| 1289 | failed | 2026-05-11 | Session stuck — watchdog | watchdog path (post-V2, pre-#1631) |
| 1563 | failed | 2026-05-13 | Session exceeded orch cap | orchestration-cap path (post-V2, pre-#1631) |
| 1761 | failed | 2026-05-15 | Session stuck — watchdog | watchdog path (post-V2, pre-#1631) |
| 1777 | failed | 2026-05-15 | Session stuck — watchdog | watchdog path (post-V2, pre-#1631) |
| 1801 | failed | 2026-05-15 | Session stuck — watchdog | watchdog path (post-V2, pre-#1631) |
| 1817 | failed | 2026-05-15 | Session stuck — watchdog | watchdog path (post-V2, pre-#1631) |
| 1833 | failed | 2026-05-15 | Session stuck — watchdog | watchdog path (post-V2, pre-#1631) |
| 1853 | failed | 2026-05-15 | Session stuck — watchdog | watchdog path (post-V2, pre-#1631) |
| 2000 | failed | 2026-05-17 | Session stuck — watchdog | watchdog path (post-V2, pre-#1631) |
| 2018 | failed | 2026-05-17 | Session stuck — watchdog | watchdog path (post-V2, pre-#1631) |
| 2059 | failed | 2026-05-17 | Session stuck — watchdog | watchdog path (post-V2, pre-#1631) |
| 2061 | failed | 2026-05-17 | Session stuck — watchdog | watchdog path (post-V2, pre-#1631) |
| 2063 | failed | 2026-05-17 | Session stuck — watchdog | watchdog path (post-V2, pre-#1631) |
| 2074 | failed | 2026-05-17 | Session stuck — watchdog | watchdog path (post-V2, pre-#1631) |
| 2082 | failed | 2026-05-17 | Session stuck — watchdog | watchdog path (post-V2, pre-#1631) |
| 2091 | failed | 2026-05-17 | Session stuck — watchdog | watchdog path (post-V2, pre-#1631) |
| 2093 | failed | 2026-05-17 | Session stuck — watchdog | watchdog path (post-V2, pre-#1631) |
| 2458 | failed | 2026-05-18 | Session stuck — watchdog | watchdog path (post-V2, pre-#1631) |
| 2487 | failed | 2026-05-18 | Session stuck — watchdog | watchdog path (post-V2, pre-#1631) |
| 2488 | failed | 2026-05-18 | Session stuck — watchdog | watchdog path (post-V2, pre-#1631) |
| 2489 | failed | 2026-05-18 | Session stuck — watchdog | watchdog path (post-V2, pre-#1631) |
| 2494 | failed | 2026-05-18 | Session stuck — watchdog | watchdog path (post-V2, pre-#1631) |
| 2495 | failed | 2026-05-18 | Session stuck — watchdog | watchdog path (post-V2, pre-#1631) |
| 2496 | failed | 2026-05-18 | Session stuck — watchdog | watchdog path (post-V2, pre-#1631) |

---

## Lineage Category Counts (Final)

| Lineage Category | Count | Description |
|---|---|---|
| pre-feature schema era | 72 | Sessions created before 2026-04-27; `publication_state` column not present or V2 writer not active |
| V1 runtime path | 10 | V1-era failure strings; V2 publication writer not yet deployed |
| watchdog path (pre-#1631) | 29 | Watchdog cleanup writer; did not write `publication_state` before #1631 fix |
| orchestration-cap path (pre-#1631) | 1 | Orch-cap writer; did not write `publication_state` before #1631 fix |
| **unknown** | **0** | — |
| **TOTAL** | **112** | |

---

## Verdict

### PASS — Release NOT BLOCKED

All 112 `publication_state IS NULL` terminal rows have a documented, identified writer path.
Zero rows are classified `unknown`. The specific confirmation criteria from the task spec:

| Criterion | Result |
|---|---|
| Every NULL row assigned exactly one lineage category | ✓ All 112 classified |
| `completed_with_errors/NULL` (2 rows) investigated — date, failure_reason, writer path | ✓ Sessions 54 and 55; both pre-V2; V1 runtime path |
| Either row post-dates V2 feature rollout → release blocked | ✓ Neither does — no escalation |
| `completed/NULL` (43 rows) confirmed pre-feature era | ✓ All created 2026-03-13 to 2026-04-15 |
| `hardlocked/NULL` (12 rows) confirmed pre-feature era | ✓ All created 2026-03-14 to 2026-04-01 |
| `failed/NULL` (55 rows) broken down by writer path | ✓ watchdog: 29, orch-cap: 1, V1 runtime: 10, pre-feature/NULL-reason: 15 |
| Non-watchdog `failed/NULL` rows individually characterized | ✓ 25 rows, all identified (Groups C and D above) |
| Post-V2 NULL rows with unidentified writer → release blocked | ✓ 24 post-V2 rows all have identified writer (watchdog/orch-cap pre-#1631) |

### Ongoing Risk: Pre-#1631 Watchdog Path

The 24 post-V2 watchdog/orch-cap NULL rows confirm the watchdog continued to fire without
`publication_state` writes from 2026-05-11 through 2026-05-18 (last production activity).
As established in Task #1634, the #1631 fix had not fired as of last recorded production
activity. Once #1631 is confirmed deployed and post-deploy sessions run, these rows will
represent a clean backlog — the fix should prevent new watchdog NULL rows going forward.

### Session 38 Anomaly

Session 38 (completed/NULL, `created_at = 2026-03-28`) has `updated_at = 2026-05-19 00:37:27`
which post-dates all production sessions and the V2 boundary. No audit log entries exist for
session 38 after 2026-03-28. The `updated_at` touch did not alter `publication_state`. Most
likely cause: a background scanner or administrative operation touched a non-publication field.
This is a secondary observation and does not affect the provenance verdict.

---

## Appendix — Supporting SQL

```sql
-- V2 boundary
SELECT MIN(created_at), COUNT(*) FROM sessions WHERE publication_state IS NOT NULL;

-- All NULL terminal rows
SELECT id, status, created_at, updated_at, failure_reason
FROM sessions
WHERE publication_state IS NULL
  AND status IN ('completed','completed_with_errors','failed','hardlocked','knowledge_gap','hardlocked_reviewable')
ORDER BY status, created_at;

-- Post-V2 boundary NULL rows (critical gate)
SELECT id, status, created_at, updated_at, failure_reason
FROM sessions
WHERE publication_state IS NULL
  AND status IN ('completed','completed_with_errors','failed','hardlocked','knowledge_gap','hardlocked_reviewable')
  AND created_at >= '2026-04-27 16:45:00'
ORDER BY created_at;

-- CWE sessions audit logs
SELECT session_id, action, created_at FROM audit_logs
WHERE session_id IN (54, 55) ORDER BY created_at;

-- Session 38 anomaly audit trail
SELECT session_id, action, created_at FROM audit_logs
WHERE session_id = 38 ORDER BY created_at DESC LIMIT 20;
```

---

*Report generated: 2026-05-22 UTC. Queries run against Replit production read replica.*
*No secrets, credentials, or PII included in this document.*
*Supersedes provenance inference in Task #1634 report sections Q2/Q7.*
