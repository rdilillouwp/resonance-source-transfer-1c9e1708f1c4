/**
 * Session Execution Abort Registry
 *
 * Shared, side-effect-free registry that joins the in-memory AbortController
 * map (previously private in routes.ts) with the canonical terminal lock
 * (written by persistCanonicalPublicationDecision). When the terminal lock is
 * acquired, abortSessionExecution() is called to signal ALL in-progress phase
 * executors and provider calls that they should stop immediately.
 *
 * Multiple AbortControllers can be registered per session (one per concurrent
 * advanceSession() invocation). abortSessionExecution() broadcasts to the
 * entire set, ensuring no in-flight call is missed.
 *
 * This file has no module-level side effects and may be safely imported from
 * any server module without circular-dependency risk.
 */

// ─── Types ────────────────────────────────────────────────────────────────────

export type SessionExecutionAbortCode =
  | "canonical_terminal_lock_acquired"
  | "stuck_session_watchdog_escalation"
  | "admin_force_fail";

export interface SessionExecutionAbortReason {
  code: SessionExecutionAbortCode;
  source: string;
  timestamp: string;
}

// ─── Registry ─────────────────────────────────────────────────────────────────

/** Multi-controller broadcast registry: one Set<AbortController> per session. */
const _controllers = new Map<number, Set<AbortController>>();

/**
 * Register an AbortController that governs phase execution for a session.
 * Adds to the Set for that session — never replaces existing controllers.
 * Call once per advanceSession() invocation, immediately after creating the
 * controller and before incrementing active-session counters.
 */
export function registerSessionAbortController(
  sessionId: number,
  controller: AbortController,
): void {
  let set = _controllers.get(sessionId);
  if (!set) {
    set = new Set();
    _controllers.set(sessionId, set);
  }
  set.add(controller);
}

/**
 * Retrieve an arbitrary AbortController for a session.
 * For legacy callers only — use abortSessionExecution() for canonical abort.
 */
export function getSessionAbortController(
  sessionId: number,
): AbortController | undefined {
  const set = _controllers.get(sessionId);
  if (!set || set.size === 0) return undefined;
  return set.values().next().value;
}

/**
 * Returns the number of live controllers registered for a session.
 * Regression/testing support.
 */
export function getSessionAbortControllerCount(sessionId: number): number {
  return _controllers.get(sessionId)?.size ?? 0;
}

/**
 * Remove a specific AbortController from a session's set.
 * A stale runner's cleanup must never remove another runner's controller.
 * The map entry is deleted only when the set becomes empty.
 */
export function clearSessionAbortController(
  sessionId: number,
  expectedController?: AbortController,
): void {
  const set = _controllers.get(sessionId);
  if (!set) return;
  if (expectedController !== undefined) {
    set.delete(expectedController);
  } else {
    set.clear();
  }
  if (set.size === 0) {
    _controllers.delete(sessionId);
  }
}

/**
 * Broadcast an abort signal to every controller registered for a session.
 * Stamps `timestamp` at broadcast time.
 * Returns the number of live (non-already-aborted) controllers that were
 * signalled. Zero means no active phase execution was registered.
 */
export function abortSessionExecution(
  sessionId: number,
  reason: Omit<SessionExecutionAbortReason, "timestamp">,
): number {
  const set = _controllers.get(sessionId);
  if (!set || set.size === 0) return 0;
  const fullReason: SessionExecutionAbortReason = {
    ...reason,
    timestamp: new Date().toISOString(),
  };
  let signalled = 0;
  for (const controller of set) {
    if (!controller.signal.aborted) {
      controller.abort(fullReason);
      signalled++;
    }
  }
  return signalled;
}

// ─── Abort-reason classifier ──────────────────────────────────────────────────

/**
 * Returns true when the abort reason signals that a canonical terminal lock
 * was acquired and phase execution must stop permanently (not retry).
 *
 * Handles three shapes for backward compat:
 *  1. Structured object: { code: "canonical_terminal_lock_acquired", ... }
 *  2. Error instance with matching .message
 *  3. Plain string "canonical_terminal_lock_acquired"
 */
export function isCanonicalTerminalLockAbort(reason: unknown): boolean {
  if (
    reason !== null &&
    typeof reason === "object" &&
    "code" in reason &&
    (reason as { code?: unknown }).code === "canonical_terminal_lock_acquired"
  ) {
    return true;
  }
  if (reason instanceof Error) {
    return reason.message === "canonical_terminal_lock_acquired";
  }
  return reason === "canonical_terminal_lock_acquired";
}

// ─── Test helper ──────────────────────────────────────────────────────────────

/**
 * Reset the registry to an empty state. For use in unit tests only.
 * Must be called in beforeEach/afterEach to prevent controller leaks.
 */
export function _resetForTests(): void {
  _controllers.clear();
}
