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

### NOT applied to live DB (3 files — DRIFTED):

**`0045_document_chunks`** (HIGH RISK)
- `CREATE TABLE document_chunks (id, source_document_id, chunk_index, content, char_count, byte_range_start, byte_range_end, created_at)`
- Live DB: table **DOES NOT EXIST** (confirmed via `information_schema.tables`)
- Active code referencing it: `server/storage.ts:107,4288-4310`, `server/lib/attachment/retriever.ts`
- Runtime impact: `storeDocumentChunks()` and `getDocumentChunks()` throw `relation "document_chunks" does not exist`

**`0047_document_chunks_unique_index`** (HIGH, depends on 0045)
- `CREATE UNIQUE INDEX document_chunks_source_chunk_unique ON document_chunks (source_document_id, chunk_index)`
- Not applied because the table doesn't exist

**`0066_session_fk_cascade`** (MEDIUM RISK)
- Drops and re-creates 7 FK constraints with `ON DELETE CASCADE`:
  `audit_logs`, `phase_executions`, `feedback`, `symbol_extractions`, `generated_assets`, `evidence_items`, `evidence_objects`
- Live DB: all 7 FKs still use `ON DELETE NO ACTION`
- Impact: deleting a `sessions` row will fail (FK violation) or leave orphans

## Schema Introspection Results

**sessions table:** Full parity — all 82 ORM-declared columns present in live DB. Zero drift.

**audit_logs:** `event_category` present. ✅

**ip_bans:** `expires_at` present. ✅

**source_documents:** All 11 ORM columns present (including 8 provenance columns). ✅

**document_chunks:** Table MISSING. ❌

**phase_executions:** All ORM columns + unique index present. ✅

**Check constraint 0057** (`sessions_terminal_publication_state_not_null`): Applied with `NOT VALID` — enforces on new writes, does not retroactively validate existing rows. This is by design per the deployment checklist.

## Benchmark / Audit Impact

- Benchmark tables (`benchmark_cases`, `benchmark_case_items`, `benchmark_case_results`, `regression_benchmark_runs`, etc.): **UNAFFECTED** by any of the 10 untracked migrations. All exist and are clean.
- `audit_logs.event_category` IS present → Live Input Telemetry aggregation is safe
- `phase_executions_session_phase_unique` IS present → Phase deduplication for benchmark runs is safe
- `document_chunks` MISSING → ATTACHMENT_INGESTION chunking pipeline fails at runtime before completion

## Orphan Hash

Hash `b1b60829...` (timestamp 2026-03-20T08:14:21Z) = old version of `0048_phase_executions_session_phase_unique.sql`. The migration was originally an inline boot-time block in `server/index.ts`; when promoted to a versioned SQL file, the content differed slightly, changing the hash. The underlying schema change (unique index) IS present.

## Verdict: DRIFTED

Safe to proceed only after applying:
1. `0045_document_chunks.sql` — creates the missing table
2. `0047_document_chunks_unique_index.sql` — creates the unique index
3. `0066_session_fk_cascade.sql` — converts 7 FKs to ON DELETE CASCADE

And recording those 3 migrations in `drizzle.__drizzle_migrations` (or via `drizzle-kit migrate`).

**Why this matters for future agents:** Any agent touching document attachment features or session deletion must first verify `document_chunks` exists and the FK cascade is applied. The tracking-table reconciliation must happen before the next `drizzle-kit migrate` run or it will attempt to re-apply already-applied migrations.
