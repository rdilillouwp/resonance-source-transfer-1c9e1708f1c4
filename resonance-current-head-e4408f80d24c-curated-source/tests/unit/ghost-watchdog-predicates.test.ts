import { describe, it, expect } from "vitest";
import {
  shouldReclassifyCompletedAsGhost,
  classifyGhostInProgress,
  classifyMidRunStalled,
  shouldRecoverNoPhaseProgress,
  computeHeartbeatAgeMs,
  type HeartbeatLogEntry,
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
        mostRecentHeartbeatAgeMs: null,
        sessionAgeMs: 5_000,
      });
      expect(r).toBe("no_input_recorded");
    });

    it("does not classify as stalled before the threshold even with no execution", () => {
      const r = classifyGhostInProgress({
        hasSessionInput: true,
        phaseExecutionCount: 0,
        mostRecentHeartbeatAgeMs: null,
        sessionAgeMs: 30_000,
      });
      expect(r).toBeNull();
    });

    it("flags execution_pipeline_stalled past threshold with input but no exec/heartbeat", () => {
      const r = classifyGhostInProgress({
        hasSessionInput: true,
        phaseExecutionCount: 0,
        mostRecentHeartbeatAgeMs: null,
        sessionAgeMs: 130_000,
      });
      expect(r).toBe("execution_pipeline_stalled");
    });

    it("does NOT flag a 210s zero-phase session when its execution heartbeat is fresh", () => {
      const r = classifyGhostInProgress({
        hasSessionInput: true,
        phaseExecutionCount: 0,
        mostRecentHeartbeatAgeMs: 30_000,
        sessionAgeMs: 210_000,
        stallThresholdMs: 120_000,
      });
      expect(r).toBeNull();
    });

    it("flags a zero-phase session when its historical heartbeat is stale", () => {
      const r = classifyGhostInProgress({
        hasSessionInput: true,
        phaseExecutionCount: 0,
        mostRecentHeartbeatAgeMs: 121_000,
        sessionAgeMs: 300_000,
        stallThresholdMs: 120_000,
      });
      expect(r).toBe("execution_pipeline_stalled");
    });

    it("does NOT flag stalled when phase executions exist", () => {
      const r = classifyGhostInProgress({
        hasSessionInput: true,
        phaseExecutionCount: 1,
        mostRecentHeartbeatAgeMs: null,
        sessionAgeMs: 600_000,
      });
      expect(r).toBeNull();
    });
  });

  describe("phase-0 recovery authority", () => {
    it("recovers a phase-0 run with fresh timer heartbeats but no durable phase attempt", () => {
      // Regression: a repeating pre-phase heartbeat used to indefinitely mask
      // a session that never created a phase_executions row.
      expect(
        shouldRecoverNoPhaseProgress({
          currentPhaseIndex: 0,
          sessionAgeMs: 10 * 60_000 + 1,
          timeoutMs: 10 * 60_000,
          hasFreshLiveness: true,
          hasDurablePhaseAttempt: false,
        }),
      ).toBe(true);
    });

    it("preserves a long-running durable phase attempt when its heartbeat is fresh", () => {
      expect(
        shouldRecoverNoPhaseProgress({
          currentPhaseIndex: 0,
          sessionAgeMs: 45 * 60_000,
          timeoutMs: 10 * 60_000,
          hasFreshLiveness: true,
          hasDurablePhaseAttempt: true,
        }),
      ).toBe(false);
    });

    it("recovers a durable phase attempt with stale liveness", () => {
      expect(
        shouldRecoverNoPhaseProgress({
          currentPhaseIndex: 0,
          sessionAgeMs: 10 * 60_000 + 1,
          timeoutMs: 10 * 60_000,
          hasFreshLiveness: false,
          hasDurablePhaseAttempt: true,
        }),
      ).toBe(true);
    });
  });

  describe("mid_run_stalled classifier (Task #1516)", () => {
    it("flags mid_run_stalled when phases have started, route is incomplete, and heartbeat is stale", () => {
      expect(
        classifyMidRunStalled({
          phaseExecutionCount: 3,
          routePhaseCount: 10,
          mostRecentHeartbeatAgeMs: 180_000,
          stallThresholdMs: 120_000,
        }),
      ).toBe(true);
    });

    it("does NOT flag when phaseExecutionCount is 0 (handled by execution_pipeline_stalled)", () => {
      expect(
        classifyMidRunStalled({
          phaseExecutionCount: 0,
          routePhaseCount: 10,
          mostRecentHeartbeatAgeMs: 300_000,
          stallThresholdMs: 120_000,
        }),
      ).toBe(false);
    });

    it("does NOT flag when all expected phases are complete", () => {
      expect(
        classifyMidRunStalled({
          phaseExecutionCount: 10,
          routePhaseCount: 10,
          mostRecentHeartbeatAgeMs: 300_000,
          stallThresholdMs: 120_000,
        }),
      ).toBe(false);
    });

    it("does NOT flag when phaseExecutionCount exceeds routePhaseCount (route adapted shorter)", () => {
      expect(
        classifyMidRunStalled({
          phaseExecutionCount: 12,
          routePhaseCount: 10,
          mostRecentHeartbeatAgeMs: 300_000,
          stallThresholdMs: 120_000,
        }),
      ).toBe(false);
    });

    it("does NOT flag when no heartbeat is available (null)", () => {
      expect(
        classifyMidRunStalled({
          phaseExecutionCount: 3,
          routePhaseCount: 10,
          mostRecentHeartbeatAgeMs: null,
          stallThresholdMs: 120_000,
        }),
      ).toBe(false);
    });

    it("does NOT flag when routePhaseCount is 0 (route info unavailable)", () => {
      expect(
        classifyMidRunStalled({
          phaseExecutionCount: 3,
          routePhaseCount: 0,
          mostRecentHeartbeatAgeMs: 300_000,
          stallThresholdMs: 120_000,
        }),
      ).toBe(false);
    });

    it("does NOT flag when heartbeat is fresh (below threshold)", () => {
      expect(
        classifyMidRunStalled({
          phaseExecutionCount: 3,
          routePhaseCount: 10,
          mostRecentHeartbeatAgeMs: 30_000,
          stallThresholdMs: 120_000,
        }),
      ).toBe(false);
    });

    it("does NOT flag when heartbeat age exactly equals the threshold (not strictly over)", () => {
      expect(
        classifyMidRunStalled({
          phaseExecutionCount: 3,
          routePhaseCount: 10,
          mostRecentHeartbeatAgeMs: 120_000,
          stallThresholdMs: 120_000,
        }),
      ).toBe(false);
    });

    it("uses 120s default threshold when stallThresholdMs is omitted", () => {
      expect(
        classifyMidRunStalled({
          phaseExecutionCount: 5,
          routePhaseCount: 10,
          mostRecentHeartbeatAgeMs: 121_000,
        }),
      ).toBe(true);
      expect(
        classifyMidRunStalled({
          phaseExecutionCount: 5,
          routePhaseCount: 10,
          mostRecentHeartbeatAgeMs: 119_000,
        }),
      ).toBe(false);
    });

    it("correctly identifies a healthy actively-progressing session as NOT stalled", () => {
      // A session mid-execution with a recent heartbeat (5 seconds ago) must never be
      // classified as stalled, even if many phases remain.
      expect(
        classifyMidRunStalled({
          phaseExecutionCount: 2,
          routePhaseCount: 15,
          mostRecentHeartbeatAgeMs: 5_000,
          stallThresholdMs: 120_000,
        }),
      ).toBe(false);
    });
  });

  describe("computeHeartbeatAgeMs — per-phase heartbeat tracking (Task #1516)", () => {
    const NOW = 1_700_000_000_000; // fixed epoch ms for deterministic tests

    it("returns null when the log slice is empty", () => {
      expect(computeHeartbeatAgeMs([], NOW)).toBeNull();
    });

    it("returns null when no recognized execution/phase heartbeat entries exist", () => {
      const logs: HeartbeatLogEntry[] = [
        { action: "session_input", createdAt: new Date(NOW - 5_000) },
        { action: "route_adaptation", createdAt: new Date(NOW - 3_000) },
      ];
      expect(computeHeartbeatAgeMs(logs, NOW)).toBeNull();
    });

    it("counts execution_heartbeat as durable pre-phase liveness", () => {
      const logs: HeartbeatLogEntry[] = [
        { action: "execution_heartbeat", createdAt: new Date(NOW - 30_000) },
      ];
      expect(computeHeartbeatAgeMs(logs, NOW)).toBe(30_000);
    });

    it("returns age of the single phase_heartbeat entry", () => {
      const logs: HeartbeatLogEntry[] = [
        { action: "phase_heartbeat", createdAt: new Date(NOW - 30_000) },
      ];
      expect(computeHeartbeatAgeMs(logs, NOW)).toBe(30_000);
    });

    it("returns age of the MOST RECENT heartbeat, not the first one", () => {
      // Simulates per-phase heartbeats: phase_1 → phase_2 → phase_3
      // phase_3 heartbeat was 10s ago; phase_1 was 90s ago.
      // The stall alarm should be based on phase_3's freshness (not phase_1's staleness).
      const logs: HeartbeatLogEntry[] = [
        { action: "phase_heartbeat", createdAt: new Date(NOW - 90_000) }, // phase_1
        { action: "phase_heartbeat", createdAt: new Date(NOW - 50_000) }, // phase_2
        { action: "phase_heartbeat", createdAt: new Date(NOW - 10_000) }, // phase_3 (most recent)
      ];
      expect(computeHeartbeatAgeMs(logs, NOW)).toBe(10_000);
    });

    it("uses the newest timestamp when storage returns newest-first rows", () => {
      const logs: HeartbeatLogEntry[] = [
        { action: "execution_heartbeat", createdAt: new Date(NOW - 10_000) },
        { action: "execution_heartbeat", createdAt: new Date(NOW - 50_000) },
        { action: "execution_heartbeat", createdAt: new Date(NOW - 90_000) },
      ];
      expect(computeHeartbeatAgeMs(logs, NOW)).toBe(10_000);
    });

    it("uses the newest timestamp when rows are oldest-first", () => {
      const logs: HeartbeatLogEntry[] = [
        { action: "execution_heartbeat", createdAt: new Date(NOW - 90_000) },
        { action: "execution_heartbeat", createdAt: new Date(NOW - 50_000) },
        { action: "execution_heartbeat", createdAt: new Date(NOW - 10_000) },
      ];
      expect(computeHeartbeatAgeMs(logs, NOW)).toBe(10_000);
    });

    it("uses the newest timestamp when rows are unsorted and ignores invalid dates", () => {
      const logs: HeartbeatLogEntry[] = [
        { action: "phase_heartbeat", createdAt: new Date(NOW - 50_000) },
        { action: "execution_heartbeat", createdAt: "not-a-date" },
        { action: "heartbeat", createdAt: new Date(NOW - 10_000) },
        { action: "phase_heartbeat", createdAt: new Date(NOW - 90_000) },
      ];
      expect(computeHeartbeatAgeMs(logs, NOW)).toBe(10_000);
    });

    it("using the fresh most-recent heartbeat prevents a false-positive mid_run_stalled alarm", () => {
      // Full round-trip: 3 per-phase heartbeats recorded, most recent 10s ago.
      // With a 120s threshold, classifyMidRunStalled must return false.
      const logs: HeartbeatLogEntry[] = [
        { action: "phase_heartbeat", createdAt: new Date(NOW - 90_000) }, // phase_1
        { action: "phase_heartbeat", createdAt: new Date(NOW - 50_000) }, // phase_2
        { action: "phase_heartbeat", createdAt: new Date(NOW - 10_000) }, // phase_3 (fresh)
      ];
      const ageMs = computeHeartbeatAgeMs(logs, NOW);
      expect(
        classifyMidRunStalled({
          phaseExecutionCount: 3,
          routePhaseCount: 10,
          mostRecentHeartbeatAgeMs: ageMs,
          stallThresholdMs: 120_000,
        }),
      ).toBe(false);
    });

    it("stale most-recent heartbeat (all per-phase heartbeats old) fires the mid_run_stalled alarm", () => {
      // Session executed phases 1, 2, 3 (each wrote a heartbeat), then hung.
      // All heartbeats are old (phase_3 is 180s old) → mid_run_stalled must fire.
      const logs: HeartbeatLogEntry[] = [
        { action: "phase_heartbeat", createdAt: new Date(NOW - 300_000) }, // phase_1
        { action: "phase_heartbeat", createdAt: new Date(NOW - 240_000) }, // phase_2
        { action: "phase_heartbeat", createdAt: new Date(NOW - 180_000) }, // phase_3 (most recent but stale)
      ];
      const ageMs = computeHeartbeatAgeMs(logs, NOW);
      expect(
        classifyMidRunStalled({
          phaseExecutionCount: 3,
          routePhaseCount: 10,
          mostRecentHeartbeatAgeMs: ageMs,
          stallThresholdMs: 120_000,
        }),
      ).toBe(true);
    });

    it("accepts ISO string dates as well as Date objects", () => {
      const logs: HeartbeatLogEntry[] = [
        { action: "phase_heartbeat", createdAt: new Date(NOW - 60_000).toISOString() },
      ];
      expect(computeHeartbeatAgeMs(logs, NOW)).toBe(60_000);
    });

    it("counts legacy 'heartbeat' action entries (not just phase_heartbeat)", () => {
      const logs: HeartbeatLogEntry[] = [
        { action: "heartbeat", createdAt: new Date(NOW - 45_000) },
      ];
      expect(computeHeartbeatAgeMs(logs, NOW)).toBe(45_000);
    });

    it("ignores non-heartbeat entries interspersed between phase heartbeats", () => {
      // Non-heartbeat log entries must not affect the most-recent heartbeat computation.
      const logs: HeartbeatLogEntry[] = [
        { action: "phase_heartbeat", createdAt: new Date(NOW - 90_000) },
        { action: "ghost_session_detected", createdAt: new Date(NOW - 5_000) }, // NOT a heartbeat
        { action: "route_adaptation", createdAt: new Date(NOW - 2_000) },       // NOT a heartbeat
      ];
      // Most recent heartbeat is still the phase_heartbeat at -90s (the ghost_session_detected
      // and route_adaptation entries must be filtered out).
      expect(computeHeartbeatAgeMs(logs, NOW)).toBe(90_000);
    });
  });
});
