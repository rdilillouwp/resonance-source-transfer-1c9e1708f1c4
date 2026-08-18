import { describe, expect, it } from "vitest";
import {
  createFinalizationLivelockState,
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
});
