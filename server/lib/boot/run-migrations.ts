import path from "node:path";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";

const { Client } = pg;
const MIGRATIONS_FOLDER = path.resolve(process.cwd(), "migrations");
const ADVISORY_LOCK_ID = 8675309;

export async function runMigrations(): Promise<{ applied: boolean; error?: string }> {
  if (!process.env.DATABASE_URL) {
    return { applied: false, error: "DATABASE_URL is not set" };
  }

  const client = new Client({ connectionString: process.env.DATABASE_URL });

  try {
    await client.connect();
    await client.query(`SELECT pg_advisory_lock(${ADVISORY_LOCK_ID})`);

    const db = drizzle(client);
    await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });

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
    await client.end().catch(() => {});
  }
}
