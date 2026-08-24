import { getLatestSessionLiveness } from "./session-liveness";

export type InterruptedRecoveryAction = "resume" | "restart_fresh" | "skip";

export interface InterruptedRecoverySession {
  executionVersion?: string | null;
  protocolVersion?: string | null;
}

export interface InterruptedRecoveryAudit {
  action: string;
  createdAt?: Date | string | null;
}

/**
 * The admission policy for every owner of an interrupted execution.  In
 * particular, this is deliberately independent of the caller's requested
 * mode: an operator button is not a lease and must not discard a valid
 * generation-scoped checkpoint.
 */
export function classifyInterruptedRecovery(
  session: InterruptedRecoverySession,
  logs: readonly InterruptedRecoveryAudit[],
  versions: { execution: string; protocol: string },
  options: { now?: number; staleAfterMs?: number; retryAnomalyThreshold?: number } = {},
): { action: InterruptedRecoveryAction; reason: string; trustedCheckpoint: boolean } {
  const retryAnomalyThreshold = options.retryAnomalyThreshold ?? 5;
  const staleAfterMs = options.staleAfterMs ?? 60 * 60 * 1000;
  const retries = logs.filter((log) => log.action === "phase_retried").length;
  if (retries > retryAnomalyThreshold) {
    return { action: "skip", reason: `retry_count_anomaly:${retries}`, trustedCheckpoint: false };
  }

  const executionDrift = !!session.executionVersion && session.executionVersion !== versions.execution;
  const protocolDrift = !!session.protocolVersion && session.protocolVersion !== versions.protocol;
  if (executionDrift || protocolDrift) {
    return {
      action: "restart_fresh",
      reason: `version_drift:exec=${session.executionVersion ?? "null"}->${versions.execution},proto=${session.protocolVersion ?? "null"}->${versions.protocol}`,
      trustedCheckpoint: false,
    };
  }

  const latest = getLatestSessionLiveness(logs, options.now ?? Date.now());
  if (!latest) {
    return { action: "skip", reason: "liveness_unavailable:legacy_or_missing", trustedCheckpoint: false };
  }
  if (latest.ageMs <= staleAfterMs) {
    return { action: "skip", reason: `liveness_fresh:${latest.action}:${latest.ageMs}ms`, trustedCheckpoint: false };
  }

  // These are durable receipts, not a UI cursor or an optimistic attempt
  // record.  Semantic-repair completion is intentionally retained: it is
  // accepted evidence for resuming the enclosing phase.
  const trustedCheckpoint = logs.some((log) =>
    log.action === "phase_passed" ||
    log.action === "phase_completion_signal" ||
    log.action === "semantic_phase_rerun_succeeded" ||
    log.action === "ecre_phase_complete",
  );
  return {
    action: trustedCheckpoint ? "resume" : "restart_fresh",
    reason: `liveness_stale:${latest.action}:${latest.ageMs}ms;checkpoint=${trustedCheckpoint ? "trusted" : "unavailable"}`,
    trustedCheckpoint,
  };
}