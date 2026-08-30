import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  _settleParallelPhaseGroupWithContractAbort,
} from "../../../server/lib/runtime/phase-controller";
import {
  RequiredPhaseContractValidationError,
} from "../../../server/lib/runtime/phase-loop-error-classifier";

describe("parallel required-contract exhaustion", () => {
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

  it("canonicalizes the failed attempt before throwing and before semantic verification", () => {
    const source = readFileSync(
      resolve(process.cwd(), "server/lib/runtime/phase-controller.ts"),
      "utf8",
    );
    const requiredGuard = source.indexOf(
      'result.hardlockReason?.startsWith("REQUIRED_PHASE_CONTRACT_VALIDATION:")',
    );
    const failedAttemptWrite = source.indexOf(
      "await finalizeCanonicalWorkerPhaseAttempt(",
      requiredGuard,
    );
    const requiredThrow = source.indexOf(
      "throw new RequiredPhaseContractValidationError(",
      failedAttemptWrite,
    );
    const semanticVerification = source.indexOf(
      "const semanticVerificationStartedAt = Date.now()",
      requiredThrow,
    );

    expect(requiredGuard).toBeGreaterThan(-1);
    expect(failedAttemptWrite).toBeGreaterThan(requiredGuard);
    expect(source.slice(failedAttemptWrite, requiredThrow)).toContain('"failed"');
    expect(source.slice(failedAttemptWrite, requiredThrow)).toContain('"FAILED"');
    expect(requiredThrow).toBeGreaterThan(failedAttemptWrite);
    expect(semanticVerification).toBeGreaterThan(requiredThrow);
  });
});