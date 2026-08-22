import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  assessMigrationCoverage,
  isPrePublishMigrationCoverageSafe,
  loadMigrationSourceContract,
} from "../../../server/lib/boot/migration-source-contract";

const temporaryDirectories: string[] = [];

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

function migrationFixture(entries: Array<{ idx: number; tag: string; sql: string }>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "migration-contract-"));
  temporaryDirectories.push(root);
  fs.mkdirSync(path.join(root, "meta"));
  fs.writeFileSync(path.join(root, "meta", "_journal.json"), JSON.stringify({
    version: "7",
    dialect: "postgresql",
    entries: entries.map((entry) => ({
      idx: entry.idx,
      version: "7",
      when: 1_700_000_000_000 + entry.idx,
      tag: entry.tag,
      breakpoints: true,
    })),
  }));
  for (const entry of entries) fs.writeFileSync(path.join(root, `${entry.tag}.sql`), entry.sql);
  return root;
}

describe("migration source and database receipt authority", () => {
  it("loads the real complete journal including all three authority migrations", () => {
    const source = loadMigrationSourceContract(path.resolve(process.cwd(), "migrations"));
    const tags = source.entries.map((entry) => entry.tag);
    expect(tags).toEqual(expect.arrayContaining([
      "0102_phase_disposition_ledger",
      "0103_terminal_decision_and_session_input",
      "0104_v1_parse_run_billing_settlement",
      "0105_public_reviews_private_feedback",
    ]));
    expect(source.hashes.size).toBe(source.entries.length);
  });

  it("accepts only a one-to-one exact hash set", () => {
    const source = loadMigrationSourceContract(migrationFixture([
      { idx: 0, tag: "0000_a", sql: "select 1;" },
      { idx: 1, tag: "0001_b", sql: "select 2;" },
    ]));
    const assessment = assessMigrationCoverage(source.hashes, [...source.hashes]);
    expect(assessment).toEqual({
      ok: true,
      missingHashes: [],
      unknownHashes: [],
      duplicateDatabaseHashes: [],
    });
  });

  it("blocks count-equal hash substitution", () => {
    const source = loadMigrationSourceContract(migrationFixture([
      { idx: 0, tag: "0000_a", sql: "select 1;" },
      { idx: 1, tag: "0001_b", sql: "select 2;" },
    ]));
    const [first] = [...source.hashes];
    const assessment = assessMigrationCoverage(source.hashes, [first, "f".repeat(64)]);
    expect(assessment.ok).toBe(false);
    expect(assessment.missingHashes).toHaveLength(1);
    expect(assessment.unknownHashes).toEqual(["f".repeat(64)]);
  });

  it("blocks duplicate database receipts", () => {
    const source = loadMigrationSourceContract(migrationFixture([
      { idx: 0, tag: "0000_a", sql: "select 1;" },
    ]));
    const [hash] = [...source.hashes];
    const assessment = assessMigrationCoverage(source.hashes, [hash, hash]);
    expect(assessment.ok).toBe(false);
    expect(assessment.duplicateDatabaseHashes).toEqual([hash]);
  });

  it("allows pending source migrations at publish time but blocks unsafe receipt drift", () => {
    const source = loadMigrationSourceContract(migrationFixture([
      { idx: 0, tag: "0000_a", sql: "select 1;" },
      { idx: 1, tag: "0001_b", sql: "select 2;" },
    ]));
    const [first] = [...source.hashes];

    const pending = assessMigrationCoverage(source.hashes, [first]);
    expect(pending.ok).toBe(false);
    expect(pending.missingHashes).toHaveLength(1);
    expect(isPrePublishMigrationCoverageSafe(pending)).toBe(true);

    const unknown = assessMigrationCoverage(source.hashes, [first, "f".repeat(64)]);
    expect(isPrePublishMigrationCoverageSafe(unknown)).toBe(false);

    const duplicate = assessMigrationCoverage(source.hashes, [first, first]);
    expect(isPrePublishMigrationCoverageSafe(duplicate)).toBe(false);
  });

  it("blocks unjournaled or missing SQL files", () => {
    const root = migrationFixture([{ idx: 0, tag: "0000_a", sql: "select 1;" }]);
    fs.writeFileSync(path.join(root, "0001_unjournaled.sql"), "select 2;");
    expect(() => loadMigrationSourceContract(root)).toThrow(/source set mismatch/);
  });

  it("blocks non-sequential or duplicate journal indexes", () => {
    const root = migrationFixture([{ idx: 1, tag: "0000_a", sql: "select 1;" }]);
    expect(() => loadMigrationSourceContract(root)).toThrow(/idx is not unique\/sequential/);
  });
});
