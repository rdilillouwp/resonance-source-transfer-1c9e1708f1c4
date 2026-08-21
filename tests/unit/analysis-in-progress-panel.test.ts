import { describe, expect, it } from "vitest";
import { deriveRunUiState } from "../../client/src/components/home/analysis-in-progress-panel";
import type { PhaseTimelineEntry, RunState } from "../../client/src/components/home/types";

const noTimeline: PhaseTimelineEntry[] = [];

describe("deriveRunUiState", () => {
  it("keeps an authoritative withheld outcome distinct from a knowledge-gap terminal state", () => {
    const state = deriveRunUiState(
      "knowledge_gap" as RunState,
      4,
      4,
      0,
      false,
      noTimeline,
      "withheld",
    );

    expect(state).toBe("withheld");
  });

  it("continues to represent a failed execution as interrupted", () => {
    const state = deriveRunUiState(
      "failed" as RunState,
      1,
      4,
      0,
      false,
      noTimeline,
      null,
    );

    expect(state).toBe("failed");
  });

  it.each(["failed", "hardlocked", "hardlocked_reviewable"] as const)(
    "keeps %s as an execution interruption during a withheld transition",
    (runState) => {
      const state = deriveRunUiState(
        runState as RunState,
        4,
        4,
        0,
        false,
        noTimeline,
        "withheld",
      );

      expect(state).toBe("failed");
    },
  );
});