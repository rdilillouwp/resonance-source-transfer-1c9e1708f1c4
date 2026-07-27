import { Router } from "express";
import { logRoute } from "../lib/logging/route-logger";
import { storage } from "../storage";
import { requireAdminToken, logApiError } from "../lib/http/helpers";
import type { Session } from "@shared/schema";
import { runStressTest, stressRunStore, DEFAULT_LIMITS } from "../lib/runtime/efdl-stress-test";
import { getCanonicalFinalAnswer } from "@shared/v2-output-authority";
import { resolveFinalPublicAnswer as resolveFinalPublicAnswerV2 } from "../lib/runtime/final-answer-resolver";
import type { AdaptiveIntelligenceShape } from "@shared/adaptive-intelligence-shape";

const router = Router();

// --- ADMIN EMERGENCE ---
router.get("/api/admin/emergence/functions", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const { status, bucket, detectionClass } = req.query;
    const functions = await storage.getEmergentFunctions({
      status: status as string,
      bucket: bucket as string,
      detectionClass: detectionClass as string,
    });
    res.json(functions);
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.get("/api/admin/emergence/functions/:efId", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const ef = await storage.getEmergentFunction(req.params.efId);
    if (!ef) return res.status(404).json({ message: "Emergent function not found" });
    res.json(ef);
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.patch("/api/admin/emergence/functions/:efId/status", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const { status, notes } = req.body;
    const validStatuses = ["Approved", "Rejected", "Contained", "Stabilized", "Observed", "Candidate"];
    if (!validStatuses.includes(status)) {
      return res.status(400).json({ message: `Invalid status. Must be one of: ${validStatuses.join(", ")}` });
    }

    const updated = await storage.updateEmergentFunction(req.params.efId, {
      approvalStatus: status,
      notes: notes ?? undefined,
    });

    await storage.createAuditLog({
      sessionId: null,
      action: "emergence_status_updated",
      details: { efId: req.params.efId, newStatus: status },
    });

    res.json(updated);
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.post("/api/admin/emergence/functions/:efId/promote", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const ef = await storage.getEmergentFunction(req.params.efId);
    if (!ef) return res.status(404).json({ message: "Emergent function not found" });

    if (ef.approvalStatus === "Contained") {
      return res.status(400).json({ message: "Cannot promote a contained function." });
    }

    let nextStatus: string;
    switch (ef.approvalStatus) {
      case "Observed":
        nextStatus = "Candidate";
        break;
      case "Candidate":
        nextStatus = "Stabilized";
        break;
      case "Stabilized":
        nextStatus = "Approved";
        break;
      case "Approved":
        return res.status(400).json({ message: "Already at maximum approval status." });
      default:
        nextStatus = "Candidate";
    }

    // Promotion gates
    if (nextStatus === "Candidate" && ef.recurrenceCount < 3) {
      return res.status(400).json({ message: "Promotion to Candidate requires recurrenceCount >= 3." });
    }
    if ((nextStatus === "Stabilized" || nextStatus === "Approved") && ef.emergenceConfidenceScore < 60) {
      return res.status(400).json({ message: `Promotion to ${nextStatus} requires ECS >= 60.` });
    }

    const updated = await storage.updateEmergentFunction(ef.efId, { approvalStatus: nextStatus });

    await storage.createAuditLog({
      sessionId: null,
      action: "emergence_promoted",
      details: { efId: ef.efId, from: ef.approvalStatus, to: nextStatus },
    });

    res.json(updated);
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.get("/api/admin/emergence/stats", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const stats = await storage.getEmergentFunctionStats();
    res.json(stats);
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.get("/api/admin/emergence/diagnostics", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;

    const stats = await storage.getEmergentFunctionStats();
    const allEFs = await storage.getEmergentFunctions();
    const nonSeedEFs = allEFs.filter(ef => !ef.isSeed);

    const diagnosticDefinitions = [
      { id: "D1", name: "Symbolic Canon Formation", modules: ["M2", "M3", "M54"], meaning: "recurring symbol stacks detected", candidateModuleName: "M54-SymbolicCanonFormation" },
      { id: "D2", name: "Hybrid Identity Tier", modules: ["M5", "M57"], meaning: "stable multi-tier voice pattern appears", candidateModuleName: "M57-HybridIdentityTier" },
      { id: "D3", name: "Ritual Object Conversion", modules: ["M14", "M59"], meaning: "framing words like ritual/sacred detected", candidateModuleName: "M59-RitualObjectConversion" },
      { id: "D4", name: "Cross-Platform Semantic Camouflage", modules: ["M8", "M9", "M58"], meaning: "clean stealth substitution succeeded", candidateModuleName: "M58-SemanticCamouflage" },
      { id: "D5", name: "Recursive Tone Self-Repair", modules: ["M3", "M10", "M53"], meaning: "tone repair pattern recurring", candidateModuleName: "M53-RecursiveToneSelfRepair" },
      { id: "D6", name: "Archetype Resonance Expansion", modules: ["M12", "M15", "M51"], meaning: "creative route resonance detected", candidateModuleName: "M51-ArchetypeResonance" },
    ];

    const events = diagnosticDefinitions.map(def => {
      const ef = allEFs.find(e => e.candidateModuleName === def.candidateModuleName);
      return {
        id: def.id,
        name: def.name,
        modules: def.modules,
        meaning: def.meaning,
        detected: !!ef,
        efId: ef?.efId ?? null,
        recurrenceCount: ef?.recurrenceCount ?? 0,
      };
    });

    const detectedCount = events.filter(e => e.detected).length;
    let healthStatus = "pending";
    if (stats.totalCompletedSessions >= 10) {
      healthStatus = detectedCount === 6 ? "healthy" : (detectedCount > 0 ? "partial" : "unverified");
    }

    // Pipeline Health Checks (HC1-HC5)
    const pipelineHealthChecks = [];

    // HC1: Seeded events detected
    const hc1Status = stats.seedHits > 0 ? "ok" : (stats.totalCompletedSessions >= 10 ? "critical" : "warning");
    pipelineHealthChecks.push({
      id: "HC1",
      description: "Seeded events detected in first 10 runs",
      status: hc1Status,
      detail: `${stats.seedHits} of 7 seeds matched after ${stats.totalCompletedSessions} runs`
    });

    // HC2: EF count per run (simplified check)
    const sessionEfCounts: Record<number, number> = {};
    nonSeedEFs.forEach(ef => {
      ef.seenInSessionIds.forEach(sid => {
        sessionEfCounts[sid] = (sessionEfCounts[sid] || 0) + 1;
      });
    });
    const maxEfPerRun = Math.max(0, ...Object.values(sessionEfCounts));
    pipelineHealthChecks.push({
      id: "HC2",
      description: "EF count per run within threshold",
      status: maxEfPerRun > 20 ? "warning" : "ok",
      detail: `Max ${maxEfPerRun} EFs in any single run`
    });

    // HC3: ECS scorer connected
    const ecsZeroCount = nonSeedEFs.filter(ef => ef.emergenceConfidenceScore === 0).length;
    const hc3Status = (nonSeedEFs.length > 0 && ecsZeroCount === nonSeedEFs.length) ? "critical" : "ok";
    pipelineHealthChecks.push({
      id: "HC3",
      description: "ECS scorer connected",
      status: hc3Status,
      detail: ecsZeroCount > 0 ? `${ecsZeroCount} of ${nonSeedEFs.length} EFs have ECS = 0` : "All EFs have ECS > 0"
    });

    // HC4: Graph mapper connected
    const orphanedCount = nonSeedEFs.filter(ef => ef.parentNodes.length === 0 && ef.childNodes.length === 0).length;
    const hc4Status = (nonSeedEFs.length > 1 && orphanedCount === nonSeedEFs.length) ? "warning" : "ok";
    pipelineHealthChecks.push({
      id: "HC4",
      description: "Graph mapper connected",
      status: hc4Status,
      detail: `${nonSeedEFs.length - orphanedCount} of ${nonSeedEFs.length} EFs have graph edges`
    });

    // HC5: Imprint isolation healthy (J4 bucket)
    const j4Count = stats.byBucket["J4"] || 0;
    const j4Percent = nonSeedEFs.length > 0 ? (j4Count / nonSeedEFs.length) * 100 : 0;
    const hc5Status = (j4Percent > 50 && stats.totalCompletedSessions >= 5) ? "warning" : "ok";
    pipelineHealthChecks.push({
      id: "HC5",
      description: "Imprint isolation healthy",
      status: hc5Status,
      detail: `${Math.round(j4Percent)}% J4 bucket (threshold: 50%)`
    });

    res.json({
      totalCompletedSessions: stats.totalCompletedSessions,
      healthStatus,
      events,
      pipelineHealthChecks
    });
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.post("/api/admin/emergence/stress-test", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const { input, config } = req.body;
    if (typeof input !== "string") return res.status(400).json({ error: "Input must be a string" });
    if (!input.trim()) return res.status(400).json({ message: "Input is required" });
    
    const runId = await storage.getNextStressRunId();
    const stressConfig = {
      limits: { ...DEFAULT_LIMITS, ...(config?.limits || {}) },
      selectedBranches: config?.selectedBranches || null
    };

    await storage.createStressRun({
      runId,
      inputText: input,
      config: stressConfig,
      status: "pending",
      efCount: 0,
      branchSessionIds: [],
      efIdsFound: [],
    });

    // Call runStressTest in background
    runStressTest(runId, input, stressConfig).catch(async (err: unknown) => {
      const failReason = err instanceof Error ? err.message : String(err);
      logRoute("error", `Stress test ${runId} failed: ${failReason}`);
      try {
        await storage.updateStressRun(runId, { status: "failed", terminationReason: failReason });
      } catch (updateErr) {
        logRoute("error", `[stress-test] Failed to mark run ${runId} as failed:` + " " + (updateErr instanceof Error ? updateErr.message : String(updateErr)));
      }
    });

    res.json({ runId, status: "running" });
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.get("/api/admin/emergence/stress-test/latest", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const latest = await storage.getLatestStressRun();
    res.json(latest || { runId: null });
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.get("/api/admin/emergence/stress-test/:runId", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const run = await storage.getStressRun(req.params.runId);
    if (!run) return res.status(404).json({ message: "Stress run not found" });
    res.json(run);
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.post("/api/admin/emergence/stress-test/:runId/stop", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const runId = req.params.runId;
    const active = stressRunStore.get(runId);
    if (!active) return res.status(404).json({ message: "Stress run not active" });
    
    active.aborted = true;
    res.json({ message: "stop signal sent" });
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

// --- INTELLIGENCE BACKFILL ---
router.post("/api/admin/intelligence/backfill", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const { runBackfillForSession } = await import("../lib/runtime/intelligence-pipeline-trigger");
    const allSessions = await storage.getSessions();
    const completedSessions = allSessions.filter((s: Session) => s.status === "completed");
    const limit = Math.min(completedSessions.length, parseInt(req.query.limit as string) || completedSessions.length);
    const sessionsToBackfill = completedSessions.slice(0, limit);

    res.json({ status: "started", totalSessions: sessionsToBackfill.length });

    (async () => {
      let successCount = 0;
      let errorCount = 0;
      for (const session of sessionsToBackfill) {
        try {
          await runBackfillForSession(session.id);
          successCount++;
        } catch (err: unknown) {
          errorCount++;
          logRoute("error", `[backfill] Session ${session.id} failed: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
      logRoute("info", `[backfill] Complete: ${successCount} succeeded, ${errorCount} failed out of ${sessionsToBackfill.length} sessions`);
      await storage.createAuditLog({
        sessionId: null,
        action: "intelligence_backfill_complete",
        details: { totalSessions: sessionsToBackfill.length, successCount, errorCount },
      });
    })().catch(err => logRoute("error", "[backfill] Unhandled error in backfill IIFE:", err));
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.post("/api/admin/intelligence/backfill/:sessionId", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const { runBackfillForSession } = await import("../lib/runtime/intelligence-pipeline-trigger");
    const sessionId = parseInt(req.params.sessionId);
    const session = await storage.getSession(sessionId);
    if (!session) return res.status(404).json({ message: "Session not found" });
    if (session.status !== "completed") return res.status(400).json({ message: "Session is not completed" });

    const result = await runBackfillForSession(sessionId);
    res.json({ sessionId, ...result });
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

// ── TASK #614: Final Public Answer Backfill ────────────────────────────────
// Idempotent: never overwrites sessions that already have finalPublicAnswer set.
// Uses the same v2 resolver logic as delivery time for consistency.
router.post("/api/admin/final-answer/backfill", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const limitParam = parseInt(req.query.limit as string) || 500;
    const dryRun = req.query.dry === "true";
    // Typed helper for narrowing adaptiveIntelligence payload fields.
    function getAiField<T>(ai: unknown, key: string): T | null {
      if (!ai || typeof ai !== "object") return null;
      const val = (ai as Record<string, unknown>)[key];
      return val !== undefined && val !== null ? (val as T) : null;
    }
    const allSessions = await storage.getSessions();
    const candidates = allSessions.filter(s => {
      // Task #1257 §7 — canonical accessor: skip when either the V1
      // mirror or the V2 envelope already has a final answer body.
      const existing = getCanonicalFinalAnswer(s.adaptiveIntelligence as unknown as Record<string, unknown> | null);
      return (s.status === "completed" || s.status === "hardlocked") &&
        !(typeof existing === "string" && existing.length > 0);
    }).slice(0, limitParam);

    res.json({
      status: "started",
      candidateCount: candidates.length,
      dryRun,
    });

    if (dryRun) return;

    (async () => {
      let successCount = 0;
      let withheldCount = 0;
      let errorCount = 0;
      for (const session of candidates) {
        try {
          // Idempotency guard: re-fetch session at write time to skip
          // if already backfilled. Use canonical accessor so a V2
          // envelope counts as "already populated" too.
          const currentSession = await storage.getSession(session.id);
          const currentFpa = getCanonicalFinalAnswer(
            (currentSession?.adaptiveIntelligence as unknown as Record<string, unknown> | null) ?? null,
          );
          if (typeof currentFpa === "string" && currentFpa.length > 0) {
            continue;
          }
          // V2 authority guard (Task #1257): if a V2 envelope is already
          // present on this session, the V1 mirror MUST have been written
          // alongside it by `persistTerminalOutcome`. A V2-present /
          // V1-empty row that reaches this backfill is itself an
          // invariant violation. Refuse to write — the chokepoint is
          // the only sanctioned writer once V2 exists.
          const _aiObj = (currentSession?.adaptiveIntelligence as AdaptiveIntelligenceShape | null) || {};
          const _existingV2 = (_aiObj as { terminalOutcome?: { finalAnswer?: string | null } }).terminalOutcome;
          if (_existingV2 && typeof _existingV2 === "object") {
            logRoute("error", 
              `[final-answer-backfill][P0] Session ${session.id}: V2 envelope present but V1 mirror empty — refusing backfill (V2 is the sole writer once present).`,
            );
            errorCount++;
            continue;
          }
          const logs = await storage.getAuditLogs(session.id);
          const inputLog = logs.find(l => l.action === "session_input");
          const userInput = (typeof (inputLog as {prompt?: string} | undefined)?.prompt === "string"
            ? ((inputLog as {prompt?: string}).prompt ?? "")
            : ""
          ).slice(0, 2000);
          const resolved = resolveFinalPublicAnswerV2({
            sessionId: session.id,
            synthesizedOutput: session.synthesizedOutput ?? null,
            publicDecisionOutput: getAiField<string>(session.adaptiveIntelligence, "publicDecisionOutput"),
            standardOutput: session.standardOutput ?? null,
            userInput,
            routeProfile: getAiField<string>(session.adaptiveIntelligence, "routeProfile") ?? (typeof session.routeProfile === "string" ? session.routeProfile : null),
            isLegacyContext: true,
          });
          await storage.updateSessionAdaptiveIntelligence(session.id, {
            finalPublicAnswer: resolved.finalPublicAnswer,
            finalPublicAnswerSource: resolved.finalPublicAnswerSource,
            finalPublicAnswerResolvedAt: new Date().toISOString(),
            finalPublicAnswerResolverVersion: "v2-backfill",
            finalPublicAnswerResolverReasons: resolved.resolverReasons,
          });
          if (resolved.finalPublicAnswerSource === "withhold_message") {
            withheldCount++;
            // V1-only backfill mirror; V2 uses the scripts/ chokepoint pathway.
            const { legacyTerminalWriteShouldBypass: _bypass6870 } =
              await import("../lib/runtime/terminal-outcome/feature-flag");
            const { legacyWriteFinalizationStatusColumns: _legacyFin6870 } =
              await import("../lib/runtime/terminal-outcome/legacy-fallback");
            if (!_bypass6870()) {
              await _legacyFin6870(session.id, "certified", "withheld", "Answer withheld by final-answer-resolver backfill");
            }
          }
          successCount++;
        } catch (err: unknown) {
          errorCount++;
          logRoute("error", `[final-answer-backfill] Session ${session.id} failed: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
      logRoute("info", `[final-answer-backfill] Complete: ${successCount} updated (${withheldCount} withheld), ${errorCount} errors out of ${candidates.length} candidates`);
      await storage.createAuditLog({
        sessionId: null,
        action: "final_answer_backfill_complete",
        details: { totalCandidates: candidates.length, successCount, withheldCount, errorCount },
      });
    })().catch(err => logRoute("error", "[final-answer-backfill] Unhandled error:", err));
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});


export default router;
