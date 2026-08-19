import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { resolveCacheHitCanonicalPhaseIdentity } from "../../../server/lib/runtime/phase-controller";

const OUTPUT_HASH = "a".repeat(64);

function execution(overrides: Record<string, unknown> = {}) {
  return {
    id: 81001,
    phaseId: "phase_1",
    status: "passed",
    phaseOutputHash: OUTPUT_HASH,
    phaseAttemptId: "attempt-phase-1",
    executionRunId: "execution-run-1",
    attemptOrdinal: 2,
    terminalAttemptStatus: "canonical",
    ...overrides,
  };
}

describe("cache-hit canonical phase identity", () => {
  it("reuses the exact source execution identity without inventing UUIDs", () => {
    expect(resolveCacheHitCanonicalPhaseIdentity({
      phaseId: "phase_1",
      sourcePhaseAttemptId: 81001,
      outputHash: OUTPUT_HASH,
      validatorPassed: true,
      phaseExecutions: [execution()],
    })).toEqual({
      phaseExecutionId: 81001,
      phaseAttemptId: "attempt-phase-1",
      executionRunId: "execution-run-1",
      attemptOrdinal: 2,
    });
  });

  it("fails closed when the source row, output hash, or durable identity does not match", () => {
    for (const row of [
      execution({ id: 81002 }),
      execution({ phaseOutputHash: "b".repeat(64) }),
      execution({ phaseAttemptId: null }),
      execution({ executionRunId: "" }),
      execution({ terminalAttemptStatus: "superseded" }),
    ]) {
      expect(resolveCacheHitCanonicalPhaseIdentity({
        phaseId: "phase_1",
        sourcePhaseAttemptId: 81001,
        outputHash: OUTPUT_HASH,
        validatorPassed: true,
        phaseExecutions: [row],
      })).toBeNull();
    }
  });

  it("allows an id-less legacy entry only with one unique canonical phase/hash match", () => {
    expect(resolveCacheHitCanonicalPhaseIdentity({
      phaseId: "phase_1",
      sourcePhaseAttemptId: null,
      outputHash: OUTPUT_HASH,
      validatorPassed: true,
      phaseExecutions: [execution()],
    })?.phaseExecutionId).toBe(81001);

    expect(resolveCacheHitCanonicalPhaseIdentity({
      phaseId: "phase_1",
      sourcePhaseAttemptId: null,
      outputHash: OUTPUT_HASH,
      validatorPassed: true,
      phaseExecutions: [execution(), execution({ id: 81002 })],
    })).toBeNull();
  });

  it("stamps the proven body before exposing phase_passed and recomputes unproven hits", () => {
    const here = fileURLToPath(new URL(".", import.meta.url));
    const controller = readFileSync(`${here}/../../../server/lib/runtime/phase-controller.ts`, "utf8");
    const cacheBranchStart = controller.indexOf("const _cacheHitPlanId");
    const cacheBranchEnd = controller.indexOf("void reuseDecisionStartTs", cacheBranchStart);
    const cacheBranch = controller.slice(cacheBranchStart, cacheBranchEnd);

    expect(cacheBranchStart).toBeGreaterThan(0);
    expect(cacheBranch).toContain("canonical_identity_unproven");
    expect(cacheBranch).toContain("executePhase(ctx)");
    expect(cacheBranch).toContain("phaseExecutionId: _cacheHitIdentity.phaseExecutionId");
    expect(cacheBranch).not.toContain("const _cacheHitAttemptId = randomUUID()");
    expect(cacheBranch.indexOf("updateExecutionAdaptiveIntelligenceFieldIfGenerationMatches"))
      .toBeLessThan(cacheBranch.indexOf("createAuditLogIfGenerationMatches"));
  });
});
