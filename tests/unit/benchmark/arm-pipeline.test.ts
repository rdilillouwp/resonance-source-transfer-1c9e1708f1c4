/**
 * Concurrent arm executor — unit tests.
 *
 * Verifies that runConcurrentArms:
 *   - Runs raw and controlled arms concurrently (overlapping in time).
 *   - Total wall time ≈ max(raw, controlled), NOT raw + controlled.
 *   - Returns both results regardless of finish order.
 *   - Propagates errors from either arm (does not swallow).
 *
 * This is the key performance invariant: removing raw (~30 s) from the
 * critical path of each slot cycle saves ~7.5 min across a 45-fixture run.
 */

import { describe, it, expect } from "vitest";
import { runConcurrentArms } from "../../../scripts/benchmarks/competitive/benchmark-guards";

// Creates an async task that resolves after `delayMs` with `value`.
// Also records when it STARTED (to verify overlap).
function makeTimedTask<T>(value: T, delayMs: number): { fn: () => Promise<T>; startedAt: () => number } {
  let started = 0;
  return {
    fn: async () => {
      started = Date.now();
      await new Promise(res => setTimeout(res, delayMs));
      return value;
    },
    startedAt: () => started,
  };
}

describe("runConcurrentArms", () => {

  // ─── Concurrency: both arms start within a tight window ─────────────────

  it("both arms start within 20 ms of each other (concurrent, not sequential)", async () => {
    const raw = makeTimedTask("raw-result", 50);
    const ctrl = makeTimedTask("ctrl-result", 200);

    await runConcurrentArms(raw.fn, ctrl.fn);

    const startDelta = Math.abs(raw.startedAt() - ctrl.startedAt());
    // If sequential, raw would start BEFORE ctrl by ~50 ms.
    // Concurrent: both start at roughly the same time (within a few ms of the event loop tick).
    expect(startDelta).toBeLessThan(20);
  });

  it("total wall time is close to max(raw, ctrl) — not raw + ctrl", async () => {
    const rawDelay  = 30;
    const ctrlDelay = 150;
    const sequential = rawDelay + ctrlDelay; // what sequential would take

    const t0 = Date.now();
    await runConcurrentArms(
      async () => { await new Promise(res => setTimeout(res, rawDelay)); return "raw"; },
      async () => { await new Promise(res => setTimeout(res, ctrlDelay)); return "ctrl"; },
    );
    const elapsed = Date.now() - t0;

    // Should finish well under the sequential total
    expect(elapsed).toBeLessThan(sequential - rawDelay / 2);
    // But at least as long as the slower arm
    expect(elapsed).toBeGreaterThanOrEqual(ctrlDelay - 20);
  });

  // ─── Correct results regardless of finish order ──────────────────────────

  it("returns [raw, ctrl] in correct positions when raw finishes first", async () => {
    const [raw, ctrl] = await runConcurrentArms(
      async () => { await new Promise(res => setTimeout(res, 10)); return "raw-value"; },
      async () => { await new Promise(res => setTimeout(res, 80)); return "ctrl-value"; },
    );
    expect(raw).toBe("raw-value");
    expect(ctrl).toBe("ctrl-value");
  });

  it("returns [raw, ctrl] in correct positions when ctrl finishes first (unusual but valid)", async () => {
    const [raw, ctrl] = await runConcurrentArms(
      async () => { await new Promise(res => setTimeout(res, 80)); return "raw-slow"; },
      async () => { await new Promise(res => setTimeout(res, 10)); return "ctrl-fast"; },
    );
    expect(raw).toBe("raw-slow");
    expect(ctrl).toBe("ctrl-fast");
  });

  // ─── Error propagation ───────────────────────────────────────────────────

  it("propagates raw arm error (Promise.all semantics — first rejection wins)", async () => {
    await expect(
      runConcurrentArms(
        async () => { throw new Error("raw-arm-failed"); },
        async () => { await new Promise(res => setTimeout(res, 100)); return "ctrl-ok"; },
      )
    ).rejects.toThrow("raw-arm-failed");
  });

  it("propagates controlled arm error", async () => {
    await expect(
      runConcurrentArms(
        async () => { await new Promise(res => setTimeout(res, 50)); return "raw-ok"; },
        async () => { throw new Error("ctrl-arm-failed"); },
      )
    ).rejects.toThrow("ctrl-arm-failed");
  });

  // ─── Three-concurrent-user scenario ─────────────────────────────────────

  it("three simultaneous slot cycles (3-user burst) each complete independently", async () => {
    const results: Array<[string, string]> = [];

    const runSlot = (id: number) =>
      runConcurrentArms(
        async () => { await new Promise(res => setTimeout(res, 20)); return `raw-${id}`; },
        async () => { await new Promise(res => setTimeout(res, 100)); return `ctrl-${id}`; },
      ).then(r => { results.push(r); });

    await Promise.all([runSlot(1), runSlot(2), runSlot(3)]);

    expect(results).toHaveLength(3);
    const rawIds = results.map(([r]) => r).sort();
    const ctrlIds = results.map(([, c]) => c).sort();
    expect(rawIds).toEqual(["raw-1", "raw-2", "raw-3"]);
    expect(ctrlIds).toEqual(["ctrl-1", "ctrl-2", "ctrl-3"]);
  });

  it("three simultaneous slot cycles complete in roughly max(raw, ctrl) total time", async () => {
    const rawMs  = 20;
    const ctrlMs = 100;

    const t0 = Date.now();
    await Promise.all([1, 2, 3].map(() =>
      runConcurrentArms(
        async () => { await new Promise(res => setTimeout(res, rawMs)); return "r"; },
        async () => { await new Promise(res => setTimeout(res, ctrlMs)); return "c"; },
      )
    ));
    const elapsed = Date.now() - t0;

    // Three slots running concurrently: total ≈ ctrlMs, not 3 × (rawMs + ctrlMs)
    // Allow 2× for scheduling jitter in the test runner.
    expect(elapsed).toBeLessThan(ctrlMs * 2);
  });
});
