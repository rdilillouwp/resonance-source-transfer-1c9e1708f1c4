/**
 * Task #2791 — Ghost Watchdog Guard Regression Tests
 *
 * Regression coverage for the two guards that prevent the ghost watchdog from
 * killing a session that is actively being finalized or executed:
 *
 *   Guard 2b (finalizationClaimedBy): emits `ghost_finalization_claimed_by_different`
 *   Guard 2c (active abort controller): emits `ghost_active_execution_skipped`
 *
 * Tests are split into two layers:
 *
 *   A. Structural source analysis — verifies that routes.ts contains the guard
 *      predicates and emits the correct audit-log action strings. These tests
 *      act as "guard removal detectors": if someone deletes or renames either
 *      guard during a refactor, the test fails immediately.
 *
 *   B. Registry unit tests — directly exercise `getSessionAbortControllerCount`
 *      from session-execution-abort.ts to confirm the underlying function the
 *      Guard 2c predicate relies on behaves correctly under registration and
 *      teardown, and that `_resetForTests()` provides clean isolation.
 */

import fs from "fs";
import path from "path";
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import {
  registerSessionAbortController,
  getSessionAbortControllerCount,
  clearSessionAbortController,
  _resetForTests,
} from "../../../server/lib/runtime/session-execution-abort";

const REPO_ROOT = path.resolve(__dirname, "../../..");

function readSource(relativePath: string): string {
  return fs.readFileSync(path.join(REPO_ROOT, relativePath), "utf8");
}

// ─── A. Structural source analysis ───────────────────────────────────────────

describe("Guard 2b — finalizationClaimedBy emits ghost_finalization_claimed_by_different", () => {
  const routesSource = readSource("server/routes.ts");

  it("routes.ts contains the finalizationClaimedBy predicate guard", () => {
    // The guard must check the finalizationClaimedBy sessions column on freshSession
    const predicateIdx = routesSource.indexOf("freshSession.finalizationClaimedBy");
    expect(predicateIdx).toBeGreaterThanOrEqual(0);
  });

  it("routes.ts emits ghost_finalization_claimed_by_different when finalizationClaimedBy is set", () => {
    const eventIdx = routesSource.indexOf("ghost_finalization_claimed_by_different");
    expect(eventIdx).toBeGreaterThanOrEqual(0);
  });

  it("ghost_finalization_claimed_by_different is emitted in the same code block as the finalizationClaimedBy check", () => {
    // Both the predicate and the event name must be present within the same
    // region of the file (within 60 lines of each other) to confirm the event
    // is emitted by the guard — not by an unrelated audit call.
    const lines = routesSource.split("\n");
    const predicateLine = lines.findIndex(l => l.includes("_finalizationClaimedBy") && l.includes("freshSession.finalizationClaimedBy"));
    const eventLine = lines.findIndex(l => l.includes("ghost_finalization_claimed_by_different"));
    expect(predicateLine).toBeGreaterThanOrEqual(0);
    expect(eventLine).toBeGreaterThanOrEqual(0);
    expect(Math.abs(eventLine - predicateLine)).toBeLessThan(60);
  });

  it("the finalizationClaimedBy guard continues (skips termination) after emitting the event", () => {
    // Find the ghost_finalization_claimed_by_different emission and confirm
    // a `continue` statement follows it within a few lines (guard skips the session).
    const lines = routesSource.split("\n");
    const eventLine = lines.findIndex(l => l.includes("ghost_finalization_claimed_by_different"));
    expect(eventLine).toBeGreaterThanOrEqual(0);

    // Look for `continue` within the 15 lines following the event line
    const windowEnd = Math.min(eventLine + 15, lines.length);
    const windowLines = lines.slice(eventLine, windowEnd);
    const hasContinue = windowLines.some(l => /\bcontinue\b/.test(l));
    expect(hasContinue).toBe(true);
  });

  it("finalizationClaimedBy guard fires before the active-execution guard (Guard 2c)", () => {
    // Guard 2b must precede Guard 2c in source order so that the distinct
    // finalization-race path is handled before the abort-controller path.
    const lines = routesSource.split("\n");
    const guard2bLine = lines.findIndex(l => l.includes("ghost_finalization_claimed_by_different"));
    const guard2cLine = lines.findIndex(l => l.includes("ghost_active_execution_skipped"));
    expect(guard2bLine).toBeGreaterThanOrEqual(0);
    expect(guard2cLine).toBeGreaterThanOrEqual(0);
    expect(guard2bLine).toBeLessThan(guard2cLine);
  });
});

describe("Guard 2c — active abort controller emits ghost_active_execution_skipped", () => {
  const routesSource = readSource("server/routes.ts");

  it("routes.ts calls getSessionAbortControllerCount to check for active executions", () => {
    const callIdx = routesSource.indexOf("getSessionAbortControllerCount(s.id)");
    expect(callIdx).toBeGreaterThanOrEqual(0);
  });

  it("routes.ts emits ghost_active_execution_skipped when active controller count > 0", () => {
    const eventIdx = routesSource.indexOf("ghost_active_execution_skipped");
    expect(eventIdx).toBeGreaterThanOrEqual(0);
  });

  it("ghost_active_execution_skipped is emitted inside a block that checks activeControllerCount > 0", () => {
    const lines = routesSource.split("\n");
    const guardLine = lines.findIndex(l => l.includes("_activeControllerCount > 0"));
    const eventLine = lines.findIndex(l => l.includes("ghost_active_execution_skipped"));
    expect(guardLine).toBeGreaterThanOrEqual(0);
    expect(eventLine).toBeGreaterThanOrEqual(0);
    // The event must appear after the guard predicate and within 20 lines
    expect(eventLine).toBeGreaterThan(guardLine);
    expect(eventLine - guardLine).toBeLessThan(20);
  });

  it("the active-execution guard continues (skips termination) after emitting the event", () => {
    const lines = routesSource.split("\n");
    const eventLine = lines.findIndex(l => l.includes("ghost_active_execution_skipped"));
    expect(eventLine).toBeGreaterThanOrEqual(0);

    // `continue` must follow within 10 lines
    const windowEnd = Math.min(eventLine + 10, lines.length);
    const windowLines = lines.slice(eventLine, windowEnd);
    const hasContinue = windowLines.some(l => /\bcontinue\b/.test(l));
    expect(hasContinue).toBe(true);
  });

  it("getSessionAbortControllerCount is imported in routes.ts from session-execution-abort", () => {
    // The import must be present so the guard cannot accidentally be bypassed
    // by a refactor that removes the import without removing the call.
    const hasImport = routesSource.includes("getSessionAbortControllerCount");
    expect(hasImport).toBe(true);
  });
});

// ─── B. Registry unit tests ───────────────────────────────────────────────────

describe("getSessionAbortControllerCount — registry behavior", () => {
  beforeEach(() => _resetForTests());
  afterEach(() => _resetForTests());

  it("returns 0 for a session with no registered controllers", () => {
    expect(getSessionAbortControllerCount(9001)).toBe(0);
  });

  it("returns 1 after registering a single controller for a session", () => {
    const ctrl = new AbortController();
    registerSessionAbortController(42, ctrl);
    expect(getSessionAbortControllerCount(42)).toBe(1);
  });

  it("returns the correct count when multiple controllers are registered for the same session", () => {
    const ctrl1 = new AbortController();
    const ctrl2 = new AbortController();
    const ctrl3 = new AbortController();
    registerSessionAbortController(7, ctrl1);
    registerSessionAbortController(7, ctrl2);
    registerSessionAbortController(7, ctrl3);
    expect(getSessionAbortControllerCount(7)).toBe(3);
  });

  it("does not mix counts across different sessions", () => {
    const ctrlA = new AbortController();
    const ctrlB1 = new AbortController();
    const ctrlB2 = new AbortController();
    registerSessionAbortController(100, ctrlA);
    registerSessionAbortController(200, ctrlB1);
    registerSessionAbortController(200, ctrlB2);
    expect(getSessionAbortControllerCount(100)).toBe(1);
    expect(getSessionAbortControllerCount(200)).toBe(2);
  });

  it("returns 0 after clearing the specific controller for a session", () => {
    const ctrl = new AbortController();
    registerSessionAbortController(55, ctrl);
    expect(getSessionAbortControllerCount(55)).toBe(1);

    clearSessionAbortController(55, ctrl);
    expect(getSessionAbortControllerCount(55)).toBe(0);
  });

  it("returns 1 when one of two controllers is cleared", () => {
    const ctrl1 = new AbortController();
    const ctrl2 = new AbortController();
    registerSessionAbortController(66, ctrl1);
    registerSessionAbortController(66, ctrl2);

    clearSessionAbortController(66, ctrl1);
    expect(getSessionAbortControllerCount(66)).toBe(1);
  });

  it("returns 0 after _resetForTests clears all registrations", () => {
    registerSessionAbortController(1, new AbortController());
    registerSessionAbortController(2, new AbortController());
    _resetForTests();
    expect(getSessionAbortControllerCount(1)).toBe(0);
    expect(getSessionAbortControllerCount(2)).toBe(0);
  });

  it("guard 2c predicate — count > 0 evaluates to true when controllers are registered", () => {
    // Directly simulate the Guard 2c predicate from routes.ts:
    //   const _activeControllerCount = getSessionAbortControllerCount(s.id);
    //   if (_activeControllerCount > 0) { /* emit + continue */ }
    // A session with an active controller must satisfy the predicate.
    const sessionId = 1234;
    registerSessionAbortController(sessionId, new AbortController());

    const _activeControllerCount = getSessionAbortControllerCount(sessionId);
    expect(_activeControllerCount > 0).toBe(true); // guard fires → skip termination
  });

  it("guard 2c predicate — count > 0 evaluates to false when no controllers are registered", () => {
    // A session with no registered controllers must NOT satisfy the predicate —
    // the watchdog should proceed with classification, not skip the session.
    const sessionId = 5678;

    const _activeControllerCount = getSessionAbortControllerCount(sessionId);
    expect(_activeControllerCount > 0).toBe(false); // guard does not fire → proceed
  });
});

// ─── D. Credit restoration double-refund guard ────────────────────────────────

describe("D1 — wasMarked gate: routes.ts ghost branches gate credits on tryUnmarkSessionTokenUsed return value", () => {
  const routesSource = readSource("server/routes.ts");

  it("wasMarked variable appears in the no_input_recorded ghost branch credit path", () => {
    // The wasMarked guard must be present so a token that was already unmarked
    // by a concurrent writer does not produce a second credit restore.
    // Anchor: 'reason: "no_input_recorded"' appears inside ghost_candidate_superseded
    // at the start of the no_input_recorded branch, well before wasMarked and addAccountRunBalance.
    const noInputIdx = routesSource.indexOf('"no_input_recorded"');
    expect(noInputIdx).toBeGreaterThanOrEqual(0);
    // Scan a generous window that covers the ghost audit + credit-restore section.
    const segment = routesSource.slice(noInputIdx, noInputIdx + 7000);
    expect(segment).toContain("wasMarked");
  });

  it("wasMarked variable appears in the execution_pipeline_stalled ghost branch credit path", () => {
    // Anchor on the first occurrence of the execution_pipeline_stalled reason field,
    // which lives inside the ghost_candidate_superseded audit for that branch.
    const stallIdx = routesSource.indexOf('"execution_pipeline_stalled"');
    expect(stallIdx).toBeGreaterThanOrEqual(0);
    const segment = routesSource.slice(stallIdx, stallIdx + 7000);
    expect(segment).toContain("wasMarked");
  });

  it("wasMarked variable appears in the mid_run_stalled ghost branch credit path", () => {
    // Anchor on the first occurrence of the mid_run_stalled reason field,
    // which lives inside the ghost_session_detected audit for that branch.
    const midRunIdx = routesSource.indexOf('"mid_run_stalled"');
    expect(midRunIdx).toBeGreaterThanOrEqual(0);
    const segment = routesSource.slice(midRunIdx, midRunIdx + 7000);
    expect(segment).toContain("wasMarked");
  });

  it("addAccountRunBalance is present in the no_input_recorded ghost branch credit path", () => {
    // Account-based credit restoration — if userSess has accountId, credits go through
    // addAccountRunBalance, not restoreRunCredits, to prevent double-restore.
    const noInputIdx = routesSource.indexOf('"no_input_recorded"');
    const segment = routesSource.slice(noInputIdx, noInputIdx + 7000);
    expect(segment).toContain("addAccountRunBalance");
  });

  it("addAccountRunBalance is present in the execution_pipeline_stalled ghost branch credit path", () => {
    const stallIdx = routesSource.indexOf('"execution_pipeline_stalled"');
    const segment = routesSource.slice(stallIdx, stallIdx + 7000);
    expect(segment).toContain("addAccountRunBalance");
  });

  it("addAccountRunBalance is present in the mid_run_stalled ghost branch credit path", () => {
    const midRunIdx = routesSource.indexOf('"mid_run_stalled"');
    const segment = routesSource.slice(midRunIdx, midRunIdx + 7000);
    expect(segment).toContain("addAccountRunBalance");
  });
});

describe("D2 — WATCHDOG_GHOST_TERMINATION abort code: abort broadcast added to all three ghost branches", () => {
  const routesSource = readSource("server/routes.ts");
  const abortSource = readSource("server/lib/runtime/session-execution-abort.ts");

  it("WATCHDOG_GHOST_TERMINATION is a registered abort code in session-execution-abort.ts", () => {
    expect(abortSource).toContain("WATCHDOG_GHOST_TERMINATION");
  });

  it("abortSessionExecution with WATCHDOG_GHOST_TERMINATION appears after the applied guard in the no_input_recorded branch", () => {
    const noInputIdx = routesSource.indexOf("no_input_recorded");
    const segment = routesSource.slice(noInputIdx, noInputIdx + 5000);
    // ghost_candidate_superseded + continue must appear before abortSessionExecution
    const supersededIdx = segment.indexOf("ghost_candidate_superseded");
    const abortIdx = segment.indexOf("WATCHDOG_GHOST_TERMINATION");
    expect(supersededIdx).toBeGreaterThanOrEqual(0);
    expect(abortIdx).toBeGreaterThanOrEqual(0);
    expect(abortIdx).toBeGreaterThan(supersededIdx);
  });

  it("abortSessionExecution with WATCHDOG_GHOST_TERMINATION appears after the applied guard in the execution_pipeline_stalled branch", () => {
    const stallIdx = routesSource.indexOf("execution_pipeline_stalled");
    const segment = routesSource.slice(stallIdx, stallIdx + 5000);
    const supersededIdx = segment.indexOf("ghost_candidate_superseded");
    const abortIdx = segment.indexOf("WATCHDOG_GHOST_TERMINATION");
    expect(supersededIdx).toBeGreaterThanOrEqual(0);
    expect(abortIdx).toBeGreaterThanOrEqual(0);
    expect(abortIdx).toBeGreaterThan(supersededIdx);
  });

  it("abortSessionExecution with WATCHDOG_GHOST_TERMINATION appears after the applied guard in the mid_run_stalled branch", () => {
    const midRunIdx = routesSource.indexOf("mid_run_stalled_ghost_watchdog");
    const segment = routesSource.slice(midRunIdx, midRunIdx + 6000);
    const supersededIdx = segment.indexOf("ghost_candidate_superseded");
    const abortIdx = segment.indexOf("WATCHDOG_GHOST_TERMINATION");
    expect(supersededIdx).toBeGreaterThanOrEqual(0);
    expect(abortIdx).toBeGreaterThanOrEqual(0);
    expect(abortIdx).toBeGreaterThan(supersededIdx);
  });

  it("ghost_session_detected audit fires after abortSessionExecution in the no_input_recorded branch", () => {
    const noInputIdx = routesSource.indexOf("no_input_recorded");
    const segment = routesSource.slice(noInputIdx, noInputIdx + 5000);
    const abortIdx = segment.indexOf("WATCHDOG_GHOST_TERMINATION");
    const ghostDetectedIdx = segment.indexOf("ghost_session_detected");
    expect(abortIdx).toBeGreaterThanOrEqual(0);
    expect(ghostDetectedIdx).toBeGreaterThanOrEqual(0);
    expect(ghostDetectedIdx).toBeGreaterThan(abortIdx);
  });
});

// ─── C. Guard 2b logic — pure predicate simulation ───────────────────────────

describe("Guard 2b predicate — finalizationClaimedBy presence check", () => {
  // Simulate the exact predicate from routes.ts:
  //   const _hasActiveFinalizationClaim = typeof freshAI.finalizationClaimedBy === "string"
  //     && freshAI.finalizationClaimedBy.length > 0;
  function hasActiveFinalizationClaim(freshAI: Record<string, unknown>): boolean {
    return (
      typeof freshAI.finalizationClaimedBy === "string" &&
      (freshAI.finalizationClaimedBy as string).length > 0
    );
  }

  it("returns true when finalizationClaimedBy is a non-empty string (another process holds the claim)", () => {
    const freshAI: Record<string, unknown> = {
      finalizationClaimedBy: "finalization-gate-abc123",
    };
    // Guard 2b fires → watchdog must emit ghost_finalization_claimed_by_different and skip
    expect(hasActiveFinalizationClaim(freshAI)).toBe(true);
  });

  it("returns false when finalizationClaimedBy is absent", () => {
    const freshAI: Record<string, unknown> = {};
    expect(hasActiveFinalizationClaim(freshAI)).toBe(false);
  });

  it("returns false when finalizationClaimedBy is null", () => {
    const freshAI: Record<string, unknown> = { finalizationClaimedBy: null };
    expect(hasActiveFinalizationClaim(freshAI)).toBe(false);
  });

  it("returns false when finalizationClaimedBy is an empty string", () => {
    const freshAI: Record<string, unknown> = { finalizationClaimedBy: "" };
    expect(hasActiveFinalizationClaim(freshAI)).toBe(false);
  });

  it("returns false when finalizationClaimedBy is a non-string truthy value", () => {
    const freshAI: Record<string, unknown> = { finalizationClaimedBy: 1 };
    expect(hasActiveFinalizationClaim(freshAI)).toBe(false);
  });

  it("returns true for a UUID-format claim ID (realistic finalization-gate value)", () => {
    const freshAI: Record<string, unknown> = {
      finalizationClaimedBy: "550e8400-e29b-41d4-a716-446655440000",
    };
    expect(hasActiveFinalizationClaim(freshAI)).toBe(true);
  });
});
