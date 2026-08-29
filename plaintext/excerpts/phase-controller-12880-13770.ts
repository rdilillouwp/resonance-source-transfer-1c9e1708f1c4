  // same group more than once, so a route position cannot identify a launch.
  let _dependencyLaunchAttempt = 0;

  const _rebuildPendingSchedulerFrontier = (): void => {
    const pendingGroups = rebuildPendingPhaseGroups({
      phaseRoute: _expoDynamicRoute,
      disposedPhaseIds: _disposedPhaseIds,
      prerequisitePhaseIds: _prerequisites,
    });
    const replacementStart = _activeGroupQueueIndex + 1;
    groups.splice(replacementStart, groups.length - replacementStart, ...pendingGroups);
  };

  if (_expoEnabled) {
    const _expoInitAI = (_sessionAtLoopStart?.adaptiveIntelligence as AdaptiveIntelligenceShape) ?? {};
    await import("./expo-manager").then(({ initExpoCaseFile: _fn }) =>
      _fn(sessionId, phaseRoute, _expoInitAI)
    ).catch((_ei: unknown) => {
      console.warn(`[EXPO-MANAGER] Session ${sessionId}: init failed (non-fatal):`,
        _ei instanceof Error ? _ei.message : String(_ei));
    });
  }

  // ── Lock-contention tracking ─────────────────────────────────────────────────
  // Detect the "ALL phases lock-contended, zero progress, zero non-lock failures"
  // case so we can skip finalization and return deferredToPeer=true instead of
  // racing the peer loop.
  let _hadAnyRealProgress = false;     // set true when any phase passes
  let _hadLockContention = false;      // set true when any phase sees nextPhaseIndex=-1
  let _hadAnyNonLockFailure = false;   // set true when any phase fails for a non-contention reason (dep-violation etc.)

  for (let _groupQueueIndex = 0; _groupQueueIndex < groups.length; _groupQueueIndex++) {
    _activeGroupQueueIndex = _groupQueueIndex;
    const group = groups[_groupQueueIndex];
    // Task #1403 CR fix: capture _groupRouteStart BEFORE incrementing
    // _cumulativePhaseCount.  This is the deterministic route offset of the
    // first phase in this group and is used as groupStartIndex below.
    const _groupRouteStart = _cumulativePhaseCount;
    const _groupCumulativeEnd = _cumulativePhaseCount + group.length;
    const _groupDurablyComplete = group.every((phaseId) => _durablyCompletedPhaseIds.has(phaseId));
    if (_groupCumulativeEnd <= _basePhaseIndex && (!_collectivePlanRuntime || _groupDurablyComplete)) {
      // Legacy sessions may still use currentPhaseIndex as their resume receipt.
      // Collective-plan sessions are stricter: an advanced/stale coordinator index
      // can never skip a phase without durable canonical completion evidence.
      if (_expoEnabled) {
        for (const _skipPid of group) _expoCompletedPhaseIds.add(_skipPid);
      }
      for (const _skipPid of group) _disposedPhaseIds.add(_skipPid);
      _expoGroupsDoneCount++;
      _cumulativePhaseCount = _groupCumulativeEnd;
      continue;
    }
    _cumulativePhaseCount = _groupCumulativeEnd;

    let currentSession;
    try {
      currentSession = await _readExecutionSession(`phase_group_start:${group[0] ?? "unknown"}`);
    } catch (error) {
      await _persistCollectiveInfraAbort(`phase_group_start:${group[0] ?? "unknown"}`, error);
      throw error;
    }
    if (
      !currentSession ||
      currentSession.status === "hardlocked" ||
      currentSession.status === "hardlocked_reviewable" ||
      currentSession.status === "completed" ||
      currentSession.status === "completed_with_errors" ||
      currentSession.status === "failed" ||
      currentSession.status === "knowledge_gap"
    ) {
      break;
    }

    // Task #1403 CR fix: groupStartIndex is the deterministic route offset,
    // not session.currentPhaseIndex.  Reading currentPhaseIndex from the DB
    // causes index drift on resumed sessions: if a previous run completed
    // some but not all phases of this group (partial-group failure), the DB
    // value is mid-group rather than group-start, mapping group[0] to the
    // wrong protocol phase and corrupting downstream phase execution.
    const groupStartIndex = _groupRouteStart;

    // Resume authority differs by session generation:
    //   - collective-plan sessions use durable canonical completion receipts;
    //     currentPhaseIndex is only a coordinator hint and may be stale/ahead.
    //   - legacy/unplanned sessions retain the historical index-based fallback.
    // This prevents a coordinator write from silently skipping a planned phase
    // after an infrastructure fault or mixed parallel-group result.
    const _firstUnexecutedK = Math.max(0, _basePhaseIndex - _groupRouteStart);
    const _indexEligibleGroup = _collectivePlanRuntime
      ? group
      : (_firstUnexecutedK > 0 ? group.slice(_firstUnexecutedK) : group);
    const _effectiveGroup = _indexEligibleGroup.filter(
      (phaseId) => !_durablyCompletedPhaseIds.has(phaseId),
    );
    const _effectiveGroupStart = _effectiveGroup.length > 0
      ? _groupRouteStart + group.indexOf(_effectiveGroup[0])
      : _groupRouteStart + (_collectivePlanRuntime ? group.length : _firstUnexecutedK);
    if (_effectiveGroup.length === 0) {
      // Durable completion receipts outrank a stale coordinator index. Keep
      // Expo's completed set aligned with those receipts on coordinator retry.
      if (_expoEnabled) {
        for (const _skipPid of group) {
          if (_durablyCompletedPhaseIds.has(_skipPid)) _expoCompletedPhaseIds.add(_skipPid);
        }
      }
      for (const _skipPid of group) {
        if (_durablyCompletedPhaseIds.has(_skipPid)) _disposedPhaseIds.add(_skipPid);
      }
      _expoGroupsDoneCount++;
      continue;
    }

    // ─── Task #1403 — Parallel group dispatch ────────────────────────────────
    // When a group has multiple phases AND the kill switch is off, we:
    //   1. Acquire the session lock once for the whole group.
    //   2. Dispatch each phase concurrently via advanceSession with
    //      _internalSkipLock=true and an explicit _internalGroupPhaseIndex.
    //   3. Group members never write currentPhaseIndex individually; the group
    //      coordinator advances it once only after every member is durably
    //      passed/degraded. A failed member leaves the coordinator index in place.
    //   4. Release the session lock after Promise.all/serial-tail work resolves.
    //   5. Record telemetry in adaptiveIntelligence.parallelGroupsUsed.
    // If the kill switch is active or group.length === 1 we fall through to
    // the existing serial path below (no behaviour change).
    // ─────────────────────────────────────────────────────────────────────────
    // Read kill switch at dispatch time (not module load) so env changes take
    // effect without a restart — consistent with the routes.ts IIFE path.
    const _disableParallel = process.env.DISABLE_PARALLEL_PHASE_GROUPS === "true"
      || process.env.DISABLE_PARALLEL_PHASE_GROUPS === "1";
    // Use _effectiveGroup.length (not group.length) so a partial-group resume
    // that leaves only 1 remaining member falls through to the serial path.
    // A group annotation alone is not authority to overlap: every consumer of
    // cognitive state must see the atomic cognitive commit from this captured
    // generation.  Absence/ambiguity intentionally selects the existing serial
    // path, preserving provider admission, fences, and cancellation behavior.
    // Re-read immediately before dispatch.  The loop-start AI blob is only a
    // scheduling hint and may belong to a replaced execution generation.
    const _dispatchSnapshot = await _readExecutionSession(
      `dependency_snapshot:${_effectiveGroup[0] ?? "unknown"}`,
    );
    const _dispatchGeneration = typeof (_dispatchSnapshot as Record<string, unknown> | null)
      ?.routeExecutionGeneration === "number"
      ? ((_dispatchSnapshot as Record<string, unknown>).routeExecutionGeneration as number)
      : -1;
    const _dispatchCognitive = ((_dispatchSnapshot?.adaptiveIntelligence as AdaptiveIntelligenceShape | null)
      ?.cognitiveModelingResult ?? null) as Record<string, unknown> | null;
    const _commit = _dispatchCognitive?.artifactCommit as Record<string, unknown> | undefined;
    const _commitGeneration = typeof _commit?.generation === "number" ? _commit.generation : -1;
    const _commitStatus = _dispatchCognitive?.status === "complete" && _commit?.disposition === "committed"
      ? "committed" as const
      : _dispatchCognitive?.status === "timed_out" ? "timed_out" as const
      : _dispatchCognitive?.status === "failed" ? "failed" as const
      : _dispatchCognitive?.cognitiveTier === "bypass" ? "bypassed" as const
      : "missing" as const;
    const _artifactReceipts = Object.fromEntries([
      "cognitive.problemModel", "cognitive.hypotheses", "cognitive.adversarial",
      "cognitive.uncertaintyMap", "cognitive.knowledgeConfidence",
      "cognitive.evidenceGrounding", "cognitive.consequenceSimulation",
    ].map((node) => [node, {
      generation: _commitGeneration,
      status: _commitStatus,
      immutable: _commitStatus === "committed",
    }])) as Partial<Record<import("./phase-dependency-map").DependencyNode,
      import("./phase-dependency-map").DependencyArtifactReceipt>>;
    const _dependencyTickets = createDependencyReadyTickets({
      phaseIds: _effectiveGroup,
      capturedGeneration: _coordinatorGeneration,
      cognitiveArtifactStates: {},
      artifactReceipts: _artifactReceipts,
      prerequisitePhaseIds: _prerequisites,
    });
    let _dependenciesReady = _dispatchGeneration === _coordinatorGeneration &&
      _dependencyTickets.every((ticket) => ticket.ready);
    // Receipt persistence is an authorization boundary, not best-effort
    // telemetry.  A failed/fenced write must choose the existing serial path.
    const _ticketAttempt = ++_dependencyLaunchAttempt;
    const _ticketPrefix = `${_coordinatorGeneration}:${_ticketAttempt}:${_effectiveGroup.join(",")}`;
    const _persistedTickets = createPersistedDependencyReadyTickets({
      ticketPrefix: _ticketPrefix,
      generation: _coordinatorGeneration,
      attempt: _ticketAttempt,
      tickets: _dependencyTickets,
      groupPhaseIds: _effectiveGroup,
      prerequisitePhaseIds: _prerequisites,
      artifactReceipts: _artifactReceipts,
    });
    try {
      for (const ticket of _persistedTickets) {
        const receipt = await storage.createAuditLogIfGenerationMatches(sessionId, _coordinatorGeneration, {
          action: "dependency_ready_ticket",
          details: { ...ticket },
        });
        if (!receipt.written) throw new Error("generation_fenced_ticket_write");
      }
    } catch {
      _dependenciesReady = false;
    }
    let useParallel = !_disableParallel && _effectiveGroup.length > 1 && _dependenciesReady;
    const _dependencyReceiptId = `dependency_ready:${_coordinatorGeneration}:${_ticketAttempt}`;
    void storage.createAuditLogIfGenerationMatches(sessionId, _coordinatorGeneration, {
      action: "runtime_timing",
      details: {
        receiptId: _dependencyReceiptId,
        causalParentReceiptIds: [],
        dimension: "dependency_ready",
        startMs: Date.now(),
        endMs: Date.now(),
        generation: _coordinatorGeneration,
        snapshotGeneration: _dispatchGeneration,
        ready: _dependenciesReady,
        ticketCount: _dependencyTickets.length,
      },
    }).catch(() => {});

    // ── Pre-dispatch heartbeat + decision-override guard ─────────────────────
    // This MUST run before both the parallel and serial paths.  In particular,
    // no Promise.all/advanceSession call may start before the guard has had the
    // opportunity to abort/restart the group.
    if (opts) {
      if (opts.onGroupHeartbeat) {
        await opts.onGroupHeartbeat(_effectiveGroup, _effectiveGroupStart);
      }
      if (opts.prePhaseGuard) {
        for (let _pgK = 0; _pgK < _effectiveGroup.length; _pgK++) {
        const _pgPhaseId = _effectiveGroup[_pgK];
        const _pgDecision = await opts.prePhaseGuard(
          _pgPhaseId,
          _effectiveGroupStart + _pgK,
        ).catch(() => "continue" as const);
        if (_pgDecision === "abort") {
          clearSessionCache(sessionId);
          return {
            finalized: false,
            hardlocked: true,
            hardlockReason: `prePhaseGuard aborted ${_pgPhaseId}`,
            phaseEvents,
          };
        }
        if (_pgDecision === "restart") {
          clearSessionCache(sessionId);
          return {
            finalized: false,
            hardlocked: false,
            restartRequested: true,
            phaseEvents,
          };
        }
      }
      }
    }

    // Guards can await and a takeover can occur while they run. Re-read both
    // the durable ticket and artifact evidence at the actual launch boundary;
    // a missing/changed receipt is never an excuse to overlap.
    if (useParallel) {
      const _boundarySession = await _readExecutionSession(
        `dependency_boundary:${_effectiveGroup[0] ?? "unknown"}`,
      );
      const _boundaryGeneration = typeof (_boundarySession as Record<string, unknown> | null)
        ?.routeExecutionGeneration === "number"
        ? ((_boundarySession as Record<string, unknown>).routeExecutionGeneration as number)
        : -1;
      const _boundaryCognitive = ((_boundarySession?.adaptiveIntelligence as AdaptiveIntelligenceShape | null)
        ?.cognitiveModelingResult ?? null) as Record<string, unknown> | null;
      const _boundaryCommit = _boundaryCognitive?.artifactCommit as Record<string, unknown> | undefined;
      const _boundaryStatus = _boundaryCognitive?.status === "complete" && _boundaryCommit?.disposition === "committed"
        ? "committed" as const : "missing" as const;
      const _boundaryArtifacts = Object.fromEntries(Object.keys(_artifactReceipts).map((node) => [node, {
        generation: typeof _boundaryCommit?.generation === "number" ? _boundaryCommit.generation : -1,
        status: _boundaryStatus,
        immutable: _boundaryStatus === "committed",
      }])) as typeof _artifactReceipts;
      const _boundaryTickets = createDependencyReadyTickets({
        phaseIds: _effectiveGroup, capturedGeneration: _coordinatorGeneration,
        cognitiveArtifactStates: {}, artifactReceipts: _boundaryArtifacts,
        prerequisitePhaseIds: _prerequisites,
      });
      let _durableTicketsPresent = false;
      try {
        const _ticketLogs = await storage.getAuditLogs(sessionId, 5000);
        const _durableTicketById = new Map(_ticketLogs
          .filter(log => log.action === "dependency_ready_ticket")
          .map(log => [((log.details as Record<string, unknown> | null)?.ticketId), log.details] as const)
          .filter((entry): entry is readonly [string, Record<string, unknown> | null] => typeof entry[0] === "string"));
        _durableTicketsPresent = _persistedTickets.every(ticket => {
          const persisted = _durableTicketById.get(ticket.ticketId) as Record<string, unknown> | null | undefined;
          return matchesPersistedDependencyReadyTicket(persisted, ticket);
        });
      } catch {
        _durableTicketsPresent = false;
      }
      if (_boundaryGeneration !== _coordinatorGeneration ||
          !_durableTicketsPresent || !_boundaryTickets.every(ticket => ticket.ready)) {
        useParallel = false;
        void storage.createAuditLogIfGenerationMatches(sessionId, _coordinatorGeneration, {
          action: "runtime_timing",
          details: {
            dimension: "dependency_ready", startMs: Date.now(), endMs: Date.now(),
            generation: _coordinatorGeneration, ready: false, reason: "generation_mismatch_before_dispatch",
          },
        }).catch(() => {});
      }
    }

    const runOneSingle = async (phaseId: string, phaseIdx: number) => {
      const startTs = Date.now();
      const receiptId = `phase_generation:${_coordinatorGeneration}:${_ticketAttempt}:${phaseId}:serial`;
      const llmCallsBefore = getActiveLlmCallCount();
      // Serial dispatch must execute the phase selected by the group scheduler,
      // not whatever stale currentPhaseIndex happens to remain in the session.
      // _internalGroupStartIndex stays undefined here, so advanceSessionInner
      // still owns the ordinary serial progress write.
      const result = await advanceSession(
        sessionId, protocol, userInput, provider, userApiKey, inputContentType,
        opts?.imageData, opts?.analysisType, signal,
        undefined, opts?.attachmentDocumentId, opts?.rawUserPrompt,
        phaseIdx, false, undefined,
      );
      const llmCallsAfter = getActiveLlmCallCount();
      const executionStatus = classifySchedulerPhaseResult(result);
      const endTs = Date.now();
      // Bounded, content-free receipt.  Generation fencing keeps a stale
      // worker from attributing work to a replacement execution generation.
      void storage.createAuditLogIfGenerationMatches(sessionId, _coordinatorGeneration, {
        action: "runtime_timing",
        details: {
          receiptId, causalParentReceiptIds: [_dependencyReceiptId],
          dimension: "phase_generation", startMs: startTs, endMs: endTs,
          generation: _coordinatorGeneration, attempt: _ticketAttempt, phaseId, dispatch: "serial",
        },
      }).catch(() => {});
      return {
        phaseId,
        status: executionStatus,
        durationMs: endTs - startTs,
        llmCalls: llmCallsAfter - llmCallsBefore,
        hardlocked: result.hardlocked,
        hardlockReason: result.hardlockReason,
        /** Phase output for governor adapt/invariant extraction when the attempt produced one. */
        phaseOutput: typeof result.result?.output === "string" ? result.result.output : undefined,
        phaseStatus: ((result.result as Record<string, unknown> | undefined)?.phaseStatus as string | undefined),
        degradationReason: (((result.result as Record<string, unknown> | undefined)?.degradationReason as string | undefined) ?? ((result.result as Record<string, unknown> | undefined)?.phaseStatusReason as string | undefined)),
        dependencyViolation: result.dependencyViolation === true,
        blockReason: result.completionSignal?.blockReason,
        completionSignalStatus: result.completionSignal?.status,
        /**
         * True when advanceSession returned nextPhaseIndex=-1 (lock-contention sentinel):
         * another process holds the session lock for this phase.
         */
        isLockContention: result.nextPhaseIndex === -1,
        noViableProvider: result.result?.callError?.errorClass === "NoViableProviderCandidate",
      };
    };

    const runOneParallel = async (phaseId: string, phaseIdx: number) => {
      const startTs = Date.now();
      const receiptId = `phase_generation:${_coordinatorGeneration}:${_ticketAttempt}:${phaseId}:parallel`;
      const llmCallsBefore = getActiveLlmCallCount();
      const result = await advanceSession(
        sessionId, protocol, userInput, provider, userApiKey, inputContentType,
        opts?.imageData, opts?.analysisType, signal,
        undefined, opts?.attachmentDocumentId, opts?.rawUserPrompt,
        phaseIdx, true, _effectiveGroupStart,
      );
      const llmCallsAfter = getActiveLlmCallCount();
      const executionStatus = classifySchedulerPhaseResult(result);
      const endTs = Date.now();
      void storage.createAuditLogIfGenerationMatches(sessionId, _coordinatorGeneration, {
        action: "runtime_timing",
        details: {
          receiptId, causalParentReceiptIds: [_dependencyReceiptId],
          dimension: "phase_generation", startMs: startTs, endMs: endTs,
          generation: _coordinatorGeneration, attempt: _ticketAttempt, phaseId, dispatch: "parallel",
        },
      }).catch(() => {});
      return {
        phaseId,
        status: executionStatus,
        durationMs: endTs - startTs,
        llmCalls: llmCallsAfter - llmCallsBefore,
        hardlocked: result.hardlocked,
        hardlockReason: result.hardlockReason,
        /** Phase output for governor adapt/invariant extraction when the attempt produced one. */
        phaseOutput: typeof result.result?.output === "string" ? result.result.output : undefined,
        phaseStatus: ((result.result as Record<string, unknown> | undefined)?.phaseStatus as string | undefined),
        degradationReason: (((result.result as Record<string, unknown> | undefined)?.degradationReason as string | undefined) ?? ((result.result as Record<string, unknown> | undefined)?.phaseStatusReason as string | undefined)),
        dependencyViolation: result.dependencyViolation === true,
        blockReason: result.completionSignal?.blockReason,
        completionSignalStatus: result.completionSignal?.status,
        isLockContention: result.nextPhaseIndex === -1,
        noViableProvider: result.result?.callError?.errorClass === "NoViableProviderCandidate",
      };
    };

    const groupResults: Awaited<ReturnType<typeof runOneSingle>>[] = [];

    if (useParallel) {
      // ── Parallel dispatch path ──────────────────────────────────────────
      // Acquire the session lock once for the whole group.
      const lockAcquiredForGroup = await storage.tryAcquireSessionLock(sessionId);
      if (!lockAcquiredForGroup) {
        console.warn(`[RUN-TO-COMPLETION] Session ${sessionId}: Failed to acquire group lock for parallel group [${_effectiveGroup.join(", ")}] — falling back to serial`);
        // Fall back to serial dispatch below (handled by the else-if serial path).
      } else {
        console.log(`[PARALLEL-DISPATCH] Session ${sessionId}: Dispatching group [${_effectiveGroup.join(", ")}] (${_effectiveGroup.length} phases) at base index ${_effectiveGroupStart}`);
        const groupDispatchStart = Date.now();
        try {
          // Task #1403 CR fix: runWithPartialBatchReservation grabs only the slots
          // that are IMMEDIATELY FREE (non-blocking, no queuing, no whole-group
          // fallback on timeout). The callback receives `parallelSlots` (k):
          //   - k >= 2: first k phases run concurrently via bypass tokens; the
          //             remaining N-k phases (serial tail) run sequentially through
          //             withConcurrencyThrottle — ONLY the excess is serialized.
          //   - k < 2: all phases go to the serial tail (no parallel overhead).
          // Unlike the previous all-or-nothing acquireBatch design this never blocks.
          const { runWithPartialBatchReservation, WorkloadClass: _WC } = await import("./concurrency-throttle");
          let _parallelSettled: PromiseSettledResult<Awaited<ReturnType<typeof runOneParallel>>>[] | null = null;
          let _serialTailIds: string[] = [];
          let _parallelCount = 0;
          // Per-phase start times for structured telemetry log at the end.
          const _phaseStartTimes: number[] = _effectiveGroup.map(() => 0);

          await runWithPartialBatchReservation(
            _effectiveGroup.length,
            sessionId,
            async (parallelSlots) => {
              if (parallelSlots >= 2) {
                const parallelPart = _effectiveGroup.slice(0, parallelSlots);
                _serialTailIds = _effectiveGroup.slice(parallelSlots);
                _parallelSettled = await Promise.allSettled(parallelPart.map((phaseId, k) => {
                  _phaseStartTimes[k] = Date.now();
                  return runOneParallel(phaseId, _effectiveGroupStart + k);
                }));
                _parallelCount = parallelPart.length;
              } else {
                // 0 or 1 slot immediately available — not enough for meaningful
                // concurrency; serialize everything through the serial tail below.
                _serialTailIds = [..._effectiveGroup];
              }
            },
            _WC.PHASE,
          );

          // ── Process parallel results ──────────────────────────────────────
          if (_parallelSettled !== null) {
            const { handlePhaseLoopFailure } = await import("./phase-loop-safety-net");
            const { EnrichedInfraFailure } = await import("./phase-loop-error-classifier");

            // Type assertion required: TypeScript cannot narrow a `let` variable
            // that was assigned inside an async closure (the closure assignment
            // is not visible to the control-flow narrowing at this call site).
            type _ParallelResult = Awaited<ReturnType<typeof runOneParallel>>;
            const parallelResultsSettled = _parallelSettled as PromiseSettledResult<_ParallelResult>[];
            for (let k = 0; k < parallelResultsSettled.length; k++) {
              const settled = parallelResultsSettled[k];
              const phaseId = _effectiveGroup[k];
              if (settled.status === "fulfilled") {
                groupResults.push(settled.value);
              } else {
                const phaseErr = settled.reason;
                // A narrowly transient infrastructure read/stream error must
                // escape to the outer resume loop before the safety net writes
                // any terminal state. The safety net remains authoritative for
                // route faults and exhausted/non-retryable infrastructure faults.
                if (isSessionExecutionFenceLostError(phaseErr)) throw phaseErr;
                if (isRetryableTransientInfrastructureError(phaseErr)) {
                  throw phaseErr;
                }
                const outcome = await handlePhaseLoopFailure({
                  sessionId,
                  err: phaseErr,
                  lastPhaseIndex: _effectiveGroupStart + k,
                  lastPhaseId: phaseId,
                  source: `parallel_group_dispatch[session=${sessionId},phase=${phaseId}]`,
                  storage,
                });
                if (outcome.action === "route_withhold") {
                  phaseEvents.push({ phaseId, status: "failed", durationMs: 0, llmCalls: 0 });
                  // do NOT release the lock here — the `finally` block handles it.
                  return { finalized: true, hardlocked: false, phaseEvents };
                }
                throw new EnrichedInfraFailure(
                  outcome.classification,
                  phaseErr,
                  `parallel_group[session=${sessionId},phase=${phaseId}]`,
                );
              }
            }
          }

          // ── Serial tail: excess phases under contention ───────────────────
          // Phases not covered by the partial reservation run through normal
          // withConcurrencyThrottle sequentially. Skipped when a parallel phase
          // hardlocked (groupResults captures the hardlock; coordinator write is
          // suppressed below and the outer loop handles the hardlock state).
          const _anyParallelHardlocked = groupResults.some(r => r.hardlocked);
          if (_serialTailIds.length > 0 && !_anyParallelHardlocked) {
            const { handlePhaseLoopFailure: _hplf } = await import("./phase-loop-safety-net");
            const { EnrichedInfraFailure: _EIF } = await import("./phase-loop-error-classifier");
            for (let ki = 0; ki < _serialTailIds.length; ki++) {
              const _tailPhaseId = _serialTailIds[ki];
              const _tailPhaseIdx = _effectiveGroupStart + _parallelCount + ki;
              _phaseStartTimes[_parallelCount + ki] = Date.now();
              try {
                // The outer parallel-group session lock is still held here.
                // Reuse the group-member execution path so the serial tail bypasses
                // re-acquiring our own non-reentrant lock and leaves progress writes
                // to the group coordinator.
                const _tailResult = await runOneParallel(_tailPhaseId, _tailPhaseIdx);
                groupResults.push(_tailResult);
                if (_tailResult.hardlocked) break;
              } catch (tailErr) {
                if (isSessionExecutionFenceLostError(tailErr)) throw tailErr;
                if (isRetryableTransientInfrastructureError(tailErr)) {
                  throw tailErr;
                }
                const outcome = await _hplf({
                  sessionId,
                  err: tailErr,
                  lastPhaseIndex: _tailPhaseIdx,
                  lastPhaseId: _tailPhaseId,
                  source: `parallel_group_serial_tail[session=${sessionId},phase=${_tailPhaseId}]`,
                  storage,
                });
                if (outcome.action === "route_withhold") {
                  phaseEvents.push({ phaseId: _tailPhaseId, status: "failed", durationMs: 0, llmCalls: 0 });
                  return { finalized: true, hardlocked: false, phaseEvents };
                }
                throw new _EIF(
                  outcome.classification,
                  tailErr,
                  `parallel_group_serial_tail[session=${sessionId},phase=${_tailPhaseId}]`,
                );
              }
            }
          }

          // ── Structured log + coordinator write + telemetry ────────────────
          // Runs only when at least some phases completed (parallel or serial).
          // The outer serial path (`groupResults.length === 0`) handles the pure
          // k=0/k=1 case where _serialTailIds drove all phases through runOneSingle
          // and groupResults was populated above.
          if (groupResults.length > 0) {
            const groupEndTime = Date.now();
            const groupDurationMs = groupEndTime - groupDispatchStart;

            const _perPhaseLog = _effectiveGroup.map((phaseId, k) => ({
              phaseId,
              index: _effectiveGroupStart + k,
              durationMs: _phaseStartTimes[k] > 0 ? groupEndTime - _phaseStartTimes[k] : null,
              status: groupResults[k]
                ? (groupResults[k].hardlocked ? "hardlocked" : groupResults[k].status === "passed" ? "ok" : groupResults[k].status)
                : "pending",
              dispatched: k < _parallelCount ? "parallel" : "serial",
            }));
            console.log(JSON.stringify({
              event: "PARALLEL-DISPATCH",
              sessionId,
              groupWallClockMs: groupDurationMs,
              baseIndex: _effectiveGroupStart,
              parallelSlots: _parallelCount,
              serialTailCount: _serialTailIds.length,
              phases: _perPhaseLog,
            }));

            // Coordinator write: advance currentPhaseIndex past ALL group members.
            // groupFinalIndex uses _groupRouteStart + group.length (the full group's
            // terminal route offset) so partial-group resume also advances correctly.
            const anyGroupHardlocked = groupResults.some(r => r.hardlocked);
            const _coordinatorDisposition = classifySchedulerGroupDisposition(groupResults);
            const groupFinalIndex = _groupRouteStart + group.length;
            if (
              !anyGroupHardlocked &&
              (_coordinatorDisposition === "continue" || _coordinatorDisposition === "continue_with_failures")
            ) {
              try {
                const coordinatorWrite = await storage.updateSessionProgressIfGenerationMatches(
                  sessionId,
                  _coordinatorGeneration,
                  groupFinalIndex,
                );
                if (!coordinatorWrite) {
                  throw new SessionExecutionFenceLostError(
                    sessionId,
                    _coordinatorGeneration,
                    `parallel-group-coordinator:${groupFinalIndex}`,
                  );
                }
                console.log(`[PARALLEL-DISPATCH] Session ${sessionId}: Coordinator wrote currentPhaseIndex=${groupFinalIndex} after group [${_effectiveGroup.join(", ")}]`);
              } catch (coordWriteErr) {
                if (isSessionExecutionFenceLostError(coordWriteErr)) throw coordWriteErr;
                console.warn(`[PARALLEL-DISPATCH] Session ${sessionId}: Coordinator currentPhaseIndex write failed (index=${groupFinalIndex}):`, coordWriteErr instanceof Error ? coordWriteErr.message : String(coordWriteErr));
              }
            } else {
              console.log(
                `[PARALLEL-DISPATCH] Session ${sessionId}: Skipping coordinator currentPhaseIndex write — ` +
                `group disposition=${_coordinatorDisposition} hardlocked=${anyGroupHardlocked}`,
              );
            }

            try {
              const aiSnap = (await getCachedSession(sessionId))?.adaptiveIntelligence as AdaptiveIntelligenceShape | null | undefined;
              const existing = (aiSnap?.parallelGroupsUsed as Array<{ group: string[]; durationMs: number; baseIndex: number; phases?: unknown[] }>) || [];
              const telemetryWritten = await storage.updateExecutionAdaptiveIntelligenceFieldIfGenerationMatches(
                sessionId,
                _coordinatorGeneration,
                "parallelGroupsUsed",
                [
                  ...existing,
                  { group: [..._effectiveGroup], durationMs: groupDurationMs, baseIndex: _effectiveGroupStart, parallelSlots: _parallelCount, phases: _perPhaseLog },
                ],
              );
              if (!telemetryWritten) {
                throw new SessionExecutionFenceLostError(
                  sessionId,
                  _coordinatorGeneration,
                  "parallel-group-telemetry",
                );
              }
            } catch (telemetryErr) {
              if (isSessionExecutionFenceLostError(telemetryErr)) throw telemetryErr;
              console.warn(`[PARALLEL-DISPATCH] Session ${sessionId}: Failed to record parallelGroupsUsed telemetry:`, telemetryErr);
            }
          }
        } finally {
          try {
            await storage.releaseSessionLock(sessionId);
          } catch (releaseError) {
            const releaseDetails = getRuntimeErrorDetails(releaseError);
            console.error(
              `[PARALLEL-DISPATCH] Session ${sessionId}: group lock release failed after completed group: ` +
              `${releaseDetails.errorCode ?? releaseDetails.errorClass}: ${releaseDetails.errorMessage}`,
            );
            await storage.createAuditLog({
              sessionId,
              action: "parallel_group_lock_release_failed",
              details: {
                group: _effectiveGroup,
                groupStartIndex: _effectiveGroupStart,
                ...releaseDetails,
              },
            }).catch(() => {});
            // DatabaseStorage's lock is process-local and release is idempotent.
            // Do not discard completed phase work because a cleanup hook failed.
          }
        }
      }
    }

    // ─── Task #1226 — Two-class phase-loop safety net ───────────────────
    // Anything thrown from `runOne` / `advanceSession` / a phase handler
    // historically bubbled up uncaught and forced `finalStatus="failed"`
    // even when it was a known route exception that the gate is designed
    // to convert into a canonical withhold envelope. We now delegate the
    // classify → audit → canonical-write/infra-attribute flow to the
    // SHARED helper `handlePhaseLoopFailure` so this site and the
    // `routes.ts` IIFE catch use a single source of truth (no policy
    // drift, no split-brain auditing, no diverging canonical-write
    // failure attribution). The classifier rule is a closed allow-list:
    // only known route markers route to "route"; everything else
    // (including unrecognised throws) routes to "infra" by default.
    // Serial path: used when kill switch is active OR _effectiveGroup.length === 1 OR
    // the parallel lock failed above (groupResults still empty).
    // Uses _effectiveGroup (not group) so partial-group resume only executes
    // the phases that are not yet complete, matching the parallel path behaviour.
    if (!useParallel || groupResults.length === 0) {
    for (let _serialK = 0; _serialK < _effectiveGroup.length; _serialK++) {
      const phaseId = _effectiveGroup[_serialK];
      const phaseIdx = _effectiveGroupStart + _serialK;
      try {
        groupResults.push(await runOneSingle(phaseId, phaseIdx));
      } catch (phaseErr: unknown) {
        if (isSessionExecutionFenceLostError(phaseErr)) throw phaseErr;
        if (isRetryableTransientInfrastructureError(phaseErr)) {
          throw phaseErr;
        }
        const { handlePhaseLoopFailure } = await import("./phase-loop-safety-net");
        const { EnrichedInfraFailure } = await import("./phase-loop-error-classifier");

        const outcome = await handlePhaseLoopFailure({
          sessionId,
          err: phaseErr,
          lastPhaseIndex: -1,
          lastPhaseId: phaseId,
          source: `phase_controller_run_to_completion[session=${sessionId},phase=${phaseId}]`,
          storage,
        });

        if (outcome.action === "route_withhold") {
          // Helper has already written the canonical hard-withhold
          // status, persisted the audit, and recorded the route
          // breadcrumb. Record a synthetic phase event so per-route
          // diagnostics still see that this phase fired (and then was
          // caught by the safety net) rather than appearing as a
          // phantom skipped phase. Do NOT call applyFinalizationGate
          // again — that would risk overwriting the canonical withhold
          // with a computed `failed` from the gate's own pass-rate
          // logic.
          phaseEvents.push({
            phaseId,
            status: "failed",
            durationMs: 0,
            llmCalls: 0,
          });
          return {
            finalized: true,
            hardlocked: false,
            phaseEvents,
          };
        }

        // outcome.action === "failed_status" — infrastructure branch.
        // The helper has already persisted admin-only `infraFailure`
        // metadata and an audit log. We still need to throw an enriched
        // wrapper so the existing failure path in the outer caller runs
        // (finalStatus="failed") with the infra attribution preserved.
        throw new EnrichedInfraFailure(
          outcome.classification,
          phaseErr,
          `phase_loop[session=${sessionId},phase=${phaseId}]`,
        );
      }
    }
    }

    for (const r of groupResults) {
      phaseEvents.push({
        phaseId: r.phaseId,
        status: r.status,
        durationMs: r.durationMs,
        llmCalls: r.llmCalls,
      });
      if (r.status === "passed" || r.status === "degraded") {
        _hadAnyRealProgress = true;
        _durablyCompletedPhaseIds.add(r.phaseId);
        _expoCompletedPhaseIds.add(r.phaseId);
      }
      if (r.isLockContention) _hadLockContention = true;
      if (r.status === "failed" && !r.isLockContention) _hadAnyNonLockFailure = true;
      if (r.hardlocked) {
        clearSessionCache(sessionId);
        return {
          finalized: false,
          hardlocked: true,
          hardlockReason: r.hardlockReason,
          phaseEvents,
        };
      }
    }

    const _noViableProviderResult = groupResults.find((result) => result.noViableProvider);
    if (_noViableProviderResult) {
      // A cascade with no compatible candidate is not an ordinary phase
      // validation failure. Re-dispatching the sealed plan would keep calling a
      // provider governor that has already exhausted every approved candidate.
      // Commit one truthful withheld outcome; its canonical terminal writer
      // advances the generation and aborts every remaining worker.
      const noViableProviderDetail =
        `No compatible runtime provider candidate remained while executing ` +
        `${_noViableProviderResult.phaseId}.`;
      await storage.createAuditLog({
        sessionId,
        action: "no_viable_provider_candidate",
        details: {
          phaseId: _noViableProviderResult.phaseId,
          source: "run_session_to_completion_provider_cascade",
          reason: noViableProviderDetail,
          generation: _coordinatorGeneration,
        },
      }).catch(() => {});
      const { persistTerminalOutcome } = await import("./terminal-outcome/persist-terminal-outcome");
      const outcome: TerminalOutcome = {
        schemaVersion: "v2",
        sessionId,
        status: "withheld",
        publicationState: "withheld",
        publicationReasonCode: "WITHHELD_INFRASTRUCTURE",
        sourceAnswerType: "runtime_error",
        finalAnswer: null,
        standardOutput: null,
        protocolOutput: null,
        userVisibleTitle: "Analysis Unavailable",
        userVisibleSummary: "No compatible analysis provider is currently available. No answer was released.",
        confidencePosture: "runtime_failed",
        validationResult: "WITHHELD",
        advisoryCauses: [],
        withheldCauses: ["no_viable_provider_candidate"],
        failureCause: noViableProviderDetail,
        integrityScore: null,
        routePhaseCount: phaseRoute.length,
        phasesCompleted: _durablyCompletedPhaseIds.size,
        proofHash: null,
        debugTraceId: `provider-cascade-${sessionId}-${_coordinatorGeneration}`,
        completedAt: new Date().toISOString(),
      };
      const terminalReceipt = await persistTerminalOutcome(storage, outcome, {
        capturedGeneration: _coordinatorGeneration,
      });
      if (terminalReceipt.skipped) {
        throw new SessionExecutionFenceLostError(
          sessionId,
          _coordinatorGeneration,
          "no-viable-provider-terminal-persist",
        );
      }
      return { finalized: true, hardlocked: false, phaseEvents };
    }

    const _groupDisposition = classifySchedulerGroupDisposition(groupResults);
    const _nonLockFailedGroupPhaseIds = groupResults
      .filter((r) => r.status === "failed" && !r.isLockContention)
      .map((r) => r.phaseId);
    const _lockContendedGroupPhaseIds = groupResults
      .filter((r) => r.isLockContention)
      .map((r) => r.phaseId);

    if (_groupDisposition === "continue_with_failures") {
      // Ordinary exhausted phase failures are terminal dispositions for those
      // phase identities, not permission to abandon every later independent
      // perspective in the sealed plan. True dependants will be marked BLOCKED
      // by the explicit prerequisite gate; independent groups continue.
      await storage.createAuditLog({
        sessionId,
        action: "phase_group_execution_failed_continuing",
        details: {
          group: _effectiveGroup,
          failedPhaseIds: _nonLockFailedGroupPhaseIds,
          blockedPhaseIds: groupResults.filter((result) => result.dependencyViolation).map((result) => result.phaseId),
          groupStartIndex: _effectiveGroupStart,
          reason: "terminal_phase_disposition_continue_independent_plan",
        },
      }).catch(() => {});

      // Serial phase failure leaves the per-phase index unchanged. Advance the
      // coordinator to the end of the fully disposed group so the next scheduler
      // iteration cannot redispatch the same failed/blocked phase.
      if (!useParallel) {
        const groupFinalIndex = _groupRouteStart + group.length;
        const coordinatorWrite = await storage.updateSessionProgressIfGenerationMatches(
          sessionId,
          _coordinatorGeneration,
          groupFinalIndex,
        );
        if (!coordinatorWrite) {
          throw new SessionExecutionFenceLostError(
            sessionId,
            _coordinatorGeneration,
            `serial-failed-group-coordinator:${groupFinalIndex}`,
          );
        }
        invalidatePhaseSnapshot(sessionId);
      }
    }

    if (_groupDisposition === "defer_peer") {
      // Another execution owner has the session lock. Do not count the group as
      // disposed and do not schedule later dependent groups in this owner.
      await storage.createAuditLog({
        sessionId,
        action: "phase_group_execution_deferred_to_peer",
        details: {
          group: _effectiveGroup,
          contendedPhaseIds: _lockContendedGroupPhaseIds,
          groupStartIndex: _effectiveGroupStart,
        },
      }).catch(() => {});
      break;
    }

    for (const result of groupResults) {
      _disposedPhaseIds.add(result.phaseId);
    }

    // Only a durably disposed group advances the Expo queue counter.
    _expoGroupsDoneCount++;

    // Persist the live progress board after every durably disposed group. The
    // snapshot is generation-fenced, so a terminal commit cannot be followed by
    // a stale worker overwriting the completed/degraded/missing phase ledger.
    await _persistCollectiveExecutionSnapshot("phase_group_completed", null, null);

    try {
      const { persistProgressiveCollectiveSnapshot } = await import("./release-stabilization");
      await persistProgressiveCollectiveSnapshot({
        storage,
        sessionId,
        source: `${_groupDisposition === "continue_with_failures" ? "phase_group_failed_or_blocked" : "phase_group_settled"}[base=${_effectiveGroupStart}]`,
        capturedGeneration: _coordinatorGeneration,
        dispositions: groupResults.map(result => ({
          phaseId: result.phaseId,
          // BLOCKED is a terminal plan disposition but not the same thing as an
