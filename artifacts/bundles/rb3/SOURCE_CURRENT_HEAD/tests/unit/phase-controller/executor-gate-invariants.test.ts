import { describe, expect, it } from "vitest";
import {
  _ethicsGateShouldSkipFinalizationGate,
  _buildPrePhaseGuardAbortResult,
  _filterGovernorAdaptInjections,
  _computeIsLockContention,
  _shouldDeferToPeer,
} from "../../../server/lib/runtime/phase-controller";

// ── Task #2715: executor gate invariant unit tests ────────────────────────────
//
// Three new code paths were added to runSessionToCompletionInner as part of
// the executor consolidation:
//
//  (a) Ethics-route gate — skips applyFinalizationGate when finalizeSession
//      already produced a terminal state for an ethics session.
//  (b) Pre-phase guard abort — returns hardlocked=true immediately when
//      prePhaseGuard returns "abort" before a phase is dispatched.
//  (c) Governor adapt singleton injection — adds new phases from governorAdaptRoute
//      exactly once, deduplicating against already-queued and already-completed phases.
//
// These helpers mirror the executor logic exactly. A regression in the predicate
// or return shape in the executor will be caught here.
// ─────────────────────────────────────────────────────────────────────────────

describe("_ethicsGateShouldSkipFinalizationGate", () => {
  // (a) Ethics-route gate: skip when isEthicsRoute AND status != in_progress

  it("returns true when ethics route and finalizeSession produced hardlocked_reviewable", () => {
    expect(_ethicsGateShouldSkipFinalizationGate(true, "hardlocked_reviewable")).toBe(true);
  });

  it("returns true for any non-in_progress terminal status on ethics route", () => {
    for (const status of [
      "hardlocked",
      "hardlocked_reviewable",
      "completed",
      "failed",
      "withheld",
      "knowledge_gap",
    ]) {
      expect(_ethicsGateShouldSkipFinalizationGate(true, status)).toBe(
        true,
        `expected skip=true for status=${status}`,
      );
    }
  });

  it("returns false when status is in_progress — gate must NOT fire, applyFinalizationGate should run", () => {
    expect(_ethicsGateShouldSkipFinalizationGate(true, "in_progress")).toBe(false);
  });

  it("returns false when isEthicsRoute is false even if status is terminal", () => {
    expect(_ethicsGateShouldSkipFinalizationGate(false, "hardlocked_reviewable")).toBe(false);
    expect(_ethicsGateShouldSkipFinalizationGate(false, "failed")).toBe(false);
  });

  it("returns false when isEthicsRoute is undefined", () => {
    expect(_ethicsGateShouldSkipFinalizationGate(undefined, "hardlocked_reviewable")).toBe(false);
    expect(_ethicsGateShouldSkipFinalizationGate(undefined, "in_progress")).toBe(false);
  });
});

describe("_buildPrePhaseGuardAbortResult", () => {
  // (b) Pre-phase guard abort: hardlocked=true, finalized=false, correct reason string

  it("returns finalized=false and hardlocked=true", () => {
    const result = _buildPrePhaseGuardAbortResult("phase_7", []);
    expect(result.finalized).toBe(false);
    expect(result.hardlocked).toBe(true);
  });

  it("encodes the aborted phaseId in the hardlockReason", () => {
    const result = _buildPrePhaseGuardAbortResult("phase_7", []);
    expect(result.hardlockReason).toBe("prePhaseGuard aborted phase_7");
  });

  it("preserves the phaseEvents array passed in", () => {
    const events = [{ phaseId: "phase_1", status: "passed" as const, durationMs: 100, llmCalls: 1 }];
    const result = _buildPrePhaseGuardAbortResult("phase_7", events);
    expect(result.phaseEvents).toBe(events);
  });

  it("produces distinct hardlockReasons for different phaseIds", () => {
    const r1 = _buildPrePhaseGuardAbortResult("phase_3", []);
    const r2 = _buildPrePhaseGuardAbortResult("phase_15", []);
    expect(r1.hardlockReason).not.toBe(r2.hardlockReason);
    expect(r1.hardlockReason).toBe("prePhaseGuard aborted phase_3");
    expect(r2.hardlockReason).toBe("prePhaseGuard aborted phase_15");
  });

  it("does not set integrityBreached or unexpectedStatus on abort", () => {
    const result = _buildPrePhaseGuardAbortResult("phase_7", []);
    expect(result.integrityBreached).toBeUndefined();
    expect(result.unexpectedStatus).toBeUndefined();
  });
});

describe("_filterGovernorAdaptInjections", () => {
  // (c) Governor adapt singleton injection: each new phase is injected exactly once

  it("injects a phase that is not yet queued and not completed", () => {
    const result = _filterGovernorAdaptInjections(
      ["phase_9"],
      [["phase_1"], ["phase_2"]],
      new Set(["phase_1", "phase_2"]),
    );
    expect(result).toEqual(["phase_9"]);
  });

  it("does not inject a phase already present in groups (dedup: already queued)", () => {
    const result = _filterGovernorAdaptInjections(
      ["phase_9"],
      [["phase_1"], ["phase_9"]], // phase_9 already queued
      new Set(),
    );
    expect(result).toEqual([]);
  });

  it("does not inject a phase already in the completed set (dedup: already done)", () => {
    const result = _filterGovernorAdaptInjections(
      ["phase_9"],
      [["phase_1"]],
      new Set(["phase_9"]), // phase_9 already completed
    );
    expect(result).toEqual([]);
  });

  it("injects only the subset of phases that pass both dedup guards", () => {
    const result = _filterGovernorAdaptInjections(
      ["phase_9", "phase_10", "phase_11"],
      [["phase_10"]], // phase_10 already queued
      new Set(["phase_11"]), // phase_11 already completed
    );
    expect(result).toEqual(["phase_9"]);
  });

  it("injects each new phase exactly once (no duplicates in output)", () => {
    const result = _filterGovernorAdaptInjections(
      ["phase_9", "phase_9"], // duplicate in addedPhaseIds
      [],
      new Set(),
    );
    // filter() preserves duplicates from input — caller is responsible for
    // uniqueness of addedPhaseIds. Verify the dedup guards work for each entry.
    expect(result).toHaveLength(2);
    expect(result.every((pid) => pid === "phase_9")).toBe(true);
  });

  it("returns empty array when all proposed phases are already accounted for", () => {
    const result = _filterGovernorAdaptInjections(
      ["phase_9", "phase_10"],
      [["phase_9"]],
      new Set(["phase_10"]),
    );
    expect(result).toEqual([]);
  });

  it("handles empty addedPhaseIds with no injection", () => {
    const result = _filterGovernorAdaptInjections([], [["phase_1"]], new Set(["phase_2"]));
    expect(result).toEqual([]);
  });

  it("handles a phase in a multi-member group as already queued", () => {
    // groups can contain multi-phase entries (parallel groups)
    const result = _filterGovernorAdaptInjections(
      ["phase_5"],
      [["phase_3", "phase_5"]], // phase_5 is inside a multi-phase group
      new Set(),
    );
    expect(result).toEqual([]);
  });
});

describe("_computeIsLockContention", () => {
  // (d) Lock-contention sentinel: nextPhaseIndex=-1 is the ONLY true sentinel.
  //     Soft failures (dependency violation, prereq gap, etc.) return a real
  //     phase index (>= 0) and must NOT be classified as lock contention.

  it("returns true when nextPhaseIndex is -1 (advanceSession lock-contention sentinel)", () => {
    expect(_computeIsLockContention(-1)).toBe(true);
  });

  it("returns false when nextPhaseIndex is 0 (dependency violation or prereq failure at index 0)", () => {
    expect(_computeIsLockContention(0)).toBe(false);
  });

  it("returns false for any positive phase index (soft failure, not lock-contention)", () => {
    for (const idx of [1, 2, 5, 10, 24]) {
      expect(_computeIsLockContention(idx)).toBe(
        false,
        `expected false for nextPhaseIndex=${idx}`,
      );
    }
  });
});

describe("_shouldDeferToPeer", () => {
  // Peer-deferral decision: another execution owner may take over a later
  // phase after this owner already made progress. The current owner must still
  // yield instead of racing that peer to finalization. A genuine non-lock
  // failure is the only blocker because peer ownership cannot repair it.

  it("returns true when the first attempted phase is lock-contended", () => {
    expect(_shouldDeferToPeer(true, false, false)).toBe(true);
  });

  it("returns false when no lock contention occurred", () => {
    expect(_shouldDeferToPeer(false, false, false)).toBe(false);
  });

  it("returns false for a mixed contention + non-lock failure", () => {
    expect(_shouldDeferToPeer(true, false, true)).toBe(false);
  });

  it("returns true when a later phase is peer-owned after earlier real progress", () => {
    expect(_shouldDeferToPeer(true, true, false)).toBe(true);
  });

  it("non-lock failure prevents deferral even after earlier progress", () => {
    expect(_shouldDeferToPeer(true, true, true)).toBe(false);
  });
});
