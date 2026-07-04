---
name: Schema integrity audit findings
description: Results of the Task #1824 migration gap audit — which of the 9 untracked migrations were actually applied vs. missing from the live DB, and what schema drift exists.
---

# Schema Integrity Audit Findings

## Migration Gap: 73 files vs 64 DB records

`drizzle.__drizzle_migrations` is in the `drizzle` schema (not `public`). Query with schema prefix.

**Root breakdown:**
- 10 migration files have no matching hash in the tracking table
- 1 DB hash (`b1b60829...`) has no matching current file (orphan)
- Net unexplained = 9 (consistent with boot-log "73 journal entries, 64 DB rows")

## The 10 Untracked Files

### Applied to live DB but not recorded (7 files — schema matches ORM, CLEAN):

| File | Change | Live DB |
|------|--------|---------|
| `0040_ip_bans_expires_at` | ADD COLUMN `ip_bans.expires_at` | ✅ Column present |
| `0041_source_documents` | CREATE TABLE `source_documents` | ✅ Table + all columns present |
| `0042_source_documents_truncated` | ADD COLUMN `source_documents.was_truncated` | ✅ Column present |
| `0043_uppercase_invite_codes` | DML: uppercase invite codes | ✅ Data normalized |
| `0044_source_documents_provenance` | ADD 8 COLUMNS to `source_documents` | ✅ All 8 columns present |
| `0046_audit_logs_event_category` | ADD COLUMN `audit_logs.event_category` | ✅ Column present |
| `0048_phase_executions_session_phase_unique` | DML dedup + CREATE UNIQUE INDEX | ✅ Index present |

These were applied manually or via inline boot code, but the tracking table was never updated.

### Applied (this session — previously DRIFTED):

**`0045_document_chunks`** (HIGH RISK — NOW FIXED)
- `CREATE TABLE document_chunks (id, source_document_id, chunk_index, content, char_count, byte_range_start, byte_range_end, created_at)`
- Live DB: ✅ Table created and verified via `information_schema.columns`
- Tracking hash `5c2d50b9450df0ef1176377cf6e5b7b7df0e7ac09bbdb96b1f77686091b00fab` recorded in `drizzle.__drizzle_migrations`

**`0047_document_chunks_unique_index`** (NOW FIXED)
- `CREATE UNIQUE INDEX document_chunks_source_chunk_unique ON document_chunks (source_document_id, chunk_index)`
- Live DB: ✅ Index created and verified via `pg_indexes`
- Tracking hash `c38280cea2b80bed5ba931286a948b674a1436ad9f2595a018bf2c2f45df3a4d` recorded

### Update (2026-07-04, re-verified under Task #2289 audit): `0066_session_fk_cascade` IS NOW APPLIED

**`0066_session_fk_cascade`** — RESOLVED
- Drops and re-creates 7 FK constraints with `ON DELETE CASCADE`:
  `audit_logs`, `phase_executions`, `feedback`, `symbol_extractions`, `generated_assets`, `evidence_items`, `evidence_objects`
- `migrations/0066_session_fk_cascade.sql` exists and defines `ON DELETE cascade` for all 7 tables.
- `server/lib/schema-health.ts` now has a `REQUIRED_FK_CASCADES` startup check (verified against `information_schema.referential_constraints`) confirming these are live in production — this closes the previously-documented session-deletion FK-violation risk below.

## Schema Introspection Results

**sessions table:** Full parity — all 82 ORM-declared columns present in live DB. Zero drift.

**audit_logs:** `event_category` present. ✅

**ip_bans:** `expires_at` present. ✅

**source_documents:** All 11 ORM columns present (including 8 provenance columns). ✅

**document_chunks:** Table present with all 8 columns + unique index. ✅ (Fixed)

**phase_executions:** All ORM columns + unique index present. ✅

**Check constraint 0057** (`sessions_terminal_publication_state_not_null`): Applied with `NOT VALID` — enforces on new writes, does not retroactively validate existing rows. This is by design per the deployment checklist.

## Benchmark / Audit Impact

- Benchmark tables (`benchmark_cases`, `benchmark_case_items`, `benchmark_case_results`, `regression_benchmark_runs`, etc.): **UNAFFECTED** by any of the 10 untracked migrations. All exist and are clean.
- `audit_logs.event_category` IS present → Live Input Telemetry aggregation is safe
- `phase_executions_session_phase_unique` IS present → Phase deduplication for benchmark runs is safe
- `document_chunks` NOW PRESENT → attachment ingestion chunking pipeline operational

## Orphan Hash

Hash `b1b60829...` (timestamp 2026-03-20T08:14:21Z) = old version of `0048_phase_executions_session_phase_unique.sql`. The migration was originally an inline boot-time block in `server/index.ts`; when promoted to a versioned SQL file, the content differed slightly, changing the hash. The underlying schema change (unique index) IS present.

## Remaining Drift

None known as of 2026-07-04. `0066_session_fk_cascade` (the last previously-known drift item) is confirmed applied — see update above.

**Why this matters for future agents:** Any agent touching document attachment features can assume `document_chunks` exists. Session row deletion is no longer blocked by FK violations — the 7 cascades from `0066_session_fk_cascade` are live and enforced at startup via `schema-health.ts`.
