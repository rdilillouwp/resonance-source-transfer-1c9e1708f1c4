/**
 * One-time cleanup script: removes test-artifact sessions that were written
 * to the shared database by integration test suites before the test-isolation
 * fix was applied (Task #1795).
 *
 * Identifies test sessions by these patterns:
 *   1. adaptiveIntelligence.routeFamily = 'qualitative-advisory'
 *      AND adaptiveIntelligence.userInput = ''
 *      (all sessions seeded by runtime-invariant-enforcement-1627 and
 *       finalization-resilience-1544 test suites)
 *
 *   2. standard_output LIKE 'Standard AI baseline output for Task #1544%'
 *      OR standard_output LIKE 'Standard AI baseline output for Task #1627%'
 *      (fixture baseline strings used only in test seeding helpers)
 *
 *   3. failure_reason = 'idempotency test seed: reliable failed/failed terminal state'
 *      (explicitly-seeded idempotency stubs)
 *
 * Usage:
 *   npx tsx scripts/cleanup-test-artifacts.ts [--dry-run]
 *
 * --dry-run  Print counts and exit without deleting anything.
 */

import { Pool } from "pg";

const DRY_RUN = process.argv.includes("--dry-run");

async function main(): Promise<void> {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });

  if (!process.env.DATABASE_URL) {
    console.error("ERROR: DATABASE_URL is not set.");
    process.exit(1);
  }

  const dbUrl = process.env.DATABASE_URL;
  if (dbUrl.includes("production") || dbUrl.includes("prod")) {
    console.error(
      "SAFETY: Refusing to clean up a production database. " +
        "This script is for development/staging databases only.",
    );
    process.exit(1);
  }

  const client = await pool.connect();

  try {
    // ── 1. Identify all test-artifact session IDs ───────────────────────────
    const { rows: testRows } = await client.query<{ id: number }>(`
      SELECT id FROM sessions
      WHERE
        (
          (adaptive_intelligence::jsonb->>'routeFamily') = 'qualitative-advisory'
          AND (adaptive_intelligence::jsonb->>'userInput') = ''
        )
        OR standard_output LIKE 'Standard AI baseline output for Task #1544%'
        OR standard_output LIKE 'Standard AI baseline output for Task #1627%'
        OR failure_reason = 'idempotency test seed: reliable failed/failed terminal state'
    `);

    const ids = testRows.map((r) => r.id);

    console.log(`Found ${ids.length} test-artifact sessions.`);

    if (ids.length === 0) {
      console.log("Nothing to clean up.");
      return;
    }

    if (DRY_RUN) {
      console.log("--dry-run: exiting without deleting.");
      console.log("Sample IDs:", ids.slice(0, 20).join(", "));
      return;
    }

    // ── 2. Discover non-cascade FK tables at runtime ────────────────────────
    await client.query("BEGIN");

    const { rows: nonCascade } = await client.query<{
      table_name: string;
      column_name: string;
    }>(`
      SELECT DISTINCT kcu.table_name, kcu.column_name
      FROM information_schema.table_constraints   tc
      JOIN information_schema.key_column_usage     kcu
        ON  tc.constraint_name  = kcu.constraint_name
        AND tc.table_schema     = kcu.table_schema
      JOIN information_schema.referential_constraints rc
        ON  tc.constraint_name  = rc.constraint_name
      JOIN information_schema.constraint_column_usage ccu
        ON  rc.unique_constraint_name = ccu.constraint_name
      WHERE tc.constraint_type = 'FOREIGN KEY'
        AND ccu.table_name     = 'sessions'
        AND tc.table_schema    = 'public'
        AND rc.delete_rule    != 'CASCADE'
    `);

    console.log(
      `Discovered ${nonCascade.length} non-cascade FK tables to clean first.`,
    );

    // ── 3. Delete from non-cascade child tables first ───────────────────────
    for (const { table_name, column_name } of nonCascade) {
      const result = await client.query(
        `DELETE FROM "${table_name}" WHERE "${column_name}" = ANY($1::int[])`,
        [ids],
      );
      if (result.rowCount && result.rowCount > 0) {
        console.log(
          `  Deleted ${result.rowCount} rows from ${table_name}.${column_name}`,
        );
      }
    }

    // ── 4. Delete sessions — ON DELETE CASCADE handles the rest ─────────────
    const result = await client.query(
      "DELETE FROM sessions WHERE id = ANY($1::int[])",
      [ids],
    );

    await client.query("COMMIT");

    console.log(
      `\nDeleted ${result.rowCount} test-artifact sessions (cascade cleaned child tables).`,
    );
    console.log("Done.");
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    console.error("Cleanup failed:", err);
    process.exit(1);
  } finally {
    client.release();
    await pool.end();
  }
}

main();
