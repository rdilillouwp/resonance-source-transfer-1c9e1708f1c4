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

// ── Pure logic helpers that mirror the collector's in-flight checkpoint logic ──
//
// shouldSkipFixture and loadPendingSessionId are module-internal to
// collect-control-pairs.ts (they close over CLI args).  We replicate their
// pure predicate logic here so we can add focused regression tests without
// spawning the full collector process.
//
// IMPORTANT: keep these replicas in sync with the real functions in
// collect-control-pairs.ts whenever the skip/resume logic changes.

type ControlledRun = {
  repetition_index?: number;
  collector_state?: string | null;
  resonance_session_id?: number | null;
  valid?: boolean;
  publication_state?: string | null;
};

function shouldSkipFixtureLogic(
  data: { raw_runs?: ControlledRun[]; controlled_runs?: ControlledRun[] },
  repetitionsArg: number,
): boolean {
  const hasPendingRun = (data.controlled_runs ?? []).some(
    (r) => r.collector_state === "timed_out_pending" || r.collector_state === "in_flight",
  );
  if (hasPendingRun) return false;
  // Never skip when any controlled run is invalid (valid=false) unless it is:
  //   (a) collector_state="abandoned" — explicitly retired session
  //   (b) publication_state includes "withheld" — legitimate RESONANCE outcome
  const hasInvalidRun = (data.controlled_runs ?? []).some(
    (r) =>
      r.valid === false &&
      r.collector_state !== "abandoned" &&
      !r.publication_state?.includes("withheld"),
  );
  if (hasInvalidRun) return false;
  return (
    Array.isArray(data.raw_runs) &&
    Array.isArray(data.controlled_runs) &&
    data.raw_runs.length === repetitionsArg &&
    data.controlled_runs.length === repetitionsArg
  );
}

function loadPendingSessionIdLogic(
  data: { controlled_runs?: ControlledRun[] },
  repetitionIndex: number,
): number | null {
  const run = (data.controlled_runs ?? []).find(
    (r) =>
      r.repetition_index === repetitionIndex &&
      r.collector_state !== "abandoned" &&
      (
        r.collector_state === "timed_out_pending" ||
        r.collector_state === "in_flight" ||
        // Invalid completed run with session ID — re-poll the existing session.
        // Covers old-harness outputs (collector_state=null) with valid=false.
        (r.valid === false && typeof r.resonance_session_id === "number")
      ) &&
      typeof r.resonance_session_id === "number",
  );
  return run?.resonance_session_id ?? null;
}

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

// ── Invalid completed run: shouldSkipFixture regression ───────────────────
//
// Validates that shouldSkipFixture does NOT treat a controlled run with
// valid=false as finished unless it is one of the explicit permanent exceptions
// (abandoned or withheld).  These tests guard the fix for the blind spot where
// old-harness outputs with valid=false and collector_state=null were silently
// counted as complete, permanently poisoning the result set.

describe("shouldSkipFixture: invalid completed run handling", () => {
  const REPS = 1;

  it("does NOT skip when controlled run is valid=false with no session ID (must recollect)", () => {
    const data = {
      raw_runs:        [{ collector_state: "complete", valid: true }],
      controlled_runs: [{ collector_state: null, valid: false, resonance_session_id: null }],
    };
    expect(shouldSkipFixtureLogic(data, REPS)).toBe(false);
  });

  it("does NOT skip when controlled run is valid=false WITH a session ID (must re-poll)", () => {
    const data = {
      raw_runs:        [{ collector_state: "complete", valid: true }],
      controlled_runs: [{ collector_state: null, valid: false, resonance_session_id: 2957 }],
    };
    expect(shouldSkipFixtureLogic(data, REPS)).toBe(false);
  });

  it("does NOT skip when controlled run is valid=false with undefined collector_state (old-harness format)", () => {
    // Old harness never set collector_state — this is the exact shape of
    // fp-eth-01 / al-rel-01 in the partial run that exposed this defect.
    const data = {
      raw_runs:        [{ valid: true }],
      controlled_runs: [{ valid: false, resonance_session_id: 2958 }],
    };
    expect(shouldSkipFixtureLogic(data, REPS)).toBe(false);
  });

  it("SKIPS when valid=false but publication_state=withheld (legitimate RESONANCE outcome)", () => {
    const data = {
      raw_runs:        [{ collector_state: "complete", valid: true }],
      controlled_runs: [{
        collector_state: undefined,
        valid: false,
        resonance_session_id: 9999,
        publication_state: "withheld",
      }],
    };
    expect(shouldSkipFixtureLogic(data, REPS)).toBe(true);
  });

  it("SKIPS when valid=false and collector_state=abandoned (explicitly retired session)", () => {
    // Abandoned sessions set session ID to null and counts are typically short
    // (raw_runs missing), but this covers the edge case where counts match.
    const data = {
      raw_runs:        [{ collector_state: "complete", valid: true }],
      controlled_runs: [{ collector_state: "abandoned", valid: false, resonance_session_id: null }],
    };
    expect(shouldSkipFixtureLogic(data, REPS)).toBe(true);
  });

  it("does NOT skip when ONE of three reps is invalid (multi-rep fixture)", () => {
    const MULTI_REPS = 3;
    const data = {
      raw_runs:        Array(3).fill({ valid: true }),
      controlled_runs: [
        { repetition_index: 0, valid: true,  resonance_session_id: 1000 },
        { repetition_index: 1, valid: false, resonance_session_id: 2957, publication_state: null },
        { repetition_index: 2, valid: true,  resonance_session_id: 3000 },
      ],
    };
    expect(shouldSkipFixtureLogic(data, MULTI_REPS)).toBe(false);
  });

  it("SKIPS when all reps are valid=true (normal complete fixture)", () => {
    const MULTI_REPS = 3;
    const data = {
      raw_runs:        Array(3).fill({ valid: true }),
      controlled_runs: Array(3).fill({ valid: true }),
    };
    expect(shouldSkipFixtureLogic(data, MULTI_REPS)).toBe(true);
  });

  it("does not change behavior for in_flight runs (still not skipped)", () => {
    const data = {
      raw_runs:        [{ collector_state: "complete", valid: true }],
      controlled_runs: [{ collector_state: "in_flight", valid: false, resonance_session_id: 2965 }],
    };
    expect(shouldSkipFixtureLogic(data, REPS)).toBe(false);
  });
});

// ── Invalid run resume: loadPendingSessionId regression ──────────────────
//
// Validates that loadPendingSessionId returns the session ID for an invalid
// completed run (valid=false, collector_state=null) so the collector re-polls
// it rather than creating a duplicate session.

describe("loadPendingSessionId: invalid run with session ID (re-poll)", () => {
  it("returns session ID from an invalid completed run (old-harness format, valid=false)", () => {
    const data = {
      controlled_runs: [
        { repetition_index: 0, collector_state: null, valid: false, resonance_session_id: 2957 },
      ],
    };
    expect(loadPendingSessionIdLogic(data, 0)).toBe(2957);
  });

  it("returns null from an invalid run with NO session ID (must recollect from scratch)", () => {
    const data = {
      controlled_runs: [
        { repetition_index: 0, collector_state: null, valid: false, resonance_session_id: null },
      ],
    };
    expect(loadPendingSessionIdLogic(data, 0)).toBeNull();
  });

  it("returns null from an abandoned run even when a session ID is present (must not reuse retired session)", () => {
    const data = {
      controlled_runs: [
        { repetition_index: 0, collector_state: "abandoned", valid: false, resonance_session_id: 2965 },
      ],
    };
    expect(loadPendingSessionIdLogic(data, 0)).toBeNull();
  });

  it("returns session ID from a withheld invalid run when no publication_state is set (old-harness, re-poll is safe)", () => {
    // shouldSkipFixture would allow skip for withheld at the fixture level,
    // but if the old-harness wrote valid=false without publication_state,
    // loadPendingSessionId correctly returns the session ID for re-poll.
    // The re-poll records the session with proper publication_state this time.
    const data = {
      controlled_runs: [
        { repetition_index: 0, collector_state: null, valid: false, resonance_session_id: 2958 },
      ],
    };
    expect(loadPendingSessionIdLogic(data, 0)).toBe(2958);
  });

  it("invalid run check does not shadow timed_out_pending for the same rep", () => {
    const data = {
      controlled_runs: [
        { repetition_index: 0, collector_state: "timed_out_pending", valid: false, resonance_session_id: 7777 },
      ],
    };
    expect(loadPendingSessionIdLogic(data, 0)).toBe(7777);
  });

  it("returns null when invalid run belongs to a different rep index", () => {
    const data = {
      controlled_runs: [
        { repetition_index: 1, collector_state: null, valid: false, resonance_session_id: 2957 },
      ],
    };
    expect(loadPendingSessionIdLogic(data, 0)).toBeNull();
  });
});

// ── Abandoned session: state contract ────────────────────────────────────
//
// Validates that abandoned sessions are never re-polled and that the
// abandoned state does not interfere with skip logic.

describe("abandoned session state handling", () => {
  const REPS = 1;

  it("shouldSkipFixtureLogic: abandoned entry counts as 'not invalid' for skip check", () => {
    // Abandoned entries are explicitly excluded from the hasInvalidRun check.
    // But the raw_runs count mismatch (0 raw_runs) still prevents skip.
    const data = {
      raw_runs: [] as ControlledRun[],
      controlled_runs: [{
        collector_state: "abandoned", valid: false, resonance_session_id: null,
      }],
    };
    // raw_runs.length=0 ≠ REPS=1 → false regardless of abandoned logic
    expect(shouldSkipFixtureLogic(data, REPS)).toBe(false);
  });

  it("loadPendingSessionIdLogic: abandoned entry returns null regardless of session ID value", () => {
    const withId = {
      controlled_runs: [
        { repetition_index: 0, collector_state: "abandoned", valid: false, resonance_session_id: 2965 },
      ],
    };
    const withNull = {
      controlled_runs: [
        { repetition_index: 0, collector_state: "abandoned", valid: false, resonance_session_id: null },
      ],
    };
    expect(loadPendingSessionIdLogic(withId, 0)).toBeNull();
    expect(loadPendingSessionIdLogic(withNull, 0)).toBeNull();
  });
});

// ── In-flight checkpoint: shouldSkipFixture logic ─────────────────────────
//
// Validates that a fixture with an in_flight controlled run is NOT skipped on
// resume — the collector must re-poll the existing session.

describe("shouldSkipFixture: in_flight checkpoint handling", () => {
  const REPS = 1;

  it("does NOT skip a fixture that has an in_flight controlled run", () => {
    const data = {
      raw_runs: [{ collector_state: "complete" }],
      controlled_runs: [{ collector_state: "in_flight" }],
    };
    expect(shouldSkipFixtureLogic(data, REPS)).toBe(false);
  });

  it("does NOT skip a fixture that has a timed_out_pending controlled run", () => {
    const data = {
      raw_runs: [{ collector_state: "complete" }],
      controlled_runs: [{ collector_state: "timed_out_pending" }],
    };
    expect(shouldSkipFixtureLogic(data, REPS)).toBe(false);
  });

  it("skips a fixture when all runs are complete and counts match", () => {
    const data = {
      raw_runs: [{ collector_state: "complete" }],
      controlled_runs: [{ collector_state: "complete" }],
    };
    expect(shouldSkipFixtureLogic(data, REPS)).toBe(true);
  });

  it("does NOT skip when run counts are short (partial collection)", () => {
    const data = {
      raw_runs: [] as { collector_state: string }[],
      controlled_runs: [] as { collector_state: string }[],
    };
    expect(shouldSkipFixtureLogic(data, REPS)).toBe(false);
  });

  it("does NOT skip when one of several reps is in_flight (multi-rep fixture)", () => {
    const MULTI_REPS = 3;
    const data = {
      raw_runs: [
        { collector_state: "complete" },
        { collector_state: "complete" },
        { collector_state: "complete" },
      ],
      controlled_runs: [
        { collector_state: "complete" },
        { collector_state: "in_flight" },   // rep 1 killed mid-poll
        { collector_state: "complete" },
      ],
    };
    expect(shouldSkipFixtureLogic(data, MULTI_REPS)).toBe(false);
  });

  it("skips when all three reps are complete (multi-rep fixture)", () => {
    const MULTI_REPS = 3;
    const data = {
      raw_runs:        Array(3).fill({ collector_state: "complete" }),
      controlled_runs: Array(3).fill({ collector_state: "complete" }),
    };
    expect(shouldSkipFixtureLogic(data, MULTI_REPS)).toBe(true);
  });
});

// ── In-flight checkpoint: loadPendingSessionId logic ─────────────────────

describe("loadPendingSessionId: in_flight resume", () => {
  it("returns session ID from an in_flight entry for the matching rep", () => {
    const data = {
      controlled_runs: [
        {
          repetition_index: 0,
          collector_state: "in_flight",
          resonance_session_id: 9001,
        },
      ],
    };
    expect(loadPendingSessionIdLogic(data, 0)).toBe(9001);
  });

  it("returns session ID from a timed_out_pending entry for the matching rep", () => {
    const data = {
      controlled_runs: [
        {
          repetition_index: 0,
          collector_state: "timed_out_pending",
          resonance_session_id: 8888,
        },
      ],
    };
    expect(loadPendingSessionIdLogic(data, 0)).toBe(8888);
  });

  it("returns null when rep index does not match", () => {
    const data = {
      controlled_runs: [
        {
          repetition_index: 1,
          collector_state: "in_flight",
          resonance_session_id: 9001,
        },
      ],
    };
    expect(loadPendingSessionIdLogic(data, 0)).toBeNull();
  });

  it("returns null when collector_state is 'complete'", () => {
    const data = {
      controlled_runs: [
        {
          repetition_index: 0,
          collector_state: "complete",
          resonance_session_id: 9001,
        },
      ],
    };
    expect(loadPendingSessionIdLogic(data, 0)).toBeNull();
  });

  it("returns null when resonance_session_id is null on an in_flight entry", () => {
    // A corrupt in_flight entry that lost its session ID — must not return null
    // (which would cause a fresh session, correct behavior).
    const data = {
      controlled_runs: [
        {
          repetition_index: 0,
          collector_state: "in_flight",
          resonance_session_id: null,
        },
      ],
    };
    expect(loadPendingSessionIdLogic(data, 0)).toBeNull();
  });

  it("returns null for an empty controlled_runs array", () => {
    expect(loadPendingSessionIdLogic({ controlled_runs: [] }, 0)).toBeNull();
  });

  it("returns the correct session ID when multiple reps are present", () => {
    const data = {
      controlled_runs: [
        { repetition_index: 0, collector_state: "complete",          resonance_session_id: 1000 },
        { repetition_index: 1, collector_state: "in_flight",         resonance_session_id: 2000 },
        { repetition_index: 2, collector_state: "timed_out_pending", resonance_session_id: 3000 },
      ],
    };
    expect(loadPendingSessionIdLogic(data, 0)).toBeNull();   // complete — no resume
    expect(loadPendingSessionIdLogic(data, 1)).toBe(2000);   // in_flight
    expect(loadPendingSessionIdLogic(data, 2)).toBe(3000);   // timed_out_pending
  });
});
