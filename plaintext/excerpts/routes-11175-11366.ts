  app.get("/api/sessions/:id/phase-models", async (req, res) => {
    try {
      if (!(await requireSessionToken(req, res))) return;
      const sessionId = Number(req.params.id);
      if (isNaN(sessionId)) return res.status(404).json({ message: "Session not found" });
      const session = await storage.getSession(sessionId);
      if (!session) return res.status(404).json({ message: "Session not found" });
      const token = getSessionToken(req) as string;
      const userSession = await storage.getUserSessionByToken(token);
      const owns =
        (session.userSessionId && userSession?.id === session.userSessionId) ||
        (session.inviteCodeId && userSession?.inviteCodeId === session.inviteCodeId);
      if (!owns) return res.status(404).json({ message: "Session not found" });
      const [auditLogs, phaseExecutionRows] = await Promise.all([
        storage.getAuditLogs(sessionId),
        storage.getPhaseExecutions(sessionId),
      ]);
      const phaseResultActions = new Set(["phase_passed", "phase_degraded", "phase_failed", "phase_timed_out", "phase_timeout"]);
      const phaseLogs = auditLogs.filter((l) => phaseResultActions.has(l.action));
      const models = phaseLogs
        .map((l) => {
          const details = l.details as Record<string, unknown> | null;
          const model = details?.model ?? details?.actualModel;
          return typeof model === "string" ? model : undefined;
        })
        .filter((m): m is string => typeof m === "string" && m.length > 0);
      const providers = phaseLogs
        .map((l) => (l.details as Record<string, unknown>)?.provider as string | undefined)
        .filter((p): p is string => typeof p === "string" && p.length > 0);
      const hasFallback = phaseLogs.some(
        (l) =>
          (l.details as Record<string, unknown>)?.failover === true ||
          (l.details as Record<string, unknown>)?.recovered === true,
      );
      // Readiness and benchmark collectors must never use total wall-clock age
      // as a session death criterion. Expose only the newest durable runtime
      // liveness signal so owner-scoped collectors can wait indefinitely while
      // execution/synthesis/finalization is demonstrably alive.
      const liveness = getLatestSessionLiveness(auditLogs);
      const {
        deriveCollectiveExecutionFacts,
        deriveCollectivePlanExecutionSnapshotFromRecords,
        readCollectivePhasePlan,
        readCollectivePlanExecutionSnapshot,
      } = await import("./lib/runtime/collective-plan-authority");
      const collectivePhasePlan = readCollectivePhasePlan(session.adaptiveIntelligence);
      const persistedCollectiveExecution = readCollectivePlanExecutionSnapshot(session.adaptiveIntelligence);
      const failureKind = persistedCollectiveExecution?.status === "partial_infra_abort"
        ? "infra"
        : persistedCollectiveExecution?.status === "partial_phase_failure"
          ? "phase"
          : null;
      const collectivePlanExecution = deriveCollectivePlanExecutionSnapshotFromRecords({
        plan: collectivePhasePlan,
        phaseExecutions: phaseExecutionRows,
        auditEvents: auditLogs,
        failureKind,
        source: "owner_phase_models",
        error: persistedCollectiveExecution?.error ?? null,
      });
      const publicCollectivePlanExecution = collectivePlanExecution
        ? { ...collectivePlanExecution, error: null }
        : null;
      const executionFacts = deriveCollectiveExecutionFacts(phaseExecutionRows, auditLogs);
      const _phaseModelsAi = (session.adaptiveIntelligence as Record<string, unknown> | null) ?? {};
      const _phaseModelsNoUsable = (_phaseModelsAi.noUsableAnswerReason as { code?: unknown } | null | undefined)?.code;
      const _phaseModelsAuditNoViable = auditLogs.some((event) =>
        event.action === "synthesis_not_started_no_viable_candidates" ||
        event.action === "no_viable_candidate_declared" ||
        event.action === "no_viable_candidate_terminalization_failed",
      );
      const _phaseModelsNoUsableCode = typeof _phaseModelsNoUsable === "string"
        ? _phaseModelsNoUsable
        : _phaseModelsAuditNoViable
          ? "NO_VIABLE_PHASE_CANDIDATES"
          : null;
      const phaseModelsIsTerminal = [
        "completed",
        "completed_with_errors",
        "failed",
        "knowledge_gap",
        "hardlocked",
        "hardlocked_reviewable",
      ].includes(session.status ?? "");
      const phaseModelsDelivery = phaseModelsIsTerminal
        ? await resolveCanonicalRoutePublicDelivery(session)
        : null;
      if (phaseModelsDelivery?.kind === "integrity_error") {
        return sendCanonicalPublicDeliveryFailure(
          res,
          phaseModelsDelivery,
          `phase-models:${sessionId}`,
        );
      }
      return res.json({
        models,
        providers,
        hasFallback, liveness,
        collectivePhasePlan,
        collectivePlanExecution: publicCollectivePlanExecution,
        phaseRoute: Array.isArray(session.phaseRoute)
          ? session.phaseRoute.filter((phaseId) => typeof phaseId === "string" && !phaseId.startsWith("_"))
          : [],
        lockedRouteFamily:
          typeof (session.adaptiveIntelligence as Record<string, unknown> | null)?.lockedRouteFamily === "string"
            ? (session.adaptiveIntelligence as Record<string, unknown>).lockedRouteFamily
            : session.routeFamily ?? null,
        phaseAccounting: {
          rawPhasePassedEventCount: phaseLogs.filter((event) => event.action === "phase_passed").length,
          rawPhaseResultEventCount: phaseLogs.length,
          phaseResults: phaseLogs.map((event) => {
            const details = (event.details as Record<string, unknown> | null) ?? {};
            return {
              action: event.action,
              phaseId: typeof details.phaseId === "string" ? details.phaseId : null,
              model: typeof details.model === "string" ? details.model : null,
              provider: typeof details.provider === "string" ? details.provider : null,
              retries: typeof details.retries === "number" ? details.retries : null,
              phaseTimings: details.phaseTimings ?? null,
              errorClass: typeof details.errorClass === "string" ? details.errorClass : null,
              errorMessage: typeof details.errorMessage === "string" ? details.errorMessage : null,
            };
          }),
          distinctCompletedPhaseIds: executionFacts.completedPhaseIds,
          failedPhaseIds: executionFacts.failedPhaseIds,
          semanticRerunCount: executionFacts.rerunCount,
        },
        terminalization: {
          sessionStatus: session.status ?? null,
          publicationState: phaseModelsDelivery?.publicationState ?? null,
          outputStatus: phaseModelsDelivery?.kind === "deliverable"
            ? "delivered"
            : phaseModelsDelivery?.kind === "non_delivery"
              ? (phaseModelsDelivery.publicationState === "withheld" ? "withheld" : "failed")
              : null,
          currentPhaseIndex: session.currentPhaseIndex ?? null,
          synthesisStatus: typeof _phaseModelsAi.synthesisStatus === "string" ? _phaseModelsAi.synthesisStatus : null,
          humanEvaluationRequired:
            _phaseModelsAi.humanEvaluationRequired === true || _phaseModelsAuditNoViable,
          noUsableAnswerCode: _phaseModelsNoUsableCode,
          terminalStateLocked: _phaseModelsAi.terminalStateLocked === true,
          finalizationClaimedBy: session.finalizationClaimedBy ?? null,
        },
      });
    } catch (err) {
      logApiError(req, err, "phase-models");
      return res.status(500).json({ message: "Failed to fetch phase models" });
    }
  });

  // Task #960 — live artifact exports. Both endpoints reuse the same
  // deterministic builder + gate that powers the on-screen artifact, so
  // the downloaded file is byte-identical to what the user sees.
  async function loadArtifactForExport(req: any, res: any): Promise<{
    document: any;
    sessionId: number;
    isAdmin: boolean;
    canonicalPublicAnswer: string | null;
  } | null> {
    const isAdmin = await checkAdminToken(req);
    if (!isAdmin) {
      if (!(await requireSessionToken(req, res))) return null;
    }
    const sessionId = Number(req.params.id);
    if (isNaN(sessionId)) { res.status(404).json({ message: "Session not found" }); return null; }
    const session = await storage.getSession(sessionId);
    if (!session) { res.status(404).json({ message: "Session not found" }); return null; }
    if (!isAdmin) {
      const token = getSessionToken(req) as string;
      const userSession = await storage.getUserSessionByToken(token);
      const owns =
        (session.userSessionId && userSession?.id === session.userSessionId)
        || (session.inviteCodeId && userSession?.inviteCodeId === session.inviteCodeId);
      if (!owns) { res.status(404).json({ message: "Session not found" }); return null; }
    }
    let canonicalPublicAnswer: string | null = null;
    if (!isAdmin) {
      const delivery = await resolveCanonicalRoutePublicDelivery(session);
      if (delivery.kind !== "deliverable") {
        sendCanonicalPublicDeliveryFailure(res, delivery, `artifact-export:${sessionId}`);
        return null;
      }
      canonicalPublicAnswer = delivery.body;
    }
    let document: any = null;
    if (isAdmin) {
      const { buildArtifactDocumentForSession } = await import("./lib/runtime/output/artifact-for-session");
      document = await buildArtifactDocumentForSession(sessionId);
      if (!document) { res.status(503).json({ message: "Artifact unavailable" }); return null; }
    }
    return { document, sessionId, isAdmin, canonicalPublicAnswer };
  }
