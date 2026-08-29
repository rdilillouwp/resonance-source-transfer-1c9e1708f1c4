    // Task #1026 — diagnostic-only attribution finalize. No-op when flag OFF.
    await __attribFinalize(sessionId).catch((err: unknown) => console.warn(`[PHASE-CONTROLLER] Session ${sessionId}: attribution finalize failed (non-fatal):`, err instanceof Error ? err.message : String(err)));
    return {
      success: true,
      hardlocked: false,
      sessionComplete: true,
      nextPhaseIndex: currentPhaseIndex,
      message: "All phases completed. Session complete.",
      ecpeSummary,
    };
  }

  const currentPhase = phases[currentPhaseIndex];

  const sessionRouteProfile = session.routeProfile as string | null;
  if (sessionRouteProfile === DECISION_OVERRIDE_ROUTE_PROFILE) {
    const phaseFamily = resolvePhaseFamily(currentPhase.id, currentPhase);
    if (!phaseFamily || !DECISION_OVERRIDE_ALLOWED_FAMILIES.has(phaseFamily)) {
      console.error(`[DECISION_OVERRIDE_FAMILY_BREACH] Session ${sessionId}: Phase ${currentPhase.id} (family=${phaseFamily}) is forbidden under decision_override route — hard fail`);
      await logSessionEvent(sessionId, "decision_override_family_breach", {
        phaseId: currentPhase.id,
        phaseFamily,
        allowedFamilies: [...DECISION_OVERRIDE_ALLOWED_FAMILIES],
        routeProfile: sessionRouteProfile,
      });
      // Task #740 (review comment): decision-override family breach is a
      // gate-blocked outcome (not an infra crash); canonical status must be
      // "hardlocked" so DB status agrees with returned hardlocked=true flag.
      await writeCanonicalTerminalStatus({
        sessionId,
        reason: "hard_withhold",
        inputs: { hasDeliverable: false, hardWithheld: true, certificationBlocked: false, infrastructureFailed: false },
        storage,
        phaseIndex: currentPhaseIndex,
      });
      return {
        success: false,
        hardlocked: true,
        hardlockReason: `DECISION_OVERRIDE_FAMILY_BREACH: Phase ${currentPhase.id} (family=${phaseFamily}) is not allowed in decision_override route`,
        sessionComplete: false,
        nextPhaseIndex: currentPhaseIndex,
        message: `Phase ${currentPhase.id} belongs to forbidden family "${phaseFamily}" for decision_override route. Allowed families: decision, packaging.`,
      };
    }
  }

  const isPackagingPhase = PACKAGING_PHASE_IDS.includes(currentPhase.id);
  const pipeline: "core" | "packaging" = isPackagingPhase ? "packaging" : "core";
  const startTs = Date.now();

  // Task #1186 (T004): heartbeat cadence widened from 60s → 120s to halve
  // overhead writes on long-running phases. The watchdog stage threshold
  // is 8 minutes (480_000 ms — see routes.ts stageThresholds). Invariant:
  // heartbeat ≤ watchdogTimeout / 3 (so at least 3 heartbeats fit in the
  // detection window before a stale-loop alarm could possibly fire). At
  // 120s vs 480s, that's 4 heartbeats per window — comfortably safe.
  // Use the same 30s cadence as pre-phase liveness. The ghost watchdog's
  // 120s stale threshold therefore has four heartbeat opportunities instead
  // of racing a 120s heartbeat timer at the exact same boundary.
  const HEARTBEAT_INTERVAL_MS = EXECUTION_HEARTBEAT_INTERVAL_MS;
  // Task #2219 — top layer of the ordered timeout hierarchy, derived from the
  // coalescer eviction layer plus the watchdog margin (= 480_000 at the 180_000
  // provider-call default, matching the routes.ts stageThresholds value). The
  // heartbeat invariant below guards that at least 3 heartbeats fit the window.
  const WATCHDOG_STAGE_THRESHOLD_MS = resolveWatchdogStageThresholdMs();
  if (HEARTBEAT_INTERVAL_MS * 3 > WATCHDOG_STAGE_THRESHOLD_MS) {
    throw new Error(
      `[HEARTBEAT-INVARIANT] heartbeat ${HEARTBEAT_INTERVAL_MS}ms violates ` +
      `heartbeat ≤ watchdogStageThreshold/3 (${Math.floor(WATCHDOG_STAGE_THRESHOLD_MS / 3)}ms). ` +
      `Bump WATCHDOG_STAGE_THRESHOLD_MS or lower HEARTBEAT_INTERVAL_MS in lockstep.`,
    );
  }
  const heartbeatInterval = setInterval(async () => {
    try {
      const touched = await storage.touchSessionHeartbeatIfGenerationMatches(
        sessionId,
        _capturedRouteGeneration,
      );
      if (!touched) {
        clearInterval(heartbeatInterval);
        console.warn(
          `[HEARTBEAT] Session ${sessionId}: execution fence lost during ${currentPhase.id}; stopping heartbeat`,
        );
        abortSessionExecution(sessionId, {
          code: "canonical_terminal_lock_acquired",
          source: `phase_heartbeat_generation_fence:${currentPhase.id}`,
        });
        return;
      }
      const currentSess = await getCachedSession(sessionId);
      const phaseIdx = currentSess?.currentPhaseIndex ?? currentPhaseIndex;
      const heartbeatWrite = await storage.createAuditLogIfGenerationMatches(
        sessionId,
        _capturedRouteGeneration,
        {
          action: "phase_heartbeat",
          details: {
            phaseIndex: phaseIdx,
            phaseId: currentPhase.id,
            pipeline,
            timestamp: Date.now(),
          },
        },
      );
      if (!heartbeatWrite.written) {
        clearInterval(heartbeatInterval);
        console.warn(
          `[HEARTBEAT] Session ${sessionId}: audit fence lost during ${currentPhase.id}; stopping heartbeat`,
        );
        abortSessionExecution(sessionId, {
          code: "canonical_terminal_lock_acquired",
          source: `phase_heartbeat_audit_generation_fence:${currentPhase.id}`,
        });
        return;
      }
      console.log(`[HEARTBEAT] Session ${sessionId} alive — phase_index=${phaseIdx}, phase_id=${currentPhase.id}, pipeline=${pipeline}`);
    } catch (err) {
      console.error(`[HEARTBEAT] Failed to touch session ${sessionId}:`, err);
    }
  }, HEARTBEAT_INTERVAL_MS);

  // FIX-001 (Layer A): ownership flag — only the invocation that successfully
  // registers the phase as in-flight should remove it in finally. Without this,
  // a duplicate-discard invocation (Call B) that returns early without calling
  // _inFlight.add() would still execute the finally and delete Call A's entry,
  // allowing Call C to enter and execute the phase concurrently with Call A.
  let _registeredInFlight = false;

  try {
  // Prerequisite authority must not depend on the default latest-1000 audit
  // window. Long sessions routinely exceed that volume during synthesis and
  // semantic verification, which previously made a completed early phase
  // disappear and falsely blocked a later phase. Read the largest supported
  // audit window and merge it with durable canonical phase-attempt receipts.
  const _executionPlanForPrerequisites = (pcSessionAI.executionPlan ?? null) as SessionExecutionPlan | null;
  const [priorLogs, priorExecutions, priorDispositions] = await Promise.all([
    storage.getAuditLogs(sessionId, 5000),
    storage.getPhaseExecutions(sessionId),
    _executionPlanForPrerequisites?.planId
      ? storage.getPhaseDispositionsForPlan({
          sessionId,
          planId: _executionPlanForPrerequisites.planId,
          planRevision: _executionPlanForPrerequisites.planRevision ?? 1,
          routeExecutionGeneration: _capturedRouteGeneration,
        })
      : Promise.resolve([]),
  ]);
  // Treat all skip variants as "prerequisite satisfied" — including
  // route_contamination_blocked (domain hard-exclusion) and governor
  // pre-skips. A downstream phase must not block on a prerequisite the
  // runtime was always going to skip; otherwise a single domain-hard
