import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  assessCanonicalTerminalTupleReceiptDefinition,
  assessConstraint0057Definition,
  assessReleaseMigrationCoverage,
} from "../../../scripts/release-gate-migration-contract";

describe("release gate migration coverage", () => {
  const entries = [
    { idx: 0, tag: "0102_phase_disposition_ledger", hash: "a".repeat(64) },
    { idx: 1, tag: "0103_terminal_decision_and_session_input", hash: "b".repeat(64) },
  ];

  it("requires every exact local SQL hash in the database", () => {
    expect(assessReleaseMigrationCoverage({
      entries,
      appliedHashes: entries.map((entry) => entry.hash),
      runtimeLatest: entries[1].tag,
      runtimeCount: 2,
    })).toEqual({
      valid: true,
      errors: [],
      missingTags: [],
      unknownHashes: [],
      duplicateAppliedHashes: [],
    });

    const missing = assessReleaseMigrationCoverage({
      entries,
      appliedHashes: [entries[0].hash],
      runtimeLatest: entries[1].tag,
      runtimeCount: 2,
    });
    expect(missing.valid).toBe(false);
    expect(missing.missingTags).toEqual([entries[1].tag]);
  });

  it("rejects runtime journal identity drift and duplicate journal identities", () => {
    const result = assessReleaseMigrationCoverage({
      entries: [...entries, { ...entries[1], hash: "c".repeat(64) }],
      appliedHashes: [entries[0].hash, entries[1].hash, "c".repeat(64)],
      runtimeLatest: "0102_phase_disposition_ledger",
      runtimeCount: 2,
    });
    expect(result.valid).toBe(false);
    expect(result.errors.join("\n")).toMatch(/duplicate migration tag/);
    expect(result.errors.join("\n")).toMatch(/duplicate migration idx/);
    expect(result.errors.join("\n")).toMatch(/migrationLatest/);
    expect(result.errors.join("\n")).toMatch(/migrationCount/);
  });

  it("rejects unknown or duplicate database migration receipts", () => {
    const result = assessReleaseMigrationCoverage({
      entries,
      appliedHashes: [entries[0].hash, entries[1].hash, entries[1].hash, "f".repeat(64)],
      runtimeLatest: entries[1].tag,
      runtimeCount: 2,
    });
    expect(result.valid).toBe(false);
    expect(result.unknownHashes).toEqual(["f".repeat(64)]);
    expect(result.duplicateAppliedHashes).toEqual([entries[1].hash]);
  });
});

describe("release gate terminal constraints", () => {
  it("accepts the exact 0103 terminal receipt constraint shipped in the migration", () => {
    const migration = readFileSync(
      resolve(process.cwd(), "migrations/0103_terminal_decision_and_session_input.sql"),
      "utf8",
    );
    const nameAt = migration.indexOf("ADD CONSTRAINT sessions_canonical_terminal_tuple_receipt");
    const checkAt = migration.indexOf("CHECK (", nameAt);
    const endAt = migration.indexOf(") NOT VALID;", checkAt);
    expect(nameAt).toBeGreaterThanOrEqual(0);
    expect(checkAt).toBeGreaterThan(nameAt);
    expect(endAt).toBeGreaterThan(checkAt);
    expect(assessCanonicalTerminalTupleReceiptDefinition(migration.slice(checkAt, endAt + 1))).toEqual({
      valid: true,
      errors: [],
    });
  });

  it("never manufactures a publication from legacy candidate or mirror bytes", () => {
    const migration = readFileSync(
      resolve(process.cwd(), "migrations/0103_terminal_decision_and_session_input.sql"),
      "utf8",
    );
    const terminalRepair = migration.slice(
      migration.indexOf("WITH positive_body AS"),
      migration.indexOf("-- 0057 deliberately no-oped"),
    );
    expect(terminalRepair).not.toContain("INSERT INTO publication_records");
    expect(terminalRepair).not.toContain("synthesized_output");
    expect(terminalRepair).not.toContain("SET publication_id =");
    expect(terminalRepair).not.toContain("rendered_body_hash = s.terminal_decision_body_sha256");
    expect(terminalRepair).toContain("pr.publication_id = s.adaptive_intelligence ->> 'canonicalPublicationDecisionId'");
    expect(terminalRepair).toContain("pr.internal_body_hash = encode(digest(convert_to(pr.rendered_body, 'UTF8'), 'sha256'), 'hex')");
    expect(terminalRepair).toContain("pr.rendered_body_hash = encode(digest(convert_to(pr.rendered_body, 'UTF8'), 'sha256'), 'hex')");
    expect(terminalRepair).toContain("'selectedBodySha256'");
    expect(terminalRepair).toContain("The migration also never rewrites publication identity");
  });

  it("preserves prior advisory classification instead of upgrading it to certified", () => {
    const migration = readFileSync(
      resolve(process.cwd(), "migrations/0103_terminal_decision_and_session_input.sql"),
      "utf8",
    );
    expect(migration).toContain("WHERE status = 'completed' AND publication_state = 'advisory'");
    expect(migration).toContain("WHERE status = 'completed_with_errors' AND publication_state = 'certified'");
  });

  it("accepts the relational 0057 definition and rejects an incomplete status set", () => {
    const valid = `CHECK ((status NOT IN ('failed', 'completed', 'completed_with_errors',
      'knowledge_gap', 'hardlocked', 'hardlocked_reviewable')) OR publication_state IS NOT NULL)`;
    expect(assessConstraint0057Definition(valid).valid).toBe(true);
    expect(assessConstraint0057Definition(valid.replace(", 'hardlocked_reviewable'", "")).valid).toBe(false);
  });

  it("requires the immutable receipt plus the exact six terminal tuple branches", () => {
    const definition = `CHECK (status NOT IN (
      'failed', 'completed', 'completed_with_errors', 'knowledge_gap', 'hardlocked', 'hardlocked_reviewable'
    ) OR (
      terminal_decision_id IS NOT NULL AND length(btrim(terminal_decision_id)) > 0
      AND terminal_decision_body_sha256 ~ '^[0-9a-f]{64}$'
      AND CASE
        WHEN publication_state IN ('certified', 'advisory')
          THEN terminal_decision_body_sha256 <> 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'
        ELSE terminal_decision_body_sha256 = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'
      END
      AND terminal_committed_at IS NOT NULL
      AND terminal_commit_source IS NOT NULL AND length(btrim(terminal_commit_source)) > 0
      AND CASE status
        WHEN 'completed' THEN publication_state = 'certified' AND final_status = 'certified' AND output_status IN ('delivered', 'certified')
        WHEN 'completed_with_errors' THEN publication_state = 'advisory' AND final_status = 'degraded' AND output_status IN ('delivered', 'degraded')
        WHEN 'hardlocked' THEN publication_state = 'withheld' AND final_status = 'hardlocked' AND output_status = 'hardlocked'
        WHEN 'hardlocked_reviewable' THEN publication_state = 'withheld' AND final_status = 'hardlocked' AND output_status = 'hardlocked'
        WHEN 'knowledge_gap' THEN publication_state = 'withheld' AND final_status = 'knowledge_gap' AND output_status = 'withheld'
        WHEN 'failed' THEN publication_state = 'failed' AND final_status = 'failed' AND output_status = 'failed'
        ELSE FALSE END
    ))`;
    expect(assessCanonicalTerminalTupleReceiptDefinition(definition)).toEqual({ valid: true, errors: [] });
    const missingHash = assessCanonicalTerminalTupleReceiptDefinition(
      definition.replace("AND terminal_decision_body_sha256 ~ '^[0-9a-f]{64}$'", ""),
    );
    expect(missingHash.valid).toBe(false);
    const wrongEmptyHashSemantics = assessCanonicalTerminalTupleReceiptDefinition(
      definition.replace(
        "terminal_decision_body_sha256 <> 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'",
        "terminal_decision_body_sha256 = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'",
      ),
    );
    expect(wrongEmptyHashSemantics.valid).toBe(false);
    const wrongCompleted = assessCanonicalTerminalTupleReceiptDefinition(
      definition.replace("publication_state = 'certified'", "publication_state = 'advisory'"),
    );
    expect(wrongCompleted.valid).toBe(false);
  });
});
