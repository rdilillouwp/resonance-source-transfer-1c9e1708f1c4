}

/**
 * Peer-deferral decision (test-exported mirror of the inline logic in runSessionToCompletionInner).
 * Returns true when this owner encountered lock contention and no phase failed for
 * a non-contention reason. Real progress earlier in the run does not make it safe
 * to finalize: the contended phase is now owned by a peer executor, so this owner
 * must yield instead of racing that peer's remaining work/finalization.
 *
 * A mixed non-lock failure still blocks deferral because no healthy peer handoff can
 * make a genuinely failed planned phase complete.
 */
export function _shouldDeferToPeer(
  hadLockContention: boolean,
  _hadAnyRealProgress: boolean,
  hadAnyNonLockFailure: boolean,
): boolean {
  return hadLockContention && !hadAnyNonLockFailure;
}

export async function runSessionToCompletion(
  sessionId: number,
  protocol: ProtocolDefinition,
  userInput: string,
  provider: string,
  phaseRoute: string[],
  userApiKey?: string,
  inputContentType?: "interpretive" | "factual",
  signal?: AbortSignal,
  opts?: RunToCompletionOpts,
): Promise<RunSessionToCompletionResult> {
  // Validate recovery authority before the release-plan gate, which can itself
  // persist planning state. Normal launches intentionally retain legacy behavior.
  if (opts?.expectedExecutionGeneration !== undefined) {
    const observedGeneration = await storage.getRouteExecutionGeneration(sessionId);
    if (observedGeneration !== opts.expectedExecutionGeneration) {
      return { finalized: true, hardlocked: false, phaseEvents: [] };
    }
  }
  const { ensureRequiredCollectivePlanBeforeExecution } = await import("./release-stabilization");
  const _releasePlanAuthority = await ensureRequiredCollectivePlanBeforeExecution({
    storage,
    sessionId,
    phaseRoute,
    routeProfile: (await getCachedSession(sessionId))?.routeProfile ?? null,
    source: "runSessionToCompletion_pre_execution_gate",
    expectedExecutionGeneration: opts?.expectedExecutionGeneration,
  });
  phaseRoute = [..._releasePlanAuthority.phaseIds];

  // Capture the durable execution generation before acquiring the heartbeat
  // lease. Canonical terminal persistence advances this generation atomically;
  // every subsequent heartbeat/write from this worker must match it.
  const executionGeneration = opts?.expectedExecutionGeneration ??
    await storage.getRouteExecutionGeneration(sessionId);
  if (opts?.expectedExecutionGeneration !== undefined) {
    const observedGeneration = await storage.getRouteExecutionGeneration(sessionId);
    if (observedGeneration !== executionGeneration) {
      return { finalized: true, hardlocked: false, phaseEvents: [] };
    }
  }
  const writeGenerationFencedHeartbeat = (entry: Parameters<typeof storage.createAuditLog>[0]) =>
    storage.createAuditLogIfGenerationMatches(sessionId, executionGeneration, entry);

  // Acquire a durable pre-phase liveness lease before any long execution-engine
  // preflight/DG/governor work.  The ghost watchdog observes this audit action
  // cross-process, so legitimate zero-phase work cannot be mistaken for a ghost.
  let executionHeartbeat: ExecutionHeartbeatHandle;
  try {
    executionHeartbeat = await startExecutionHeartbeat(
      sessionId,
      writeGenerationFencedHeartbeat,
      {
        source: "runSessionToCompletion",
        onLeaseLost: () => {
          abortSessionExecution(sessionId, {
            code: "canonical_terminal_lock_acquired",
            source: "execution_heartbeat_generation_fence",
          });
        },
      },
    );
  } catch (error) {
    if (error instanceof ExecutionHeartbeatLeaseLostError) {
      return { finalized: true, hardlocked: false, phaseEvents: [] };
    }
    throw error;
  }
  // The pre-phase lease is real liveness only while it remains abortable. Register
  // it before the coordinator's long preflight work so a watchdog claim stops the
  // timer immediately, even when advanceSession() has not yet created its own
  // controller.
  const prePhaseHeartbeatAbort = new AbortController();
  const stopPrePhaseHeartbeat = () => executionHeartbeat.stop();
  prePhaseHeartbeatAbort.signal.addEventListener("abort", stopPrePhaseHeartbeat, {
    once: true,
  });
  registerSessionAbortController(sessionId, prePhaseHeartbeatAbort);

  // On a fresh process, wait once (while the execution heartbeat is already
  // active) for provider probes to populate the runtime health quarantine.
  // This prevents the first several phases from each paying the full timeout
  // for a provider that the startup probe already knows is unavailable.
  if (process.env.NODE_ENV !== "test" && process.env.SKIP_INITIAL_PROVIDER_HEALTH_BARRIER !== "1") {
    try {
      const { awaitInitialProviderHealthCheck } = await import("../provider-health");
      const _healthBarrierTimeoutMs = Number(
        process.env.INITIAL_PROVIDER_HEALTH_BARRIER_MS ?? "60000",
      );
      const _healthBarrier = await awaitInitialProviderHealthCheck(
        Number.isFinite(_healthBarrierTimeoutMs) && _healthBarrierTimeoutMs > 0
          ? _healthBarrierTimeoutMs
          : 60_000,
      );
      await writeGenerationFencedHeartbeat({
        sessionId,
        action: "provider_health_barrier_completed",
        details: {
          completed: _healthBarrier.completed,
          providers: Object.fromEntries(
            Object.entries(_healthBarrier.health).map(([name, value]) => [
              name,
              { status: value.status, model: value.model, checkedAt: value.checkedAt },
            ]),
          ),
          timestamp: Date.now(),
        },
      }).catch(() => ({ written: false }));
    } catch (error) {
      console.warn(
        `[RUN-TO-COMPLETION] provider health barrier failed open for session ${sessionId}:`,
        error instanceof Error ? error.message : String(error),
      );
    }
  }

  let awaitingGroupDispatch = true;
  const callerOnGroupHeartbeat = opts?.onGroupHeartbeat;
  const heartbeatAwareOpts: RunToCompletionOpts = {
    ...(opts ?? {}),
    onGroupHeartbeat: async (groupPhaseIds: string[], firstIndex: number) => {
      // Handoff the liveness lease to the phase contract before any serial or
      // parallel member can dispatch. Keep the pre-phase lease alive until this
      // durable write succeeds so there is no zero-heartbeat transition gap.
      const heartbeatWrite = await storage.createAuditLogIfGenerationMatches(
        sessionId,
        executionGeneration,
        {
          action: "phase_heartbeat",
          details: {
            phaseIndex: firstIndex,
            phaseIds: groupPhaseIds,
            stage: "pre_group_dispatch",
            source: "runSessionToCompletion",
            timestamp: Date.now(),
          },
        },
      );
      if (!heartbeatWrite.written) {
        throw new SessionExecutionFenceLostError(
          sessionId,
          executionGeneration,
          "runSessionToCompletion.phase_heartbeat",
        );
      }

      if (awaitingGroupDispatch) {
        awaitingGroupDispatch = false;
        executionHeartbeat.stop();
      }

      // Preserve the historical non-fatal callback contract for callers.
      try {
        await callerOnGroupHeartbeat?.(groupPhaseIds, firstIndex);
      } catch (error) {
        console.warn(
          `[RUN-TO-COMPLETION] onGroupHeartbeat callback failed for session ${sessionId}:`,
          error instanceof Error ? error.message : String(error),
        );
      }
    },
  };

  try {
    // Task #765: wrap each execution attempt in a per-session AsyncLocalStorage
    // counter. A narrowly classified transient infrastructure read/stream error
    // may resume from the durable currentPhaseIndex; application/invariant errors
    // are never retried here.
    const { runWithLlmCallCounter } = await import("./providers");
    const {
      getRuntimeErrorDetails,
      isRetryableTransientInfrastructureError,
    } = await import("./transient-infrastructure-retry");
    const {
      computeCollectiveResumeIndex,
      deriveCollectivePlanExecutionSnapshotFromRecords,
      readCollectivePhasePlan,
    } = await import("./collective-plan-authority");
    const maxCoordinatorAttempts = 3;

    return await runWithLlmCallCounter(async () => {
      for (let attempt = 1; attempt <= maxCoordinatorAttempts; attempt++) {
        try {
          return await runSessionToCompletionInner(
            sessionId, protocol, userInput, provider, phaseRoute, userApiKey, inputContentType, signal, {
              ...heartbeatAwareOpts,
              // The recovery claim is immutable for the full coordinator
              // lifetime. Never let the inner loop adopt a newer owner.
              expectedExecutionGeneration: executionGeneration,
            },
          );
        } catch (error) {
          if (
            isSessionExecutionFenceLostError(error) ||
            error instanceof ExecutionHeartbeatLeaseLostError ||
            isCanonicalTerminalLockAbort(error) ||
            (signal?.aborted === true && isCanonicalTerminalLockAbort(signal.reason))
          ) {
            executionHeartbeat.stop();
            return { finalized: true, hardlocked: false, phaseEvents: [] };
          }
          const details = getRuntimeErrorDetails(error);
          const retryable = isRetryableTransientInfrastructureError(error);
          const aborted = signal?.aborted === true || details.errorClass === "AbortError";
          if (!retryable || aborted) throw error;

          const [live, executions, auditEvents] = await Promise.all([
            storage.getSession(sessionId).catch(() => null),
            storage.getPhaseExecutions(sessionId).catch(() => []),
            storage.getAuditLogs(sessionId, 5000).catch(() => []),
          ]);
          const plan = readCollectivePhasePlan(live?.adaptiveIntelligence);
          const snapshot = deriveCollectivePlanExecutionSnapshotFromRecords({
            plan,
            phaseExecutions: executions,
            auditEvents,
            failureKind: "infra",
            source: attempt < maxCoordinatorAttempts
              ? "collective_execution_coordinator_retry"
              : "collective_execution_coordinator_retry_exhausted",
            error: { ...details, source: "runSessionToCompletion" },
          });
          await storage.updateSessionAdaptiveIntelligence(sessionId, {
            collectivePlanExecution: snapshot as unknown as Record<string, unknown>,
            lastCollectiveInfraRetry: {
              attempt,
              maxAttempts: maxCoordinatorAttempts,
              ...details,
              at: new Date().toISOString(),
            },
          }, executionGeneration).catch((error) => {
            if (isSessionExecutionFenceLostError(error)) throw error;
          });

          const terminal = !!live && [
            "completed", "completed_with_errors", "failed", "hardlocked",
            "hardlocked_reviewable", "knowledge_gap",
          ].includes(live.status);
          const canResume =
            attempt < maxCoordinatorAttempts &&
            !terminal &&
            plan !== null &&
            snapshot.status !== "complete";

          if (!canResume) {
            await storage.createAuditLog({
              sessionId,
              action: "collective_plan_infra_abort",
              details: snapshot as unknown as Record<string, unknown>,
            }).catch(() => {});

            // Retry exhaustion is resolved before the route-level IIFE catch can
            // misclassify a partial execution as a generic failed run. Preserve
            // the useful phase artifact when possible, but stamp the incomplete
            // collective execution first so CPA/finalization can only publish it
            // as advisory rescue — never as full collective completion.
            if (plan && snapshot.status !== "complete") {
              await storage.updateSessionAdaptiveIntelligence(sessionId, {
                collectivePlanExecution: snapshot as unknown as Record<string, unknown>,
                collectivePlanExecutionStatus: snapshot.status,
                synthesisStatus: "skipped_with_reason",
                synthesisSkippedReason: "collective_plan_partial_infra_abort",
                synthesisMs: 0,
              }, executionGeneration).catch((error) => {
                if (isSessionExecutionFenceLostError(error)) throw error;
              });
              try {
                const { applyFinalizationGate } = await import("./finalization-gate");
                await applyFinalizationGate(sessionId, { allowModelRecovery: false });
                return {
                  finalized: true,
                  hardlocked: false,
                  partialCollectiveExecution: true,
                  phaseEvents: [],
                };
              } catch (partialGateError) {
                await storage.createAuditLog({
                  sessionId,
                  action: "collective_plan_partial_rescue_failed",
                  details: {
                    ...snapshot,
                    error: null,
                    rescueError: partialGateError instanceof Error
                      ? partialGateError.message
                      : String(partialGateError),
                  },
                }).catch(() => {});
              }
            }
            throw error;
          }

          const resumeIndex = computeCollectiveResumeIndex(
            plan.phaseIds,
            snapshot.completedPhaseIds,
          );
          const resumePersisted = await storage.updateSessionProgressIfGenerationMatches(
            sessionId,
            executionGeneration,
            resumeIndex,
          );
          if (!resumePersisted) {
            throw new SessionExecutionFenceLostError(
              sessionId,
              executionGeneration,
              "collective-execution-resume",
            );
          }
          await storage.createAuditLog({
            sessionId,
            action: "collective_plan_transient_infra_retry",
            details: {
              attempt,
              nextAttempt: attempt + 1,
              maxAttempts: maxCoordinatorAttempts,
              resumeIndex,
              completedPhaseIds: snapshot.completedPhaseIds,
              missingPhaseIds: snapshot.missingPhaseIds,
              errorClass: details.errorClass,
              errorCode: details.errorCode,
              errorMessage: details.errorMessage.slice(0, 1000),
              stackPreview: details.stackPreview,
            },
          }).catch(() => {});

          clearSessionCache(sessionId);
          invalidatePhaseSnapshot(sessionId);
          executionHeartbeat.stop();
          executionHeartbeat = await startExecutionHeartbeat(
            sessionId,
            writeGenerationFencedHeartbeat,
            {
              source: `collective_execution_resume_${attempt + 1}`,
              onLeaseLost: () => {
                abortSessionExecution(sessionId, {
                  code: "canonical_terminal_lock_acquired",
                  source: "execution_heartbeat_resume_generation_fence",
                });
              },
            },
          );
          awaitingGroupDispatch = true;
          await new Promise<void>((resolve) => setTimeout(resolve, 100 * attempt));
        }
      }
      throw new Error(`[COLLECTIVE-PLAN] Session ${sessionId}: coordinator retry loop exhausted without result`);
    });

  } finally {
    // Idempotent: clears the interval on every pre-dispatch return/throw and is
    // already stopped once first group dispatch transfers liveness ownership.
    executionHeartbeat.stop();
    prePhaseHeartbeatAbort.signal.removeEventListener("abort", stopPrePhaseHeartbeat);
    clearSessionAbortController(sessionId, prePhaseHeartbeatAbort);
  }
}

async function runSessionToCompletionInner(
  sessionId: number,
  protocol: ProtocolDefinition,
  userInput: string,
  provider: string,
  phaseRoute: string[],
  userApiKey?: string,
  inputContentType?: "interpretive" | "factual",
  signal?: AbortSignal,
  opts?: RunToCompletionOpts,
): Promise<RunSessionToCompletionResult> {
  const phaseEvents: RunSessionToCompletionPhaseEvent[] = [];

  // Task #765: organize the route into conflict-free parallel groups. Under the
