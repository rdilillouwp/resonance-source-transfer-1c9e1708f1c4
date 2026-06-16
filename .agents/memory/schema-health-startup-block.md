---
name: Schema health check blocks app startup on missing tables/columns
description: Any new table or column MUST be added to REQUIRED_TABLES/REQUIRED_COLUMNS in schema-health.ts or the app will refuse to start
---

## Rule

`server/lib/schema-health.ts` exports `REQUIRED_TABLES` and `REQUIRED_COLUMNS`. On startup, the app runs a schema health check against these lists. If any required table or column is missing from the live DB, the app logs an error and refuses to start.

**Why:** This guard prevents the app from booting against a stale schema and producing cryptic runtime errors. It surfaces migration gaps immediately at startup instead of hours later when a query fails.

**How to apply:**
1. When adding a new table via migration, add the table name to `REQUIRED_TABLES` in `schema-health.ts`.
2. When adding a new column that is load-bearing (queried at runtime), add it to `REQUIRED_COLUMNS` as `{ table: "tableName", column: "columnName" }`.
3. When applying a migration manually (bypassing the numbered migration chain), also add the schema change to `REQUIRED_TABLES`/`REQUIRED_COLUMNS` so the health check covers it.
4. When adding to the Drizzle journal manually (direct SQL apply), also update the journal entry so `verify-migrations` tracks it.

**Consequence of missing this step:** The app boots fine in dev (fresh schema applied), but production starts fail if the migration was not applied to prod. The health check is the early-warning system for that gap.
