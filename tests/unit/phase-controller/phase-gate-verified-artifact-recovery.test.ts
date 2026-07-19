import { describe, expect, it } from "vitest";
import { selectHardGateRecoveryCandidate, selectHardGateVerifiedArtifact } from "../../../server/lib/runtime/final-answer-resolver";
import { readFileSync } from "node:fs";

describe("hard phase-gate verified artifact recovery", () => {
  it("promotes an artifact at the 800-character floor", () => {
    const body = "x".repeat(800);
    expect(selectHardGateVerifiedArtifact(body)).toBe(body);
  });
  it("rejects an artifact below the floor", () => {
    expect(selectHardGateVerifiedArtifact("x".repeat(799))).toBeNull();
  });
  it("selects a substantive synthesis when no verified phase artifact exists", () => {
    const synthesis = "s".repeat(800);
    expect(selectHardGateRecoveryCandidate(synthesis, null)).toBe(synthesis);
  });
  it("routes verified artifacts through evaluator arbitration and the canonical writer only", () => {
    const source = readFileSync("server/lib/runtime/phase-controller.ts", "utf8");
    const start = source.indexOf("const phaseGateVerifiedArtifact");
    const end = source.indexOf("// ── Task #1062: cap-exhausted forced advisory", start);
    const recovery = source.slice(start, end);
    expect(recovery).toContain("shape || _isParRouteForPhaseGate || phaseGateSelectedCandidate");
    expect(recovery).toContain('nextAction === "select_existing_candidate"');
    expect(recovery).toContain("writeCanonicalTerminalStatus");
    expect(recovery).not.toContain("legacyWritePublicationStateColumns(");
    expect(recovery).not.toContain("legacyWriteFinalizationStatusColumns(");
  });
});
