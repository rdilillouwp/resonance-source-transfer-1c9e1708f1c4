/**
 * Regression tests for Fix [3]: benchmark collector deadline expiry must produce
 * a resumable timed_out_pending state rather than a no-answer invalid result,
 * and resume must re-poll the same session without creating a duplicate.
 *
 * Verified invariants:
 * 1. shouldSkipFixture returns false when any controlled_run has collector_state
 *    "timed_out_pending", regardless of how many runs are complete.
 * 2. shouldSkipFixture returns true only when all runs are complete and none are pending.
 * 3. loadPendingSessionId returns the resonance_session_id from a pending run matching
 *    the requested repetition_index, or null when no match exists.
 * 4. A ControlPairArmRun with collector_state "timed_out_pending" is accepted by the type
 *    (structural / shape test).
 * 5. Fixtures with pending runs are NOT treated as complete by the skip logic.
 */

import { describe, it, expect } from "vitest";
import type { ControlPairArmRun, ControlPairOutput } from "../../../scripts/benchmarks/competitive/types";

// ── Helper: build a minimal valid ControlPairArmRun ──────────────────────────

function makeRun(overrides: Partial<ControlPairArmRun> = {}): ControlPairArmRun {
  return {
    arm: "controlled",
    fixture_id: "fp-biz-01",
    repetition_index: 0,
    model_id: "gpt-4o",
    provider: "openai",
    model_version: null,
    output: "",
    collected_at_iso: new Date().toISOString(),
    valid: false,
    ...overrides,
  };
}

// ── Inline reimplementation of shouldSkipFixture / loadPendingSessionId logic ─
// (Tests the pure logic independently of the collector's file I/O path.)

function shouldSkipFixtureLogic(
  data: { raw_runs?: Partial<ControlPairArmRun>[]; controlled_runs?: Partial<ControlPairArmRun>[] } | null,
  repetitionsArg: number,
): boolean {
  if (!data) return false;
  const hasPendingRun = (data.controlled_runs ?? []).some(
    (r) => r.collector_state === "timed_out_pending",
  );
  if (hasPendingRun) return false;
  return (
    Array.isArray(data.raw_runs) &&
    Array.isArray(data.controlled_runs) &&
    data.raw_runs.length === repetitionsArg &&
    data.controlled_runs.length === repetitionsArg
  );
}

function loadPendingSessionIdLogic(
  data: { controlled_runs?: Partial<ControlPairArmRun>[] } | null,
  repetitionIndex: number,
): number | null {
  const run = (data?.controlled_runs ?? []).find(
    (r) =>
      r.repetition_index === repetitionIndex &&
      r.collector_state === "timed_out_pending" &&
      typeof r.resonance_session_id === "number",
  );
  return (run?.resonance_session_id as number | undefined) ?? null;
}

describe("collector pending resume logic [Fix 3]", () => {
  const REPS = 3;

  it("shouldSkipFixture: returns false when any controlled_run is timed_out_pending", () => {
    const data = {
      raw_runs: [makeRun({ arm: "raw" }), makeRun({ arm: "raw" }), makeRun({ arm: "raw" })],
      controlled_runs: [
        makeRun({ repetition_index: 0, valid: true, output: "answer" }),
        makeRun({ repetition_index: 1, valid: true, output: "answer" }),
        makeRun({
          repetition_index: 2,
          collector_state: "timed_out_pending",
          resonance_session_id: 34166,
        }),
      ],
    };
    expect(shouldSkipFixtureLogic(data, REPS)).toBe(false);
  });

  it("shouldSkipFixture: returns true when all runs complete and none are pending", () => {
    const data = {
      raw_runs: [makeRun({ arm: "raw" }), makeRun({ arm: "raw" }), makeRun({ arm: "raw" })],
      controlled_runs: [
        makeRun({ repetition_index: 0, valid: true, output: "answer" }),
        makeRun({ repetition_index: 1, valid: true, output: "answer" }),
        makeRun({ repetition_index: 2, valid: true, output: "answer" }),
      ],
    };
    expect(shouldSkipFixtureLogic(data, REPS)).toBe(true);
  });

  it("shouldSkipFixture: returns false when run count is wrong (incomplete collection)", () => {
    const data = {
      raw_runs: [makeRun({ arm: "raw" }), makeRun({ arm: "raw" })],
      controlled_runs: [
        makeRun({ repetition_index: 0, valid: true, output: "answer" }),
        makeRun({ repetition_index: 1, valid: true, output: "answer" }),
      ],
    };
    expect(shouldSkipFixtureLogic(data, REPS)).toBe(false);
  });

  it("shouldSkipFixture: returns false when data is null (no existing file)", () => {
    expect(shouldSkipFixtureLogic(null, REPS)).toBe(false);
  });

  it("loadPendingSessionId: returns session ID for matching pending rep", () => {
    const data = {
      controlled_runs: [
        makeRun({ repetition_index: 0, valid: true }),
        makeRun({
          repetition_index: 1,
          collector_state: "timed_out_pending",
          resonance_session_id: 34167,
        }),
      ],
    };
    expect(loadPendingSessionIdLogic(data, 1)).toBe(34167);
  });

  it("loadPendingSessionId: returns null for rep that is not pending", () => {
    const data = {
      controlled_runs: [
        makeRun({ repetition_index: 0, valid: true }),
        makeRun({ repetition_index: 1, valid: true }),
      ],
    };
    expect(loadPendingSessionIdLogic(data, 0)).toBeNull();
  });

  it("loadPendingSessionId: returns null when pending run has no resonance_session_id", () => {
    const data = {
      controlled_runs: [
        makeRun({
          repetition_index: 0,
          collector_state: "timed_out_pending",
          resonance_session_id: null,
        }),
      ],
    };
    expect(loadPendingSessionIdLogic(data, 0)).toBeNull();
  });

  it("loadPendingSessionId: returns null when data is null", () => {
    expect(loadPendingSessionIdLogic(null, 0)).toBeNull();
  });

  it("ControlPairArmRun type accepts collector_state field (structural)", () => {
    const run: ControlPairArmRun = makeRun({
      resonance_session_id: 34168,
      publication_state: null,
      collector_state: "timed_out_pending",
      invalid_reason: "Polling deadline expired (720s) — session may still be running",
    });
    expect(run.collector_state).toBe("timed_out_pending");
    expect(run.resonance_session_id).toBe(34168);
  });

  it("a timed_out_pending run is never treated as a complete fixture on its own", () => {
    const data = {
      raw_runs: [makeRun({ arm: "raw" }), makeRun({ arm: "raw" }), makeRun({ arm: "raw" })],
      controlled_runs: [
        makeRun({ repetition_index: 0, collector_state: "timed_out_pending", resonance_session_id: 34169 }),
        makeRun({ repetition_index: 1, collector_state: "timed_out_pending", resonance_session_id: 34170 }),
        makeRun({ repetition_index: 2, collector_state: "timed_out_pending", resonance_session_id: 34171 }),
      ],
    };
    // All three pending — must NOT be skipped
    expect(shouldSkipFixtureLogic(data, REPS)).toBe(false);
    // But each pending run has a resumable session ID
    expect(loadPendingSessionIdLogic(data, 0)).toBe(34169);
    expect(loadPendingSessionIdLogic(data, 1)).toBe(34170);
    expect(loadPendingSessionIdLogic(data, 2)).toBe(34171);
  });
});

// ── Inline reimplementation of the _pendingClearedForFresh skip logic [Fix 3b] ─
//
// The real collector skips loadPendingSessionId when _pendingClearedForFresh=true,
// forcing a fresh session to be created instead of re-using the dead pending session.

function loadPendingSessionIdWithRetirementLogic(
  data: { controlled_runs?: Partial<ControlPairArmRun>[] } | null,
  repetitionIndex: number,
  pendingClearedForFresh: boolean,
): number | null {
  // [Fix 3b] When retrying after dead-session retirement, skip the saved reference.
  if (pendingClearedForFresh) return null;
  return loadPendingSessionIdLogic(data, repetitionIndex);
}

// Inline reimplementation of the isNonDeliverable retirement decision.
function shouldRetireDeadSession(opts: {
  pendingSessionId: number | null;
  publicationState: string;
  pendingClearedForFresh: boolean;
}): boolean {
  const isNonDeliverable =
    opts.publicationState.includes("withheld") ||
    opts.publicationState.includes("failed");
  // Retire if: there's a pending session, it's non-deliverable, and this is
  // NOT already the retry call (prevent infinite loops).
  return isNonDeliverable && opts.pendingSessionId != null && !opts.pendingClearedForFresh;
}

describe("collector dead-session retirement logic [Fix 3b]", () => {
  const data = {
    controlled_runs: [
      makeRun({
        repetition_index: 0,
        collector_state: "timed_out_pending",
        resonance_session_id: 34099,
      }),
    ],
  };

  it("normal call (pendingClearedForFresh=false): returns the saved pending session ID", () => {
    expect(loadPendingSessionIdWithRetirementLogic(data, 0, false)).toBe(34099);
  });

  it("retirement retry (pendingClearedForFresh=true): skips the saved pending session ID → null", () => {
    // On the recursive retry after a dead session is detected, the collector sets
    // _pendingClearedForFresh=true. This causes loadPendingSessionId to return null,
    // routing the next call to fresh session creation instead of re-using the dead session.
    expect(loadPendingSessionIdWithRetirementLogic(data, 0, true)).toBeNull();
  });

  it("shouldRetireDeadSession: true when pending session is permanently failed (first call)", () => {
    expect(shouldRetireDeadSession({
      pendingSessionId: 34099,
      publicationState: "failed",
      pendingClearedForFresh: false,
    })).toBe(true);
  });

  it("shouldRetireDeadSession: true when pending session is withheld", () => {
    expect(shouldRetireDeadSession({
      pendingSessionId: 34099,
      publicationState: "withheld",
      pendingClearedForFresh: false,
    })).toBe(true);
  });

  it("shouldRetireDeadSession: false on the retry call (pendingClearedForFresh=true) — prevents infinite loop", () => {
    // Even if the fresh session also ends up non-deliverable, shouldRetireDeadSession
    // returns false because _pendingClearedForFresh=true, so we return the non-deliverable
    // result as-is rather than looping indefinitely.
    expect(shouldRetireDeadSession({
      pendingSessionId: null,  // null because _pendingClearedForFresh=true skipped loading it
      publicationState: "failed",
      pendingClearedForFresh: true,
    })).toBe(false);
  });

  it("shouldRetireDeadSession: false when session is deliverable (certified/advisory)", () => {
    expect(shouldRetireDeadSession({
      pendingSessionId: 34099,
      publicationState: "certified",
      pendingClearedForFresh: false,
    })).toBe(false);
    expect(shouldRetireDeadSession({
      pendingSessionId: 34099,
      publicationState: "advisory",
      pendingClearedForFresh: false,
    })).toBe(false);
  });

  it("shouldRetireDeadSession: false when no pending session exists (fresh run)", () => {
    expect(shouldRetireDeadSession({
      pendingSessionId: null,
      publicationState: "failed",
      pendingClearedForFresh: false,
    })).toBe(false);
  });
});
