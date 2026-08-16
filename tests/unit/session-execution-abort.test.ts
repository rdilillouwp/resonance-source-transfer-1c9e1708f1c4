/**
 * B-2 regression coverage — session-execution-abort registry.
 *
 * Verifies that:
 *   1. registerSessionAbortController adds to the per-session Set.
 *   2. abortSessionExecution broadcasts to every registered controller.
 *   3. clearSessionAbortController with an expected guard only removes
 *      its own controller (stale runner can't evict another runner's entry).
 *   4. isCanonicalTerminalLockAbort recognises the canonical lock reason in
 *      all three encoding shapes (object / Error / string).
 */

import { describe, it, expect, beforeEach } from "vitest";
import {
  registerSessionAbortController,
  clearSessionAbortController,
  abortSessionExecution,
  isCanonicalTerminalLockAbort,
  getSessionAbortControllerCount,
  _resetForTests,
} from "../../server/lib/runtime/session-execution-abort";

beforeEach(() => {
  _resetForTests();
});

describe("registerSessionAbortController / abortSessionExecution", () => {
  it("registers a controller and broadcasts an abort signal to it", () => {
    const ctrl = new AbortController();
    registerSessionAbortController(1, ctrl);

    expect(getSessionAbortControllerCount(1)).toBe(1);
    expect(ctrl.signal.aborted).toBe(false);

    const signalled = abortSessionExecution(1, {
      code: "canonical_terminal_lock_acquired",
      source: "test",
    });

    expect(signalled).toBe(1);
    expect(ctrl.signal.aborted).toBe(true);
    expect(isCanonicalTerminalLockAbort(ctrl.signal.reason)).toBe(true);
  });

  it("broadcasts to multiple controllers registered for the same session", () => {
    const c1 = new AbortController();
    const c2 = new AbortController();
    registerSessionAbortController(2, c1);
    registerSessionAbortController(2, c2);

    expect(getSessionAbortControllerCount(2)).toBe(2);

    const signalled = abortSessionExecution(2, {
      code: "stuck_session_watchdog_escalation",
      source: "watchdog",
    });

    expect(signalled).toBe(2);
    expect(c1.signal.aborted).toBe(true);
    expect(c2.signal.aborted).toBe(true);
  });

  it("returns 0 when no controller is registered", () => {
    const signalled = abortSessionExecution(99, {
      code: "admin_force_fail",
      source: "admin",
    });
    expect(signalled).toBe(0);
  });

  it("does not double-count an already-aborted controller", () => {
    const ctrl = new AbortController();
    ctrl.abort("pre-aborted");
    registerSessionAbortController(3, ctrl);

    const signalled = abortSessionExecution(3, {
      code: "canonical_terminal_lock_acquired",
      source: "test",
    });

    // The controller was already aborted — no new signal fired.
    expect(signalled).toBe(0);
  });
});

describe("clearSessionAbortController — selective guard", () => {
  it("removes only the expected controller, leaving others intact", () => {
    const c1 = new AbortController();
    const c2 = new AbortController();
    registerSessionAbortController(4, c1);
    registerSessionAbortController(4, c2);

    // Stale runner clears its own controller.
    clearSessionAbortController(4, c1);

    expect(getSessionAbortControllerCount(4)).toBe(1);

    // Remaining controller still gets the signal.
    abortSessionExecution(4, { code: "canonical_terminal_lock_acquired", source: "test" });
    expect(c2.signal.aborted).toBe(true);
    expect(c1.signal.aborted).toBe(false);
  });

  it("clears all controllers when no expected guard is provided", () => {
    const c1 = new AbortController();
    const c2 = new AbortController();
    registerSessionAbortController(5, c1);
    registerSessionAbortController(5, c2);

    clearSessionAbortController(5);
    expect(getSessionAbortControllerCount(5)).toBe(0);
  });
});

describe("isCanonicalTerminalLockAbort", () => {
  it("returns true for structured-object reason with matching code", () => {
    const reason = { code: "canonical_terminal_lock_acquired", source: "gate", timestamp: "t" };
    expect(isCanonicalTerminalLockAbort(reason)).toBe(true);
  });

  it("returns true for plain-string reason", () => {
    expect(isCanonicalTerminalLockAbort("canonical_terminal_lock_acquired")).toBe(true);
  });

  it("returns true for Error instance with matching message", () => {
    const err = new Error("canonical_terminal_lock_acquired");
    expect(isCanonicalTerminalLockAbort(err)).toBe(true);
  });

  it("recognizes every canonical terminal shutdown code", () => {
    expect(isCanonicalTerminalLockAbort({ code: "admin_force_fail", source: "x" })).toBe(true);
    expect(isCanonicalTerminalLockAbort({ code: "stuck_session_watchdog_escalation", source: "x" })).toBe(true);
    expect(isCanonicalTerminalLockAbort({ code: "WATCHDOG_GHOST_TERMINATION", source: "x" })).toBe(true);
  });

  it("follows Error.cause to the structured abort reason", () => {
    const err = new Error("phase execution aborted", {
      cause: { code: "canonical_terminal_lock_acquired", source: "terminal-commit" },
    });
    expect(isCanonicalTerminalLockAbort(err)).toBe(true);
  });

  it("returns false for unrelated abort codes", () => {
    expect(isCanonicalTerminalLockAbort("network_timeout")).toBe(false);
    expect(isCanonicalTerminalLockAbort(null)).toBe(false);
    expect(isCanonicalTerminalLockAbort(undefined)).toBe(false);
  });
});
