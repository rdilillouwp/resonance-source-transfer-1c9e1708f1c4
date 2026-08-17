import { describe, expect, it } from "vitest";
import {
  buildCleanRoomCorruptionRetryInput,
  createSealedTaskIdentity,
  normalizeTaskInput,
  verifySealedTaskIdentity,
} from "../../../server/lib/runtime/task-identity";

describe("sealed task identity", () => {
  it("normalizes Unicode/whitespace without changing the original hash", () => {
    expect(normalizeTaskInput("  Compare\u00a0SQL\n and   document DBs  ")).toBe("Compare SQL and document DBs");
    const identity = createSealedTaskIdentity({
      sessionId: 9,
      originalInput: "  Compare\u00a0SQL\n and   document DBs  ",
      routeFamily: "diagnostic_software_architecture",
      routeProfile: "analysis",
      collectivePlanId: "cp-1",
      executionGeneration: 1,
      sealedAt: "2026-01-01T00:00:00.000Z",
    });
    expect(identity.originalInputSha256).not.toBe(identity.normalizedInputSha256);
  });

  it("keeps task identity stable across legitimate plan/generation changes", () => {
    const identity = createSealedTaskIdentity({
      sessionId: 10,
      originalInput: "Compare relational and document-oriented databases.",
      routeFamily: "diagnostic_software_architecture",
      routeProfile: "analysis",
      collectivePlanId: "cp-old",
      executionGeneration: 1,
      sealedAt: "2026-01-01T00:00:00.000Z",
    });
    expect(verifySealedTaskIdentity(identity, {
      sessionId: 10,
      originalInput: "Compare relational and document-oriented databases.",
      routeFamily: "diagnostic_software_architecture",
      routeProfile: "analysis",
      collectivePlanId: "cp-new",
      executionGeneration: 2,
    })).toEqual({ valid: true, errors: [] });
  });

  it("fails closed when the original task or route identity changes", () => {
    const identity = createSealedTaskIdentity({
      sessionId: 11,
      originalInput: "Compare SQL and document databases.",
      routeFamily: "diagnostic_software_architecture",
      routeProfile: "analysis",
      executionGeneration: 1,
    });
    const result = verifySealedTaskIdentity(identity, {
      sessionId: 11,
      originalInput: "Analyze the instrumentation in this song.",
      routeFamily: "symbolic_creative_platform",
      routeProfile: "creative",
      executionGeneration: 1,
    });
    expect(result.valid).toBe(false);
    expect(result.errors).toContain("original input hash mismatch");
    expect(result.errors).toContain("routeFamily mismatch");
  });

  it("builds a clean-room retry with no prior model output", () => {
    const identity = createSealedTaskIdentity({
      sessionId: 12,
      originalInput: "Compare relational and document databases.",
      routeFamily: "diagnostic_software_architecture",
      routeProfile: "analysis",
      collectivePlanId: "cp-12",
      executionGeneration: 1,
    });
    const retry = buildCleanRoomCorruptionRetryInput({
      identity,
      originalUserInput: "Compare relational and document databases.",
      phaseId: "phase_5",
      corruptionReasons: [{ category: "task", reason: "music-domain contamination" }],
      attempt: 1,
    });
    expect(retry).toContain("The prior attempt was discarded");
    expect(retry).toContain("Compare relational and document databases.");
    expect(retry).not.toContain("priorOutputs");
  });
});
