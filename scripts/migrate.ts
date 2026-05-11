#!/usr/bin/env tsx
import path from "node:path";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";

const { Pool } = pg;

if (!process.env.DATABASE_URL) {
  console.error("[migrate] DATABASE_URL is not set");
  process.exit(1);
}

const MIGRATIONS_FOLDER = path.resolve(process.cwd(), "migrations");

async function main() {
  console.log(`[migrate] Applying migrations from ${MIGRATIONS_FOLDER}`);
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    max: 1,
    connectionTimeoutMillis: 15000,
  });

  const db = drizzle(pool);
  const ADVISORY_LOCK_ID = 8675309;

  try {
    const client = await pool.connect();
    try {
      await client.query(`SELECT pg_advisory_lock(${ADVISORY_LOCK_ID})`);
      try {
        await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
        console.log("[migrate] All migrations applied successfully");
      } finally {
        await client.query(`SELECT pg_advisory_unlock(${ADVISORY_LOCK_ID})`).catch(() => {});
      }
    } finally {
      client.release();
    }
  } catch (err) {
    console.error("[migrate] Migration failed:", err instanceof Error ? err.message : String(err));
    process.exit(1);
  } finally {
    await pool.end();
  }
}

main();
