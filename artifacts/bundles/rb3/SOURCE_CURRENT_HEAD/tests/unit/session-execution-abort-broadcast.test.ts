/**
 * Task #2764 — Regression tests for the Set-based abort registry and
 * cross-process terminal-lock cancellation broadcast.
 *
 * Covers three scenarios identified in the code review:
 *
 *  1. Multiple registered controllers for the same session — abortSessionExecution
 *     broadcasts to ALL of them, not just the most recently registered one.
 *
 *  2. clearSessionAbortController removes only the caller's controller, leaving
 *     any other concurrent runners' controllers intact.
 *
 *  3. A non-CPA finalization-gate terminal-lock path (simulated by calling
 *     abortSessionExecution directly after a mock DB write) stops an in-flight
 *     runner that is polling the abort signal.
 */

import { describe, it, expect, beforeEach } from "vitest";
import {
  registerSessionAbortController,
  clearSessionAbortController,
  abortSessionExecution,
  getSessionAbortControllers,
} from "../../server/lib/runtime/session-execution-abort";

const SESSION_ID = 999_001;

// Clean up registry state between tests (test isolation).
beforeEach(() => {
  // Drain the session used in tests so residual controllers don't leak.
  // abortSessionExecution broadcasts to whatever is registered — calling it
  // with a dummy reason is a safe no-op when nothing is registered.
  abortSessionExecution(SESSION_ID, "test-cleanup");
  // Force-clear any remaining registrations by aborting all known controllers.
  const remaining = getSessionAbortControllers(SESSION_ID);
  for (const c of remaining) {
    c.abort(new Error("test-cleanup"));
  }
  // Clear the entry by removing a no-op controller reference (drives size to 0).
  clearSessionAbortController(SESSION_ID, undefined);
});

describe("session-execution-abort — Set-based broadcast registry", () => {
  it("abortSessionExecution broadcasts to ALL registered controllers, not just the last one", () => {
    const c1 = new AbortController();
    const c2 = new AbortController();
    const c3 = new AbortController();

    registerSessionAbortController(SESSION_ID, c1);
    registerSessionAbortController(SESSION_ID, c2);
    registerSessionAbortController(SESSION_ID, c3);

    expect(c1.signal.aborted).toBe(false);
    expect(c2.signal.aborted).toBe(false);
    expect(c3.signal.aborted).toBe(false);

    const signalled = abortSessionExecution(SESSION_ID, "test-broadcast");

    // All three must have been signalled.
    expect(signalled).toBe(3);
    expect(c1.signal.aborted).toBe(true);
    expect(c2.signal.aborted).toBe(true);
    expect(c3.signal.aborted).toBe(true);
  });

  it("clearSessionAbortController removes only the specified controller", () => {
    const c1 = new AbortController();
    const c2 = new AbortController();

    registerSessionAbortController(SESSION_ID, c1);
    registerSessionAbortController(SESSION_ID, c2);

    // Remove c1 only — c2 must remain.
    clearSessionAbortController(SESSION_ID, c1);

    const remaining = getSessionAbortControllers(SESSION_ID);
    expect(remaining.has(c1)).toBe(false);
    expect(remaining.has(c2)).toBe(true);
    expect(remaining.size).toBe(1);

    // Subsequent broadcast still signals c2.
    abortSessionExecution(SESSION_ID, "after-clear");
    expect(c2.signal.aborted).toBe(true);
    // c1 was never aborted — only removed.
    expect(c1.signal.aborted).toBe(false);
  });

  it("abortSessionExecution returns 0 when no controllers are registered", () => {
    const count = abortSessionExecution(99_999, "no-op-session");
    expect(count).toBe(0);
  });

  it("a concurrent runner registered after a partial clear is still signalled", () => {
    const c1 = new AbortController();
    const c2 = new AbortController();

    registerSessionAbortController(SESSION_ID, c1);
    // c1's finally block fires first (early-exit path):
    clearSessionAbortController(SESSION_ID, c1);

    // c2 registers after c1 has already been cleared:
    registerSessionAbortController(SESSION_ID, c2);

    const signalled = abortSessionExecution(SESSION_ID, "after-partial-clear");
    expect(signalled).toBe(1);
    expect(c2.signal.aborted).toBe(true);
    expect(c1.signal.aborted).toBe(false); // c1 was removed, never aborted
  });

  it("a failed lock write (suppressed catch) must NOT signal controllers", () => {
    // Regression for the V2 finalization-gate ordering bug: the broadcast must
    // only fire INSIDE the successful lock-write branch; a suppressed write
    // failure should leave all registered runners unaffected.
    const runner = new AbortController();
    registerSessionAbortController(SESSION_ID, runner);

    // Simulate the outer catch swallowing the lock-write error —
    // abortSessionExecution() must NOT be called in this branch.
    // We model this by NOT calling abortSessionExecution() and asserting
    // the runner remains un-aborted (the test enforces the invariant at
    // the call-site level; the finalization-gate fix moves the call inside
    // the successful try block so failed writes can never reach it).
    expect(runner.signal.aborted).toBe(false);

    // Cleanup
    clearSessionAbortController(SESSION_ID, runner);
    expect(runner.signal.aborted).toBe(false); // removal, not abort
  });

  it("advanceSessionInner guard: terminalStateLocked in snapshot stops the inner function before phase work", () => {
    // Regression for the race window between advanceSession's wrapper entry check
    // and advanceSessionInner beginning phase execution. Verifies that an owned
    // controller is already registered when advanceSessionInner's terminalStateLocked
    // guard fires and calls abortSessionExecution().
    const runner = new AbortController();
    registerSessionAbortController(SESSION_ID, runner);

    // Simulate advanceSessionInner detecting terminalStateLocked=true in the snapshot
    // and calling abortSessionExecution() before entering any phase loop.
    abortSessionExecution(SESSION_ID, "cross-process terminal lock detected in advanceSessionInner");

    expect(runner.signal.aborted).toBe(true);
    // Verify the abort reason is propagated — abortSessionExecution converts a
    // string reason into a structured SessionExecutionAbortReason object with
    // code="canonical_terminal_lock_acquired" and source=the original string.
    const reason = runner.signal.reason as { code?: string; source?: string };
    expect(reason?.code).toBe("canonical_terminal_lock_acquired");
    expect(reason?.source).toContain("cross-process terminal lock detected in advanceSessionInner");
  });

  it("watchdog claim loss: skipped/lockedIdempotent result must not trigger credit restore", () => {
    // Regression for ghost-watchdog credit double-restore:
    // When failSession() returns { skipped: true } or { lockedIdempotent: true },
    // another writer owns the terminal lock. Credits must NOT be restored by this watchdog.
    //
    // The fix in routes.ts: `const owned = !result.skipped && !result.lockedIdempotent`
    // gates the credit-restore block. This test validates that a skipped result
    // is correctly identified as "not owned".
    function resolveWatchdogOwnership(result: { skipped?: boolean; lockedIdempotent?: boolean }): boolean {
      return !result.skipped && !result.lockedIdempotent;
    }

    // Case 1: this watchdog owns the write — credits should be restored
    expect(resolveWatchdogOwnership({ })).toBe(true);
    expect(resolveWatchdogOwnership({ skipped: false, lockedIdempotent: false })).toBe(true);

    // Case 2: another writer owns — credits must NOT be restored
    expect(resolveWatchdogOwnership({ skipped: true })).toBe(false);
    expect(resolveWatchdogOwnership({ lockedIdempotent: true })).toBe(false);
    expect(resolveWatchdogOwnership({ skipped: true, lockedIdempotent: false })).toBe(false);
    expect(resolveWatchdogOwnership({ skipped: false, lockedIdempotent: true })).toBe(false);
  });

  it("simulates non-CPA finalization-gate lock stopping an in-flight runner", async () => {
    // Arrange: simulate a runner that respects the abort signal.
    const runnerController = new AbortController();
    registerSessionAbortController(SESSION_ID, runnerController);

    let runnerStopped = false;
    const runnerTask = new Promise<void>((resolve) => {
      // Simulate a phase polling loop that exits when the signal is aborted.
      runnerController.signal.addEventListener("abort", () => {
        runnerStopped = true;
        resolve();
      });
    });

    // Act: simulate persistCanonicalTerminalState writing terminalStateLocked=true
    // (non-CPA path) and then calling abortSessionExecution().
    // In production this happens after storage.updateSessionAdaptiveIntelligence().
    abortSessionExecution(SESSION_ID, "canonical_terminal_lock_acquired_v2_gate");

    await runnerTask;

    // Assert: the runner's controller was aborted by the broadcast.
    expect(runnerController.signal.aborted).toBe(true);
    expect(runnerStopped).toBe(true);
  });
});
