---
name: resonance-042-schema-health
description: Load when adding tables or columns that must be registered in schema-health, or when the startup schema check is failing.
---

# RESONANCE Schema Health

## Purpose
Governs the startup schema health check: what tables and columns are required, and how to register new ones.

## When To Invoke
- Adding a new table or required column
- Investigating why the app fails to start
- Applying a migration and ensuring the health check will pass

## When Not To Invoke
- For query changes that don't add new tables/columns

## Required Reading Before Action
- `.agents/memory/schema-health-startup-block.md`

## Relevant Files To Inspect
- `server/lib/schema-health.ts` — `REQUIRED_TABLES`, `REQUIRED_COLUMNS`
- `server/index.ts` — startup sequence (schema health called here)

## File Ownership Classification

| Category | Files |
|----------|-------|
| OWNED FILES | `server/lib/schema-health.ts` (when adding new tables/columns) |
| SAFE TO MODIFY | Adding entries to `REQUIRED_TABLES` and `REQUIRED_COLUMNS` |
| READ ONLY | `server/index.ts` — startup sequence |
| REQUIRES HUMAN APPROVAL | Removing an entry from `REQUIRED_TABLES` (may indicate a table was dropped — verify first); changing the schema health failure behavior (app must always refuse to start on failure) |

## Core Invariants
1. New tables MUST be added to `REQUIRED_TABLES`
2. New load-bearing columns MUST be added to `REQUIRED_COLUMNS`
3. App REFUSES TO START if schema health check fails — this is intentional
4. When applying SQL directly (bypassing Drizzle migrate), also update the Drizzle journal
5. Schema health check runs before any routes are registered

## Downstream Consumers
- **App startup** — schema health failure blocks all traffic; nothing starts until schema is healthy
- **All storage queries** — a missing table/column means the first query for it will fail at runtime
- **Production deployment** — schema health is the first post-deploy signal of schema correctness
- **Operators** — schema health failure in logs is the first diagnostic signal after a migration
- **Drizzle ORM** — `shared/schema.ts` must match DB state exactly for queries to work

## Required Search Procedure
```bash
# View current required tables and columns
grep -n "REQUIRED_TABLES\|REQUIRED_COLUMNS" server/lib/schema-health.ts | head -30

# Confirm new table is in Drizzle schema
grep -n "pgTable\|createTable" shared/schema.ts | head -20

# Confirm Drizzle journal
ls migrations/meta/
```

## Implementation Rules
1. After writing migration SQL: add table to `REQUIRED_TABLES`
2. After adding a new column: add to `REQUIRED_COLUMNS` if it is load-bearing
3. Test: app starts after migration applied

## Verification Hierarchy
```
Level 1 — COMPILATION: npx tsc --noEmit → exit 0
Level 2 — SCHEMA HEALTH TEST: App starts cleanly after migration → schema health passes
Level 3 — INTEGRATION TESTS: New table queryable via storage interface
Level 4 — REGRESSION TESTS: Test that missing table causes startup failure
Level 5 — N/A
Level 6 — N/A
Level 7 — DOCUMENTATION: Update migration skill with new table name
Level 8 — COMPLETION REPORT: Document tables and columns added to schema-health
```

## Required Documentation Updates
- Document new table in resonance-013 migration skill

## Common Wrong Fixes

❌ **New table in migration but not in `REQUIRED_TABLES`**
In development, Drizzle push creates the table automatically. Schema health passes because the table exists. In production, after the migration is applied manually, schema health ALSO passes — until the next deployment, when a new agent doesn't know the table was added manually. The check is a guard against this drift.

❌ **New column added directly in SQL without updating Drizzle journal**
The Drizzle journal tracks which migrations have been applied. A manually applied migration not in the journal will be re-applied by `drizzle-kit migrate`, potentially failing with "column already exists."

❌ **Removing an entry from `REQUIRED_TABLES` without confirming the table was dropped**
A removed `REQUIRED_TABLES` entry means the table no longer needs to exist. If the table still exists and is still used by storage queries, removing the check silently allows a future schema drift where the table is missing without a startup failure.

❌ **Changing schema health to warn instead of error**
Schema health failure must block startup. A "warning" mode allows the app to start with a broken schema, producing silent failures in storage queries rather than a clear startup failure.

## Forbidden Shortcuts
- Do not skip `REQUIRED_TABLES` update after adding a new table
- Do not change schema health to non-blocking

## Completion Checklist
- [ ] `REQUIRED_TABLES` updated for new tables
- [ ] `REQUIRED_COLUMNS` updated for new load-bearing columns
- [ ] App starts cleanly after migration

## Completion Report Requirements
Document tables and columns added to schema-health.
