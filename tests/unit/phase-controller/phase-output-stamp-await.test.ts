import { beforeEach, describe, expect, it, vi } from "vitest";

const storageMocks = vi.hoisted(() => ({
  createAuditLogIfGenerationMatches: vi.fn(),
  updateExecutionAdaptiveIntelligenceFieldIfGenerationMatches: vi.fn(),
}));

vi.mock("../../../server/storage", () => ({ storage: storageMocks }));

import { logPhaseExecution } from "../../../server/lib/runtime/audit-logger";
import type { PhaseExecutionResult } from "../../../server/lib/runtime/types";

function passedPhaseResult(): PhaseExecutionResult {
  return {
    phaseId: "phase_1",
    phaseName: "Phase 1",
    status: "passed",
    output: "Verified phase evidence. ".repeat(12),
    retries: 0,
    validatorResults: { passed: true },
  } as PhaseExecutionResult;
}

function logPassedPhase(): Promise<boolean> {
  return logPhaseExecution(
    45961,
    81001,
    passedPhaseResult(),
    0,
    "attempt-phase-1",
    "execution-run-1",
    1,
    null,
    "plan-45961",
    1,
  );
}

describe("phaseOut stamp completion boundary", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    storageMocks.createAuditLogIfGenerationMatches.mockResolvedValue({ written: true });
  });

  it("keeps logPhaseExecution pending until the generation-fenced stamp commits", async () => {
    let releaseStamp!: (written: boolean) => void;
    const delayedStamp = new Promise<boolean>((resolve) => {
      releaseStamp = resolve;
    });
    storageMocks.updateExecutionAdaptiveIntelligenceFieldIfGenerationMatches.mockReturnValue(
      delayedStamp,
    );

    let settled = false;
    const logging = logPassedPhase().finally(() => {
      settled = true;
    });

    await vi.waitFor(() => {
      expect(
        storageMocks.updateExecutionAdaptiveIntelligenceFieldIfGenerationMatches,
      ).toHaveBeenCalledWith(
        45961,
        0,
        "phaseOut_phase_1",
        expect.objectContaining({
          phaseAttemptId: "attempt-phase-1",
          planId: "plan-45961",
          planRevision: 1,
          routeExecutionGeneration: 0,
        }),
      );
    });
    expect(settled).toBe(false);
    expect(storageMocks.createAuditLogIfGenerationMatches).not.toHaveBeenCalled();

    releaseStamp(true);
    await expect(logging).resolves.toBe(true);
    expect(settled).toBe(true);
    expect(storageMocks.createAuditLogIfGenerationMatches).toHaveBeenCalledTimes(1);
    expect(
      storageMocks.updateExecutionAdaptiveIntelligenceFieldIfGenerationMatches.mock
        .invocationCallOrder[0],
    ).toBeLessThan(
      storageMocks.createAuditLogIfGenerationMatches.mock.invocationCallOrder[0],
    );
  });

  it("fails closed when the generation-fenced stamp loses its fence", async () => {
    storageMocks.updateExecutionAdaptiveIntelligenceFieldIfGenerationMatches.mockResolvedValue(false);

    await expect(logPassedPhase()).resolves.toBe(false);
    expect(storageMocks.createAuditLogIfGenerationMatches).not.toHaveBeenCalled();
  });

  it("propagates stamp persistence errors instead of allowing finalization to continue", async () => {
    storageMocks.updateExecutionAdaptiveIntelligenceFieldIfGenerationMatches.mockRejectedValue(
      new Error("phaseOut stamp write failed"),
    );

    await expect(logPassedPhase()).rejects.toThrow("phaseOut stamp write failed");
    expect(storageMocks.createAuditLogIfGenerationMatches).not.toHaveBeenCalled();
  });
});
