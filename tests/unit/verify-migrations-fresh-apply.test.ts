import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const REPO_ROOT = path.resolve(__dirname, "../..");

describe("fresh migration verification", () => {
  it("bootstraps only empty external prerequisites before replaying migration SQL without fabricating receipts", () => {
    const source = fs.readFileSync(
      path.join(REPO_ROOT, "scripts/verify-migrations.ts"),
      "utf8",
    );
    const bootstrapIndex = source.indexOf("async function bootstrapFreshMigrationLedger");
    const bootstrapCallIndex = source.indexOf("await bootstrapFreshMigrationLedger(tempClient)");
    const applyLoopIndex = source.indexOf("for (const f of files)");
    const applicationPrerequisiteCallIndex = source.indexOf(
      "await bootstrapFreshApplicationPrerequisites(tempClient)",
      applyLoopIndex,
    );

    expect(bootstrapIndex).toBeGreaterThanOrEqual(0);
    expect(bootstrapCallIndex).toBeGreaterThan(bootstrapIndex);
    expect(applyLoopIndex).toBeGreaterThan(bootstrapCallIndex);
    expect(applicationPrerequisiteCallIndex).toBeGreaterThan(applyLoopIndex);
    expect(source).toContain('const SESSIONS_BASELINE_MIGRATION = "0000_ambiguous_nekra.sql"');
    expect(source).toContain('CREATE TABLE IF NOT EXISTS "drizzle"."__drizzle_migrations"');
    expect(source).toContain("CREATE TABLE IF NOT EXISTS session_replay");
    expect(source).toContain("CREATE TABLE IF NOT EXISTS user_reports");
    expect(source).toContain("ADD COLUMN IF NOT EXISTS publication_state text");
    expect(source).toContain("ADD COLUMN IF NOT EXISTS publication_reason_code text");
    expect(source).not.toContain('INSERT INTO "drizzle"."__drizzle_migrations"');
  });
});