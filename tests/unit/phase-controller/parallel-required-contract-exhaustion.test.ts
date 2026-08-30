import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  _settleParallelPhaseGroupWithContractAbort,
  persistRequiredCognitiveContractExhaustionAndThrow,
} from "../../../server/lib/runtime/phase-controller";
import {
  RequiredPhaseContractValidationError,
} from "../../../server/lib/runtime/phase-loop-error-classifier";
import { storage } from "../../../server/storage";

describe("parallel required-contract exhaustion", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });
  it("aborts siblings promptly and awaits their cleanup before returning settlements", async () => {
    const events: string[] = [];
    const siblingCleanup = vi.fn(async () => {
      events.push("sibling_cleanup_started");
      await new Promise<void>((resolveCleanup) => setImmediate(resolveCleanup));
      events.push("sibling_cleanup_finished");
    });

    const settled = await _settleParallelPhaseGroupWithContractAbort([
      async (signal) => new Promise<string>((_resolve, reject) => {
        signal.addEventListener("abort", () => {
          events.push("sibling_abort_seen");
          void siblingCleanup().then(() => reject(signal.reason));
        }, { once: true });
      }),
      async () => {
        events.push("required_failure_thrown");
        throw new RequiredPhaseContractValidationError(
          "phase_7",
          "CONTRACT_INVALID",
          "required assessment remained invalid",
        );
      },
    ]);
    events.push("settlement_barrier_returned");

    expect(settled.every((entry) => entry.status === "rejected")).toBe(true);
    expect(siblingCleanup).toHaveBeenCalledTimes(1);
    expect(events.indexOf("sibling_abort_seen")).toBeGreaterThan(
      events.indexOf("required_failure_thrown"),
    );
    expect(events.indexOf("settlement_barrier_returned")).toBeGreaterThan(
      events.indexOf("sibling_cleanup_finished"),
    );
  });

  it("does not abort healthy siblings for an infrastructure rejection", async () => {
    let siblingAborted = false;
    const settled = await _settleParallelPhaseGroupWithContractAbort([
      async (signal) => {
        signal.addEventListener("abort", () => {
          siblingAborted = true;
        }, { once: true });
        await new Promise<void>((resolveDelay) => setImmediate(resolveDelay));
        return "sibling-complete";
      },
      async () => {
        throw new Error("provider transport failed");
      },
    ]);

    expect(siblingAborted).toBe(false);
    expect(settled[0]).toEqual({ status: "fulfilled", value: "sibling-complete" });
    expect(settled[1].status).toBe("rejected");
  });

  it("latches the first required failure by time rather than array order", async () => {
    const laterArrayFirstError = new RequiredPhaseContractValidationError(
      "phase_7",
      "LATER_ARRAY_FIRST",
      "array index zero failed later",
    );
    const temporalFirstError = new RequiredPhaseContractValidationError(
      "phase_8",
      "TEMPORAL_FIRST",
      "array index one failed first",
    );
    const settled = await _settleParallelPhaseGroupWithContractAbort([
      async () => {
        await new Promise<void>((resolveDelay) => setTimeout(resolveDelay, 20));
        throw laterArrayFirstError;
      },
      async () => {
        throw temporalFirstError;
      },
    ]);

    expect(settled[0]).toMatchObject({ status: "rejected", reason: laterArrayFirstError });
    expect(settled.temporalFirstRequiredFailure).toEqual({
      jobIndex: 1,
      error: temporalFirstError,
    });
  });

  it("keeps the required route failure ahead of sibling abort/provider failures", () => {
    const source = readFileSync(
      resolve(process.cwd(), "server/lib/runtime/phase-controller.ts"),
      "utf8",
    );
    const parallelStart = source.indexOf("if (useParallel)");
    const helperCall = source.indexOf(
      "_settleParallelPhaseGroupWithContractAbort(",
      parallelStart,
    );
    const requiredBranch = source.indexOf(
      "const temporalRequiredFailure = parallelResultsSettled.temporalFirstRequiredFailure",
      helperCall,
    );
    const genericSettlementLoop = source.indexOf(
      "for (let k = 0; k < parallelResultsSettled.length; k++)",
      requiredBranch,
    );
    const serialTail = source.indexOf("const _anyParallelHardlocked", requiredBranch);
    const coordinatorWrite = source.indexOf(
      "updateSessionProgressIfGenerationMatches(",
      serialTail,
    );

    expect(helperCall).toBeGreaterThan(parallelStart);
    expect(requiredBranch).toBeGreaterThan(helperCall);
    expect(requiredBranch).toBeLessThan(genericSettlementLoop);
    expect(genericSettlementLoop).toBeLessThan(serialTail);
    expect(serialTail).toBeLessThan(coordinatorWrite);
    expect(source.slice(requiredBranch, genericSettlementLoop)).toContain(
      'if (outcome.action === "route_withhold")',
    );
    expect(source.slice(requiredBranch, genericSettlementLoop)).toContain(
      "return { finalized: true, hardlocked: false, phaseEvents }",
    );
    expect(source.slice(requiredBranch, genericSettlementLoop)).not.toContain(
      "parallelResultsSettled.findIndex",
    );
  });

  it("settles the worker attempt and sealed-plan disposition without advancing the cursor", async () => {
    const events: string[] = [];
    const sessionId = 91_101;
    const generation = 7;
    const hardlockReason = "REQUIRED_PHASE_CONTRACT_VALIDATION:CONTRACT_INVALID";

    vi.spyOn(storage, "getPhaseExecutions").mockResolvedValue([{
      id: 444,
      sessionId,
      phaseId: "phase_7",
      status: "running",
      retries: 1,
      attemptOrdinal: 2,
      phaseAttemptId: "attempt-2",
    }] as never);
    vi.spyOn(storage, "updatePhaseExecution").mockImplementation(async () => {
      events.push("worker_attempt_failed");
      return {} as never;
    });
    vi.spyOn(storage, "createAuditLogIfGenerationMatches").mockImplementation(async () => {
      events.push("attempt_canonicalized_audit");
      return { written: true } as never;
    });
    vi.spyOn(storage, "getSession").mockResolvedValue({
      id: sessionId,
      currentPhaseIndex: 6,
      routeExecutionGeneration: generation,
      adaptiveIntelligence: {
        executionPlan: {
          planId: "plan-required-contract",
          planRevision: 3,
        },
      },
    } as never);
    const dispositionWrite = vi.spyOn(storage, "persistPhaseDisposition")
      .mockImplementation(async (input) => {
        events.push("sealed_plan_failed");
        expect(input).toMatchObject({
          sessionId,
          planId: "plan-required-contract",
          planRevision: 3,
          routeExecutionGeneration: generation,
          phaseId: "phase_7",
          disposition: "failed",
          source: "required_cognitive_contract_exhausted",
          reason: hardlockReason,
          phaseExecutionId: 444,
          attemptId: "attempt-2",
          attemptOrdinal: 2,
          details: {
            cognitiveAssessment: {
              status: "unavailable",
              reasonCode: "CONTRACT_INVALID",
              dimensions: [],
            },
            cognitiveContractIssues: [expect.objectContaining({ code: "UNKNOWN_PHASE_ID" })],
          },
        });
        return { status: "created", disposition: {} } as never;
      });
    const progressWrite = vi.spyOn(storage, "updateSessionProgressIfGenerationMatches");
    let downstreamReached = false;

    await expect((async () => {
      await persistRequiredCognitiveContractExhaustionAndThrow(
        sessionId,
        "phase_7",
        generation,
        {
          hardlockReason,
          cognitiveAssessment: {
            status: "unavailable",
            reasonCode: "CONTRACT_INVALID",
            dimensions: [],
          },
          cognitiveContractIssues: [{
            category: "cross_field",
            code: "UNKNOWN_PHASE_ID",
            path: "$.cognitiveAssessment.dimensions[0].requestedPhaseIds",
            message: "unknown phase",
          }],
          phaseAttemptId: "attempt-2",
          attemptOrdinal: 2,
        },
      );
      downstreamReached = true;
    })()).rejects.toBeInstanceOf(RequiredPhaseContractValidationError);

    expect(events).toEqual([
      "worker_attempt_failed",
      "attempt_canonicalized_audit",
      "sealed_plan_failed",
    ]);
    expect(dispositionWrite).toHaveBeenCalledTimes(1);
    expect(progressWrite).not.toHaveBeenCalled();
    expect(downstreamReached).toBe(false);
  });

  it("keeps the semantic contract failure primary when its disposition write fails", async () => {
    const sessionId = 91_102;
    vi.spyOn(storage, "getPhaseExecutions").mockResolvedValue([{
      id: 445,
      sessionId,
      phaseId: "phase_7",
      status: "running",
      retries: 1,
      attemptOrdinal: 2,
    }] as never);
    vi.spyOn(storage, "updatePhaseExecution").mockResolvedValue({} as never);
    vi.spyOn(storage, "createAuditLogIfGenerationMatches")
      .mockResolvedValue({ written: true } as never);
    vi.spyOn(storage, "getSession").mockResolvedValue({
      id: sessionId,
      routeExecutionGeneration: 8,
      adaptiveIntelligence: {
        executionPlan: { planId: "plan-write-failure", planRevision: 1 },
      },
    } as never);
    vi.spyOn(storage, "persistPhaseDisposition").mockRejectedValue(
      Object.assign(new Error("phase disposition database write failed"), {
        name: "DrizzleQueryError",
      }),
    );

    let thrown: unknown;
    try {
      await persistRequiredCognitiveContractExhaustionAndThrow(
        sessionId,
        "phase_7",
        8,
        {
          hardlockReason: "REQUIRED_PHASE_CONTRACT_VALIDATION:CONTRACT_INVALID",
          cognitiveContractIssues: [{
            category: "cross_field",
            code: "UNKNOWN_PHASE_ID",
            path: "$.cognitiveAssessment.dimensions[0].requestedPhaseIds",
            message: "unknown phase",
          }],
        },
      );
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(RequiredPhaseContractValidationError);
    expect((thrown as RequiredPhaseContractValidationError).routeFailureClass).toBe(
      "REQUIRED_PHASE_CONTRACT_VALIDATION",
    );
    expect((thrown as RequiredPhaseContractValidationError).secondaryCauses).toEqual([
      expect.objectContaining({
        stage: "persistence",
        errorClassName: "DrizzleQueryError",
      }),
    ]);
  });
});
