#!/usr/bin/env tsx
import path from "node:path";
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

async function main() {
  console.log(`[migrate] Applying migrations from ${MIGRATIONS_FOLDER}`);
  const client = new Client({ connectionString: process.env.DATABASE_URL });

  try {
    await client.connect();
    await client.query(`SELECT pg_advisory_lock(${ADVISORY_LOCK_ID})`);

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
