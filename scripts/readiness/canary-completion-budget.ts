export const DEFAULT_CURRENT_HEAD_CANARY_PROMPT = "What is the capital of France?";

export interface CanaryCompletionBudgetAssessment {
  assessed: boolean;
  feasible: boolean;
  reason:
    | "insufficient_progress"
    | "liveness_not_fresh"
    | "route_complete"
    | "within_budget"
    | "projected_overrun";
  plannedPhaseCount: number;
  completedPhaseCount: number;
  minimumCompletedForProjection: number;
  elapsedMs: number;
  remainingWallMs: number;
  averageMsPerCompletedPhase: number | null;
  projectedRemainingMs: number | null;
  finalizationReserveMs: number;
}

/**
 * Forecasts whether an actively progressing canary can still finish before the
 * independent absolute wall-clock ceiling. The forecast only arms after at
 * least 25% of a non-trivial route has settled, avoiding conclusions from
 * startup/routing overhead or one unusually slow first phase.
 */
export function assessCanaryCompletionBudget(input: {
  elapsedMs: number;
  absoluteWallTimeoutMs: number;
  plannedPhaseCount: number;
  completedPhaseCount: number;
  livenessFresh: boolean;
  finalizationReserveMs: number;
  overrunMarginRatio?: number;
}): CanaryCompletionBudgetAssessment {
  const plannedPhaseCount = Math.max(0, Math.floor(input.plannedPhaseCount));
  const completedPhaseCount = Math.min(
    plannedPhaseCount,
    Math.max(0, Math.floor(input.completedPhaseCount)),
  );
  const elapsedMs = Math.max(0, input.elapsedMs);
  const remainingWallMs = Math.max(0, input.absoluteWallTimeoutMs - elapsedMs);
  const finalizationReserveMs = Math.max(0, input.finalizationReserveMs);
  const minimumCompletedForProjection = Math.max(3, Math.ceil(plannedPhaseCount * 0.25));
  const overrunMarginRatio = Math.max(1, input.overrunMarginRatio ?? 1.15);
  const base = {
    plannedPhaseCount,
    completedPhaseCount,
    minimumCompletedForProjection,
    elapsedMs,
    remainingWallMs,
    finalizationReserveMs,
  };

  if (!input.livenessFresh) {
    return {
      ...base,
      assessed: false,
      feasible: true,
      reason: "liveness_not_fresh",
      averageMsPerCompletedPhase: null,
      projectedRemainingMs: null,
    };
  }
  if (plannedPhaseCount > 0 && completedPhaseCount >= plannedPhaseCount) {
    const feasible = finalizationReserveMs <= remainingWallMs * overrunMarginRatio;
    return {
      ...base,
      assessed: true,
      feasible,
      reason: feasible ? "route_complete" : "projected_overrun",
      averageMsPerCompletedPhase: null,
      projectedRemainingMs: finalizationReserveMs,
    };
  }
  if (
    plannedPhaseCount <= 0 ||
    completedPhaseCount < minimumCompletedForProjection ||
    elapsedMs <= 0
  ) {
    return {
      ...base,
      assessed: false,
      feasible: true,
      reason: "insufficient_progress",
      averageMsPerCompletedPhase: null,
      projectedRemainingMs: null,
    };
  }

  const averageMsPerCompletedPhase = elapsedMs / completedPhaseCount;
  const remainingPhaseCount = plannedPhaseCount - completedPhaseCount;
  const projectedRemainingMs =
    Math.ceil(averageMsPerCompletedPhase * remainingPhaseCount) + finalizationReserveMs;
  const feasible = projectedRemainingMs <= remainingWallMs * overrunMarginRatio;
  return {
    ...base,
    assessed: true,
    feasible,
    reason: feasible ? "within_budget" : "projected_overrun",
    averageMsPerCompletedPhase,
    projectedRemainingMs,
  };
}