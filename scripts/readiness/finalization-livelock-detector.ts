export interface FinalizationLivelockObservation {
  status: string | null;
  publicationState: string | null;
  synthesisStatus: string | null;
  humanEvaluationRequired: boolean;
  noUsableAnswerCode: string | null;
  collectivePlanExecutionStatus: string | null;
  completedCount: number | null;
  failedCount: number | null;
  missingCount: number | null;
  terminalStateLocked: boolean;
  finalizationClaimedBy: string | null;
  executionOwnershipState: FinalizationExecutionOwnershipState;
}

export type FinalizationExecutionOwnershipState = "active" | "quiescent" | "unknown";

export interface FinalizationExecutionOwnershipInput {
  livenessAction: string | null;
  livenessAgeMs: number | null;
  freshnessThresholdMs: number;
  finalizationClaimedBy: string | null;
  collectivePlanExecutionStatus: string | null;
  currentPhaseIndex: number | null;
  plannedPhaseCount: number | null;
}

/**
 * These owner-scoped phase-models liveness actions represent an acquired or
 * actively renewed worker/provider lease.  A stable phase count while one of
 * these signals is fresh is ordinary long-running work, never a livelock.
 */
export const ACTIVE_EXECUTION_LIVENESS_ACTIONS = new Set<string>([
  "execution_heartbeat",
  "heartbeat",
  "phase_heartbeat",
  "phase_started",
  "semantic_phase_rerun_triggered",
  "phase_9b_started",
  "phase_15b_started",
  "synthesis_started",
  "synthesis_heartbeat",
  "finalization_started",
  "finalization_heartbeat",
  "baseline_started",
  "baseline_heartbeat",
  "export_started",
  "export_heartbeat",
]);

/**
 * Positive worker-release/progress receipts.  They can establish quiescence
 * only when the authoritative plan is complete/aborted or the coordinator is
 * positioned at the final planned phase.  Unknown or absent liveness is not
 * silently treated as proof that no worker owns the run.
 */
export const QUIESCENT_EXECUTION_LIVENESS_ACTIONS = new Set<string>([
  "phase_passed",
  "phase_completion_signal",
  "semantic_phase_rerun_succeeded",
  "semantic_phase_rerun_no_improvement",
  "semantic_phase_rerun_failed",
  "semantic_verification_complete",
  "semantic_verification_failed",
  "phase_9b_completed",
  "phase_15b_completed",
  "ecre_phase_complete",
  "quantitative_grounding_phase_completed",
  "final_synthesis_completed",
  "baseline_completed",
  "export_completed",
]);

export function deriveFinalizationExecutionOwnership(
  input: FinalizationExecutionOwnershipInput,
): FinalizationExecutionOwnershipState {
  if (typeof input.finalizationClaimedBy === "string" && input.finalizationClaimedBy.trim().length > 0) {
    return "active";
  }

  const fresh =
    input.livenessAgeMs !== null &&
    Number.isFinite(input.livenessAgeMs) &&
    input.livenessAgeMs >= 0 &&
    input.livenessAgeMs <= Math.max(1, input.freshnessThresholdMs);
  if (fresh && input.livenessAction !== null && ACTIVE_EXECUTION_LIVENESS_ACTIONS.has(input.livenessAction)) {
    return "active";
  }

  if (input.livenessAction === null || !QUIESCENT_EXECUTION_LIVENESS_ACTIONS.has(input.livenessAction)) {
    return "unknown";
  }

  const planTerminal = ["complete", "partial_infra_abort", "partial_phase_failure"]
    .includes(input.collectivePlanExecutionStatus ?? "");
  const atFinalPlannedPhase =
    input.currentPhaseIndex !== null &&
    input.plannedPhaseCount !== null &&
    Number.isInteger(input.currentPhaseIndex) &&
    Number.isInteger(input.plannedPhaseCount) &&
    input.plannedPhaseCount > 0 &&
    input.currentPhaseIndex >= input.plannedPhaseCount - 1;

  return planTerminal || atFinalPlannedPhase ? "quiescent" : "unknown";
}

export interface FinalizationLivelockState {
  fingerprint: string | null;
  firstObservedAtMs: number | null;
  observationCount: number;
}

export interface FinalizationLivelockResult extends FinalizationLivelockState {
  liveLock: boolean;
  unchangedForMs: number;
}

export function createFinalizationLivelockState(): FinalizationLivelockState {
  return { fingerprint: null, firstObservedAtMs: null, observationCount: 0 };
}

export function finalizationObservationFingerprint(obs: FinalizationLivelockObservation): string {
  return JSON.stringify({
    status: obs.status,
    publicationState: obs.publicationState,
    synthesisStatus: obs.synthesisStatus,
    humanEvaluationRequired: obs.humanEvaluationRequired,
    noUsableAnswerCode: obs.noUsableAnswerCode,
    collectivePlanExecutionStatus: obs.collectivePlanExecutionStatus,
    completedCount: obs.completedCount,
    failedCount: obs.failedCount,
    missingCount: obs.missingCount,
    terminalStateLocked: obs.terminalStateLocked,
    finalizationClaimedBy: obs.finalizationClaimedBy,
    executionOwnershipState: obs.executionOwnershipState,
  });
}

/**
 * Detect an unchanged terminalization tuple rather than using total session age.
 * It arms only after owner-scoped evidence affirmatively says execution is
 * quiescent. Stable accounting alone is insufficient: counts legitimately stay
 * unchanged throughout a long provider call while phase heartbeats continue.
 */
export function observeFinalizationLivelock(
  state: FinalizationLivelockState,
  observation: FinalizationLivelockObservation,
  nowMs: number,
  thresholdMs: number,
  minimumObservations: number,
): FinalizationLivelockResult {
  const terminal = ["certified", "advisory", "withheld", "failed"].includes(observation.publicationState ?? "") || observation.terminalStateLocked;
  const finalizationRelevant =
    !terminal &&
    observation.executionOwnershipState === "quiescent" &&
    ["in_progress", "finalizing"].includes(observation.status ?? "") &&
    (
      (observation.missingCount !== null && observation.missingCount > 0) ||
      (
        observation.missingCount === 0 &&
        (
          observation.humanEvaluationRequired ||
          ["failed", "skipped_with_reason", "completed"].includes(observation.synthesisStatus ?? "") ||
          observation.noUsableAnswerCode === "NO_VIABLE_PHASE_CANDIDATES"
        )
      )
    );

  if (!finalizationRelevant) {
    return { fingerprint: null, firstObservedAtMs: null, observationCount: 0, liveLock: false, unchangedForMs: 0 };
  }

  const fingerprint = finalizationObservationFingerprint(observation);
  if (state.fingerprint !== fingerprint || state.firstObservedAtMs === null) {
    return { fingerprint, firstObservedAtMs: nowMs, observationCount: 1, liveLock: false, unchangedForMs: 0 };
  }

  const observationCount = state.observationCount + 1;
  const unchangedForMs = Math.max(0, nowMs - state.firstObservedAtMs);
  return {
    fingerprint,
    firstObservedAtMs: state.firstObservedAtMs,
    observationCount,
    unchangedForMs,
    liveLock: observationCount >= minimumObservations && unchangedForMs >= thresholdMs,
  };
}
