/**
 * Canonical durable session-liveness projection used by readiness and benchmark
 * harnesses.  Session lifetime is governed by fresh progress/heartbeat evidence,
 * never by total wall-clock runtime.
 */
export const SESSION_LIVENESS_ACTIONS = new Set<string>([
  "execution_heartbeat",
  "heartbeat",
  "phase_heartbeat",
  "synthesis_started",
  "synthesis_heartbeat",
  "final_synthesis_completed",
  "finalization_started",
  "finalization_heartbeat",
]);

export interface SessionLivenessLogLike {
  action?: unknown;
  createdAt?: unknown;
}

export interface SessionLivenessSnapshot {
  action: string;
  at: string;
  ageMs: number;
}

function timestampMs(value: unknown): number | null {
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof value === "string" || typeof value === "number") {
    const ms = new Date(value).getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  return null;
}

/**
 * Returns the newest durable liveness signal regardless of input ordering.
 * Invalid timestamps and unrelated audit actions are ignored.
 */
export function getLatestSessionLiveness(
  logs: readonly SessionLivenessLogLike[],
  nowMs = Date.now(),
): SessionLivenessSnapshot | null {
  let latestAction: string | null = null;
  let latestMs = Number.NEGATIVE_INFINITY;

  for (const log of logs) {
    if (typeof log.action !== "string" || !SESSION_LIVENESS_ACTIONS.has(log.action)) continue;
    const ms = timestampMs(log.createdAt);
    if (ms === null || ms <= latestMs) continue;
    latestMs = ms;
    latestAction = log.action;
  }

  if (latestAction === null || !Number.isFinite(latestMs)) return null;
  return {
    action: latestAction,
    at: new Date(latestMs).toISOString(),
    ageMs: Math.max(0, nowMs - latestMs),
  };
}

export function isSessionLivenessFresh(
  liveness: SessionLivenessSnapshot | null,
  staleAfterMs: number,
): boolean {
  return liveness !== null && liveness.ageMs <= staleAfterMs;
}
