      );
      await patchAdaptiveIntelligence(sessionId, {
        collectivePlanExecutionStatus: _partialTerminalSnapshot.status,
      }).catch(() => {});
      return {
        finalized: true,
        hardlocked: false,
        partialCollectiveExecution: true,
        unexpectedStatus: finalSession.status,
        phaseEvents,
      };
    }
    return { finalized: false, hardlocked: false, unexpectedStatus: finalSession.status, phaseEvents };
  }

  // ── Lock-contention deferral guard ────────────────────────────────────────
  // Once another execution owner holds a planned phase, this owner must not race
  // it to synthesis/finalization. Prior real progress is compatible with a healthy
  // handoff; only a genuine non-lock phase failure prevents peer deferral.
  if (_shouldDeferToPeer(_hadLockContention, _hadAnyRealProgress, _hadAnyNonLockFailure)) {
    console.log(
      `[RUN-TO-COMPLETION] Session ${sessionId}: lock contention handed remaining work to a peer; ` +
      `no non-contention phase failure observed — deferring without finalization`,
    );
    clearSessionCache(sessionId);
    return { finalized: false, hardlocked: false, deferredToPeer: true, phaseEvents };
  }

  let _preSynthesisCollectiveSnapshot = await _persistCollectiveExecutionSnapshot(
    "phase_loop_before_synthesis",
  );
  if (_collectivePlanRuntime && _preSynthesisCollectiveSnapshot.status !== "complete") {
    _preSynthesisCollectiveSnapshot = await _persistCollectiveExecutionSnapshot(
      "phase_loop_incomplete_before_synthesis",
      "phase",
    );
    const _blockedBeforeSynthesis = _preSynthesisCollectiveSnapshot.blockedPhaseIds ?? [];
    const _allPlannedPhasesDisposed =
      _preSynthesisCollectiveSnapshot.missingPhaseIds.length === 0 &&
      (_preSynthesisCollectiveSnapshot.failedPhaseIds.length > 0 || _blockedBeforeSynthesis.length > 0);

    if (_allPlannedPhasesDisposed) {
      const disclosure =
        `The selected collective plan reached a terminal disposition for every perspective, ` +
        `but ${_preSynthesisCollectiveSnapshot.failedPhaseIds.length} perspective(s) failed and ` +
        `${_blockedBeforeSynthesis.length} were blocked by failed prerequisites. ` +
        `The final answer must synthesize all valid completed perspectives, identify unavailable perspectives, ` +
        `bound confidence, and remain advisory.`;
      await patchAdaptiveIntelligence(sessionId, {
        collectivePlanExecution: _preSynthesisCollectiveSnapshot as unknown as Record<string, unknown>,
        collectivePlanExecutionStatus: _preSynthesisCollectiveSnapshot.status,
        partialCollectiveSynthesis: true,
        partialCollectiveFailedPhaseIds: _preSynthesisCollectiveSnapshot.failedPhaseIds,
        partialCollectiveBlockedPhaseIds: _blockedBeforeSynthesis,
        partialCollectiveDisclosure: disclosure,
        certificationBlockedByPartialCollectiveExecution: true,
      });
      await storage.createAuditLog({
        sessionId,
        action: "partial_collective_synthesis_authorized",
        details: {
          ..._preSynthesisCollectiveSnapshot,
          blockedPhaseIds: _blockedBeforeSynthesis,
          disclosure,
          error: _preSynthesisCollectiveSnapshot.error != null
            ? JSON.stringify(_preSynthesisCollectiveSnapshot.error)
            : null,
        },
      });
    } else {
      console.error(
        `[COLLECTIVE-PLAN] Session ${sessionId}: refusing synthesis with ` +
        `${_preSynthesisCollectiveSnapshot.missingPhaseIds.length} planned phase(s) without a terminal disposition`,
      );
      await patchAdaptiveIntelligence(sessionId, {
        collectivePlanExecution: _preSynthesisCollectiveSnapshot as unknown as Record<string, unknown>,
        collectivePlanExecutionStatus: _preSynthesisCollectiveSnapshot.status,
        synthesisStatus: "skipped_with_reason",
        synthesisSkippedReason: "collective_plan_incomplete_before_synthesis",
        synthesisMs: 0,
      }).catch(() => {});
      await storage.createAuditLog({
        sessionId,
        action: "collective_plan_incomplete_before_synthesis",
        details: _preSynthesisCollectiveSnapshot as unknown as Record<string, unknown>,
      }).catch(() => {});
      try {
        const { applyFinalizationGate } = await import("./finalization-gate");
        await applyFinalizationGate(sessionId, { allowModelRecovery: false });
        return {
          finalized: true,
          hardlocked: false,
          partialCollectiveExecution: true,
          phaseEvents,
        };
      } catch (partialGateError) {
        await storage.createAuditLog({
          sessionId,
          action: "collective_plan_partial_rescue_failed",
          details: {
            ..._preSynthesisCollectiveSnapshot,
            error: null,
            source: "phase_loop_incomplete_before_synthesis",
            rescueError: partialGateError instanceof Error
              ? partialGateError.message
              : String(partialGateError),
          },
        }).catch(() => {});
        throw partialGateError;
      }
    }
  }

  const finResult = await finalizeSession(sessionId, userInput, { protocol, provider, userApiKey, foregroundCaller: true, externalSignal: signal });

  if (finResult.integrityBreached) {
    // D2 safety-net: integrity breach means unsettled phases remain (route reordering or other gap).
    // Rather than returning in_progress with no owner, force a canonical terminal state so the
    // session is resolved rather than stuck. The primary D2 fix (applyRouteAdaptation append-only)
    // prevents this from happening in normal execution; this is defense-in-depth.
    console.error(
      `[RUN-TO-COMPLETION] Session ${sessionId}: integrity breach detected — ` +
      `forcing canonical terminalization to prevent ownerless in_progress`,
    );
    void storage.createAuditLog({
      sessionId,
      action: "integrity_breach_forced_terminalization",
      details: { source: "runSessionToCompletionInner", completedPhases: Array.from(_expoCompletedPhaseIds) },
    }).catch(() => {});
    try {
      const { applyFinalizationGate } = await import("./finalization-gate");
      await applyFinalizationGate(sessionId, { allowModelRecovery: false });
    } catch (_intBrFgErr: unknown) {
      console.error(
        `[RUN-TO-COMPLETION] Session ${sessionId}: forced finalization gate failed after integrity breach — ` +
        `falling back to markSessionFailedWithRetry:`,
        _intBrFgErr instanceof Error ? _intBrFgErr.message : String(_intBrFgErr),
      );
      await storage.markSessionFailedWithRetry(
        sessionId, 0, "INTEGRITY_BREACH_RECOVERY_FAILED",
      ).catch(() => {});
    }
    return {
      finalized: true,
      hardlocked: false,
      integrityBreached: true,
      phaseEvents,
    };
  }

  // ── Expo Manager pre-publication convergence gate ──────────────────────────
  // Writes expoBlockCertification and expoDisclosedUncertainties to the AI blob
  // so the finalization gate can read them when determining certification.
  // Non-fatal: any error is caught; finalization proceeds regardless.
  if (_expoEnabled) {
    try {
      const _expoPrePubAI = (await getCachedSession(sessionId))?.adaptiveIntelligence as AdaptiveIntelligenceShape ?? {};
      const { runConvergenceGate: _expoPrePubRCG } = await import("./expo-manager");
      const _expoPrePubResult = await _expoPrePubRCG(
        sessionId,
        "pre_publication",
        _expoDynamicRoute,
        _expoCompletedPhaseIds,
        groups.length,
        _expoPrePubAI,
        _expoTier,
        0, // no budget remaining at publication point
      );
      if (_expoPrePubResult.blockCertification || _expoPrePubResult.disclosedUncertainties.length > 0) {
        await patchAdaptiveIntelligence(sessionId, {
          expoBlockCertification: _expoPrePubResult.blockCertification,
          expoDisclosedUncertainties: _expoPrePubResult.disclosedUncertainties,
        });
      }
      console.log(`[EXPO-MANAGER] Session ${sessionId}: pre-publication convergence decision=${_expoPrePubResult.decision}`);
    } catch (_expoPrePubErr) {
      console.warn(
        `[EXPO-MANAGER] Session ${sessionId}: pre-publication gate failed (non-fatal):`,
        _expoPrePubErr instanceof Error ? _expoPrePubErr.message : String(_expoPrePubErr),
      );
    }
  }

  // ── Ethics route gate ─────────────────────────────────────────────────────
  // For ethics sessions, applyFinalizationGate is skipped when finalizeSession
  // already produced a terminal state (e.g. hardlocked_reviewable from the ethics
  // quality gate). Without this guard, the gate would compute finalStatus=failed
  // and overwrite the correct hardlock, corrupting the session outcome.
  if (opts?.isEthicsRoute) {
    const _ethPost = await getCachedSession(sessionId);
    const _ethStatus = _ethPost?.status ?? "in_progress";
    if (_ethStatus !== "in_progress") {
      console.log(`[RUN-TO-COMPLETION] Session ${sessionId}: ethics route — finalizeSession produced terminal state (${_ethStatus}) — skipping applyFinalizationGate`);
      await __attribFinalize(sessionId).catch((err: unknown) => console.warn(`[PHASE-CONTROLLER] Session ${sessionId}: attribution finalize failed (non-fatal):`, err instanceof Error ? err.message : String(err)));
      return { finalized: true, hardlocked: false, ecpeSummary: finResult.ecpeSummary, phaseEvents };
    }
  }

  try {
    const { applyFinalizationGate } = await import("./finalization-gate");
    const gateResult = await applyFinalizationGate(sessionId);
    console.log(`[RUN-TO-COMPLETION] Session ${sessionId}: Finalization gate applied — finalStatus=${gateResult.finalStatus}, outputStatus=${gateResult.outputStatus}`);
  } catch (fgErr: unknown) {
    const fgMsg = fgErr instanceof Error ? fgErr.message : String(fgErr);
    console.error(`[RUN-TO-COMPLETION] Session ${sessionId}: Finalization gate failed:`, fgMsg);
  }
  // Task #1026 — diagnostic-only attribution finalize. No-op when flag OFF.
  await __attribFinalize(sessionId).catch((err: unknown) => console.warn(`[PHASE-CONTROLLER] Session ${sessionId}: attribution finalize failed (non-fatal):`, err instanceof Error ? err.message : String(err)));

  return {
    finalized: true,
    hardlocked: false,
    ecpeSummary: finResult.ecpeSummary,
    phaseEvents,
  };
}

export async function advanceSession(
  sessionId: number,
  protocol: ProtocolDefinition,
  userInput: string,
  provider: string,
  userApiKey?: string,
  inputContentType?: "interpretive" | "factual",
  imageData?: string,
  analysisType?: AnalysisTypeSelection,
  signal?: AbortSignal,
  modelOverride?: string,
  /** Task #1325E — replaces `sourceDocumentText`; retrieval is done per-phase inside the lock. */
  attachmentDocumentId?: number,
  /** Task #1325E — the original user question before any enrichment (self-correction /
   *  goal-refinement / memory-context prefixing). Used for retrieval ranking and stored
   *  as ContextAssembly.userPrompt so the assembly always references the raw question.
   *  When omitted (backward-compat callers) `userInput` is used as the fallback. */
  rawUserPrompt?: string,
  /**
   * Task #1403 / collective scheduler fix — internal-only: when set, this
   * phase index is used instead of `session.currentPhaseIndex` for phase
   * selection. The unified run-to-completion scheduler supplies it for both
   * serial and parallel group members so a blocked/stale coordinator index can
   * never cause the wrong phase to execute. External callers must not set it.
   */
  _internalGroupPhaseIndex?: number,
  /**
   * Task #1403 — internal-only: when true, the per-session DB lock is NOT
   * acquired / released. The group dispatcher holds a single lock for the
   * entire parallel group. Must never be set by external callers.
   */
  _internalSkipLock?: boolean,
  /**
   * Task #1573 — internal-only: the route index of the first phase in the
   * current parallel group. When set, the prerequisite check in
   * advanceSessionInner only scans phases BEFORE this index, skipping
   * co-group members that are being dispatched simultaneously. Safety is
   * guaranteed by computeParallelGroups + commutativeWith validation.
   * Must never be set by external callers.
   */
  _internalGroupStartIndex?: number,
  /**
   * Task #2359 — test-only injection point for concurrency tests.
   * When provided, this async callback is awaited BEFORE every authoritative
   * phase-result persistence write (cache-hit phase_passed path).  Production
   * callers must never supply this parameter; it exists only so unit tests can
   * inject a Promise barrier to deterministically trigger a generation-increment
   * race between the LLM call completing and the DB write.
   */
  _beforePhaseExecutionPersistHook?: () => Promise<void>,
): Promise<PhaseControllerResult> {
  if (!_internalSkipLock) {
    const lockAcquired = await storage.tryAcquireSessionLock(sessionId);
    if (!lockAcquired) {
      console.warn(`[LOCK-CONTENTION] Session ${sessionId}: advanceSession failed to acquire lock — another process holds it`);
      return {
        success: false,
        hardlocked: false,
        sessionComplete: false,
        nextPhaseIndex: -1,
        message: `Session ${sessionId} is already being executed by another process`,
      };
    }
  }
  // B-2 fix: register with the session abort bus so finalization-gate can
  // broadcast a cancellation signal to every in-flight advanceSession call
  // for this session via abortSessionExecution().
  const executionAbort = new AbortController();
  let upstreamAbortListener: (() => void) | null = null;
  if (signal?.aborted) {
    // Upstream already aborted before we started — propagate reason immediately.
    executionAbort.abort(signal.reason);
  } else if (signal) {
    upstreamAbortListener = () => executionAbort.abort(signal.reason);
    signal.addEventListener("abort", upstreamAbortListener, { once: true });
  }
  registerSessionAbortController(sessionId, executionAbort);

  incrementActiveSessions(sessionId);
  try {
    // Task #1186 (T001): prime per-phase snapshot ONCE inside the lock and
    // share it via AsyncLocalStorage so nested helpers can read the same
    // pinned view without re-fetching. The DB-read counter is logged on
    // exit. Snapshot is treated as read-only; writes that must be visible
    // to subsequent snapshot reads in the same pass continue to mirror
    // their patches via Object.assign (existing pattern at L5733).
    const initialSnapshot = await getCachedSession(sessionId);
    const contextGeneration =
      typeof (initialSnapshot as unknown as Record<string, unknown> | null)?.routeExecutionGeneration === "number"
        ? (initialSnapshot as unknown as { routeExecutionGeneration: number }).routeExecutionGeneration
        : null;
    return await runWithPhaseContext(sessionId, initialSnapshot ?? null, () =>
      advanceSessionInner(sessionId, protocol, userInput, provider, userApiKey, inputContentType, imageData, analysisType, executionAbort.signal, modelOverride, attachmentDocumentId, rawUserPrompt, _internalGroupPhaseIndex, _internalGroupStartIndex, _beforePhaseExecutionPersistHook),
      contextGeneration,
    );
  } finally {
    if (signal && upstreamAbortListener) {
      signal.removeEventListener("abort", upstreamAbortListener);
    }
    clearSessionAbortController(sessionId, executionAbort);
    decrementActiveSessions(sessionId);
    if (!_internalSkipLock) {
      await storage.releaseSessionLock(sessionId);
    }
  }
}

async function advanceSessionInner(
  sessionId: number,
  protocol: ProtocolDefinition,
  userInput: string,
  provider: string,
  userApiKey?: string,
  inputContentType?: "interpretive" | "factual",
  imageData?: string,
  analysisType?: AnalysisTypeSelection,
  signal?: AbortSignal,
  modelOverride?: string,
  /** Task #1325E — source document ID for per-phase chunk retrieval. */
  attachmentDocumentId?: number,
  /** Task #1325E — raw pre-enrichment prompt; see advanceSession JSDoc. */
  rawUserPrompt?: string,
  /** Internal explicit phase index selected by the run-to-completion scheduler. */
  _internalGroupPhaseIndex?: number,
  /**
   * Task #1573 — route index of the first phase in the current parallel group.
   * The prerequisite check loops only up to this index instead of currentPhaseIndex,
   * so co-group members dispatched simultaneously are not treated as missing prerequisites.
   * Safety guaranteed by computeParallelGroups + commutativeWith validation.
   */
  _internalGroupStartIndex?: number,
  /**
   * Task #2359 — test-only hook; see advanceSession JSDoc.
   * Passed through from the public wrapper unchanged.
