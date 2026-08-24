#!/usr/bin/env tsx
/**
 * Migration consolidation regression check (task #763).
 *
 * Strict-by-default. Exits non-zero on any invariant violation:
 *
 *   1. Canonical `migrations/` directory exists.
 *   2. Legacy `server/migrations/` directory does NOT exist.
 *   3. `drizzle.config.ts` declares `out: "./migrations"`.
 *   4. Every `*.sql` file in `migrations/` is registered in
 *      `migrations/meta/_journal.json` (no orphans). Override with
 *      VERIFY_MIGRATIONS_ALLOW_ORPHANS=1 for diagnostics only.
 *   5. Every journal entry has a corresponding `*.sql` file.
 *   6. The promoted server-migration files
 *      (0023_fix_blocked_run_tokens, 0024_promote_add_completion_truth_constraint,
 *      0025_promote_add_semantic_verification_columns) are present.
 *   7. Fresh-apply: when DATABASE_URL is set, all migrations are applied
 *      in order to a freshly created temp Postgres database. Parse errors
 *      and apply errors both fail the check.
 *   8. Schema fingerprint: after a successful fresh-apply, the resulting
 *      schema (columns, types, defaults, all constraints, all indexes) is
 *      compared against the committed baseline at
 *      `migrations/.schema-fingerprint.txt`. Any drift fails the check.
 *      Update the baseline intentionally with
 *      VERIFY_MIGRATIONS_UPDATE_FINGERPRINT=1.
 *
 * Run:  npx tsx scripts/verify-migrations.ts
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";

const { Client } = pg;

const ROOT = process.cwd();
const MIGRATIONS_DIR = join(ROOT, "migrations");
const SERVER_MIGRATIONS_DIR = join(ROOT, "server", "migrations");
const JOURNAL = join(MIGRATIONS_DIR, "meta", "_journal.json");
const SESSIONS_BASELINE_MIGRATION = "0000_ambiguous_nekra.sql";
const DRIZZLE_CONFIG = join(ROOT, "drizzle.config.ts");
const REQUIRED_PROMOTED = [
  "0023_fix_blocked_run_tokens.sql",
  "0024_promote_add_completion_truth_constraint.sql",
  "0025_promote_add_semantic_verification_columns.sql",
];

const failures: string[] = [];
const notes: string[] = [];

function fail(msg: string) {
  failures.push(msg);
  console.error("FAIL:", msg);
}
function ok(msg: string) {
  console.log("ok:", msg);
}
function note(msg: string) {
  notes.push(msg);
  console.log("note:", msg);
}

function checkInvariant1_singleRoot() {
  if (!existsSync(MIGRATIONS_DIR) || !statSync(MIGRATIONS_DIR).isDirectory()) {
    fail("canonical migrations/ directory is missing");
    return;
  }
  ok("canonical migrations/ directory exists");
  if (existsSync(SERVER_MIGRATIONS_DIR)) {
    fail("legacy server/migrations/ directory still exists; consolidation incomplete");
  } else {
    ok("legacy server/migrations/ directory has been removed");
  }
}

function checkInvariant2_drizzleConfig() {
  const cfg = readFileSync(DRIZZLE_CONFIG, "utf8");
  if (/out:\s*["']\.\/migrations["']/.test(cfg)) {
    ok("drizzle.config.ts declares out: ./migrations");
  } else {
    fail(`drizzle.config.ts does not declare out: "./migrations"`);
  }
}

function listSqlFiles(): string[] {
  return readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort();
}

type JournalEntry = { idx: number; tag: string };
function readJournal(): JournalEntry[] {
  const raw = JSON.parse(readFileSync(JOURNAL, "utf8")) as {
    entries: JournalEntry[];
  };
  return raw.entries;
}

function checkInvariants3_4_journalParity(files: string[], entries: JournalEntry[]) {
  const tags = new Set(entries.map((e) => e.tag));
  const fileTags = new Set(files.map((f) => f.replace(/\.sql$/, "")));
  const orphanFiles = [...fileTags].filter((t) => !tags.has(t));
  const orphanEntries = [...tags].filter((t) => !fileTags.has(t));
  if (orphanFiles.length === 0) {
    ok("every migration file is registered in _journal.json");
  } else if (process.env.VERIFY_MIGRATIONS_ALLOW_ORPHANS === "1") {
    note(
      `${orphanFiles.length} migration file(s) are not in _journal.json: ${orphanFiles.join(", ")} (allowed by VERIFY_MIGRATIONS_ALLOW_ORPHANS=1)`,
    );
  } else {
    fail(
      `${orphanFiles.length} migration file(s) are not in _journal.json: ${orphanFiles.join(", ")}`,
    );
  }
  if (orphanEntries.length === 0) {
    ok("every _journal.json entry has a backing .sql file");
  } else {
    fail(
      `_journal.json references missing files: ${orphanEntries.join(", ")}`,
    );
  }
}

function checkInvariant5_promoted(files: string[]) {
  const present = new Set(files);
  for (const f of REQUIRED_PROMOTED) {
    if (present.has(f)) {
      ok(`promoted migration present: ${f}`);
    } else {
      fail(`expected promoted migration file is missing: ${f}`);
    }
  }
}

function splitStatements(sql: string): string[] {
  if (sql.includes("--> statement-breakpoint")) {
    return sql
      .split("--> statement-breakpoint")
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
  }
  const out: string[] = [];
  let buf = "";
  let i = 0;
  let inDollar = false;
  let dollarTag = "";
  let inLineComment = false;
  let inBlockComment = false;
  let inSingle = false;
  while (i < sql.length) {
    const c = sql[i];
    if (inLineComment) {
      buf += c;
      if (c === "\n") inLineComment = false;
      i++;
      continue;
    }
    if (inBlockComment) {
      buf += c;
      if (c === "*" && sql[i + 1] === "/") {
        buf += "/";
        i += 2;
        inBlockComment = false;
        continue;
      }
      i++;
      continue;
    }
    if (!inDollar && !inSingle && c === "-" && sql[i + 1] === "-") {
      inLineComment = true;
      buf += "--";
      i += 2;
      continue;
    }
    if (!inDollar && !inSingle && c === "/" && sql[i + 1] === "*") {
      inBlockComment = true;
      buf += "/*";
      i += 2;
      continue;
    }
    if (!inDollar && c === "'") {
      if (inSingle && sql[i + 1] === "'") {
        buf += "''";
        i += 2;
        continue;
      }
      inSingle = !inSingle;
      buf += c;
      i++;
      continue;
    }
    if (!inDollar && !inSingle && c === "$") {
      const m = sql.slice(i).match(/^\$[A-Za-z0-9_]*\$/);
      if (m) {
        inDollar = true;
        dollarTag = m[0];
        buf += dollarTag;
        i += dollarTag.length;
        continue;
      }
    } else if (inDollar && c === "$") {
      if (sql.slice(i, i + dollarTag.length) === dollarTag) {
        buf += dollarTag;
        i += dollarTag.length;
        inDollar = false;
        dollarTag = "";
        continue;
      }
    }
    if (!inDollar && !inSingle && c === ";") {
      buf += ";";
      const trimmed = buf.trim();
      if (trimmed.length > 0) out.push(trimmed);
      buf = "";
      i++;
      continue;
    }
    buf += c;
    i++;
  }
  const tail = buf.trim();
  if (tail.length > 0) out.push(tail);
  return out;
}

const FINGERPRINT_PATH = join(MIGRATIONS_DIR, ".schema-fingerprint.txt");

async function buildFingerprint(client: pg.Client): Promise<string> {
  const cols = (
    await client.query<{
      table_name: string;
      column_name: string;
      data_type: string;
      udt_name: string;
      is_nullable: string;
      column_default: string | null;
    }>(
      `SELECT table_name, column_name, data_type, udt_name, is_nullable, column_default
       FROM information_schema.columns
       WHERE table_schema = 'public'
       ORDER BY table_name, column_name`,
    )
  ).rows.map(
    (r) =>
      `col ${r.table_name}.${r.column_name} type=${r.data_type}/${r.udt_name} null=${r.is_nullable} default=${r.column_default ?? ""}`,
  );
  const cons = (
    await client.query<{
      table_name: string;
      conname: string;
      contype: string;
      def: string;
    }>(
      `SELECT c.conrelid::regclass::text AS table_name, c.conname, c.contype::text,
              pg_get_constraintdef(c.oid) AS def
       FROM pg_constraint c JOIN pg_namespace n ON n.oid = c.connamespace
       WHERE n.nspname = 'public'
       ORDER BY c.conrelid::regclass::text, c.conname`,
    )
  ).rows.map(
    (r) => `con ${r.table_name} ${r.contype} ${r.conname}: ${r.def}`,
  );
  const idx = (
    await client.query<{
      tablename: string;
      indexname: string;
      indexdef: string;
    }>(
      `SELECT tablename, indexname, indexdef FROM pg_indexes
       WHERE schemaname = 'public' ORDER BY tablename, indexname`,
    )
  ).rows.map((r) => `idx ${r.tablename}.${r.indexname}: ${r.indexdef}`);
  return [...cols, ...cons, ...idx].join("\n") + "\n";
}

async function checkFingerprint(client: pg.Client): Promise<void> {
  const current = await buildFingerprint(client);
  if (process.env.VERIFY_MIGRATIONS_UPDATE_FINGERPRINT === "1") {
    const { writeFileSync } = await import("node:fs");
    writeFileSync(FINGERPRINT_PATH, current);
    ok(`fingerprint updated: ${FINGERPRINT_PATH}`);
    return;
  }
  if (!existsSync(FINGERPRINT_PATH)) {
    fail(
      `no schema fingerprint baseline found at ${FINGERPRINT_PATH}. Run with VERIFY_MIGRATIONS_UPDATE_FINGERPRINT=1 to create one.`,
    );
    return;
  }
  const expected = readFileSync(FINGERPRINT_PATH, "utf8");
  if (current === expected) {
    ok("fresh-apply schema fingerprint matches baseline");
    return;
  }
  const curLines = new Set(current.split("\n"));
  const expLines = new Set(expected.split("\n"));
  const onlyExp = [...expLines].filter((l) => l && !curLines.has(l));
  const onlyCur = [...curLines].filter((l) => l && !expLines.has(l));
  fail(
    `fresh-apply schema differs from baseline (${onlyExp.length} removed, ${onlyCur.length} added). Re-run with VERIFY_MIGRATIONS_UPDATE_FINGERPRINT=1 if intentional.`,
  );
  for (const l of onlyExp) console.error("  - expected:", l);
  for (const l of onlyCur) console.error("  + got:     ", l);
}

function isParseError(msg: string): boolean {
  return /syntax error|unterminated|invalid input syntax/i.test(msg);
}

async function bootstrapFreshMigrationLedger(client: pg.Client): Promise<void> {
  // Drizzle creates its receipt ledger before applying numbered migration SQL.
  // The verifier replays that SQL directly, so it must reproduce the empty
  // ledger bootstrap without inserting or fabricating any migration hashes.
  await client.query(`CREATE SCHEMA IF NOT EXISTS "drizzle"`);
  await client.query(`
    CREATE TABLE IF NOT EXISTS "drizzle"."__drizzle_migrations" (
      id SERIAL PRIMARY KEY,
      hash text NOT NULL,
      created_at bigint
    )
  `);
  const result = await client.query<{ count: string }>(
    `SELECT COUNT(*)::text AS count FROM "drizzle"."__drizzle_migrations"`,
  );
  if (result.rows[0]?.count !== "0") {
    throw new Error("fresh-apply migration ledger bootstrap must start empty");
  }
  ok("fresh-apply migration ledger bootstrapped empty");
}

async function bootstrapFreshApplicationPrerequisites(client: pg.Client): Promise<void> {
  // session_replay was introduced as application schema before migration 0099
  // began governing its sessions FK. It has no numbered creation migration, so
  // the direct SQL verifier must create the same empty baseline relation that
  // Drizzle schema bootstrap provides before 0099 installs its FK policy.
  // This is deliberately not recorded in the migration ledger.
  await client.query(`
    CREATE TABLE IF NOT EXISTS session_replay (
      session_id integer PRIMARY KEY,
      input text NOT NULL,
      route_type text,
      phase_outputs jsonb NOT NULL,
      final_state jsonb NOT NULL,
      terminal_truth_snapshot jsonb NOT NULL,
      created_at timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
    )
  `);
  await client.query(`
    CREATE TABLE IF NOT EXISTS user_reports (
      id serial PRIMARY KEY,
      session_id integer,
      invite_code text,
      category text NOT NULL,
      description text,
      session_status text,
      phase_index integer,
      last_error text,
      page_url text,
      priority text DEFAULT 'normal' NOT NULL,
      status text DEFAULT 'open' NOT NULL,
      admin_note text,
      resolved_at timestamp,
      created_at timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
    )
  `);
  // These two nullable columns are explicitly owned by shared/schema.ts
  // (migration 0057 documents that they are materialized by schema bootstrap).
  // Migration 0103 governs their terminal-decision constraints but does not
  // create them, so the bare SQL fixture must mirror that empty baseline.
  await client.query(`
    ALTER TABLE sessions
      ADD COLUMN IF NOT EXISTS publication_state text,
      ADD COLUMN IF NOT EXISTS publication_reason_code text
  `);
  ok("fresh-apply application prerequisites bootstrapped empty");
}

async function checkInvariant6_freshApply(files: string[]): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) {
    note("DATABASE_URL not set; skipping fresh-apply check");
    return;
  }
  const adminUrl = new URL(url);
  const baseUrl = new URL(url);
  adminUrl.pathname = "/postgres";
  const tempName = `migverify_${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
  const adminClient = new Client({ connectionString: adminUrl.toString() });
  await adminClient.connect();
  await adminClient.query(`CREATE DATABASE "${tempName}"`);
  await adminClient.end();
  const tempUrl = new URL(baseUrl.toString());
  tempUrl.pathname = `/${tempName}`;
  const tempClient = new Client({ connectionString: tempUrl.toString() });
  try {
    await tempClient.connect();
    await bootstrapFreshMigrationLedger(tempClient);
    let parseErrors = 0;
    let applyErrors = 0;
    let applied = 0;
    let applicationPrerequisitesBootstrapped = false;
    for (const f of files) {
      const sql = readFileSync(join(MIGRATIONS_DIR, f), "utf8");
      const stmts = splitStatements(sql);
      try {
        for (const s of stmts) await tempClient.query(s);
        applied++;
        if (f === SESSIONS_BASELINE_MIGRATION) {
          await bootstrapFreshApplicationPrerequisites(tempClient);
          applicationPrerequisitesBootstrapped = true;
        }
      } catch (err) {
        const msg = (err as Error).message;
        if (isParseError(msg)) {
          parseErrors++;
          fail(`SQL parse error in ${f}: ${msg}`);
        } else {
          applyErrors++;
          fail(`apply error in ${f}: ${msg}`);
        }
        break;
      }
    }
    if (!applicationPrerequisitesBootstrapped && applyErrors === 0) {
      fail(`fresh-apply baseline migration missing: ${SESSIONS_BASELINE_MIGRATION}`);
      applyErrors++;
    }
    ok(
      `fresh-apply: applied=${applied}/${files.length}, parseErrors=${parseErrors}, applyErrors=${applyErrors}`,
    );
    if (applied === files.length) {
      await checkFingerprint(tempClient);
    }
  } finally {
    await tempClient.end().catch(() => {});
    const cleanup = new Client({ connectionString: adminUrl.toString() });
    await cleanup.connect();
    await cleanup
      .query(`DROP DATABASE IF EXISTS "${tempName}"`)
      .catch(() => {});
    await cleanup.end();
  }
}

async function main() {
  console.log("== Migration consolidation regression check ==");
  checkInvariant1_singleRoot();
  checkInvariant2_drizzleConfig();
  const files = existsSync(MIGRATIONS_DIR) ? listSqlFiles() : [];
  const journal = existsSync(JOURNAL) ? readJournal() : [];
  checkInvariants3_4_journalParity(files, journal);
  checkInvariant5_promoted(files);
  await checkInvariant6_freshApply(files);

  console.log("\n== Summary ==");
  console.log(`failures: ${failures.length}`);
  console.log(`notes:    ${notes.length}`);
  if (failures.length > 0) {
    console.error("\nVERDICT: FAIL");
    for (const f of failures) console.error("  -", f);
    process.exit(1);
  }
  console.log("\nVERDICT: PASS");
}

main().catch((err) => {
  console.error("[verify-migrations] fatal:", err);
  process.exit(1);
});
