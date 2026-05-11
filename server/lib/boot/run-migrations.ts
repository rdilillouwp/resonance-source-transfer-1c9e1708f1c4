import path from "node:path";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { sql } from "drizzle-orm";
import { db } from "../../db";

const MIGRATIONS_FOLDER = path.resolve(process.cwd(), "migrations");
const ADVISORY_LOCK_ID = 8675309;

export async function runMigrations(): Promise<{ applied: boolean; error?: string }> {
  try {
    await db.execute(sql.raw(`SELECT pg_advisory_lock(${ADVISORY_LOCK_ID})`));
    try {
      await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
      return { applied: true };
    } finally {
      await db.execute(sql.raw(`SELECT pg_advisory_unlock(${ADVISORY_LOCK_ID})`)).catch(() => {});
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { applied: false, error: message };
  }
}
