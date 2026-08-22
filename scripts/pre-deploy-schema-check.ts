#!/usr/bin/env tsx
/**
 * Pre-deploy schema check — proves exact source/database migration hash coverage.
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

import { resolve } from "path";
import { Client } from "pg";
import {
  assessMigrationCoverage,
  isPrePublishMigrationCoverageSafe,
  loadMigrationSourceContract,
} from "../server/lib/boot/migration-source-contract";

const BOLD  = "\x1b[1m";
const RED   = "\x1b[31m";
const GREEN = "\x1b[32m";
const RESET = "\x1b[0m";

const ROOT         = resolve(import.meta.dirname, "..");
const MIGRATIONS_FOLDER = resolve(ROOT, "migrations");

async function main(): Promise<void> {
  console.log(`\n${BOLD}=====================================================${RESET}`);
  console.log(`${BOLD} RESONANCE Pre-Deploy Schema Check${RESET}`);
  console.log(`${BOLD}=====================================================${RESET}\n`);

  // ── 1. Prove the source migration contract ──────────────────────────────────
  let source: ReturnType<typeof loadMigrationSourceContract>;
  try {
    source = loadMigrationSourceContract(MIGRATIONS_FOLDER);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`${RED}[FAIL]${RESET} Migration source contract is invalid: ${msg}`);
    process.exit(1);
  }
  const lastJournalTag = source.entries[source.entries.length - 1]?.tag ?? "(none)";
  console.log(`  Source migrations: ${source.entries.length}  (last: ${lastJournalTag})`);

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

  // ── 3. Require the authoritative migration receipt ledger ───────────────────
  // Manual DDL without receipts is not evidence that the exact migration SQL ran.
  // A missing/unreadable ledger therefore blocks deployment.
  let tableExists: boolean;
  try {
    const tableCheck = await client.query<{ exists: boolean }>(
      `SELECT to_regclass('drizzle.__drizzle_migrations') IS NOT NULL AS exists`,
    );
    tableExists = tableCheck.rows[0]?.exists === true;
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`${RED}[FAIL]${RESET} Could not verify drizzle migration ledger: ${msg}`);
    await client.end().catch(() => {});
    process.exit(1);
  }

  if (!tableExists) {
    console.error(`\n${RED}[FAIL]${RESET} drizzle.__drizzle_migrations is missing — deploy is BLOCKED.`);
    console.error(`  Apply/reconcile migrations through the audited migration runner before deployment.`);
    await client.end().catch(() => {});
    process.exit(1);
  }

  // ── 4. Query exact migration hashes ─────────────────────────────────────────
  let databaseHashes: string[];
  try {
    const hashResult = await client.query<{ hash: string }>(
      `SELECT hash FROM drizzle.__drizzle_migrations ORDER BY created_at, id`,
    );
    databaseHashes = hashResult.rows.map((row) => row.hash);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`${RED}[FAIL]${RESET} Could not read migration receipt hashes: ${msg}`);
    await client.end().catch(() => {});
    process.exit(1);
  } finally {
    await client.end().catch(() => {});
  }

  const assessment = assessMigrationCoverage(source.hashes, databaseHashes);
  console.log(`  Database receipts: ${databaseHashes.length}`);
  if (!isPrePublishMigrationCoverageSafe(assessment)) {
    console.error(`\n${RED}[FAIL]${RESET} Migration receipt ledger has unsafe drift — deploy is BLOCKED.`);
    console.error(`  Missing source hashes : ${assessment.missingHashes.length}`);
    console.error(`  Unknown DB hashes     : ${assessment.unknownHashes.length}`);
    console.error(`  Duplicate DB hashes   : ${assessment.duplicateDatabaseHashes.length}`);
    console.error(`  Reconcile the migration ledger through the audited migration workflow, then repeat this check.\n`);
    process.exit(1);
  }

  if (assessment.missingHashes.length > 0) {
    console.log(`\n${GREEN}[PASS]${RESET} ${assessment.missingHashes.length} pending source migration receipt(s); no unsafe ledger drift detected.`);
    console.log(`        Replit Publish will apply the development-to-production schema diff before startup.`);
    console.log(`        The boot-time migration runner will then require exact receipt parity.\n`);
    return;
  }

  console.log(`\n${GREEN}[PASS]${RESET} Exact source/database migration hash coverage is proven.`);
  console.log(`        Deploy build may proceed.\n`);
}

main().catch((err: unknown) => {
  console.error(`[ERROR] Unhandled: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
