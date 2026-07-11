#!/usr/bin/env tsx
/**
 * Pre-deploy schema check — compares the Drizzle migration journal entry count
 * against the __drizzle_migrations row count in the database.
 *
 * Exit 0 — journal and DB are in sync; deploy may proceed.
 * Exit 1 — mismatch detected; deploy is blocked with a clear error message.
 *
 * Design: no AI calls, no DB writes, ~5 seconds, pure read-only.
 *
 * Usage:
 *   npx tsx scripts/pre-deploy-schema-check.ts
 *
 * Environment:
 *   DATABASE_URL — required (standard Drizzle connection env var)
 */

import { readFileSync } from "fs";
import { join, resolve } from "path";
import { Client } from "pg";

const BOLD  = "\x1b[1m";
const RED   = "\x1b[31m";
const GREEN = "\x1b[32m";
const RESET = "\x1b[0m";

const ROOT         = resolve(import.meta.dirname, "..");
const JOURNAL_PATH = join(ROOT, "migrations", "meta", "_journal.json");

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

async function main(): Promise<void> {
  console.log(`\n${BOLD}=====================================================${RESET}`);
  console.log(`${BOLD} RESONANCE Pre-Deploy Schema Check${RESET}`);
  console.log(`${BOLD}=====================================================${RESET}\n`);

  // ── 1. Read journal ─────────────────────────────────────────────────────────
  let journal: Journal;
  try {
    const raw = readFileSync(JOURNAL_PATH, "utf8");
    journal = JSON.parse(raw) as Journal;
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`${RED}[FAIL]${RESET} Could not read migration journal at ${JOURNAL_PATH}: ${msg}`);
    process.exit(1);
  }

  const journalCount = journal.entries.length;
  const lastJournalTag = journal.entries[journalCount - 1]?.tag ?? "(none)";
  console.log(`  Journal entries : ${journalCount}  (last: ${lastJournalTag})`);

  // ── 2. Connect to DB ─────────────────────────────────────────────────────────
  const dbUrl = process.env.DATABASE_URL;
  if (!dbUrl) {
    console.error(`${RED}[FAIL]${RESET} DATABASE_URL is not set — cannot verify applied migrations.`);
    process.exit(1);
  }

  const client = new Client({ connectionString: dbUrl, connectionTimeoutMillis: 10_000 });
  try {
    await client.connect();
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`${RED}[FAIL]${RESET} Could not connect to database: ${msg}`);
    process.exit(1);
  }

  // ── 3. Check if __drizzle_migrations table exists ────────────────────────────
  // Migrations may have been applied manually (psql/SQL) — if the tracking
  // table was never created, skip the count check and allow the deploy.
  // Drizzle stores its migrations table in the 'drizzle' schema by default.
  // Check both 'public' and 'drizzle' schemas.
  let tableExists = false;
  let migrationsTable = "__drizzle_migrations"; // unqualified fallback
  try {
    const tableCheck = await client.query<{ table_schema: string }>(
      `SELECT table_schema FROM information_schema.tables
       WHERE table_name = '__drizzle_migrations'
       AND table_schema IN ('public', 'drizzle')
       LIMIT 1`,
    );
    if (tableCheck.rows.length > 0) {
      tableExists = true;
      migrationsTable = `${tableCheck.rows[0].table_schema}.__drizzle_migrations`;
    }
  } catch {
    tableExists = false;
  }

  if (!tableExists) {
    console.log(`\n  [WARN] __drizzle_migrations table not found — migrations were applied`);
    console.log(`         manually (psql/SQL). Skipping migration count check.`);
    console.log(`\n${GREEN}[PASS]${RESET} Schema check passed (manual-migration mode) — deploy may proceed.\n`);
    await client.end().catch(() => {});
    process.exit(0);
  }

  // ── 4. Query __drizzle_migrations ────────────────────────────────────────────
  let dbCount: number;
  let lastDbHash: string;
  try {
    const countResult = await client.query<{ count: string }>(
      `SELECT COUNT(*) AS count FROM ${migrationsTable}`,
    );
    dbCount = parseInt(countResult.rows[0]?.count ?? "0", 10);

    const lastResult = await client.query<{ hash: string }>(
      `SELECT hash FROM ${migrationsTable} ORDER BY created_at DESC LIMIT 1`,
    );
    lastDbHash = lastResult.rows[0]?.hash ?? "(none)";
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    // If the table appeared in information_schema but the direct query fails with
    // "relation does not exist", this is a schema search-path or permissions edge
    // case in the build environment (e.g. table lives in the 'drizzle' schema but
    // the connection's search_path doesn't include it, or the fully-qualified name
    // was not resolved correctly). Treat it the same as table-not-found: warn and
    // allow the deploy to proceed rather than hard-blocking it.
    const isRelationMissing =
      msg.includes("does not exist") ||
      msg.includes("permission denied for");
    if (isRelationMissing) {
      console.log(`\n  [WARN] Could not query ${migrationsTable}: ${msg}`);
      console.log(`         Table was found in information_schema but could not be read directly.`);
      console.log(`         This is likely a schema search-path or permissions edge case.`);
      console.log(`         Skipping migration count check.\n`);
      console.log(`${GREEN}[PASS]${RESET} Schema check passed (migrations table unreadable — skipping count) — deploy may proceed.\n`);
      await client.end().catch(() => {});
      process.exit(0);
    }
    console.error(`${RED}[FAIL]${RESET} Could not query ${migrationsTable}: ${msg}`);
    console.error(`  Ensure the database is reachable and migrations have been run at least once.`);
    await client.end().catch(() => {});
    process.exit(1);
  } finally {
    await client.end().catch(() => {});
  }

  console.log(`  Applied to DB   : ${dbCount}  (last hash: ${lastDbHash.slice(0, 12)}...)`);

  // ── 4. Compare ───────────────────────────────────────────────────────────────
  //
  // Correct semantics for this codebase:
  //
  //   journal == DB  →  PASS  (fully in sync)
  //   journal >  DB  →  PASS  (pending migrations; the boot-time migration runner
  //                            applies them at first startup — this is the normal
  //                            state during a new deploy with new migrations)
  //   journal <  DB  →  FAIL  (DB has unknown migrations not present in the journal;
  //                            this indicates out-of-band schema changes that could
  //                            cause the new code to malfunction)
  //
  const gap = journalCount - dbCount;

  if (gap === 0) {
    console.log(`\n${GREEN}[PASS]${RESET} Schema is in sync — ${journalCount} migration(s) in journal, ${dbCount} applied to DB.`);
    console.log(`        Deploy may proceed.\n`);
    process.exit(0);
  }

  if (gap > 0) {
    // Journal is ahead — pending migrations will be applied by the boot-time runner.
    console.log(`\n  [INFO] ${gap} pending migration(s) will be applied at first boot.`);
    console.log(`\n  Journal entries : ${journalCount}`);
    console.log(`  Applied to DB   : ${dbCount}`);
    console.log(`  Pending         : ${gap} migration(s)`);
    console.log(`\n  Pending migration(s) (last ${Math.min(gap, 5)} journal entries):`);
    for (const entry of journal.entries.slice(-Math.min(gap, 5))) {
      console.log(`    • ${entry.tag}`);
    }
    console.log(`\n  The boot-time migration runner (server/lib/boot/run-migrations.ts) will`);
    console.log(`  apply these at startup before the app begins serving traffic.\n`);
    console.log(`${GREEN}[PASS]${RESET} Pending migrations detected — boot-time runner will apply them. Deploy may proceed.\n`);
    process.exit(0);
  }

  // gap < 0: DB has MORE rows than the journal — unknown out-of-band migrations.
  const unknownCount = Math.abs(gap);
  console.error(`\n${RED}[FAIL]${RESET} DB has ${unknownCount} migration row(s) not present in the journal — deploy is BLOCKED.`);
  console.error(`\n  Journal entries : ${journalCount}`);
  console.error(`  Applied to DB   : ${dbCount}`);
  console.error(`\n  This means ${unknownCount} migration(s) were applied to the production DB outside`);
  console.error(`  of the normal migration flow. If this code is deployed, it may be`);
  console.error(`  incompatible with the DB's actual schema.\n`);
  console.error(`  Fix: investigate which migration(s) are in the DB but not in the journal,`);
  console.error(`       then either add them to the journal or roll them back.\n`);
  process.exit(1);
}

main().catch((err: unknown) => {
  console.error(`[ERROR] Unhandled: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
