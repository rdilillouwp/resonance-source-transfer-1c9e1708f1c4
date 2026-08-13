import { describe, expect, it } from "vitest";
import {
  getLatestSessionLiveness,
  isSessionLivenessFresh,
} from "../../shared/session-liveness";

describe("session liveness", () => {
  const now = Date.parse("2026-08-13T22:00:00.000Z");

  it("selects the newest durable heartbeat regardless of input ordering", () => {
    const rows = [
      { action: "phase_heartbeat", createdAt: "2026-08-13T21:58:30.000Z" },
      { action: "execution_heartbeat", createdAt: "2026-08-13T21:59:50.000Z" },
      { action: "synthesis_heartbeat", createdAt: "2026-08-13T21:59:10.000Z" },
    ];
    const result = getLatestSessionLiveness(rows, now);
    expect(result).toEqual({
      action: "execution_heartbeat",
      at: "2026-08-13T21:59:50.000Z",
      ageMs: 10_000,
    });
    expect(getLatestSessionLiveness([...rows].reverse(), now)).toEqual(result);
  });

  it("recognizes execution, phase, synthesis, and finalization liveness", () => {
    for (const action of [
      "execution_heartbeat",
      "phase_heartbeat",
      "synthesis_started",
      "synthesis_heartbeat",
      "final_synthesis_completed",
      "finalization_started",
      "finalization_heartbeat",
    ]) {
      const result = getLatestSessionLiveness(
        [{ action, createdAt: "2026-08-13T21:59:30.000Z" }],
        now,
      );
      expect(result?.action).toBe(action);
      expect(result?.ageMs).toBe(30_000);
    }
  });

  it("ignores unrelated audit rows and invalid timestamps", () => {
    expect(getLatestSessionLiveness([
      { action: "phase_passed", createdAt: "2026-08-13T21:59:59.000Z" },
      { action: "phase_heartbeat", createdAt: "not-a-date" },
    ], now)).toBeNull();
  });

  it("freshness depends only on heartbeat age, not total session age", () => {
    const fresh = getLatestSessionLiveness(
      [{ action: "phase_heartbeat", createdAt: "2026-08-13T21:59:30.000Z" }],
      now,
    );
    expect(isSessionLivenessFresh(fresh, 180_000)).toBe(true);
    expect(isSessionLivenessFresh({ ...fresh!, ageMs: 180_001 }, 180_000)).toBe(false);
    expect(isSessionLivenessFresh(null, 180_000)).toBe(false);
  });
});
