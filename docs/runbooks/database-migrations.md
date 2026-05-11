# Runbook — Database schema changes (dev `db:push` vs prod `db:migrate`)

This project uses **two distinct workflows** for applying schema changes,
depending on the environment.

## TL;DR

| Environment | Command | What it does |
|-------------|---------|--------------|
| Local dev   | `npm run db:push`    | Syncs `shared/schema.ts` directly to the dev database via `drizzle-kit push`. Fast iteration, **bypasses migration history**. |
| Production  | `npm run db:migrate` | Applies pending SQL files in `migrations/` in order via `scripts/migrate.ts`. Versioned, reviewable, replayable. **Run automatically at deploy time.** |

> ⚠️ **Never run `drizzle-kit push` against production.** It compares the live
> schema to `shared/schema.ts` and issues whatever DDL it thinks is needed —
> including dropping columns or tables — without recording a migration. That
> is silently destructive and unreviewable.

## The `db:push` guard

`npm run db:push` is wrapped by `scripts/db-push-guard.ts`, which **refuses to
run** when any of the following is true:

- `NODE_ENV=production`
- `REPLIT_DEPLOYMENT` is set (i.e. running inside a Replit deployment)
- The `DATABASE_URL` host or database name contains `prod`, `production`, or
  `live`

When blocked, the guard prints the detected target and points the operator at
the migration workflow.

When the target looks safe (local/dev), the guard still emits a yellow warning
showing the host and database it is about to push to, then pauses ~5s so an
operator can `Ctrl+C` if it picked up the wrong `DATABASE_URL`. Set
`CONFIRM_DB_PUSH=true` to suppress the warning and the pause.

### Bypassing the guard (last resort)

There is intentionally no convenient way to push to production. If — and only
if — you must (e.g. recovering an unmanaged staging DB), set:

```bash
ALLOW_PRODUCTION_DB_PUSH=true npm run db:push
```

This bypass is logged by your shell history and should be paired with an
incident note explaining why migration files were not used.

## Authoring a schema change

1. Edit `shared/schema.ts`.
2. In dev, run `npm run db:push` to sync the local DB and validate the change
   end-to-end against the app.
3. Generate a migration file from the schema:

   ```bash
   npx drizzle-kit generate
   ```

4. Review the generated SQL under `migrations/` — adjust by hand if drizzle's
   diff is destructive or ambiguous.
5. Commit `shared/schema.ts` **and** the new `migrations/*.sql` file together.
6. Deployment runs `npm run db:migrate` automatically; the runner takes a
   PostgreSQL advisory lock so concurrent deploys do not race.

## CI check — missing migration guard (`db:check-sync`)

`scripts/check-schema-migration-sync.ts` catches the class of bug where a
developer edits `shared/schema.ts`, runs `db:push` locally, but forgets to
commit a corresponding `migrations/*.sql` file.  The check uses `git diff` to
inspect the changed files in the current commit/PR and fails if `shared/schema.ts`
was modified without at least one new `.sql` file being added under `migrations/`.

### Running the check

```bash
npm run db:check-sync
```

It exits `0` (pass) when:
- `shared/schema.ts` was not touched in the range, or
- The schema was touched **and** at least one new `migrations/*.sql` was added.

It exits `1` (fail) when `shared/schema.ts` changed but no migration file was
added — printing a clear remediation message.

### Diff range selection

The check evaluates the following env vars in order to determine which commits
to compare:

| Env var | Format | When to use |
|---------|--------|-------------|
| `BASE_SHA` + `HEAD_SHA` | explicit SHAs | GitHub Actions `pull_request` event |
| `BASE_REF` | branch name / ref | Branch-vs-HEAD comparison |
| _(none)_ | `HEAD~1..HEAD` | Squash-merge CI, local one-off runs |

### Integrating into CI (GitHub Actions example)

```yaml
- name: Check schema has matching migration
  run: npm run db:check-sync
  env:
    BASE_SHA: ${{ github.event.pull_request.base.sha }}
    HEAD_SHA: ${{ github.event.pull_request.head.sha }}
```

### Escape hatches

| Env var | Effect |
|---------|--------|
| `SKIP_SCHEMA_MIGRATION_CHECK=1` | Bypass entirely (emergency only — document why) |
| `SCHEMA_MIGRATION_CHECK_WARN=1` | Downgrade failures to warnings; exits `0` |

Neither escape hatch should appear in normal workflow definitions.

### Integration in the test pipeline

`npm run db:check-sync` is registered as a named validation step
(`schema-migration-sync`). Run it as part of pre-PR checks:

```bash
npm run db:check-sync   # run standalone
```

Or alongside the typecheck and unit-test suite:

```bash
npm run check && npm run db:check-sync && npm test
```

## Verifying migrations match the schema

`scripts/verify-migrations.ts` builds a clean DB from the migration files and
compares it against a committed schema fingerprint. Run it before opening a PR
that touches schema or migrations:

```bash
npx tsx scripts/verify-migrations.ts
```

This is a deeper structural check (journal parity, fresh-apply, fingerprint
drift) that complements the lightweight `db:check-sync` commit guard above.
