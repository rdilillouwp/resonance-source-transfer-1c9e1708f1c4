import { isTerminalSessionStatus } from "./session-state-machine";

/**
 * Canonical durable session-liveness projection used by readiness and benchmark
 * harnesses.  Session lifetime is governed by fresh progress/heartbeat evidence,
 * never by total wall-clock runtime.
 */
export const SESSION_LIVENESS_ACTIONS = new Set<string>([
  "execution_heartbeat",
  "heartbeat",
  "phase_heartbeat",
  "phase_started",
  "phase_passed",
  "phase_completion_signal",
  "semantic_phase_rerun_triggered",
  "semantic_phase_rerun_succeeded",
  "semantic_phase_rerun_no_improvement",
  "semantic_phase_rerun_failed",
  "semantic_verification_complete",
  "semantic_verification_failed",
  "phase_9b_started",
  "phase_9b_completed",
  "phase_15b_started",
  "phase_15b_completed",
  "ecre_phase_complete",
  "quantitative_grounding_phase_completed",
  "synthesis_started",
  "synthesis_heartbeat",
  "final_synthesis_completed",
  "finalization_started",
  "finalization_heartbeat",
  "baseline_started",
  "baseline_heartbeat",
  "baseline_completed",
  "export_started",
  "export_heartbeat",
  "export_completed",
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


export type SessionLivenessState =
  | "terminal"
  | "parked_interrupted"
  | "alive_pre_phase"
  | "alive_phase_execution"
  | "alive_semantic_verification"
  | "alive_synthesis"
  | "alive_finalization"
  | "alive_recently_created"
  | "stale"
  | "unobservable";

export interface SessionLivenessEvaluation {
  state: SessionLivenessState;
  shouldTerminate: boolean;
  reason: string;
  latest: SessionLivenessSnapshot | null;
  staleAfterMs: number;
  sessionAgeMs: number;
}


function liveStateForAction(action: string): SessionLivenessState {
  if (action === "execution_heartbeat") return "alive_pre_phase";
  if (action === "phase_heartbeat" || action === "heartbeat" || action === "phase_started" || action === "phase_passed" || action === "phase_completion_signal") return "alive_phase_execution";
  if (action.startsWith("semantic_") || action === "ecre_phase_complete") return "alive_semantic_verification";
  if (
    action === "synthesis_started" ||
    action === "synthesis_heartbeat" ||
    action === "final_synthesis_completed"
  ) {
    return "alive_synthesis";
  }
  if (action.startsWith("finalization_")) return "alive_finalization";
  return "alive_phase_execution";
}

/**
 * Canonical session-liveness decision used by every runtime watchdog.
 *
 * Total wall-clock age is intentionally informational only.  A session may be
 * old and still alive; termination authority comes from stale durable liveness,
 * never from `createdAt` alone.  New sessions receive one stale-window of grace
 * before the absence of any durable liveness can be considered abandonment.
 */
export function evaluateSessionLiveness(input: {
  status?: string | null;
  sessionAgeMs: number;
  latest: SessionLivenessSnapshot | null;
  staleAfterMs: number;
}): SessionLivenessEvaluation {
  const status = input.status ?? null;
  const sessionAgeMs = Math.max(0, input.sessionAgeMs);
  const staleAfterMs = Math.max(1, input.staleAfterMs);

  // Interrupted sessions are deliberately parked until an explicit resume
  // CAS moves them back to in_progress. Stale or absent heartbeats must not
  // give a generic watchdog authority to terminalize a recoverable row.
  if (status === "interrupted") {
    return {
      state: "parked_interrupted",
      shouldTerminate: false,
      reason: "session is interrupted and awaiting an explicit resume claim",
      latest: input.latest,
      staleAfterMs,
      sessionAgeMs,
    };
  }

  if (status !== null && isTerminalSessionStatus(status)) {
    return {
      state: "terminal",
      shouldTerminate: false,
      reason: `session status ${status} is already terminal`,
      latest: input.latest,
      staleAfterMs,
      sessionAgeMs,
    };
  }

  if (input.latest !== null && input.latest.ageMs <= staleAfterMs) {
    return {
      state: liveStateForAction(input.latest.action),
      shouldTerminate: false,
      reason: `fresh ${input.latest.action} lease age=${input.latest.ageMs}ms`,
      latest: input.latest,
      staleAfterMs,
      sessionAgeMs,
    };
  }

  if (input.latest === null && sessionAgeMs <= staleAfterMs) {
    return {
      state: "alive_recently_created",
      shouldTerminate: false,
      reason: "session is still inside the initial liveness-acquisition grace window",
      latest: null,
      staleAfterMs,
      sessionAgeMs,
    };
  }

  if (input.latest === null) {
    return {
      state: "unobservable",
      shouldTerminate: true,
      reason: `no durable liveness observed within ${staleAfterMs}ms`,
      latest: null,
      staleAfterMs,
      sessionAgeMs,
    };
  }

  return {
    state: "stale",
    shouldTerminate: true,
    reason: `${input.latest.action} lease stale by ${Math.max(0, input.latest.ageMs - staleAfterMs)}ms`,
    latest: input.latest,
    staleAfterMs,
    sessionAgeMs,
  };
}
