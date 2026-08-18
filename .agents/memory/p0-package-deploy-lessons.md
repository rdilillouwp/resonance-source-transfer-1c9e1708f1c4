---
name: P0 package deploy lessons — 005280d
description: Three post-apply issues found when deploying the P0 terminal/publication authority fix package (005280d) against live DB; patterns to check on any future large package apply.
---

# P0 Package Deploy Lessons (005280d applied 2026-08-18)

## Issue 1 — Orphan credits_ledger rows blocked migration 0104

Migration 0104 has a preflight DO block that raises EXCEPTION when `credits_ledger` has rows with `parse_run_id IS NOT NULL` but no matching `parse_runs` row. Live DB had 969 such rows (all `type='release'`, amounts 2.00–6.00, parse_run_ids 1951–3112, created Aug 3–18).

**Fix applied:** `UPDATE credits_ledger SET parse_run_id = NULL WHERE parse_run_id IS NOT NULL AND type = 'release' AND NOT EXISTS (SELECT 1 FROM parse_runs pr WHERE pr.id = credits_ledger.parse_run_id)` — 969 rows nulled, 0 billing_events crossed, safe accounting repair.

**Why the check exists:** The migration explicitly refuses to hide corruption in a backfill. Intent is correct; the orphan rows are stale references from deleted parse_runs.

**Future pattern:** Before applying any migration that validates FK integrity, run the preflight DO block logic manually against live DB to detect blockers before attempting startup.

## Issue 2 — schema-health.ts had wrong column names for phase_dispositions

The package updated `server/lib/schema-health.ts` to expect columns `phase_attempt_id` and `canonical` on `phase_dispositions`, but migration 0102 actually created them as `attempt_id` and `is_canonical` (matching `shared/schema.ts`).

**Fix applied:** Changed two REQUIRED_COLUMNS entries:
- `{ table: "phase_dispositions", column: "phase_attempt_id" }` → `attempt_id`
- `{ table: "phase_dispositions", column: "canonical" }` → `is_canonical`

**Future pattern:** After any package apply that creates new tables, cross-check schema-health REQUIRED_COLUMNS against the actual SQL column names in the migration AND against shared/schema.ts before restarting.

## Issue 3 — Startup reconciliation gate over-swept all historical user_sessions

`reconcilePublicRunDebitBindings` in `server/index.ts` queries for user_sessions where `active_run_claim_id IS NULL` AND `has_run = TRUE` AND sessions lack `terminal_decision_id`/`terminal_decision_body_sha256`. All three of these are null on ALL pre-0104 rows (new columns). This swept 2,976 historical user_sessions, all with `reserved_run_balance = NULL`.

**Fix applied:** Scoped the legacy check to `WHERE us.active_run_claim_id IS NULL AND us.reserved_run_balance IS NOT NULL` — truly ambiguous balance state. Historical sessions without balance and without debit claim predate the debit system and are not ambiguous. Count was 0.

**Why:** The gate was designed for post-0104 sessions but the column-null condition means it triggers on every historical row.

**Future pattern:** Any new startup check that uses newly-added columns (always NULL on historical rows) as its primary filter will sweep the entire historical population. Scope such checks to rows where the new FK or claim column is actually set, or use a legacy-cutoff timestamp.

## Commit sequence

1. `68cfaa031` — P0 terminal and publication authority full fix (005280d) — 203 files, 3 migrations
2. `52182bd26` — Fix schema-health column names and legacy debit check scope for 0104 deploy — 2 files
