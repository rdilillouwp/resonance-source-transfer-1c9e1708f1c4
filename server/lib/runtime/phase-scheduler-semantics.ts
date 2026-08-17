/**
 * Small, side-effect-free execution-scheduler semantics.
 *
 * These rules intentionally separate "may downstream reasoning continue?" from
 * "is this phase fully healthy/certifiable?". A PARTIAL phase (for example
 * phase_9b after an ECRE timeout) is terminally disposed for dependency and
 * scheduler progress, while independent degradation evidence still prevents
 * certification.
 */
export type SchedulerPhaseStatus = "passed" | "degraded" | "hardlocked" | "failed";

export interface SchedulerPhaseResultLike {
  success: boolean;
  hardlocked: boolean;
  nextPhaseIndex: number;
  completionSignal?: { status?: string } | null;
}

export function classifySchedulerPhaseResult(
  result: SchedulerPhaseResultLike,
): SchedulerPhaseStatus {
  if (result.completionSignal?.status === "PARTIAL") return "degraded";
  if (result.success) return "passed";
  if (result.hardlocked) return "hardlocked";
  return "failed";
}

export const SATISFIED_PREREQUISITE_AUDIT_ACTIONS = new Set<string>([
  "phase_degraded",
  "phase_timed_out",
  "phase_skipped_irrelevant",
  "phase_skipped_sufficiency",
  "phase_skipped_psych_irrelevant",
  "route_contamination_blocked",
  "phase_skipped_governor",
  "phase_skipped_pre_governor",
]);

export function isSatisfiedPrerequisiteAuditAction(action: string): boolean {
  return SATISFIED_PREREQUISITE_AUDIT_ACTIONS.has(action);
}

/**
 * Canonical prerequisite progress check. The awaited post-semantic
 * phase_completion_signal is the strongest scheduler receipt: PASS and PARTIAL
 * both mean the phase is disposed for dependency ordering, while PARTIAL still
 * carries degradation that blocks certification elsewhere.
 */
export function isSatisfiedPrerequisiteAuditEvent(
  event: { action?: unknown; details?: unknown },
  allowLegacyRawPhasePass = false,
): boolean {
  const action = typeof event.action === "string" ? event.action : "";
  // phase_passed is a pre-semantic validation receipt. New collective sessions
  // require the canonical attempt or post-semantic completion signal; legacy
  // sessions may opt into this fallback when no stronger durable receipt exists.
  if (allowLegacyRawPhasePass && action === "phase_passed") return true;
  if (isSatisfiedPrerequisiteAuditAction(action)) return true;
  if (action !== "phase_completion_signal" || !event.details || typeof event.details !== "object") {
    return false;
  }
  const status = (event.details as { status?: unknown }).status;
  return status === "PASS" || status === "PARTIAL";
}

export type SchedulerGroupDisposition = "continue" | "continue_with_failures" | "defer_peer";

export function classifySchedulerGroupDisposition(
  results: ReadonlyArray<{ status: SchedulerPhaseStatus; isLockContention?: boolean }>,
): SchedulerGroupDisposition {
  const hasNonLockFailure = results.some(
    (result) => result.status === "failed" && result.isLockContention !== true,
  );
  if (hasNonLockFailure) return "continue_with_failures";
  if (results.some((result) => result.isLockContention === true)) return "defer_peer";
  return "continue";
}
