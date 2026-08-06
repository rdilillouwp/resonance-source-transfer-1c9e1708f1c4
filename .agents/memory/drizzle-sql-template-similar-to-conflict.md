---
name: drizzle sql template conflict with SIMILAR TO + :: casts
description: drizzle-orm's sql tagged template fails on complex UPDATE+RETURNING queries containing SIMILAR TO patterns and :: casts — use db.$client.query() as escape hatch.
---

## Rule
Never use `db.execute(sql`...`)` for UPDATE+RETURNING queries that contain both:
- `SIMILAR TO '[0-9]+'` (or other SIMILAR TO patterns)
- `::text` or `::int` casts on `$N` drizzle parameters inside `jsonb_build_object`

The drizzle sql template preprocessor produces a SQL string that PostgreSQL rejects with `"syntax error at or near '::'"`  at the first parameterized cast position, even though the identical raw SQL executes correctly via `pg.Pool.query()`.

**Why:** Drizzle's template serialization has a conflict between the SIMILAR TO operator, JSONB operator chains (`->`, `->>`), and `$N::type` parameter casts when all appear together in a jsonb_build_object argument list inside an UPDATE. Verified: the raw SQL is valid and works via direct pg; the failure is drizzle-specific.

## How to apply
- Any new `refreshFinalizationLeaseOwned`-style query (UPDATE with JSONB SET + SIMILAR TO guard + RETURNING) must use `db.$client.query(rawSql, paramsArray)` instead of `db.execute(sql`...`)`.
- Cast `db.$client` as `{ query: (text: string, values: unknown[]) => Promise<{ rows: Record<string, unknown>[] }> }` — the underlying node-postgres pool interface.
- The result has `.rows` (an array), compatible with the standard `result.rows?.length` pattern.
- Route-profile baseline (`tests/unit/audits/route-profile-read-sites.json`) must be regenerated with `npx tsx scripts/audits/route-profile-precedence-scan.ts --write` after ANY storage.ts edit that adds new field reads, including indirect ones introduced by db.$client.query() comment blocks.
