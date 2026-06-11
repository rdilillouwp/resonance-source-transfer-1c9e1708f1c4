import path from "node:path";
import fs from "node:fs";
import crypto from "node:crypto";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";

const { Client } = pg;
const MIGRATIONS_FOLDER = path.resolve(process.cwd(), "migrations");
const ADVISORY_LOCK_ID = 8675309;
const BASELINE_PROBE_TABLE = "access_requests";

interface JournalEntry {
  idx: number;
  version: string;
  when: number;
  tag: string;
  breakpoints: boolean;
}

interface Journal {
  version: string;
  dialect: string;
  entries: JournalEntry[];
}

function computeMigrationHash(tag: string): string {
  const sql = fs.readFileSync(path.join(MIGRATIONS_FOLDER, `${tag}.sql`)).toString();
  return crypto.createHash("sha256").update(sql).digest("hex");
}

async function baselineIfNeeded(client: pg.Client): Promise<{ baselined: boolean; entries: number }> {
  const probe = await client.query(
    `SELECT to_regclass($1) IS NOT NULL AS exists`,
    [BASELINE_PROBE_TABLE],
  );
  const probeExists = probe.rows?.[0]?.exists === true;
  if (!probeExists) {
    return { baselined: false, entries: 0 };
  }

  await client.query(`CREATE SCHEMA IF NOT EXISTS "drizzle"`);
  await client.query(`
    CREATE TABLE IF NOT EXISTS "drizzle"."__drizzle_migrations" (
      id SERIAL PRIMARY KEY,
      hash text NOT NULL,
      created_at bigint
    )
  `);

  const existing = await client.query(`SELECT COUNT(*)::int AS c FROM "drizzle"."__drizzle_migrations"`);
  const existingCount: number = existing.rows?.[0]?.c ?? 0;
  if (existingCount > 0) {
    return { baselined: false, entries: existingCount };
  }

  const journalPath = path.join(MIGRATIONS_FOLDER, "meta", "_journal.json");
  const journal = JSON.parse(fs.readFileSync(journalPath).toString()) as Journal;

  for (const entry of journal.entries) {
    const hash = computeMigrationHash(entry.tag);
    await client.query(
      `INSERT INTO "drizzle"."__drizzle_migrations" (hash, created_at) VALUES ($1, $2)`,
      [hash, entry.when],
    );
  }

  return { baselined: true, entries: journal.entries.length };
}

/**
 * Backfill any journal-file hashes that drizzle's migrator silently skipped due to
 * out-of-order timestamps (its "only apply if folderMillis > max created_at" logic
 * permanently skips migrations whose `when` timestamp predates a later already-applied
 * migration).
 *
 * For each unregistered migration this function:
 *   1. Executes the migration SQL (using the same breakpoint-split drizzle uses).
 *      Most skipped migrations use IF NOT EXISTS / idempotent DDL so execution is
 *      a safe no-op when schema already exists.
 *   2. Only registers the hash after successful SQL execution.
 *
 * This guarantees schema is always applied before the hash is recorded, preventing
 * the false-positive where a hash is registered but the underlying DDL was never run.
 *
 * Safe to call repeatedly — skips entries already present in __drizzle_migrations.
 */
async function backfillMissingHashes(client: pg.Client): Promise<{ backfilled: number }> {
  const journalPath = path.join(MIGRATIONS_FOLDER, "meta", "_journal.json");
  const journal = JSON.parse(fs.readFileSync(journalPath).toString()) as Journal;

  const dbResult = await client.query(`SELECT hash FROM "drizzle"."__drizzle_migrations"`);
  const dbHashes = new Set<string>(dbResult.rows.map((r: { hash: string }) => r.hash));

  let backfilled = 0;
  for (const entry of journal.entries) {
    const sqlContent = fs.readFileSync(path.join(MIGRATIONS_FOLDER, `${entry.tag}.sql`)).toString();
    const hash = crypto.createHash("sha256").update(sqlContent).digest("hex");
    if (dbHashes.has(hash)) continue;

    // Split on drizzle's statement breakpoint marker and execute each statement.
    const statements = sqlContent.split("--> statement-breakpoint");
    for (const stmt of statements) {
      const trimmed = stmt.trim();
      if (trimmed.length > 0) {
        await client.query(trimmed);
      }
    }

    // Register the hash only after the SQL executed successfully.
    await client.query(
      `INSERT INTO "drizzle"."__drizzle_migrations" (hash, created_at) VALUES ($1, $2)`,
      [hash, entry.when],
    );
    dbHashes.add(hash);
    backfilled++;
    console.log(`[MIGRATIONS] Backfilled migration: ${entry.tag} (SQL applied + hash registered)`);
  }
  return { backfilled };
}

async function auditMigrationCoverage(client: pg.Client): Promise<void> {
  const journalPath = path.join(MIGRATIONS_FOLDER, "meta", "_journal.json");
  const journal = JSON.parse(fs.readFileSync(journalPath).toString()) as Journal;

  // Compute the set of unique hashes drizzle would expect from the journal files.
  const journalHashes = new Set<string>();
  for (const entry of journal.entries) {
    journalHashes.add(computeMigrationHash(entry.tag));
  }

  // Get the set of unique hashes actually recorded in the DB.
  const dbResult = await client.query(`SELECT DISTINCT hash FROM "drizzle"."__drizzle_migrations"`);
  const dbHashes = new Set<string>(dbResult.rows.map((r: { hash: string }) => r.hash));

  // Identify any journal hashes missing from the DB (skipped migrations).
  const missingHashes: string[] = [];
  for (const h of journalHashes) {
    if (!dbHashes.has(h)) missingHashes.push(h);
  }

  if (missingHashes.length > 0) {
    console.warn(
      `[MIGRATIONS] WARNING: ${missingHashes.length} migration(s) have hashes not recorded in __drizzle_migrations ` +
      `(journal=${journalHashes.size} unique, db=${dbHashes.size} unique). ` +
      `These were likely applied out-of-band without registration. Run the migration audit script to diagnose.`,
    );
  } else {
    // All journal hashes are covered. Log any extra DB rows (duplicates) at debug level only.
    const totalRows = await client.query(`SELECT COUNT(*)::int AS c FROM "drizzle"."__drizzle_migrations"`);
    const rowCount: number = totalRows.rows?.[0]?.c ?? 0;
    if (rowCount > journalHashes.size) {
      console.log(
        `[MIGRATIONS] Coverage OK: all ${journalHashes.size} journal migration(s) registered. ` +
        `DB has ${rowCount} total rows (${rowCount - journalHashes.size} duplicate entries, harmless).`,
      );
    }
  }
}

export async function runMigrations(): Promise<{ applied: boolean; error?: string }> {
  if (!process.env.DATABASE_URL) {
    return { applied: false, error: "DATABASE_URL is not set" };
  }

  const client = new Client({ connectionString: process.env.DATABASE_URL });

  try {
    await client.connect();
    await client.query(`SELECT pg_advisory_lock(${ADVISORY_LOCK_ID})`);

    const baseline = await baselineIfNeeded(client);
    if (baseline.baselined) {
      console.log(
        `[MIGRATIONS] Baselined existing database: marked ${baseline.entries} prior migrations as applied (no DDL executed).`,
      );
    }

    const db = drizzle(client);
    await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });

    const backfill = await backfillMissingHashes(client);
    if (backfill.backfilled > 0) {
      console.log(`[MIGRATIONS] Backfilled ${backfill.backfilled} previously-untracked migration hash(es) — schema was already applied, registration gap closed.`);
    }

    await auditMigrationCoverage(client);

    const unlockResult = await client.query(`SELECT pg_advisory_unlock(${ADVISORY_LOCK_ID})`);
    const unlocked = unlockResult.rows?.[0]?.pg_advisory_unlock;
    if (unlocked !== true) {
      console.warn("[MIGRATIONS] Advisory lock release returned unexpected value:", unlocked);
    }

    return { applied: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { applied: false, error: message };
  } finally {
    await client.end().catch((err: unknown) => console.warn('[MIGRATIONS] client.end failed (non-fatal):', err instanceof Error ? err.message : String(err)));
  }
}
