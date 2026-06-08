#!/usr/bin/env tsx
// ═══════════════════════════════════════════════════════════════════════════
// verify-document-chunks-migration.ts
//
// Confirms that migrations 0045_document_chunks.sql and
// 0047_document_chunks_unique_index.sql have been fully applied to the
// live database. Intended to be run after the DB-only hotfix that created
// the document_chunks table, and during any future environment bring-up
// where this table may be missing.
//
// Checks:
//   1. document_chunks table exists with all 8 required columns
//   2. document_chunks_source_chunk_unique index exists
//   3. Both migrations are recorded in drizzle.__drizzle_migrations
//   4. storeDocumentChunks / getChunksBySourceDocument queries parse cleanly
//      (EXPLAIN validates query plan without needing real data)
//
// Usage:
//   npx tsx scripts/verify-document-chunks-migration.ts
//
// Exit codes:
//   0 — all checks PASS (table, index, tracking all present)
//   1 — one or more checks FAILED (see output for details)
// ═══════════════════════════════════════════════════════════════════════════

import { sql } from "drizzle-orm";
import { db, pool } from "../server/db";

const BOLD  = "\x1b[1m";
const GREEN = "\x1b[32m";
const RED   = "\x1b[31m";
const YELLOW = "\x1b[33m";
const RESET = "\x1b[0m";

const EXPECTED_COLUMNS = [
  "id",
  "source_document_id",
  "chunk_index",
  "content",
  "char_count",
  "byte_range_start",
  "byte_range_end",
  "created_at",
] as const;

const MIGRATION_HASHES = {
  "0045_document_chunks": "5c2d50b9450df0ef1176377cf6e5b7b7df0e7ac09bbdb96b1f77686091b00fab",
  "0047_document_chunks_unique_index": "c38280cea2b80bed5ba931286a948b674a1436ad9f2595a018bf2c2f45df3a4d",
} as const;

let passed = 0;
let failed = 0;

function pass(label: string, detail?: string) {
  passed++;
  console.log(`  ${GREEN}✓${RESET} ${label}${detail ? `  ${YELLOW}(${detail})${RESET}` : ""}`);
}

function fail(label: string, detail?: string) {
  failed++;
  console.log(`  ${RED}✗${RESET} ${label}${detail ? `  ${RED}(${detail})${RESET}` : ""}`);
}

async function checkTableColumns(): Promise<void> {
  console.log(`\n${BOLD}[1] Table columns${RESET}`);
  const rows = await db.execute<{ column_name: string; data_type: string; is_nullable: string }>(sql`
    SELECT column_name, data_type, is_nullable
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'document_chunks'
    ORDER BY ordinal_position
  `);

  const found = new Set(rows.rows.map((r) => r.column_name));

  if (found.size === 0) {
    fail("document_chunks table", "table does not exist — run 0045_document_chunks.sql");
    for (const col of EXPECTED_COLUMNS) {
      fail(`  column: ${col}`, "table missing");
    }
    return;
  }

  pass("document_chunks table exists", `${found.size} columns`);
  for (const col of EXPECTED_COLUMNS) {
    if (found.has(col)) {
      pass(`  column: ${col}`);
    } else {
      fail(`  column: ${col}`, "MISSING");
    }
  }
}

async function checkUniqueIndex(): Promise<void> {
  console.log(`\n${BOLD}[2] Unique index${RESET}`);
  const rows = await db.execute<{ indexname: string; indexdef: string }>(sql`
    SELECT indexname, indexdef
    FROM pg_indexes
    WHERE tablename = 'document_chunks'
      AND indexname = 'document_chunks_source_chunk_unique'
  `);

  if (rows.rows.length > 0) {
    pass("document_chunks_source_chunk_unique", rows.rows[0].indexdef);
  } else {
    fail("document_chunks_source_chunk_unique", "index missing — run 0047_document_chunks_unique_index.sql");
  }
}

async function checkMigrationTracking(): Promise<void> {
  console.log(`\n${BOLD}[3] drizzle.__drizzle_migrations tracking${RESET}`);

  for (const [name, hash] of Object.entries(MIGRATION_HASHES)) {
    const rows = await db.execute<{ hash: string }>(sql`
      SELECT hash
      FROM drizzle.__drizzle_migrations
      WHERE hash = ${hash}
    `);
    if (rows.rows.length > 0) {
      pass(name, `hash ${hash.slice(0, 12)}… recorded`);
    } else {
      fail(name, `hash ${hash.slice(0, 12)}… NOT in tracking table`);
    }
  }
}

async function checkQueryPlan(): Promise<void> {
  console.log(`\n${BOLD}[4] Query plan validation (EXPLAIN)${RESET}`);

  try {
    await db.execute(sql`
      EXPLAIN SELECT id, source_document_id, chunk_index, content, char_count,
                     byte_range_start, byte_range_end, created_at
        FROM document_chunks
       WHERE source_document_id = 1
       ORDER BY chunk_index
    `);
    pass("SELECT query plan resolves (getChunksBySourceDocument path)");
  } catch (err) {
    fail("SELECT query plan", String(err));
  }

  try {
    await db.execute(sql`
      EXPLAIN INSERT INTO document_chunks
        (source_document_id, chunk_index, content, char_count, byte_range_start, byte_range_end)
      VALUES (1, 0, 'test', 4, 0, 4)
      ON CONFLICT DO NOTHING
    `);
    pass("INSERT query plan resolves (insertDocumentChunks path)");
  } catch (err) {
    fail("INSERT query plan", String(err));
  }
}

async function main(): Promise<void> {
  if (!process.env.DATABASE_URL) {
    console.error(`${RED}[verify-document-chunks-migration] DATABASE_URL is not set.${RESET}`);
    process.exit(1);
  }

  console.log(`${BOLD}=== verify-document-chunks-migration ===${RESET}`);
  console.log("Verifying 0045_document_chunks and 0047_document_chunks_unique_index are applied.\n");

  try {
    await checkTableColumns();
    await checkUniqueIndex();
    await checkMigrationTracking();
    await checkQueryPlan();
  } finally {
    await pool.end();
  }

  console.log(`\n${BOLD}=== SUMMARY ===${RESET}`);
  console.log(`  Passed: ${GREEN}${passed}${RESET}`);
  if (failed > 0) {
    console.log(`  Failed: ${RED}${failed}${RESET}`);
    console.log(`\n${RED}VERDICT: FAIL${RESET} — ${failed} check(s) did not pass.`);
    console.log("  Apply the missing migrations:");
    console.log("    migrations/0045_document_chunks.sql");
    console.log("    migrations/0047_document_chunks_unique_index.sql");
    process.exit(1);
  } else {
    console.log(`\n${GREEN}VERDICT: PASS${RESET} — document_chunks table, index, and migration tracking are all present.`);
    process.exit(0);
  }
}

main().catch((err) => {
  console.error(`${RED}[verify-document-chunks-migration] Unhandled error:${RESET}`, err);
  process.exit(1);
});
