  capturedGeneration: number,
  action: string,
  details: Record<string, unknown>,
  output?: string,
): Promise<void> {
  const { written } = await storage.createAuditLogIfGenerationMatches(
    sessionId,
    capturedGeneration,
    { action, details, ...(output === undefined ? {} : { output }) },
  );
  if (!written) {
    throw new SessionExecutionFenceLostError(
      sessionId,
      capturedGeneration,
      `worker-audit:${action}`,
    );
  }
}

async function persistWorkerPhaseProgress(
  sessionId: number,
  capturedGeneration: number,
  nextPhaseIndex: number,
  source: string,
): Promise<void> {
  const written = await storage.updateSessionProgressIfGenerationMatches(
    sessionId,
    capturedGeneration,
    nextPhaseIndex,
  );
  if (!written) {
    throw new SessionExecutionFenceLostError(sessionId, capturedGeneration, source);
  }
  invalidatePhaseSnapshot(sessionId);
}

async function persistCurrentPlanPhaseDisposition(
  sessionId: number,
  phaseId: string,
  disposition: import("../../storage").PhaseDispositionValue,
  capturedGeneration: number,
  source: string,
  options: {
    reason?: string | null;
    details?: import("@shared/schema").PhaseDispositionDetails;
    attemptId?: string | null;
    phaseExecutionId?: number | null;
    attemptOrdinal?: number | null;
  } = {},
): Promise<boolean> {
  const current = await storage.getSession(sessionId);
  const actualGeneration = current?.routeExecutionGeneration ?? null;
  if (actualGeneration !== capturedGeneration) {
    throw new SessionExecutionFenceLostError(
      sessionId,
      capturedGeneration,
      `phase-disposition:${source}:${phaseId}`,
    );
  }
  const ai = (current?.adaptiveIntelligence ?? null) as AdaptiveIntelligenceShape | null;
  const plan = (ai?.executionPlan ?? null) as SessionExecutionPlan | null;
  // Legacy/unplanned sessions retain their existing execution/audit behavior.
  // Required collective sessions always have a sealed execution plan before
  // phase dispatch, and finalization refuses to infer settlement without it.
  if (!plan?.planId) return false;

  const result = await storage.persistPhaseDisposition({
    sessionId,
    planId: plan.planId,
    planRevision: plan.planRevision ?? 1,
    routeExecutionGeneration: capturedGeneration,
    phaseId,
    disposition,
    source,
    reason: options.reason ?? null,
    details: options.details ?? null,
    attemptId: options.attemptId ?? null,
    phaseExecutionId: options.phaseExecutionId ?? null,
    attemptOrdinal: options.attemptOrdinal ?? null,
  });
  if (result.status === "stale_generation") {
    throw new SessionExecutionFenceLostError(
      sessionId,
      capturedGeneration,
      `phase-disposition-generation-fence:${source}:${phaseId}`,
    );
  }
  if (result.status === "stale_plan") {
    throw new Error(
      `[PHASE-DISPOSITION] Session ${sessionId} phase ${phaseId}: plan fence lost ` +
      `(expected ${result.expectedPlanId}@${result.expectedPlanRevision}, ` +
      `actual ${result.actualPlanId ?? "null"}@${result.actualPlanRevision ?? "null"})`,
    );
  }
  if (result.status === "attempt_conflict") {
    throw new Error(
      `[PHASE-DISPOSITION] Session ${sessionId} phase ${phaseId}: attempt conflict; ` +
      `canonical disposition remains ${result.canonical.disposition}`,
    );
  }
  return true;
}

async function logPhaseCompletionSignal(
  sessionId: number,
  signal: PhaseCompletionSignal,
  capturedGeneration?: number,
  explicitDisposition?: import("../../storage").PhaseDispositionValue,
): Promise<void> {
  const phaseElapsedMs = Number.isFinite(signal.started) && Number.isFinite(signal.finished)
    ? Math.max(0, signal.finished - signal.started)
    : null;
  const entry = {
    action: "phase_completion_signal",
    details: {
      ...(signal as unknown as Record<string, unknown>),
      phaseElapsedMs,
    },
  } as const;
  if (capturedGeneration === undefined) {
    await storage.createAuditLog({ sessionId, ...entry });
    return;
  }
  const disposition = explicitDisposition
    ?? (signal.status === "PASS" ? "passed"
      : signal.status === "PARTIAL" ? "degraded"
      : signal.status === "BLOCKED" ? "blocked"
      : "failed");
  await persistCurrentPlanPhaseDisposition(
    sessionId,
    signal.phaseId,
    disposition,
    capturedGeneration,
    "phase_completion_signal",
    {
      reason: signal.failureReason ?? signal.blockReason ?? null,
      details: {
        completionStatus: signal.status,
        dependencyViolation: signal.dependencyViolation === true,
        phaseElapsedMs,
      },
    },
  );
  const { written } = await storage.createAuditLogIfGenerationMatches(
    sessionId,
    capturedGeneration,
    entry,
  );
  if (!written) {
    throw new SessionExecutionFenceLostError(
      sessionId,
      capturedGeneration,
      `phase-completion-signal:${signal.phaseId}`,
    );
  }
}

async function gatherPriorSpines(
  sessionId: number,
  phases: any[],
  currentPhaseIndex: number,
  quarantinedEvidenceItemIds: Set<string> = new Set()
): Promise<Record<string, string>> {
  const priorContext: Record<string, string> = {};

  if (currentPhaseIndex === 0) return priorContext;

  const logs = await storage.getAuditLogs(sessionId);
  // Receipts carry accepted repair bytes outside audit logs (which must never
  // contain raw output). Rehydrate them by sealed scope and original hash so
  // restart/prerequisite/synthesis context uses the accepted artifact.
