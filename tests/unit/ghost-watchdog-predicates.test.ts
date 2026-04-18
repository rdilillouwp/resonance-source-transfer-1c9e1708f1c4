import { describe, it, expect } from "vitest";
import {
  shouldReclassifyCompletedAsGhost,
  classifyGhostInProgress,
} from "../../server/lib/runtime/session-state-guards";

describe("Ghost-watchdog reclassification (Task #764 critical path)", () => {
  describe("completed sessions", () => {
    it("does NOT reclassify a normal completed session with input + executions", () => {
      // Regression: a healthy completed session must never be touched by
      // the ghost watchdog. No `Blocked failed transition` log should fire.
      expect(
        shouldReclassifyCompletedAsGhost({
          hasSessionInput: true,
          phaseExecutionCount: 12,
        }),
      ).toBe(false);
    });

    it("does NOT reclassify a completed session with input but zero recorded executions", () => {
      expect(
        shouldReclassifyCompletedAsGhost({
          hasSessionInput: true,
          phaseExecutionCount: 0,
        }),
      ).toBe(false);
    });

    it("does NOT reclassify when executions exist even without an input log", () => {
      expect(
        shouldReclassifyCompletedAsGhost({
          hasSessionInput: false,
          phaseExecutionCount: 1,
        }),
      ).toBe(false);
    });

    it("reclassifies only when both input AND executions are missing", () => {
      expect(
        shouldReclassifyCompletedAsGhost({
          hasSessionInput: false,
          phaseExecutionCount: 0,
        }),
      ).toBe(true);
    });
  });

  describe("in_progress sessions", () => {
    it("flags no_input_recorded immediately when session_input audit is absent", () => {
      const r = classifyGhostInProgress({
        hasSessionInput: false,
        phaseExecutionCount: 0,
        hasHeartbeat: false,
        sessionAgeMs: 5_000,
      });
      expect(r).toBe("no_input_recorded");
    });

    it("does not classify as stalled before the threshold even with no execution", () => {
      const r = classifyGhostInProgress({
        hasSessionInput: true,
        phaseExecutionCount: 0,
        hasHeartbeat: false,
        sessionAgeMs: 30_000,
      });
      expect(r).toBeNull();
    });

    it("flags execution_pipeline_stalled past threshold with input but no exec/heartbeat", () => {
      const r = classifyGhostInProgress({
        hasSessionInput: true,
        phaseExecutionCount: 0,
        hasHeartbeat: false,
        sessionAgeMs: 90_000,
      });
      expect(r).toBe("execution_pipeline_stalled");
    });

    it("does NOT flag stalled when a heartbeat is present", () => {
      const r = classifyGhostInProgress({
        hasSessionInput: true,
        phaseExecutionCount: 0,
        hasHeartbeat: true,
        sessionAgeMs: 600_000,
      });
      expect(r).toBeNull();
    });

    it("does NOT flag stalled when phase executions exist", () => {
      const r = classifyGhostInProgress({
        hasSessionInput: true,
        phaseExecutionCount: 1,
        hasHeartbeat: false,
        sessionAgeMs: 600_000,
      });
      expect(r).toBeNull();
    });
  });
});
