import path from "node:path";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg, { type Client as PgClient } from "pg";
import {
  assessMigrationCoverage,
  loadMigrationSourceContract,
} from "./migration-source-contract";

const { Client } = pg;
const MIGRATIONS_FOLDER = path.resolve(process.cwd(), "migrations");
const ADVISORY_LOCK_ID = 8675309;
const BASELINE_PROBE_TABLE = "access_requests";

/**
 * An existing application schema with an absent/empty migration ledger is
 * ambiguous: the DDL may be complete, partial, or manually drifted.  Older code
 * "fixed" that ambiguity by inserting every current source hash without executing
 * any SQL.  That made an unsafe database look current and defeated every later
 * release/schema check.
 *
 * Fresh databases are still supported.  They have neither the application probe
 * table nor a migration ledger, and Drizzle creates both while applying the journal.
 * Existing untracked databases must go through an explicit, operator-audited
 * reconciliation; boot is never allowed to invent migration receipts.
 */
async function assertMigrationLedgerIsTrusted(client: PgClient): Promise<void> {
  const result = await client.query<{
    application_schema_exists: boolean;
    migration_ledger_exists: boolean;
  }>(
    `SELECT
       to_regclass($1) IS NOT NULL AS application_schema_exists,
       to_regclass('drizzle.__drizzle_migrations') IS NOT NULL AS migration_ledger_exists`,
    [BASELINE_PROBE_TABLE],
  );
  const row = result.rows[0];
  if (!row?.application_schema_exists) return;

  if (!row.migration_ledger_exists) {
    throw new Error(
      "Existing application schema has no drizzle.__drizzle_migrations ledger. " +
      "Refusing to fabricate migration receipts; run the audited legacy-schema reconciliation first.",
    );
  }

  const ledger = await client.query<{ count: number }>(
    `SELECT COUNT(*)::int AS count FROM "drizzle"."__drizzle_migrations"`,
  );
  if ((ledger.rows[0]?.count ?? 0) === 0) {
    throw new Error(
      "Existing application schema has an empty migration ledger. " +
      "Refusing to mark source migrations applied without executing and verifying their DDL.",
    );
  }
}

async function assertExactMigrationCoverage(client: PgClient): Promise<void> {
  const source = loadMigrationSourceContract(MIGRATIONS_FOLDER);
  const dbResult = await client.query<{ hash: string }>(
    `SELECT hash FROM "drizzle"."__drizzle_migrations"`,
  );
  const assessment = assessMigrationCoverage(
    source.hashes,
    dbResult.rows.map((row) => row.hash),
  );
  if (!assessment.ok) {
    throw new Error(
      `Migration receipt coverage mismatch: missing=${assessment.missingHashes.length}, ` +
      `unknown=${assessment.unknownHashes.length}, duplicates=${assessment.duplicateDatabaseHashes.length}, ` +
      `journal=${source.hashes.size}, db_rows=${dbResult.rows.length}. ` +
      "Refusing to serve until source and database migration receipts match exactly.",
    );
  }
  console.log(`[MIGRATIONS] Coverage OK: exact ${source.hashes.size}-hash source/database match.`);
}

export async function runMigrations(): Promise<{ applied: boolean; error?: string }> {
  if (!process.env.DATABASE_URL) {
    return { applied: false, error: "DATABASE_URL is not set" };
  }

  const client = new Client({ connectionString: process.env.DATABASE_URL });

  try {
    await client.connect();
    await client.query(`SELECT pg_advisory_lock(${ADVISORY_LOCK_ID})`);

    await assertMigrationLedgerIsTrusted(client);

    const db = drizzle(client);
    await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
    await assertExactMigrationCoverage(client);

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
