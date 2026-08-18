#!/usr/bin/env tsx
import path from "node:path";
import fs from "node:fs";
import crypto from "node:crypto";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";
import {
  assessMigrationCoverage,
  loadMigrationSourceContract,
} from "../server/lib/boot/migration-source-contract";

const { Client } = pg;

if (!process.env.DATABASE_URL) {
  console.error("[migrate] DATABASE_URL is not set");
  process.exit(1);
}

const MIGRATIONS_FOLDER = path.resolve(process.cwd(), "migrations");
const ADVISORY_LOCK_ID = 8675309;
const BASELINE_PROBE_TABLE = "access_requests";

/**
 * Migrations tagged with this comment in their SQL header are excluded from
 * Drizzle's transactional migration runner and applied via raw client.query()
 * AFTER the main migrate() call, outside of any transaction block.
 *
 * Use this for DDL that cannot run inside a transaction, such as
 * CREATE INDEX CONCURRENTLY.
 *
 * Safety contract: if the SQL execution fails, the pre-registration is rolled
 * back (the hash is deleted from __drizzle_migrations) so the next deployment
 * retries the migration rather than silently skipping it.
 */
const NONTRANSACTIONAL_MARKER = "-- NONTRANSACTIONAL";

function computeMigrationHash(tag: string): string {
  const sql = fs.readFileSync(path.join(MIGRATIONS_FOLDER, `${tag}.sql`)).toString();
  return crypto.createHash("sha256").update(sql).digest("hex");
}

async function ensureMigrationsTable(client: pg.Client): Promise<void> {
  await client.query(`CREATE SCHEMA IF NOT EXISTS "drizzle"`);
  await client.query(`
    CREATE TABLE IF NOT EXISTS "drizzle"."__drizzle_migrations" (
      id SERIAL PRIMARY KEY,
      hash text NOT NULL,
      created_at bigint
    )
  `);
}

async function assertMigrationLedgerIsTrusted(client: pg.Client): Promise<void> {
  const probe = await client.query(
    `SELECT
       to_regclass($1) IS NOT NULL AS application_schema_exists,
       to_regclass('drizzle.__drizzle_migrations') IS NOT NULL AS migration_ledger_exists`,
    [BASELINE_PROBE_TABLE],
  );
  const row = probe.rows?.[0];
  if (row?.application_schema_exists !== true) return;
  if (row?.migration_ledger_exists !== true) {
    throw new Error(
      "Existing application schema has no migration ledger; audited reconciliation is required.",
    );
  }
  const existing = await client.query(`SELECT COUNT(*)::int AS c FROM "drizzle"."__drizzle_migrations"`);
  if ((existing.rows?.[0]?.c ?? 0) === 0) {
    throw new Error(
      "Existing application schema has an empty migration ledger; refusing to fabricate migration receipts.",
    );
  }
}

/**
 * Phase 1: Pre-register pending NONTRANSACTIONAL migrations.
 *
 * Each NONTRANSACTIONAL migration is recorded in __drizzle_migrations BEFORE
 * Drizzle's transactional migrate() runs, so Drizzle skips it rather than
 * attempting to run it inside a transaction block (which CONCURRENTLY forbids).
 *
 * Returns only the entries that were newly pre-registered and whose SQL still
 * needs to be executed in Phase 3. If a migration is already registered (hash
 * match), it is skipped — either successfully applied previously or already
 * pre-registered in a concurrent run.
 */
async function preregisterNontransactionalMigrations(
  client: pg.Client,
): Promise<Array<{ tag: string; when: number; hash: string }>> {
  const journal = JSON.parse(
    fs.readFileSync(path.join(MIGRATIONS_FOLDER, "meta", "_journal.json")).toString(),
  ) as { entries: Array<{ tag: string; when: number }> };

  await ensureMigrationsTable(client);

  const pending: Array<{ tag: string; when: number; hash: string }> = [];

  for (const entry of journal.entries) {
    const sqlPath = path.join(MIGRATIONS_FOLDER, `${entry.tag}.sql`);
    const sqlContent = fs.readFileSync(sqlPath).toString();
    if (!sqlContent.includes(NONTRANSACTIONAL_MARKER)) continue;

    const hash = computeMigrationHash(entry.tag);
    const alreadyRegistered = await client.query(
      `SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = $1`,
      [hash],
    );
    if ((alreadyRegistered.rows?.length ?? 0) > 0) continue;

    await client.query(
      `INSERT INTO "drizzle"."__drizzle_migrations" (hash, created_at) VALUES ($1, $2)`,
      [hash, entry.when],
    );
    pending.push({ tag: entry.tag, when: entry.when, hash });
  }

  return pending;
}

/**
 * Phase 3: Execute non-transactional migration SQL via raw client.
 *
 * Runs each statement from the tagged migration file outside of any
 * transaction block. Statements are split by Drizzle's -->statement-breakpoint
 * marker; empty or comment-only chunks are skipped.
 *
 * On failure, the caller is responsible for rolling back the pre-registration
 * (deleting the hash from __drizzle_migrations) so the next migration run
 * retries the migration rather than silently treating it as applied.
 */
async function executeNontransactionalMigration(client: pg.Client, tag: string): Promise<void> {
  const sqlPath = path.join(MIGRATIONS_FOLDER, `${tag}.sql`);
  const sqlContent = fs.readFileSync(sqlPath).toString();

  const chunks = sqlContent.split("-->statement-breakpoint");

  for (const chunk of chunks) {
    const nonCommentContent = chunk
      .split("\n")
      .filter(line => !line.trim().startsWith("--"))
      .join("\n")
      .trim();

    if (nonCommentContent.length === 0) continue;

    await client.query(chunk.trim());
  }
}

async function assertExactMigrationCoverage(client: pg.Client): Promise<void> {
  const source = loadMigrationSourceContract(MIGRATIONS_FOLDER);
  const result = await client.query<{ hash: string }>(
    `SELECT hash FROM "drizzle"."__drizzle_migrations"`,
  );
  const assessment = assessMigrationCoverage(
    source.hashes,
    result.rows.map((row) => row.hash),
  );
  if (!assessment.ok) {
    throw new Error(
      `Migration receipt coverage mismatch after apply: missing=${assessment.missingHashes.length}, ` +
      `unknown=${assessment.unknownHashes.length}, duplicates=${assessment.duplicateDatabaseHashes.length}`,
    );
  }
}

async function main() {
  console.log(`[migrate] Applying migrations from ${MIGRATIONS_FOLDER}`);
  const client = new Client({ connectionString: process.env.DATABASE_URL });

  try {
    await client.connect();
    await client.query(`SELECT pg_advisory_lock(${ADVISORY_LOCK_ID})`);

    await assertMigrationLedgerIsTrusted(client);

    // Phase 1: Pre-register NONTRANSACTIONAL migrations so Drizzle's
    // transactional migrate() skips them. We will execute their SQL in Phase 3
    // after migrate() has applied all other migrations (ensuring dependencies
    // like the sessions table exist).
    const nontransactionalPending = await preregisterNontransactionalMigrations(client);

    // Phase 2: Run all remaining migrations transactionally via Drizzle.
    const db = drizzle(client);
    await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });

    // Phase 3: Execute NONTRANSACTIONAL migrations via raw client, outside
    // of any transaction block (required for CREATE INDEX CONCURRENTLY etc.).
    //
    // Safety: if SQL execution fails, we roll back the pre-registration by
    // deleting the hash from __drizzle_migrations. This ensures the next
    // deployment retries the migration rather than silently skipping it.
    for (const entry of nontransactionalPending) {
      console.log(`[migrate] Applying non-transactional migration: ${entry.tag}`);
      try {
        await executeNontransactionalMigration(client, entry.tag);
        console.log(`[migrate] Non-transactional migration applied: ${entry.tag}`);
      } catch (execErr) {
        console.error(`[migrate] Non-transactional migration SQL failed: ${entry.tag}. Rolling back pre-registration so next run retries.`);
        try {
          await client.query(
            `DELETE FROM "drizzle"."__drizzle_migrations" WHERE hash = $1`,
            [entry.hash],
          );
        } catch (rollbackErr) {
          console.error(`[migrate] Failed to roll back pre-registration for ${entry.tag}:`, rollbackErr instanceof Error ? rollbackErr.message : String(rollbackErr));
        }
        throw execErr;
      }
    }

    await assertExactMigrationCoverage(client);

    console.log("[migrate] All migrations applied successfully");

    const unlockResult = await client.query(`SELECT pg_advisory_unlock(${ADVISORY_LOCK_ID})`);
    const unlocked = unlockResult.rows?.[0]?.pg_advisory_unlock;
    if (unlocked !== true) {
      console.warn("[migrate] Advisory lock release returned unexpected value:", unlocked);
    }
  } catch (err) {
    console.error("[migrate] Migration failed:", err instanceof Error ? err.message : String(err));
    process.exit(1);
  } finally {
    await client.end().catch(() => {});
  }
}

main();
