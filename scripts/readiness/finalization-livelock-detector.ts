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
  });
}

/**
 * Detect an unchanged terminalization tuple rather than using total session age.
 * The detector activates only after all selected phase work is terminally
 * disposed and the runtime is waiting in synthesis/finalization/human review.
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
    ["in_progress", "finalizing"].includes(observation.status ?? "") &&
    observation.missingCount === 0 &&
    (
      observation.humanEvaluationRequired ||
      ["failed", "skipped_with_reason", "completed"].includes(observation.synthesisStatus ?? "") ||
      observation.noUsableAnswerCode === "NO_VIABLE_PHASE_CANDIDATES"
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
