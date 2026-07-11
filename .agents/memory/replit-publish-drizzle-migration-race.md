---
name: Replit Publish + Drizzle migration runner race condition
description: Replit's Publish schema diff and the app's boot-time Drizzle migrator are independent systems — ALL migration DDL must be idempotent (IF NOT EXISTS) or production will crash-loop on republish.
---

## The rule

Every `ALTER TABLE ... ADD COLUMN` in a migration file MUST use `IF NOT EXISTS`. Every `CREATE TABLE`, `CREATE INDEX`, `CREATE TYPE` must use `IF NOT EXISTS`. No exceptions.

**Why:** Replit's Publish flow applies schema changes to the production DB via its own schema-diff path BEFORE the app container starts. The app's boot-time Drizzle migrator then tries to apply the same migration (because `drizzle.__drizzle_migrations` doesn't record the Publish-applied change). Without `IF NOT EXISTS`, the DDL fails with "column already exists" and the app refuses to start on every subsequent retry — crash loop.

**How to apply:**
- On every new migration: verify ALL DDL statements are idempotent before committing.
- Reference: migration 0089 (`IF NOT EXISTS` on `was_injected`) = safe; migration 0090 (no `IF NOT EXISTS` on `citation_status`) = caused production crash loop.
- Old migrations (0001–0020) also lack `IF NOT EXISTS` but are already registered in `drizzle.__drizzle_migrations` in production and will not be re-run — the risk is FUTURE migrations only.
- The migration runner's `backfillMissingHashes()` function documents this expectation at line 78: "Most skipped migrations use IF NOT EXISTS / idempotent DDL so execution is a safe no-op when schema already exists."

## Diagnosis fingerprint

Deployment logs showing:
```
[BOOT] runMigrations failed (attempt N/3) — retrying in 2000ms: column "X" of relation "Y" already exists
[BOOT] runMigrations failed after 3 attempts — refusing to start: column "X" of relation "Y" already exists
```

This is always the Replit Publish schema-diff/Drizzle migrator race. Fix: add `IF NOT EXISTS` to the failing migration and republish.
