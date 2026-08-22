import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function source(relativePath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relativePath), "utf8");
}

describe("migration execution and deployment fail closed", () => {
  it("never baselines an existing database by fabricating all source receipts", () => {
    for (const file of ["server/lib/boot/run-migrations.ts", "scripts/migrate.ts"]) {
      const text = source(file);
      expect(text).not.toContain("baselineIfNeeded");
      expect(text).not.toMatch(/Baselined existing database|marked .* prior migrations as applied/);
      expect(text).toContain("assertMigrationLedgerIsTrusted");
    }
  });

  it("requires exact post-migration source/database receipt parity", () => {
    const boot = source("server/lib/boot/run-migrations.ts");
    const manual = source("scripts/migrate.ts");
    expect(boot).toContain("assertExactMigrationCoverage(client)");
    expect(manual).toContain("assertExactMigrationCoverage(client)");
    expect(boot).not.toMatch(/WARNING:.*hashes not recorded/);
  });

  it("blocks unsafe ledgers while allowing clean pending source migrations at publish time", () => {
    const predeploy = source("scripts/pre-deploy-schema-check.ts");
    expect(predeploy).toContain("drizzle.__drizzle_migrations is missing — deploy is BLOCKED");
    expect(predeploy).not.toMatch(/manual-migration mode|migrations table unreadable — skipping|deploy may proceed rather than hard-blocking/);
    expect(predeploy).toContain("assessMigrationCoverage(source.hashes, databaseHashes)");
    expect(predeploy).toContain("isPrePublishMigrationCoverageSafe(assessment)");
    expect(predeploy).toContain("pending source migration receipt");
    expect(predeploy).not.toContain("if (!assessment.ok)");
  });
});
