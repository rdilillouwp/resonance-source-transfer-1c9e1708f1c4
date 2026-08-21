/**
 * Pure helpers extracted from storage.ts and routes.ts for the canonical
 * session state machine and ghost-watchdog reclassification logic.
 *
 * These are zero-dependency, side-effect-free functions so the unit suite
 * can cover them in milliseconds without a database.
 */

import { PROTECTED_TERMINAL_STATUS_SET, TERMINAL_GUARD_STATUS_SET } from "./status-taxonomy";

/**
 * Canonical, authoritative set of every terminal session status.
 * Source of truth: server/lib/runtime/status-taxonomy.ts — Tasks #1639, #1645.
 * Exported as CANONICAL_TERMINAL_STATUSES for backward compatibility with callers
 * introduced in Task #1639; backed by TERMINAL_GUARD_STATUS_SET from the taxonomy.
 */
export const CANONICAL_TERMINAL_STATUSES: Set<string> = TERMINAL_GUARD_STATUS_SET;

// Statuses that must NEVER be overwritten by a non-admin status update.
// Mirrors the SQL guard in storage.updateSessionStatus().
// `completed_with_errors` IS included — Task #1639 superseded the prior
// exclusion (Tasks #834, #1645). A canonically committed advisory outcome
// must not be downgraded by watchdog or infrastructure paths.
// Source of truth: server/lib/runtime/status-taxonomy.ts — Tasks #1639, #1645.
export const PROTECTED_TERMINAL_STATUSES: Set<string> = PROTECTED_TERMINAL_STATUS_SET;

// Targets that should never overwrite an existing terminal status without
// an admin override. Matches the runtime guard sets in storage.ts.
export const NON_TERMINAL_TARGETS = new Set<string>([
  "in_progress",
  "running",
  "finalizing",
  "completed_with_errors",
]);

export interface TerminalGuardResult {
  updated: boolean;
  reason?: string;
}

/**
 * Returns whether a status transition from `current` to `target` is blocked
 * by the terminal-state immutability guard. When blocked, returns a
 * structured `{ updated: false, reason }` describing why.
 */
export function evaluateTerminalGuard(
  current: string,
  target: string,
  opts: { adminOverride?: boolean } = {},
): TerminalGuardResult {
  if (opts.adminOverride) {
    return { updated: true };
  }
  if (PROTECTED_TERMINAL_STATUSES.has(current)) {
    if (NON_TERMINAL_TARGETS.has(target)) {
      return {
        updated: false,
        reason: `Blocked status transition ${current} → ${target} (atomic guard — terminal state is immutable)`,
      };
    }
    if (target === "failed") {
      return {
        updated: false,
        reason: `Blocked failed transition: current status '${current}' is a protected terminal state.`,
      };
    }
  }
  return { updated: true };
}

/**
 * Ghost-watchdog reclassification predicate for sessions with a `completed`
 * status. A completed session is reclassified ONLY when it has no
 * session_input audit row AND no recorded phase executions. A normal
 * completed session is never re-scanned.
 */
export function shouldReclassifyCompletedAsGhost(opts: {
  hasSessionInput: boolean;
  phaseExecutionCount: number;
}): boolean {
  return !opts.hasSessionInput && opts.phaseExecutionCount === 0;
}

/**
 * Ghost-watchdog reclassification predicate for `in_progress` sessions.
 * Two failure modes:
 *   - no_input_recorded: session has no session_input audit log
 *   - execution_pipeline_stalled: has input, zero phase executions, is older
 *     than the stall threshold, and has no fresh durable liveness heartbeat.
 *
 * A heartbeat is a lease, not a permanent exemption: a historical heartbeat
 * only protects the session while its age remains within the threshold.
 */
export function classifyGhostInProgress(opts: {
  hasSessionInput: boolean;
  phaseExecutionCount: number;
  mostRecentHeartbeatAgeMs: number | null;
  sessionAgeMs: number;
  stallThresholdMs?: number;
}): "no_input_recorded" | "execution_pipeline_stalled" | null {
  if (!opts.hasSessionInput) return "no_input_recorded";
  if (opts.phaseExecutionCount > 0) return null;

  const threshold = opts.stallThresholdMs ?? 120_000;
  if (opts.sessionAgeMs <= threshold) return null;

  if (
    opts.mostRecentHeartbeatAgeMs === null ||
    opts.mostRecentHeartbeatAgeMs > threshold
  ) {
    return "execution_pipeline_stalled";
  }

  return null;
}

/**
 * Determines whether the no-progress watchdog may recover a phase-0 session.
 *
 * A fresh heartbeat is only a renewable execution lease. It proves that an
 * executor process can still write, but does not by itself prove a phase worker
 * ever began. A durable executing/retrying/running phase record is the proof
 * that a real phase attempt started, and fresh liveness continues to protect
 * that provider work. A timer-only pre-phase lease must not preserve an
 * abandoned session forever.
 */
export function shouldRecoverNoPhaseProgress(opts: {
  currentPhaseIndex: number | null | undefined;
  sessionAgeMs: number;
  timeoutMs: number;
  hasFreshLiveness: boolean;
  hasDurablePhaseAttempt: boolean;
}): boolean {
  if ((opts.currentPhaseIndex ?? 0) !== 0) return false;
  if (opts.sessionAgeMs <= opts.timeoutMs) return false;

  return !opts.hasFreshLiveness || !opts.hasDurablePhaseAttempt;
}

/**
 * Ghost-watchdog reclassification predicate for mid-run stalls.
 *
 * A session is `mid_run_stalled` when ALL of these are true:
 *   1. It has started executing phases (phaseExecutionCount > 0) — so it is
 *      NOT covered by the `execution_pipeline_stalled` path above.
 *   2. It has NOT completed all expected phases (phaseExecutionCount < routePhaseCount).
 *   3. Its most-recent `phase_heartbeat` is older than the stall threshold —
 *      meaning no liveness signal has been emitted for that long, indicating
 *      an LLM API call or other async operation has hung between phases.
 *
 * Returns false when `mostRecentHeartbeatAgeMs` is null (no heartbeat to
 * assess), when phaseExecutionCount === 0 (handled by execution_pipeline_stalled),
 * or when routePhaseCount is unknown/zero (cannot determine completion).
 *
 * Default stall threshold: 120 s (matches the execution_pipeline_stalled threshold).
 */
export function classifyMidRunStalled(opts: {
  phaseExecutionCount: number;
  routePhaseCount: number;
  mostRecentHeartbeatAgeMs: number | null;
  stallThresholdMs?: number;
}): boolean {
  if (opts.phaseExecutionCount === 0) return false;
  if (opts.routePhaseCount <= 0) return false;
  if (opts.phaseExecutionCount >= opts.routePhaseCount) return false;
  if (opts.mostRecentHeartbeatAgeMs === null) return false;
  const threshold = opts.stallThresholdMs ?? 120_000;
  return opts.mostRecentHeartbeatAgeMs > threshold;
}

/**
 * Minimal audit-log row shape needed by computeHeartbeatAgeMs.
 * Using a structural interface keeps this module zero-dependency
 * (no import from shared/schema.ts) and unit-testable.
 */
export interface HeartbeatLogEntry {
  action: string;
  createdAt: string | Date;
}

/**
 * Given any ordering of audit-log rows, returns the age in milliseconds of the
 * newest durable execution heartbeat relative to `nowMs`.
 *
 * Recognized liveness actions:
 *   - execution_heartbeat: pre-phase execution lease
 *   - phase_heartbeat: phase/group execution lease
 *   - heartbeat: legacy phase liveness action
 *
 * Invalid timestamps are ignored.  Returns `null` when no valid matching
 * heartbeat exists.  The result is clamped to zero if a clock-skewed timestamp
 * is slightly in the future.
 */
export function computeHeartbeatAgeMs(
  logs: HeartbeatLogEntry[],
  nowMs: number,
): number | null {
  let newestTimestampMs: number | null = null;

  for (const log of logs) {
    if (
      log.action !== "execution_heartbeat" &&
      log.action !== "phase_heartbeat" &&
      log.action !== "heartbeat"
    ) {
      continue;
    }

    const timestampMs = log.createdAt instanceof Date
      ? log.createdAt.getTime()
      : new Date(log.createdAt).getTime();
    if (!Number.isFinite(timestampMs)) continue;

    if (newestTimestampMs === null || timestampMs > newestTimestampMs) {
      newestTimestampMs = timestampMs;
    }
  }

  if (newestTimestampMs === null) return null;
  return Math.max(0, nowMs - newestTimestampMs);
}

export interface CompletionInvariantViolation {
  field: string;
  reason: string;
}

/**
 * Validates that a session being persisted as `completed` (or
 * `completed_with_errors`) carries the canonical baseline output. The
 * standardOutput field is the persistence contract anchor — a session
 * cannot be considered completed without it.
 */
export function validateCompletionInvariants(snapshot: {
  status: string;
  standardOutput?: string | null;
  synthesizedOutput?: string | null;
}): CompletionInvariantViolation[] {
  const violations: CompletionInvariantViolation[] = [];
  const isCompletedClass =
    snapshot.status === "completed" ||
    snapshot.status === "completed_with_errors";
  if (!isCompletedClass) return violations;

  const std = (snapshot.standardOutput ?? "").trim();
  if (std.length === 0) {
    violations.push({
      field: "standardOutput",
      reason: `Session cannot be saved as ${snapshot.status} without standardOutput (baseline contract anchor)`,
    });
  }
  return violations;
}
