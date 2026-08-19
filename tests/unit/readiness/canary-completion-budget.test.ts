import { describe, expect, it } from "vitest";
import {
  assessCanaryCompletionBudget,
  DEFAULT_CURRENT_HEAD_CANARY_PROMPT,
} from "../../../scripts/readiness/canary-completion-budget";

const MINUTE = 60_000;

describe("current-head canary completion budget", () => {
  it("uses the compact factual probe already proven to complete the publication path", () => {
    expect(DEFAULT_CURRENT_HEAD_CANARY_PROMPT).toBe("What is the capital of France?");
  });

  it("fails a liveness-healthy route early when observed throughput cannot meet the wall ceiling", () => {
    const result = assessCanaryCompletionBudget({
      elapsedMs: 25 * MINUTE,
      absoluteWallTimeoutMs: 75 * MINUTE,
      plannedPhaseCount: 33,
      completedPhaseCount: 9,
      livenessFresh: true,
      finalizationReserveMs: 5 * MINUTE,
    });

    expect(result).toMatchObject({
      assessed: true,
      feasible: false,
      reason: "projected_overrun",
      plannedPhaseCount: 33,
      completedPhaseCount: 9,
      remainingWallMs: 50 * MINUTE,
    });
    expect(result.projectedRemainingMs).toBeGreaterThan(50 * MINUTE);
  });

  it("keeps waiting when healthy progress projects inside the unchanged ceiling", () => {
    const result = assessCanaryCompletionBudget({
      elapsedMs: 8 * MINUTE,
      absoluteWallTimeoutMs: 75 * MINUTE,
      plannedPhaseCount: 12,
      completedPhaseCount: 4,
      livenessFresh: true,
      finalizationReserveMs: 5 * MINUTE,
    });

    expect(result).toMatchObject({
      assessed: true,
      feasible: true,
      reason: "within_budget",
    });
  });

  it("fails before the ceiling when completed phases leave too little finalization time", () => {
    const result = assessCanaryCompletionBudget({
      elapsedMs: 71 * MINUTE,
      absoluteWallTimeoutMs: 75 * MINUTE,
      plannedPhaseCount: 33,
      completedPhaseCount: 33,
      livenessFresh: true,
      finalizationReserveMs: 5 * MINUTE,
    });

    expect(result).toMatchObject({
      assessed: true,
      feasible: false,
      reason: "projected_overrun",
      projectedRemainingMs: 5 * MINUTE,
      remainingWallMs: 4 * MINUTE,
    });
  });

  it("does not replace stale-liveness handling or speculate before enough progress", () => {
    const stale = assessCanaryCompletionBudget({
      elapsedMs: 30 * MINUTE,
      absoluteWallTimeoutMs: 75 * MINUTE,
      plannedPhaseCount: 33,
      completedPhaseCount: 10,
      livenessFresh: false,
      finalizationReserveMs: 5 * MINUTE,
    });
    const early = assessCanaryCompletionBudget({
      elapsedMs: 12 * MINUTE,
      absoluteWallTimeoutMs: 75 * MINUTE,
      plannedPhaseCount: 33,
      completedPhaseCount: 2,
      livenessFresh: true,
      finalizationReserveMs: 5 * MINUTE,
    });

    expect(stale).toMatchObject({ assessed: false, reason: "liveness_not_fresh" });
    expect(early).toMatchObject({ assessed: false, reason: "insufficient_progress" });
  });
});