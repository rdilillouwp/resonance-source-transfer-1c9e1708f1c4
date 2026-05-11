#!/usr/bin/env tsx
import path from "node:path";
import fs from "node:fs";
import crypto from "node:crypto";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";

const { Client } = pg;

if (!process.env.DATABASE_URL) {
  console.error("[migrate] DATABASE_URL is not set");
  process.exit(1);
}

const MIGRATIONS_FOLDER = path.resolve(process.cwd(), "migrations");
const ADVISORY_LOCK_ID = 8675309;
const BASELINE_PROBE_TABLE = "access_requests";

function computeMigrationHash(tag: string): string {
  const sql = fs.readFileSync(path.join(MIGRATIONS_FOLDER, `${tag}.sql`)).toString();
  return crypto.createHash("sha256").update(sql).digest("hex");
}

async function baselineIfNeeded(client: pg.Client): Promise<boolean> {
  const probe = await client.query(
    `SELECT to_regclass($1) IS NOT NULL AS exists`,
    [BASELINE_PROBE_TABLE],
  );
  if (probe.rows?.[0]?.exists !== true) return false;

  await client.query(`CREATE SCHEMA IF NOT EXISTS "drizzle"`);
  await client.query(`
    CREATE TABLE IF NOT EXISTS "drizzle"."__drizzle_migrations" (
      id SERIAL PRIMARY KEY,
      hash text NOT NULL,
      created_at bigint
    )
  `);

  const existing = await client.query(`SELECT COUNT(*)::int AS c FROM "drizzle"."__drizzle_migrations"`);
  if ((existing.rows?.[0]?.c ?? 0) > 0) return false;

  const journal = JSON.parse(
    fs.readFileSync(path.join(MIGRATIONS_FOLDER, "meta", "_journal.json")).toString(),
  ) as { entries: Array<{ tag: string; when: number }> };

  for (const entry of journal.entries) {
    await client.query(
      `INSERT INTO "drizzle"."__drizzle_migrations" (hash, created_at) VALUES ($1, $2)`,
      [computeMigrationHash(entry.tag), entry.when],
    );
  }
  console.log(`[migrate] Baselined existing database: marked ${journal.entries.length} prior migrations as applied.`);
  return true;
}

async function main() {
  console.log(`[migrate] Applying migrations from ${MIGRATIONS_FOLDER}`);
  const client = new Client({ connectionString: process.env.DATABASE_URL });

  try {
    await client.connect();
    await client.query(`SELECT pg_advisory_lock(${ADVISORY_LOCK_ID})`);

    await baselineIfNeeded(client);

    const db = drizzle(client);
    await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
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
