import { describe, expect, it } from "vitest";
import {
  createFinalizationLivelockState,
  deriveFinalizationExecutionOwnership,
  observeFinalizationLivelock,
} from "../../../scripts/readiness/finalization-livelock-detector";

const stuck = {
  status: "in_progress",
  publicationState: null,
  synthesisStatus: "failed",
  humanEvaluationRequired: true,
  noUsableAnswerCode: "NO_VIABLE_PHASE_CANDIDATES",
  collectivePlanExecutionStatus: "complete",
  completedCount: 33,
  failedCount: 0,
  missingCount: 0,
  terminalStateLocked: false,
  finalizationClaimedBy: null,
  executionOwnershipState: "quiescent" as const,
};

describe("finalization livelock detector", () => {
  it("fails an unchanged finalization tuple without using total session age", () => {
    let state = createFinalizationLivelockState();
    state = observeFinalizationLivelock(state, stuck, 0, 60_000, 3);
    state = observeFinalizationLivelock(state, stuck, 30_000, 60_000, 3);
    const result = observeFinalizationLivelock(state, stuck, 61_000, 60_000, 3);
    expect(result.liveLock).toBe(true);
  });

  it("resets when state progresses", () => {
    let state = createFinalizationLivelockState();
    state = observeFinalizationLivelock(state, stuck, 0, 60_000, 3);
    const progressed = observeFinalizationLivelock(
      state,
      { ...stuck, publicationState: "withheld", terminalStateLocked: true },
      70_000,
      60_000,
      3,
    );
    expect(progressed.liveLock).toBe(false);
    expect(progressed.fingerprint).toBeNull();
  });

  it("detects missing terminal dispositions that stop making progress", () => {
    const missing = {
      ...stuck,
      synthesisStatus: null,
      humanEvaluationRequired: false,
      noUsableAnswerCode: null,
      completedCount: 24,
      missingCount: 9,
    };
    let state = createFinalizationLivelockState();
    state = observeFinalizationLivelock(state, missing, 0, 60_000, 3);
    state = observeFinalizationLivelock(state, missing, 30_000, 60_000, 3);
    expect(observeFinalizationLivelock(state, missing, 61_000, 60_000, 3).liveLock).toBe(true);
  });

  it("does not arm while a long-running phase still has fresh worker ownership", () => {
    const ownership = deriveFinalizationExecutionOwnership({
      livenessAction: "phase_heartbeat",
      livenessAgeMs: 2_000,
      freshnessThresholdMs: 180_000,
      finalizationClaimedBy: null,
      collectivePlanExecutionStatus: "pending",
      currentPhaseIndex: 32,
      plannedPhaseCount: 33,
    });
    const missing = {
      ...stuck,
      synthesisStatus: null,
      humanEvaluationRequired: false,
      noUsableAnswerCode: null,
      completedCount: 24,
      missingCount: 9,
      executionOwnershipState: ownership,
    };
    let state = createFinalizationLivelockState();
    state = observeFinalizationLivelock(state, missing, 0, 60_000, 3);
    state = observeFinalizationLivelock(state, missing, 30_000, 60_000, 3);
    const result = observeFinalizationLivelock(state, missing, 61_000, 60_000, 3);
    expect(ownership).toBe("active");
    expect(result.liveLock).toBe(false);
    expect(result.fingerprint).toBeNull();
  });

  it("arms after the final phase emits a worker-release receipt", () => {
    expect(deriveFinalizationExecutionOwnership({
      livenessAction: "semantic_verification_failed",
      livenessAgeMs: 1_000,
      freshnessThresholdMs: 180_000,
      finalizationClaimedBy: null,
      collectivePlanExecutionStatus: "pending",
      currentPhaseIndex: 32,
      plannedPhaseCount: 33,
    })).toBe("quiescent");
  });

  it("treats a finalization claim as active ownership even after a completion receipt", () => {
    expect(deriveFinalizationExecutionOwnership({
      livenessAction: "final_synthesis_completed",
      livenessAgeMs: 1_000,
      freshnessThresholdMs: 180_000,
      finalizationClaimedBy: "finalizer-7",
      collectivePlanExecutionStatus: "complete",
      currentPhaseIndex: 32,
      plannedPhaseCount: 33,
    })).toBe("active");
  });

  it("does not infer quiescence from absent or unrecognized liveness", () => {
    for (const livenessAction of [null, "some_future_worker_event"]) {
      expect(deriveFinalizationExecutionOwnership({
        livenessAction,
        livenessAgeMs: null,
        freshnessThresholdMs: 180_000,
        finalizationClaimedBy: null,
        collectivePlanExecutionStatus: "pending",
        currentPhaseIndex: 32,
        plannedPhaseCount: 33,
      })).toBe("unknown");
    }
  });

  it("resets the missing-disposition clock when counts progress", () => {
    let state = createFinalizationLivelockState();
    state = observeFinalizationLivelock(state, { ...stuck, completedCount: 24, missingCount: 9 }, 0, 60_000, 3);
    const result = observeFinalizationLivelock(state, { ...stuck, completedCount: 25, missingCount: 8 }, 61_000, 60_000, 3);
    expect(result.liveLock).toBe(false);
    expect(result.observationCount).toBe(1);
  });
});
