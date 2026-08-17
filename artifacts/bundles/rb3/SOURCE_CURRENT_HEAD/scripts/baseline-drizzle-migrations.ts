#!/usr/bin/env tsx
/**
 * One-shot baseline: seeds drizzle.__drizzle_migrations with the 40
 * existing migration entries so `drizzle-kit migrate` no longer tries
 * to re-apply them against a database that was originally created via
 * `drizzle-kit push --force` (Task #1052 step 7 switched merges to
 * `migrate`; the production DB had never recorded any prior runs).
 *
 * Idempotent: only inserts entries whose hash isn't already present.
 * Safe to re-run.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import pg from "pg";

const { Client } = pg;

const ROOT = process.cwd();
const MIGRATIONS_DIR = path.join(ROOT, "migrations");
const JOURNAL_PATH = path.join(MIGRATIONS_DIR, "meta", "_journal.json");

if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is not set");
  process.exit(1);
}

const journal = JSON.parse(fs.readFileSync(JOURNAL_PATH, "utf8")) as {
  entries: Array<{ idx: number; tag: string; when: number; breakpoints: boolean }>;
};

async function main() {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();

  await client.query(`CREATE SCHEMA IF NOT EXISTS drizzle`);
  await client.query(`
    CREATE TABLE IF NOT EXISTS drizzle.__drizzle_migrations (
      id SERIAL PRIMARY KEY,
      hash text NOT NULL,
      created_at bigint
    )
  `);

  const existing = await client.query<{ hash: string }>(
    `SELECT hash FROM drizzle.__drizzle_migrations`,
  );
  const existingHashes = new Set(existing.rows.map((r) => r.hash));

  let inserted = 0;
  let skipped = 0;
  for (const entry of journal.entries) {
    const sqlPath = path.join(MIGRATIONS_DIR, `${entry.tag}.sql`);
    if (!fs.existsSync(sqlPath)) {
      console.error(`MISSING: ${sqlPath}`);
      process.exit(1);
    }
    const query = fs.readFileSync(sqlPath, "utf8");
    const hash = crypto.createHash("sha256").update(query).digest("hex");
    if (existingHashes.has(hash)) {
      skipped++;
      continue;
    }
    await client.query(
      `INSERT INTO drizzle.__drizzle_migrations (hash, created_at) VALUES ($1, $2)`,
      [hash, entry.when],
    );
    console.log(`baselined: ${entry.tag}`);
    inserted++;
  }

  console.log(`\nDone. inserted=${inserted} skipped=${skipped} total=${journal.entries.length}`);
  await client.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
