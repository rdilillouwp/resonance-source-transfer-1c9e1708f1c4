/**
 * Pure helpers extracted from storage.ts and routes.ts for the canonical
 * session state machine and ghost-watchdog reclassification logic.
 *
 * These are zero-dependency, side-effect-free functions so the unit suite
 * can cover them in milliseconds without a database.
 */

/**
 * Canonical, authoritative set of every terminal session status.
 *
 * This is the SINGLE source of truth referenced by:
 *   - storage.ts _TERMINAL_GUARD_STATUSES  (V2 enforcement gate)
 *   - storage.ts tryUpdateSessionStatus    (atomic status-update guard)
 *   - server/index.ts TERMINAL_STATUSES_FOR_SCAN (post-V2 null-publication scanner)
 *
 * `completed_with_errors` maps to publication_state = "advisory" and is a
 * fully terminal status. It must not be downgraded by infrastructure paths
 * (watchdogs, repair scans). The finalization-gate upgrade path
 * (completed_with_errors → delivered/certified) is canonical finalization
 * that bypasses evaluateTerminalGuard via persistCanonicalTerminalState
 * (V2 path) or legacyWriteSessionStatusColumns (legacy path), so adding
 * completed_with_errors to PROTECTED_TERMINAL_STATUSES does not block it.
 */
export const CANONICAL_TERMINAL_STATUSES = new Set<string>([
  "failed",
  "completed",
  "completed_with_errors",
  "knowledge_gap",
  "hardlocked",
  "hardlocked_reviewable",
]);

// Statuses that must NEVER be overwritten by a non-admin status update.
// Mirrors the SQL guard in storage.updateSessionStatus().
//
// `completed_with_errors` is included because it is a fully terminal advisory
// state. Infrastructure paths (watchdog, repair scripts) must not downgrade it
// to `failed`. The finalization-gate upgrade to `completed` bypasses this guard
// via canonical finalization functions (see CANONICAL_TERMINAL_STATUSES docs).
export const PROTECTED_TERMINAL_STATUSES = new Set<string>([
  "failed",
  "completed",
  "completed_with_errors",
  "hardlocked",
  "hardlocked_reviewable",
  "knowledge_gap",
]);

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
