import { Router } from "express";
import { logRoute } from "../lib/logging/route-logger";
import { storage } from "../storage";
import { requireAdminToken, logApiError } from "../lib/http/helpers";
import type { CrossRunPattern, Session } from "@shared/schema";

interface RawBehavioralEventInput {
  signalType?: unknown;
  signalValue?: unknown;
  elementId?: unknown;
  metadata?: unknown;
}

const router = Router();

// --- CROSS-RUN PATTERN REGISTRY ---
router.get("/api/admin/cross-run-patterns", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const filters: { status?: string; type?: string; runId?: number } = {};
    if (req.query.status) filters.status = String(req.query.status);
    if (req.query.type) filters.type = String(req.query.type);
    if (req.query.runId) filters.runId = Number(req.query.runId);
    const patterns = await storage.getCrossRunPatterns(filters);
    res.json(patterns);
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.get("/api/admin/cross-run-patterns/summary", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const summary = await storage.getCrossRunPatternSummary();
    res.json(summary);
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.get("/api/admin/cross-run-patterns/:id", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const pattern = await storage.getCrossRunPattern(Number(req.params.id));
    if (!pattern) return res.status(404).json({ message: "Pattern not found" });
    res.json(pattern);
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.patch("/api/admin/cross-run-patterns/:id", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const id = Number(req.params.id);
    const existing = await storage.getCrossRunPattern(id);
    if (!existing) return res.status(404).json({ message: "Pattern not found" });

    const validStatuses = ["candidate_pattern", "recurring_pattern", "canon_grade_motif", "unstable_pattern", "deprecated_pattern"];
    const updates: Partial<Pick<CrossRunPattern, "canonizationStatus" | "suggestedCanonName" | "notes">> = {};

    if (req.body.canonizationStatus !== undefined) {
      if (!validStatuses.includes(req.body.canonizationStatus)) {
        return res.status(400).json({ message: `Invalid status. Must be one of: ${validStatuses.join(", ")}` });
      }
      updates.canonizationStatus = req.body.canonizationStatus as string;
    }
    if (req.body.suggestedCanonName !== undefined) {
      if (typeof req.body.suggestedCanonName !== "string" || req.body.suggestedCanonName.length > 200) {
        return res.status(400).json({ message: "suggestedCanonName must be a string under 200 characters" });
      }
      updates.suggestedCanonName = (req.body.suggestedCanonName as string) || null;
    }
    if (req.body.notes !== undefined) {
      if (typeof req.body.notes !== "string" || req.body.notes.length > 2000) {
        return res.status(400).json({ message: "notes must be a string under 2000 characters" });
      }
      updates.notes = (req.body.notes as string) || null;
    }

    if (Object.keys(updates).length === 0) return res.status(400).json({ message: "No valid fields to update" });

    const updated = await storage.updateCrossRunPattern(id, updates);
    res.json(updated);
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.get("/api/admin/sessions/:id/cross-run-notes", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const sessionId = Number(req.params.id);
    const session = await storage.getSession(sessionId);
    if (!session) return res.status(404).json({ message: "Session not found" });
    if (session.status !== "completed") return res.status(400).json({ message: "Cross-run notes are only available for completed sessions" });

    const patterns = await storage.getCrossRunPatternsBySession(sessionId);
    const matched = patterns.filter(p => p.patternType === "symbol_cluster");
    const driftPatterns = patterns.filter(p => p.patternType === "drift_detection");
    const canonRecommendations = matched.filter(p => p.canonizationStatus === "canon_grade_motif");
    const emerging = matched.filter(p => p.canonizationStatus === "candidate_pattern");
    const recurring = matched.filter(p => p.canonizationStatus === "recurring_pattern");

    res.json({
      sessionId,
      matchedPatterns: matched,
      emergingPatterns: emerging,
      recurringMotifs: recurring,
      canonizationRecommendations: canonRecommendations,
      driftWarnings: driftPatterns,
    });
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.post("/api/admin/sessions/:id/run-pattern-scan", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const sessionId = Number(req.params.id);
    const session = await storage.getSession(sessionId);
    if (!session) return res.status(404).json({ message: "Session not found" });
    if (session.status !== "completed") return res.status(400).json({ message: "Only completed sessions can be scanned" });

    const { runCrossRunPatternDetection } = await import("../lib/runtime/cross-run-pattern-engine");
    await runCrossRunPatternDetection(sessionId);
    const patterns = await storage.getCrossRunPatternsBySession(sessionId);
    res.json({ message: "Pattern scan complete", patternsFound: patterns.length });
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.post("/api/admin/analysis/backfill", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const allSessions = await storage.getSessions();
    const completedSessions = allSessions.filter((s: Session) => s.status === "completed");

    const existingAuditLogs = await storage.getAuditLogs();
    const allEngines = ["emergence_detection", "cross_run_pattern_detection", "resonance_pattern_extraction"];
    const sessionEngineMap = new Map<number, Set<string>>();
    for (const log of existingAuditLogs) {
      const details = log.details as Record<string, unknown> | null;
      if (log.action === "analysis_pipeline_completed" && log.sessionId && details?.engine) {
        if (!sessionEngineMap.has(log.sessionId)) sessionEngineMap.set(log.sessionId, new Set());
        sessionEngineMap.get(log.sessionId)!.add(details.engine as string);
      }
    }

    const needsWork = completedSessions.filter((s: Session) => {
      const done = sessionEngineMap.get(s.id);
      return !done || allEngines.some(e => !done.has(e));
    });
    const limit = Math.min(needsWork.length, Number(req.body?.limit) || 200);
    const toProcess = needsWork.slice(0, limit);

    let processed = 0;
    let errors = 0;
    const results: { sessionId: number; status: string; enginesRun: string[]; enginesFailed: string[] }[] = [];

    const allEFs = await storage.getEmergentFunctions().catch(err => { logRoute("error", `[SPINE] Failed to get emergent functions:`, err); return []; });
    const efSessionIds = new Set<number>();
    for (const ef of allEFs) {
      if (!ef.isSeed) {
        if (ef.firstSeenSessionId) efSessionIds.add(ef.firstSeenSessionId);
        if (ef.lastSeenSessionId) efSessionIds.add(ef.lastSeenSessionId);
        for (const sid of (ef.seenInSessionIds || [])) efSessionIds.add(sid);
      }
    }

    const allResonance = await storage.getResonancePatterns().catch(err => { logRoute("error", `[SPINE] Failed to get resonance patterns:`, err); return []; });
    const resonanceSessionIds = new Set<number>();
    for (const rp of allResonance) {
      for (const sid of (rp.sessionIds || [])) resonanceSessionIds.add(sid);
    }

    const allCrossRun = await storage.getCrossRunPatterns().catch(err => { logRoute("error", `[SPINE] Failed to get cross-run patterns:`, err); return []; });
    const crossRunSessionIds = new Set<number>();
    for (const crp of allCrossRun) {
      for (const rid of (crp.matchedRunIds || [])) crossRunSessionIds.add(rid);
    }

    for (const session of toProcess) {
      const doneEngines = sessionEngineMap.get(session.id) || new Set<string>();
      if (efSessionIds.has(session.id)) doneEngines.add("emergence_detection");
      if (crossRunSessionIds.has(session.id)) doneEngines.add("cross_run_pattern_detection");
      if (resonanceSessionIds.has(session.id)) doneEngines.add("resonance_pattern_extraction");
      const enginesRun: string[] = [];
      const enginesFailed: string[] = [];

      if (!doneEngines.has("emergence_detection")) {
        try {
          const { runEmergenceDetection } = await import("../lib/runtime/emergence-detector");
          await runEmergenceDetection(session.id);
          await storage.createAuditLog({ sessionId: session.id, action: "analysis_pipeline_completed", details: { engine: "emergence_detection", trigger: "backfill" } });
          enginesRun.push("emergence_detection");
        } catch (err: unknown) {
          logRoute("error", `[BACKFILL] Emergence detection error for session ${session.id}:` + " " + (err instanceof Error ? err.message : String(err)));
          enginesFailed.push("emergence_detection");
        }
      }
      if (!doneEngines.has("cross_run_pattern_detection")) {
        try {
          const { runCrossRunPatternDetection } = await import("../lib/runtime/cross-run-pattern-engine");
          await runCrossRunPatternDetection(session.id);
          await storage.createAuditLog({ sessionId: session.id, action: "analysis_pipeline_completed", details: { engine: "cross_run_pattern_detection", trigger: "backfill" } });
          enginesRun.push("cross_run_pattern_detection");
        } catch (err: unknown) {
          logRoute("error", `[BACKFILL] Cross-run pattern detection error for session ${session.id}:` + " " + (err instanceof Error ? err.message : String(err)));
          enginesFailed.push("cross_run_pattern_detection");
        }
      }
      if (!doneEngines.has("resonance_pattern_extraction")) {
        try {
          const { postRunPatternExtraction } = await import("../lib/runtime/resonance-pattern-registry");
          await postRunPatternExtraction(session.id);
          await storage.createAuditLog({ sessionId: session.id, action: "analysis_pipeline_completed", details: { engine: "resonance_pattern_extraction", trigger: "backfill" } });
          enginesRun.push("resonance_pattern_extraction");
        } catch (err: unknown) {
          logRoute("error", `[BACKFILL] Resonance pattern extraction error for session ${session.id}:` + " " + (err instanceof Error ? err.message : String(err)));
          enginesFailed.push("resonance_pattern_extraction");
        }
      }

      processed++;
      if (enginesFailed.length > 0) errors++;
      results.push({ sessionId: session.id, status: enginesFailed.length > 0 ? "partial" : "complete", enginesRun, enginesFailed });
    }

    await storage.createAuditLog({
      sessionId: null,
      action: "analysis_backfill_completed",
      details: {
        totalCompleted: completedSessions.length,
        sessionsNeedingWork: needsWork.length,
        processed,
        errors,
      },
    });

    res.json({
      message: "Backfill complete",
      totalCompleted: completedSessions.length,
      sessionsNeedingWork: needsWork.length,
      processed,
      errors,
      results,
    });
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

// ── Behavioral Feedback Integration Layer Routes ─────────────────────────

router.post("/api/admin/sessions/:id/behavioral-events", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const sessionId = parseInt(req.params.id as string);
    const { events } = req.body;
    if (!Array.isArray(events) || events.length === 0) {
      return res.status(400).json({ message: "events array required" });
    }
    const insertData = (events as RawBehavioralEventInput[]).slice(0, 100).map((e) => ({
      sessionId,
      signalType: String(e.signalType || ""),
      signalValue: e.signalValue != null ? String(e.signalValue) : undefined,
      elementId: e.elementId != null ? String(e.elementId) : undefined,
      metadata: e.metadata != null ? e.metadata : undefined,
    }));
    const created = await storage.createBehavioralEvents(insertData);
    res.json({ count: created.length });
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.get("/api/admin/sessions/:id/behavioral-events", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const sessionId = parseInt(req.params.id as string);
    const events = await storage.getBehavioralEventsBySession(sessionId);
    res.json(events);
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.get("/api/admin/sessions/:id/behavioral-resonance", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const sessionId = parseInt(req.params.id as string);
    const score = await storage.getBehavioralResonanceScore(sessionId);
    const citations = await storage.getResearchCitationsBySession(sessionId);
    const events = await storage.getBehavioralEventsBySession(sessionId);
    res.json({ score: score || null, citations, eventCount: events.length });
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.post("/api/admin/sessions/:id/run-phase-15b", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const sessionId = parseInt(req.params.id as string);
    const symbolExtractions = await storage.getSymbolExtractionsBySession(sessionId);
    const symbols = symbolExtractions.flatMap(se => se.symbols).slice(0, 20);
    const auditLogs = await storage.getAuditLogs(sessionId);
    const phase3Log = auditLogs.find(l => l.action === "phase_passed" && l.details?.phaseId === "phase_3");
    const toneCodes: string[] = [];
    const archetypes: string[] = [];
    if (phase3Log?.output) {
      const toneKeywords = ["ironic", "defiant", "nostalgic", "reverent", "satirical", "sincere", "melancholic", "triumphant", "rebellious", "contemplative", "provocative", "tender"];
      for (const kw of toneKeywords) {
        if (phase3Log.output.toLowerCase().includes(kw)) toneCodes.push(kw);
      }
    }
    const phase6Log = auditLogs.find(l => l.action === "phase_passed" && l.details?.phaseId === "phase_6");
    if (phase6Log?.output) {
      const archetypeKeywords = ["Witness", "Vessel", "Architect", "Warrior", "Sage", "Rebel", "Shadow", "Creator", "Explorer", "Hero"];
      for (const kw of archetypeKeywords) {
        if (phase6Log.output.includes(kw)) archetypes.push(kw);
      }
    }
    const { executePhase15B } = await import("../lib/runtime/executors/phase-15b-executor");
    const result = await executePhase15B({ sessionId, symbolStack: symbols, toneCodes, archetypes });
    res.json(result);
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.get("/api/admin/sessions/:id/evidence-credibility", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const sessionId = parseInt(req.params.id as string);
    const report = await storage.getEvidenceCredibilityReport(sessionId);

    const decisionsMap = new Map(report.decisions.map(d => [d.evidenceItemId, d]));

    const transformedItems = report.items.map(item => {
      const decision = decisionsMap.get(item.id);
      return {
        id: item.id,
        sessionId: item.sessionId,
        sourceType: item.sourceType,
        evidenceType: item.evidenceType,
        rawContent: item.rawText,
        baseCredibilityScore: item.baseCredibilityScore || "0",
        evidentiaryStrength: item.evidentiaryStrength || "0",
        reasoningWeight: item.reasoningWeight || "0",
        decisionClass: decision ? decision.decisionClass : 0,
        decisionLabel: decision ? decision.decisionLabel : "unknown",
        memoryStatus: item.memoryStatus,
        eliminationEligible: item.eliminationPrivilege,
        promptInjectionDetected: (item.explanatoryNotes || "").toLowerCase().includes("injection"),
        sourceClassPrior: item.sourceDefaultPrior,
      };
    });

    const transformedClaims = report.claims.map(c => {
      const parentItem = report.items.find(i => i.id === c.evidenceItemId);
      const broadTerms = parentItem?.explanatoryNotes?.match(/Broad terms operationalized:\s*(.+?)(?:\s*\||$)/i);
      return {
        id: c.id,
        evidenceItemId: c.evidenceItemId,
        claimText: c.claimText,
        claimType: c.claimCategory,
        claimScope: c.claimScope || null,
        temporalScope: c.temporalScope || null,
        measurementType: c.measurementType || null,
        normalizedText: c.normalizedText || c.claimText,
        confidence: parentItem?.baseCredibilityScore || "0.50",
        broadTermsDetected: broadTerms ? broadTerms[1].split(",").map((t: string) => t.trim()) : [],
      };
    });

    const dimensionWeights: Record<string, number> = {
      traceability: 0.10, verification: 0.10, methodologicalQuality: 0.12,
      sampleAdequacy: 0.08, domainRelevance: 0.10, temporalRelevance: 0.06,
      independence: 0.08, internalConsistency: 0.08, crossEvidenceConsistency: 0.10,
      falsifiability: 0.06, constructPrecision: 0.07, manipulationRisk: 0.05,
    };
    const dimensionNames = Object.keys(dimensionWeights);
    const claimToItemMap = new Map(report.claims.map(c => [c.id, c.evidenceItemId]));
    let dimIdCounter = 1;
    const transformedDimensions = report.scores.flatMap(s => {
      const evidenceItemId = claimToItemMap.get(s.claimId) || 0;
      const scoreRecord: Record<string, string | null> = {
        traceability: s.traceability,
        verification: s.verification,
        methodologicalQuality: s.methodologicalQuality,
        sampleAdequacy: s.sampleAdequacy,
        domainRelevance: s.domainRelevance,
        temporalRelevance: s.temporalRelevance,
        independence: s.independence,
        internalConsistency: s.internalConsistency,
        crossEvidenceConsistency: s.crossEvidenceConsistency,
        falsifiability: s.falsifiability,
        constructPrecision: s.constructPrecision,
        manipulationRisk: s.manipulationRisk,
      };
      return dimensionNames.map(dim => ({
        id: dimIdCounter++,
        evidenceItemId,
        dimensionName: dim.replace(/([A-Z])/g, " $1").trim(),
        score: String(scoreRecord[dim] || "0"),
        weight: String(dimensionWeights[dim]),
        rationale: "",
      }));
    });

    const transformedConflicts = report.conflicts.map(c => ({
      id: c.id,
      sessionId: c.sessionId,
      claimIdA: c.claimIdA,
      claimIdB: c.claimIdB,
      itemAId: claimToItemMap.get(c.claimIdA) || c.claimIdA,
      itemBId: claimToItemMap.get(c.claimIdB) || c.claimIdB,
      conflictType: [
        c.scopeMismatch && "scope",
        c.measurementMismatch && "measurement",
        c.reliabilityAsymmetry && "reliability",
        c.independenceCheck && "independence",
        c.temporalSequenceCheck && "temporal",
      ].filter(Boolean).join(", ") || "general",
      resolution: c.conflictStatus,
      resolvedBy: "system",
    }));

    const avgCred = transformedItems.length > 0 ? transformedItems.reduce((s, i) => s + parseFloat(i.baseCredibilityScore), 0) / transformedItems.length : 0;
    const avgStr = transformedItems.length > 0 ? transformedItems.reduce((s, i) => s + parseFloat(i.evidentiaryStrength), 0) / transformedItems.length : 0;
    const avgWt = transformedItems.length > 0 ? transformedItems.reduce((s, i) => s + parseFloat(i.reasoningWeight), 0) / transformedItems.length : 0;

    const dcDist: Record<string, number> = {};
    for (const item of transformedItems) {
      const key = `class_${item.decisionClass}`;
      dcDist[key] = (dcDist[key] || 0) + 1;
    }

    res.json({
      sessionId,
      summary: {
        totalItems: transformedItems.length,
        totalClaims: transformedClaims.length,
        totalConflicts: transformedConflicts.length,
        avgCredibility: avgCred,
        avgStrength: avgStr,
        avgWeight: avgWt,
        memoryEligibleCount: transformedItems.filter(i => i.memoryStatus === "eligible").length,
        memoryIneligibleCount: transformedItems.filter(i => i.memoryStatus === "ineligible").length,
        eliminationEligibleCount: transformedItems.filter(i => i.eliminationEligible).length,
        decisionClassDistribution: dcDist,
      },
      items: transformedItems,
      claims: transformedClaims,
      dimensions: transformedDimensions,
      conflicts: transformedConflicts,
    });
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.post("/api/admin/sessions/:id/run-phase-9b", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const sessionId = parseInt(req.params.id as string);
    const { executePhase9B } = await import("../lib/runtime/executors/phase-9b-executor");
    const result = await executePhase9B({ sessionId });
    res.json(result);
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.get("/api/admin/behavioral-resonance/summary", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const summary = await storage.getBehavioralResonanceSummary();
    res.json(summary);
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.get("/api/admin/behavioral-resonance/scores", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const scores = await storage.getAllBehavioralResonanceScores();
    res.json(scores);
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.get("/api/admin/behavioral-resonance/patterns", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const emergentOnly = req.query.emergent === "true";
    const patterns = await storage.getBehavioralPatterns({ emergentOnly });
    res.json(patterns);
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.get("/api/admin/behavioral-resonance/citations", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const limit = parseInt(req.query.limit as string) || 50;
    const citations = await storage.getRecentResearchCitations(limit);
    res.json(citations);
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.get("/api/admin/behavioral-resonance/correlations", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const { getSymbolBehaviorCorrelations } = await import("../lib/intelligence/symbol-behavior-correlator");
    const correlations = await getSymbolBehaviorCorrelations();
    res.json(correlations);
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.get("/api/admin/behavioral-resonance/feedback-loop-status", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const sessions = await storage.getSessions();
    const completedSessions = sessions.filter(s => s.status === "completed" || s.status === "hardlocked" || s.status === "hardlocked_reviewable").slice(0, 50);
    const statuses = await Promise.all(completedSessions.map(async (session) => {
      const auditLogs = await storage.getAuditLogs(session.id);
      const phase15Completed = auditLogs.some(l => l.action === "phase_passed" && l.details?.phaseId === "phase_15");
      const phase15bExecuted = auditLogs.some(l => l.action === "phase_15b_completed");
      const phase15bRecomputed = auditLogs.some(l => l.action === "phase_15b_recomputed");
      const behavioralEvents = await storage.getBehavioralEventsBySession(session.id);
      const citations = await storage.getResearchCitationsBySession(session.id);
      const resonanceScore = await storage.getBehavioralResonanceScore(session.id);
      const resonanceScored = !!resonanceScore;
      let loopStage: string;
      if (!phase15Completed) {
        loopStage = "awaiting_phase15";
      } else if (phase15bRecomputed) {
        loopStage = "recomputing";
      } else if (resonanceScored) {
        loopStage = "complete";
      } else if (phase15bExecuted && citations.length > 0) {
        loopStage = "scoring";
      } else if (behavioralEvents.length === 0) {
        loopStage = "awaiting_behavior";
      } else if (citations.length === 0) {
        loopStage = "awaiting_research";
      } else {
        loopStage = "scoring";
      }
      const lastLog = auditLogs
        .filter(l => l.action.startsWith("phase_15b"))
        .sort((a, b) => new Date(b.createdAt!).getTime() - new Date(a.createdAt!).getTime())[0];
      return {
        sessionId: session.id,
        phase15Completed,
        phase15bExecuted,
        phase15bRecomputed,
        behavioralEventCount: behavioralEvents.length,
        researchCitationCount: citations.length,
        resonanceScored,
        loopStage,
        lastUpdated: lastLog?.createdAt || null,
      };
    }));
    const relevantStatuses = statuses.filter(s => s.phase15Completed || s.behavioralEventCount > 0);
    res.json(relevantStatuses);
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

// --- RESONANCE PATTERN REGISTRY ---
router.get("/api/admin/resonance-patterns", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const filters: { status?: string; minConfidence?: number; minOccurrences?: number } = {};
    if (req.query.status) filters.status = String(req.query.status);
    if (req.query.minConfidence) filters.minConfidence = Number(req.query.minConfidence);
    if (req.query.minOccurrences) filters.minOccurrences = Number(req.query.minOccurrences);
    const patterns = await storage.getResonancePatterns(filters);
    res.json(patterns);
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.get("/api/admin/resonance-patterns/summary", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const { getResonancePatternSummary } = await import("../lib/runtime/resonance-pattern-registry");
    const summary = await getResonancePatternSummary();
    res.json(summary);
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.get("/api/admin/resonance-patterns/emergent", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const emergent = await storage.getEmergentResonanceStructures();
    res.json(emergent);
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.get("/api/admin/resonance-patterns/:id", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const pattern = await storage.getResonancePattern(Number(req.params.id));
    if (!pattern) return res.status(404).json({ message: "Pattern not found" });
    res.json(pattern);
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.get("/api/admin/resonance-patterns/:id/evolution", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const logs = await storage.getPatternEvolutionLogs(Number(req.params.id));
    res.json(logs);
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.get("/api/admin/pattern-evolution-logs", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const limit = req.query.limit ? Number(req.query.limit) : 100;
    const logs = await storage.getAllPatternEvolutionLogs(limit);
    res.json(logs);
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});


export default router;
