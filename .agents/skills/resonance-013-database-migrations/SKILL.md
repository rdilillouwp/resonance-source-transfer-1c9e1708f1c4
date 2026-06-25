---
name: resonance-013-database-migrations
description: Load when creating or applying database migrations, adding tables or columns, or touching the Drizzle schema.
---

# RESONANCE Database Migrations

## Purpose
Governs all database schema changes: migration file creation, Drizzle schema updates, schema health registration, and production migration procedure.

## When To Invoke
- Adding a new table or column to `shared/schema.ts`
- Creating a new migration SQL file
- Applying a migration manually
- Adding to `REQUIRED_TABLES` or `REQUIRED_COLUMNS` in schema-health

## When Not To Invoke
- For storage query changes that don't alter schema
- For non-DB logic changes

## Required Reading Before Action
- `.agents/memory/schema-health-startup-block.md`
- `.agents/memory/schema-integrity-audit-findings.md`
- `.agents/memory/auto-benchmark-cases-migration-gap.md`
- `resonance-engineering-os/11_RUNTIME_REASONING_PROTOCOL.md`

## Relevant Files To Inspect
- `shared/schema.ts` — Drizzle schema source of truth
- `server/lib/schema-health.ts` — startup schema validation
- `migrations/` — numbered SQL migration files
- `migrations/meta/` — Drizzle migration journal

## File Ownership Classification

| Category | Files |
|----------|-------|
| OWNED FILES | New migration SQL file, `server/lib/schema-health.ts` (to add new tables/columns), `shared/schema.ts` (new table definition) |
| SAFE TO MODIFY | New backfill script, rollback script |
| READ ONLY | Existing migration files (never modify applied migrations), `drizzle.config.ts` |
| REQUIRES HUMAN APPROVAL | Any migration that drops a column or table; any migration that changes a column type; production migration execution; migration 0066 and 0076 application |

## Core Invariants
1. New tables: add to `REQUIRED_TABLES` in `server/lib/schema-health.ts`
2. New load-bearing columns: add to `REQUIRED_COLUMNS`
3. When applying SQL directly, also update the Drizzle journal manually
4. `auto_benchmark_cases`: never in numbered migrations — use `CREATE TABLE IF NOT EXISTS` + `ADD COLUMN IF NOT EXISTS` pattern
5. Migration 0066 (FK cascade) NOT applied to live DB — session deletion blocked
6. Migration 0076 (finalization claim) required before multi-process deployment
7. Array columns: `text().array()` not `array(text())`

## Downstream Consumers
- **Schema health** — startup check; fails if new tables not registered
- **All storage queries** — `server/storage.ts` queries new tables/columns
- **Drizzle ORM** — `shared/schema.ts` must match DB state exactly
- **Drizzle journal** — tracks which migrations have been applied
- **Production deployment** — migrations applied in sequence; skipped steps cause schema mismatch
- **Backfill scripts** — depend on schema columns existing before running
- **API responses** — new columns may be exposed to clients via storage → routes

## Required Search Procedure
```bash
# Confirm latest migration number
ls migrations/ | sort | tail -5

# Confirm schema-health required tables/columns
grep -n "REQUIRED_TABLES\|REQUIRED_COLUMNS" server/lib/schema-health.ts | head -30

# Confirm new table in Drizzle schema
grep -n "pgTable" shared/schema.ts | head -20

# Confirm Drizzle journal is up to date
ls migrations/meta/
```

## Implementation Rules
- Number migrations sequentially (check latest before creating)
- Always update `REQUIRED_TABLES`/`REQUIRED_COLUMNS` for new tables/columns
- Always create rollback script for data mutations
- Support `--dry-run` in backfill scripts
- Production migration execution is operator-only
- Task agents write scripts, test locally, document production command — they do not execute in production

## Verification Hierarchy
```
Level 1 — COMPILATION: npx tsc --noEmit → exit 0
Level 2 — OWNED UNIT TESTS: Schema health unit test → passes with new table
Level 3 — INTEGRATION TESTS: App starts after migration in dev → schema health passes
Level 4 — REGRESSION TESTS: Test --dry-run produces correct count without mutations; test new column queryable
Level 5 — GOLDEN CASES: N/A
Level 6 — BENCHMARKS AFFECTED: N/A
Level 7 — DOCUMENTATION: Add to Critical Pending Migrations if high-risk
Level 8 — COMPLETION REPORT: Document migration number, tables/columns, rollback command, production execution authority
```

## Required Documentation Updates
- Add to `resonance-engineering-os/09_RELEASE_AND_DEPLOYMENT_MANUAL.md` Critical Pending Migrations if high-risk
- Update schema-health entries

## Common Wrong Fixes

❌ **Adding a new table without updating `REQUIRED_TABLES`**
The table exists in the migration but schema-health doesn't know about it. In development, Drizzle push creates the table. In production after manual migration, schema-health passes because it doesn't check for the new table — until it does, and then the app won't start.

❌ **Using `array(text())` instead of `text().array()`**
The Drizzle schema syntax for array columns is `.array()` as a method, not as a wrapper function. The wrapper function may not exist or may not produce the expected type.

❌ **Not providing `--reverse` in a backfill script**
Data mutations need a reverse path. Without `--reverse`, an incorrect backfill is irreversible without a full DB restore.

❌ **Applying migration manually without updating Drizzle journal**
Drizzle tracks which migrations have been applied via its journal. A manually applied migration that is not in the journal will be re-applied by `drizzle-kit migrate`, potentially causing errors.

❌ **Claiming production migration execution without explicit operator authorization**
Task agents are not authorized to execute migrations in production. Document the command; an operator runs it.

## Forbidden Shortcuts
- Do not claim production migration execution without explicit grant
- Do not use `drizzle-kit push` in production
- Do not skip `--dry-run` step

## Completion Checklist
- [ ] Migration SQL file created with correct sequential number
- [ ] `REQUIRED_TABLES`/`REQUIRED_COLUMNS` updated in schema-health
- [ ] Drizzle journal updated if bypassing Drizzle migrate
- [ ] Rollback script created (if data mutated)
- [ ] `--dry-run` supported in backfill
- [ ] App starts cleanly after migration in dev
- [ ] Production execution command documented

## Completion Report Requirements
Document migration number, tables/columns affected, rollback command, and production execution authority.
