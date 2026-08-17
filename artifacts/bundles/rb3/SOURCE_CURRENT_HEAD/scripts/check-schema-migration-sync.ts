#!/usr/bin/env tsx
/**
 * Schema-migration sync check (task #1472).
 *
 * Fails when `shared/schema.ts` is modified in the checked commit range
 * without at least one new `migrations/*.sql` file being added in the same
 * range.  Designed to run in CI on every PR / push so the "edit schema, forget
 * migration" class of bug is caught at review time instead of at deploy.
 *
 * Exit codes:
 *   0 — schema unchanged, or schema changed and migration(s) present
 *   1 — schema changed but NO migration file was added (or git is unavailable)
 *
 * Comparison range (evaluated in order):
 *   1. $BASE_SHA and $HEAD_SHA env vars — explicit SHAs (GitHub Actions, etc.)
 *   2. $BASE_REF env var — "git diff <BASE_REF>...HEAD" (branch comparison)
 *   3. HEAD~1..HEAD — single-commit fallback (local / squash-merge CI)
 *
 * Override / escape hatches:
 *   SKIP_SCHEMA_MIGRATION_CHECK=1   — bypass entirely (emergency only)
 *   SCHEMA_MIGRATION_CHECK_WARN=1   — warn instead of fail (advisory mode)
 *
 * Run directly:
 *   npx tsx scripts/check-schema-migration-sync.ts
 *
 * Add to CI pipeline:
 *   npm run db:check-sync
 */

import { execSync } from "node:child_process";

const SCHEMA_FILE = "shared/schema.ts";
const MIGRATIONS_DIR = "migrations";
const MIGRATION_GLOB = /^migrations\/[^/]+\.sql$/;

function git(args: string): string {
  try {
    return execSync(`git ${args}`, { encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] }).trim();
  } catch (err) {
    const msg = (err as { stderr?: string; message?: string }).stderr ?? (err as Error).message ?? String(err);
    throw new Error(`git ${args.split(" ")[0]} failed: ${msg.trim()}`);
  }
}

function getChangedFiles(range: string): string[] {
  const out = git(`diff --name-only ${range}`);
  return out ? out.split("\n").map((l) => l.trim()).filter(Boolean) : [];
}

function buildRange(): string {
  const baseSha = process.env.BASE_SHA;
  const headSha = process.env.HEAD_SHA;
  if (baseSha && headSha) {
    return `${baseSha}..${headSha}`;
  }
  const baseRef = process.env.BASE_REF;
  if (baseRef) {
    return `${baseRef}...HEAD`;
  }
  return "HEAD~1..HEAD";
}

function main() {
  console.log("== Schema-migration sync check ==");

  if (process.env.SKIP_SCHEMA_MIGRATION_CHECK === "1") {
    console.log("SKIP: SKIP_SCHEMA_MIGRATION_CHECK=1 is set — bypassing check.");
    process.exit(0);
  }

  const warnOnly = process.env.SCHEMA_MIGRATION_CHECK_WARN === "1";
  if (warnOnly) {
    console.log("note: SCHEMA_MIGRATION_CHECK_WARN=1 — failures will be warnings only.");
  }

  let range: string;
  try {
    range = buildRange();
    console.log(`Checking diff range: ${range}`);
  } catch (err) {
    console.error("FAIL: Could not determine git diff range:", (err as Error).message);
    if (warnOnly) process.exit(0);
    process.exit(1);
  }

  let changed: string[];
  try {
    changed = getChangedFiles(range);
  } catch (err) {
    const msg = (err as Error).message;
    if (msg.includes("unknown revision") || msg.includes("bad revision")) {
      console.log(`note: diff range "${range}" is not resolvable — likely a shallow clone or first commit. Skipping check.`);
      process.exit(0);
    }
    console.error("FAIL: Could not read changed files from git:", msg);
    if (warnOnly) process.exit(0);
    process.exit(1);
  }

  if (changed.length === 0) {
    console.log("ok: no files changed in range — nothing to check.");
    process.exit(0);
  }

  const schemaChanged = changed.includes(SCHEMA_FILE);
  if (!schemaChanged) {
    console.log(`ok: ${SCHEMA_FILE} was not modified — no migration required.`);
    process.exit(0);
  }

  console.log(`detected: ${SCHEMA_FILE} was modified in this range.`);

  let addedMigrations: string[];
  try {
    const addedOut = git(`diff --name-only --diff-filter=A ${range}`);
    const addedFiles = addedOut ? addedOut.split("\n").map((l) => l.trim()).filter(Boolean) : [];
    addedMigrations = addedFiles.filter((f) => MIGRATION_GLOB.test(f));
  } catch (err) {
    console.error("FAIL: Could not read added files from git:", (err as Error).message);
    if (warnOnly) process.exit(0);
    process.exit(1);
  }

  if (addedMigrations.length > 0) {
    console.log(`ok: ${addedMigrations.length} migration file(s) added alongside the schema change:`);
    for (const f of addedMigrations) {
      console.log(`  + ${f}`);
    }
    console.log("\nVERDICT: PASS");
    process.exit(0);
  }

  const verdict = warnOnly ? "WARN" : "FAIL";
  console.error(`\n${verdict}: ${SCHEMA_FILE} was modified but no new file was added under ${MIGRATIONS_DIR}/.`);
  console.error("");
  console.error("  A SQL migration file is required so the production database can be");
  console.error("  updated safely via 'npm run db:migrate'. Without it, production will");
  console.error("  fall behind the schema definition after deploy.");
  console.error("");
  console.error("  To fix:");
  console.error("    1. Run:  npx drizzle-kit generate");
  console.error("    2. Review the generated file under migrations/");
  console.error(`    3. Commit it together with your ${SCHEMA_FILE} changes.`);
  console.error("");
  console.error("  See: docs/runbooks/database-migrations.md");
  console.error("");
  console.error(`VERDICT: ${verdict}`);

  if (warnOnly) {
    process.exit(0);
  }
  process.exit(1);
}

main();
