---
name: auto_benchmark_cases migration gap
description: auto_benchmark_cases was never in a numbered migration — must use CREATE TABLE IF NOT EXISTS + ALTER TABLE ADD COLUMN IF NOT EXISTS pattern for any new columns
---

# auto_benchmark_cases migration gap

## Rule
`auto_benchmark_cases` was provisioned outside the numbered migration chain (via schema push). Any migration that alters this table MUST use:

```sql
CREATE TABLE IF NOT EXISTS "auto_benchmark_cases" ( ... all columns ... );
-- then:
ALTER TABLE "auto_benchmark_cases" ADD COLUMN IF NOT EXISTS "new_col" type;
```

The `CREATE TABLE IF NOT EXISTS` handles fresh-apply. The `ADD COLUMN IF NOT EXISTS` handles existing production. Both combined are idempotent.

**Why:** verify-migrations does a complete fresh-apply from migration 0000 onward. Since no numbered migration creates this table, a bare `ALTER TABLE auto_benchmark_cases ...` fails with "relation does not exist" in the fresh-apply test. Migration 0070 uses this pattern as the established precedent.

**How to apply:** Every future migration that alters `auto_benchmark_cases` must include the full `CREATE TABLE IF NOT EXISTS` block at the top (copy from 0070), followed by `ADD COLUMN IF NOT EXISTS`. After updating the fingerprint with `VERIFY_MIGRATIONS_UPDATE_FINGERPRINT=1`, verify-migrations MUST PASS. If it does not, the migration pattern is wrong — do not merge.
