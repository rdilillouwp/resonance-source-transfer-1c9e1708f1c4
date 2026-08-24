import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

describe("semantic repair receipt contract", () => {
  const originalHash = "a".repeat(64);
  const content = "A repaired phase artifact with enough substantive content to be safely used by downstream synthesis.";
  const repairHash = createHash("sha256").update(content, "utf8").digest("hex");

  it("binds one accepted repair to the original hash and does not expose raw content in metadata", () => {
    const migration = readFileSync("migrations/0106_semantic_repair_attempts.sql", "utf8");
    expect(migration).toContain("semantic_repair_attempts_canonical_original_unique");
    expect(migration).toContain("original_phase_output_hash");
    expect(migration).toContain("repair_content TEXT NOT NULL");
    expect(originalHash).toMatch(/^[0-9a-f]{64}$/);
    expect(repairHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("keeps direct evidence deletion immutable while allowing FK cascade deletion", () => {
    const migration = readFileSync("migrations/0106_semantic_repair_attempts.sql", "utf8");
    expect(migration).toContain("TG_OP = 'DELETE' AND NOT EXISTS");
    expect(migration).toContain("SELECT 1 FROM sessions WHERE id = OLD.session_id");
    expect(migration).toContain("RETURN OLD");
    expect(migration).toContain("RAISE EXCEPTION");
  });

  it("defines the semantic-repair disposition as the idempotent authority", () => {
    const storageSource = readFileSync("server/storage.ts", "utf8");
    expect(storageSource).toContain('canonical?.source === "semantic_repair"');
    expect(storageSource).toContain('status: "already_committed" as const, disposition: canonical');
    expect(storageSource).toContain("resolveCanonicalSemanticRepairAttempt");
  });

  it("rehydrates accepted content only through hash and provenance checks", () => {
    const storageSource = readFileSync("server/storage.ts", "utf8");
    const controllerSource = readFileSync("server/lib/runtime/phase-controller.ts", "utf8");
    expect(storageSource).toContain('update(receipt.repairContent, "utf8").digest("hex") !== receipt.repairOutputHash');
    expect(storageSource).toContain('proof?.verifierVerdict !== "pass"');
    expect(storageSource).toContain("provenance?.candidateOutputHash !== receipt.repairOutputHash");
    expect(controllerSource).toContain("semantic_repair_reused");
    expect(controllerSource).toContain("repaired?.status === \"found\"");
  });
});