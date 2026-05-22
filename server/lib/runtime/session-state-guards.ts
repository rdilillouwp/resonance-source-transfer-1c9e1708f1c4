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
 *   - execution_pipeline_stalled: has input but no phase exec/heartbeat
 *     and is older than the stall threshold (default 60s).
 */
export function classifyGhostInProgress(opts: {
  hasSessionInput: boolean;
  phaseExecutionCount: number;
  hasHeartbeat: boolean;
  sessionAgeMs: number;
  stallThresholdMs?: number;
}): "no_input_recorded" | "execution_pipeline_stalled" | null {
  if (!opts.hasSessionInput) return "no_input_recorded";
  const threshold = opts.stallThresholdMs ?? 60_000;
  if (
    opts.sessionAgeMs > threshold &&
    opts.phaseExecutionCount === 0 &&
    !opts.hasHeartbeat
  ) {
    return "execution_pipeline_stalled";
  }
  return null;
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
