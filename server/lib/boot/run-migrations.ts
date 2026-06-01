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

async function auditMigrationCoverage(client: pg.Client): Promise<void> {
  const journalPath = path.join(MIGRATIONS_FOLDER, "meta", "_journal.json");
  const journal = JSON.parse(fs.readFileSync(journalPath).toString()) as Journal;
  const journalCount = journal.entries.length;

  const dbResult = await client.query(`SELECT COUNT(*)::int AS c FROM "drizzle"."__drizzle_migrations"`);
  const dbCount: number = dbResult.rows?.[0]?.c ?? 0;

  if (dbCount !== journalCount) {
    const delta = dbCount - journalCount;
    const direction = delta > 0
      ? `${delta} extra row(s) in DB (possible duplicate entries)`
      : `${Math.abs(delta)} migration(s) may have been silently skipped (e.g. out-of-order timestamps)`;
    console.warn(
      `[MIGRATIONS] WARNING: journal has ${journalCount} entries but __drizzle_migrations has ${dbCount} rows — ${direction}. ` +
      `Run the migration audit script to diagnose.`,
    );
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
