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
 *
 * ── Cross-process cancellation and fencing ───────────────────────────────────
 * This registry is in-process only.  The durable cross-process correctness
 * boundary is `sessions.route_execution_generation`: canonical terminal
 * persistence advances it in the same transaction as the terminal tuple, and
 * every worker-side heartbeat, phase-attempt, completion, progress, and live
 * collective-snapshot write is conditional on the generation captured when the
 * worker started.  A worker in another process therefore receives a rejected
 * write (`STALE_EXECUTION_GENERATION`) and stops quietly even though it cannot
 * receive this process-local AbortController signal.
 *
 * The in-process broadcast remains the fast cancellation path for provider
 * calls and semantic verification.  The durable generation fence is the final
 * authority that prevents any late worker from mutating a terminal ticket.
 * ──────────────────────────────────────────────────────────────────────────────
 */

// ─── Types ────────────────────────────────────────────────────────────────────

export type SessionExecutionAbortCode =
  | "canonical_terminal_lock_acquired"
  | "stuck_session_watchdog_escalation"
  | "admin_force_fail"
  | "WATCHDOG_GHOST_TERMINATION";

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
 * Retrieve all AbortControllers for a session.
 * Returns an empty Set when no controllers are registered.
 */
export function getSessionAbortControllers(
  sessionId: number,
): Set<AbortController> {
  return _controllers.get(sessionId) ?? new Set();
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
 *
 * Accepts either a structured reason object or a plain string for backward
 * compatibility with callers that pass string reasons directly.
 *
 * INVARIANT: call only after one of these durable boundaries succeeds:
 *   1. persistTerminalTruthAtomic commits the terminal tuple; or
 *   2. the watchdog atomically claims an expired liveness lease and advances
 *      routeExecutionGeneration.
 * Aborting before either durable boundary would cancel live work without a
 * recoverable ownership record.
 */
export function abortSessionExecution(
  sessionId: number,
  reason: Omit<SessionExecutionAbortReason, "timestamp"> | string,
): number {
  const set = _controllers.get(sessionId);
  if (!set || set.size === 0) return 0;
  const fullReason: SessionExecutionAbortReason =
    typeof reason === "string"
      ? { code: "canonical_terminal_lock_acquired", source: reason, timestamp: new Date().toISOString() }
      : { ...reason, timestamp: new Date().toISOString() };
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
  if (reason !== null && typeof reason === "object" && "code" in reason) {
    const code = (reason as { code?: unknown }).code;
    if (
      code === "canonical_terminal_lock_acquired" ||
      code === "stuck_session_watchdog_escalation" ||
      code === "admin_force_fail" ||
      code === "WATCHDOG_GHOST_TERMINATION"
    ) {
      return true;
    }
  }
  if (reason instanceof Error) {
    if (reason.message === "canonical_terminal_lock_acquired") return true;
    const cause = (reason as Error & { cause?: unknown }).cause;
    if (cause !== undefined && cause !== reason) {
      return isCanonicalTerminalLockAbort(cause);
    }
    return false;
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
