/**
 * create-indexes-concurrently.ts
 *
 * Production zero-downtime index creation for migrations 0059–0061.
 *
 * WHY THIS SCRIPT EXISTS
 * ─────────────────────
 * The Drizzle migrator (drizzle-orm/node-postgres/migrator) wraps every
 * migration SQL file inside a PostgreSQL transaction block. PostgreSQL
 * forbids CREATE INDEX CONCURRENTLY inside a transaction, so migrations
 * 0059/0060/0061 use plain CREATE INDEX — which briefly locks the table
 * during the build. On small databases this is imperceptible; on a busy
 * production audit_logs table it could block writes for seconds/minutes.
 *
 * This script connects to the database OUTSIDE any transaction and runs
 * the three CONCURRENTLY variants. Run it on production after the Drizzle
 * migrations have already been applied (i.e., the __drizzle_migrations
 * rows exist for 0059/0060/0061). The IF NOT EXISTS guards make it safe
 * to run multiple times.
 *
 * USAGE
 * ─────
 * npx tsx scripts/create-indexes-concurrently.ts
 *
 * Requires DATABASE_URL in the environment.
 */

import pg from "pg";

const { Client } = pg;

const INDEXES: Array<{ name: string; ddl: string }> = [
  {
    name: "idx_sessions_client_ip",
    ddl: "CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_sessions_client_ip ON sessions(client_ip)",
  },
  {
    name: "idx_audit_logs_session_id",
    ddl: "CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_audit_logs_session_id ON audit_logs(session_id)",
  },
  {
    name: "idx_audit_logs_action",
    ddl: "CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_audit_logs_action ON audit_logs(action)",
  },
];

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("[create-indexes-concurrently] DATABASE_URL is not set.");
    process.exit(1);
  }

  const client = new Client({ connectionString: url });
  await client.connect();

  console.log("[create-indexes-concurrently] Connected. Building indexes CONCURRENTLY (no transaction)...");

  let failed = 0;
  for (const idx of INDEXES) {
    try {
      console.log(`[create-indexes-concurrently] Running: ${idx.ddl}`);
      await client.query(idx.ddl);
      console.log(`[create-indexes-concurrently] OK: ${idx.name}`);
    } catch (err) {
      console.error(`[create-indexes-concurrently] FAILED: ${idx.name}:`, err instanceof Error ? err.message : String(err));
      failed++;
    }
  }

  await client.end();

  if (failed > 0) {
    console.error(`[create-indexes-concurrently] ${failed} index(es) failed. Review errors above.`);
    process.exit(1);
  }

  console.log("[create-indexes-concurrently] All indexes created successfully.");
}

main().catch((err) => {
  console.error("[create-indexes-concurrently] Unexpected error:", err);
  process.exit(1);
});
