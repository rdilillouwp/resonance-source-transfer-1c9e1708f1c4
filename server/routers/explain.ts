import { Router } from "express";
import { logRoute } from "../lib/logging/route-logger";
import { storage } from "../storage";
import { requireAdminToken, logApiError } from "../lib/http/helpers";
import { callModel, PROVIDER_DEFAULT_MODELS } from "../lib/runtime/providers";
import { getAuthenticatedAccount } from "../auth-routes";
import { serializeExplanationForAdmin, computeIntegrityScore } from "../lib/http/route-helpers";
import { compressOutput, DisplayMode } from "../lib/runtime/output-compression-engine";
import { sanitizeProtocolOutput } from "../lib/output-sanitizer";
import { bindGate } from "../lib/background/lifecycle";
import { ALL_PHASE_IDS } from "@shared/constants";
import type { AuditLog, PhaseExecution, EmergentFunction, CrossRunPattern, Session } from "@shared/schema";

const router = Router();

// ── ECPE (Evidence Credibility & Provenance Engine) Endpoints ──────────────

// Task #758: /api/evidence/{intake,score,evaluate} extracted to server/routers/evidence.ts

router.post("/api/memory/pattern/store", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const { storePatternToMemory } = await import("../lib/runtime/ecpe/credibility-engine");
    const { claimId, patternSignature, storedBy } = req.body;
    if (!claimId || !patternSignature) {
      return res.status(400).json({ message: "Missing required fields: claimId, patternSignature" });
    }
    const result = await storePatternToMemory(Number(claimId), patternSignature, storedBy);
    if (!result.stored) {
      return res.status(422).json(result);
    }
    res.status(201).json(result);
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.get("/api/admin/evidence", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const limit = req.query.limit ? Number(req.query.limit) : 100;
    const evidence = await storage.listEvidenceObjects(limit);
    res.json(evidence);
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.get("/api/admin/evidence/:id", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const evidence = await storage.getEvidenceObject(Number(req.params.id));
    if (!evidence) return res.status(404).json({ message: "Evidence not found" });
    const claims = await storage.getClaimsByEvidence(evidence.id);
    const claimsWithScores = await Promise.all(claims.map(async (claim) => {
      const credScore = await storage.getCredibilityScore(claim.id);
      const rWeight = await storage.getReasoningWeight(claim.id);
      return { ...claim, credibilityScore: credScore, reasoningWeight: rWeight };
    }));
    res.json({ evidence, claims: claimsWithScores });
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.post("/api/admin/evidence/:id/quarantine", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const { reason } = req.body;
    if (!reason) return res.status(400).json({ message: "Missing required field: reason" });
    const evidence = await storage.quarantineEvidence(Number(req.params.id), reason);
    res.json(evidence);
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.post("/api/admin/evidence/:id/flag-adversarial", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const evidence = await storage.flagAdversarialEvidence(Number(req.params.id));
    res.json(evidence);
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.post("/api/admin/evidence/claims/:claimId/override", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const { score, reason, adminUser } = req.body;
    if (score === undefined || !reason) {
      return res.status(400).json({ message: "Missing required fields: score, reason" });
    }
    const result = await storage.overrideCredibilityScore(
      Number(req.params.claimId),
      { score: Number(score), reason, adminUser: adminUser || "admin" }
    );
    res.json(result);
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.post("/api/admin/ecpe-memory/:id/remove", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const { reason } = req.body;
    if (!reason) return res.status(400).json({ message: "Missing required field: reason" });
    await storage.removeCorruptedPattern(Number(req.params.id), reason);
    res.json({ success: true });
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.get("/api/admin/ecpe-memory", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const limit = req.query.limit ? Number(req.query.limit) : 100;
    const memory = await storage.listEcpePatternMemory(limit);
    res.json(memory);
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.get("/api/admin/ecpe-contradictions", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const limit = req.query.limit ? Number(req.query.limit) : 200;
    const allEvidence = await storage.listEvidenceObjects(limit);
    const nodes: Array<{ id: number; sourceType: string; credibility: number; claimCount: number }> = [];
    const edges: Array<{ from: number; to: number; type: "supports" | "contradicts"; scoreDelta: number }> = [];

    const evidenceScores = new Map<number, number>();

    for (const ev of allEvidence) {
      const claims = await storage.getClaimsByEvidence(ev.id);
      let avgCred = 0;
      for (const c of claims) {
        const cs = await storage.getCredibilityScore(c.id);
        if (cs) avgCred += cs.baseCredibilityScore;
      }
      avgCred = claims.length > 0 ? avgCred / claims.length : 0;
      evidenceScores.set(ev.id, avgCred);
      nodes.push({ id: ev.id, sourceType: ev.sourceType, credibility: avgCred, claimCount: claims.length });
    }

    for (let i = 0; i < allEvidence.length; i++) {
      for (let j = i + 1; j < allEvidence.length; j++) {
        if (allEvidence[i].sessionId && allEvidence[i].sessionId === allEvidence[j].sessionId) {
          const scoreA = evidenceScores.get(allEvidence[i].id) ?? 0;
          const scoreB = evidenceScores.get(allEvidence[j].id) ?? 0;
          const delta = Math.abs(scoreA - scoreB);
          if (delta > 0.50) {
            edges.push({ from: allEvidence[i].id, to: allEvidence[j].id, type: "contradicts", scoreDelta: delta });
          } else if (delta < 0.15 && scoreA > 0 && scoreB > 0) {
            edges.push({ from: allEvidence[i].id, to: allEvidence[j].id, type: "supports", scoreDelta: delta });
          }
        }
      }
    }

    res.json({ nodes, edges });
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

// ── ECRE: Evidence Conflict Resolution Engine ──────────────────────────────

router.post("/api/admin/conflict/detect", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const sessionId = Number(req.body.sessionId);
    const claimIdA = Number(req.body.claimIdA);
    const claimIdB = Number(req.body.claimIdB);
    if (isNaN(sessionId) || isNaN(claimIdA) || isNaN(claimIdB)) {
      return res.status(400).json({ message: "sessionId, claimIdA, and claimIdB must be valid numbers" });
    }
    const { detectConflictPair } = await import("../lib/runtime/ecre/conflict-engine");
    const result = await detectConflictPair(sessionId, claimIdA, claimIdB);
    res.json(result);
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.post("/api/admin/conflict/resolve", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const sessionId = Number(req.body.sessionId);
    const claimIdA = Number(req.body.claimIdA);
    const claimIdB = Number(req.body.claimIdB);
    if (isNaN(sessionId) || isNaN(claimIdA) || isNaN(claimIdB)) {
      return res.status(400).json({ message: "sessionId, claimIdA, and claimIdB must be valid numbers" });
    }
    const { resolveConflictPair } = await import("../lib/runtime/ecre/conflict-engine");
    const result = await resolveConflictPair(sessionId, claimIdA, claimIdB);
    res.json(result);
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.post("/api/admin/conflict/batch-resolve", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const sessionId = Number(req.body.sessionId);
    if (isNaN(sessionId)) {
      return res.status(400).json({ message: "sessionId must be a valid number" });
    }
    await storage.clearEcreDataBySession(sessionId);
    const { runConflictDetection } = await import("../lib/runtime/ecre/conflict-engine");
    const report = await runConflictDetection(sessionId);
    res.json(report);
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.get("/api/admin/sessions/:id/conflict-report", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const sessionId = parseInt(req.params.id);
    if (isNaN(sessionId)) {
      return res.status(400).json({ message: "Invalid session ID" });
    }
    const [conflicts, weightAdj, quarantined, patternSafety] = await Promise.all([
      storage.getConflictMatrix(sessionId),
      storage.getClaimWeightAdjustmentsBySession(sessionId),
      storage.getEvidenceQuarantineBySession(sessionId),
      storage.getPatternSafetyChecksBySession(sessionId),
    ]);
    res.json({ conflicts, weightAdjustments: weightAdj, quarantined, patternSafety });
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

// Note: seedDatabase + seedEfRegistry + seedProtocolTiers + seedSubscriptionPlans
// + seedCreditPacks are now awaited in server/index.ts BEFORE the HTTP server
// begins accepting traffic (boot hygiene — task #762). Do not re-fire them here.

(async () => {
  await bindGate;
  logRoute("info", "[BOOT-BG] starting: adaptive-intelligence schema migration check");
  try {
    const { pool } = await import("../db");
    await pool.query(`
      ALTER TABLE sessions ADD COLUMN IF NOT EXISTS adaptive_intelligence jsonb;
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS goal_validation_results (
        id SERIAL PRIMARY KEY,
        session_id INTEGER NOT NULL,
        original_goal TEXT NOT NULL,
        goal_classification TEXT NOT NULL DEFAULT 'VALID',
        issues_detected JSONB,
        refined_goal TEXT,
        mutation_type TEXT,
        mutation_reasoning TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL
      );
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS adaptive_memory_entries (
        id SERIAL PRIMARY KEY,
        user_session_id INTEGER NOT NULL,
        pattern_type TEXT NOT NULL,
        description TEXT NOT NULL,
        triggering_conditions TEXT,
        resolution TEXT,
        confidence_score NUMERIC(5,3) NOT NULL DEFAULT '0.5',
        impact_weight NUMERIC(5,3) NOT NULL DEFAULT '0.5',
        decay_score NUMERIC(5,3) NOT NULL DEFAULT '1.0',
        recurrence_count INTEGER NOT NULL DEFAULT 1,
        source_session_id INTEGER,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL
      );
    `);
    await pool.query(`
      ALTER TABLE adaptive_memory_entries ADD COLUMN IF NOT EXISTS recurrence_count INTEGER NOT NULL DEFAULT 1;
    `);
    logRoute("info", "[adaptive-intelligence] Schema migration check complete.");
  } catch (err) {
    logRoute("error", "[adaptive-intelligence] Schema migration failed:" + " " + (err instanceof Error ? err.message : String(err)));
  }
})();

// (Seeds previously fired here are now awaited in server/index.ts pre-bind — task #762.)

(async () => {
  await bindGate;
  logRoute("info", "[BOOT-BG] starting: system-evolution hook registration");
  try {
    const { registerSystemEvolutionHook } = await import("../lib/runtime/system-evolution-hook");
    registerSystemEvolutionHook();
  } catch (e) {
    logRoute("error", `[SYSTEM-EVOLUTION] Failed to register system evolution hook: ${e instanceof Error ? e.message : String(e)}`);
  }
})();

// --- EXPLAIN IT: Session Explainer ---
// Task #972: Persistence + reuse. The endpoint hashes the source data the
// explanation depends on and looks for a matching cached row before paying
// the LLM cost. Pass ?regenerate=1 to force a fresh generation.
router.post("/api/admin/explain/session/:id", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const sessionId = Number(req.params.id);
    if (!sessionId || isNaN(sessionId) || sessionId < 1) {
      return res.status(400).json({ message: "Invalid session ID." });
    }
    const session = await storage.getSession(sessionId);
    if (!session) return res.status(404).json({ message: "Session not found" });

    const phaseExecs = await storage.getPhaseExecutions(sessionId).catch(err => { logRoute("error", `[SPINE] Failed to get phase executions:`, err); return []; });
    const auditLogs = await storage.getAuditLogs(sessionId, 100).catch(err => { logRoute("error", `[SPINE] Failed to get audit logs:`, err); return []; });
    const emergentFns = await storage.getEmergentFunctions().catch(err => { logRoute("error", `[SPINE] Failed to get emergent functions:`, err); return []; });
    const sessionEfs = emergentFns.filter((e: EmergentFunction) => e.firstSeenSessionId === sessionId || e.lastSeenSessionId === sessionId);

    const forceRegenerate = req.query.regenerate === "1" || req.query.regenerate === "true" || req.body?.regenerate === true;
    const accountForAudit = await getAuthenticatedAccount(req).catch(() => null);

    const dataForAI = {
      sessionId: session.id,
      status: session.status,
      provider: session.provider,
      currentPhaseIndex: session.currentPhaseIndex,
      routeProfile: session.routeProfile,
      symbolStack: session.symbolStack,
      toneCode: session.toneCode,
      behavioralSignals: session.behavioralSignals,
      archetypePrediction: session.archetypePrediction,
      engagementScore: session.engagementScore,
      conversionScore: session.conversionScore,
      resonanceRating: session.resonanceRating,
      createdAt: session.createdAt,
      phaseExecutions: phaseExecs.map((p: PhaseExecution) => ({
        phaseId: p.phaseId,
        status: p.status,
        retries: p.retries,
      })),
      auditLogSummary: auditLogs.slice(0, 30).map((l: AuditLog) => ({
        action: l.action,
        details: JSON.stringify(l.details ?? null).slice(0, 200),
      })),
      emergentFunctions: sessionEfs.map((e: EmergentFunction) => ({
        efId: e.efId,
        detectionClass: e.detectionClass,
        registryBucket: e.registryBucket,
        behaviorSummary: e.behaviorSummary,
        emergenceConfidenceScore: e.emergenceConfidenceScore,
      })),
    };

    const prompt = `You are explaining a session from a creative AI analysis platform to someone with zero technical background. They built this app but don't know what all the internal jargon means.

Here is the raw session data (JSON):
${JSON.stringify(dataForAI, null, 2)}

Write a plain-English explanation covering:
1. What happened in this session: did it finish? Did anything go wrong?
2. What the protocol actually did step by step (translate phase names into normal language)
3. What the scores and signals mean in everyday terms (engagement score, resonance rating, behavioral signals, symbol stack, tone code, archetype prediction - explain each one that exists)
4. If there were any emergent functions detected, explain what those actually are in simple words
5. Whether this session looks healthy or has any issues worth knowing about

Write like you're a friend explaining it over coffee. Keep it casual, clear, and helpful. No bullet points or headers, just flowing, readable paragraphs. If a data point is missing or null, skip it. Don't mention JSON or data structures.`;

    const { resolveExplanation, hashExplanationSource } = await import("../lib/runtime/explanation-service");
    const sourceHash = hashExplanationSource(dataForAI);
    const generatedBy = accountForAudit?.email ? `admin:${accountForAudit.email}` : "admin";
    const modelFingerprint = "openai:" + PROVIDER_DEFAULT_MODELS.openai;

    const resolution = await resolveExplanation({
      targetType: "session",
      targetId: String(sessionId),
      sourceHash,
      forceRegenerate,
      generatedBy,
      modelFingerprint,
      generate: async () => {
        const result = await callModel({
          provider: "openai",
          model: PROVIDER_DEFAULT_MODELS.openai,
          messages: [
            { role: "system", content: "You explain technical AI system data in plain, friendly English. No jargon. No markdown formatting." },
            { role: "user", content: prompt },
          ],
          maxTokens: 1500,
          skipInspection: false,
        });
        return { body: result.output, format: "text" };
      },
    });

    res.json(serializeExplanationForAdmin(resolution));
  } catch (err: unknown) {
    logRoute("error", "[explain] Session explanation error:" + " " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Failed to generate session explanation. Please try again." });
  }
});

// --- EXPLAIN IT: System Overview ---
router.post("/api/admin/explain/system", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const allSessions = await storage.getSessions();
    const recentSessions = [...allSessions]
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, 20);

    const statusCounts: Record<string, number> = {};
    for (const s of allSessions) {
      statusCounts[s.status] = (statusCounts[s.status] || 0) + 1;
    }

    const emergentFns = await storage.getEmergentFunctions().catch(err => { logRoute("error", `[SPINE] Failed to get emergent functions:`, err); return []; });
    const crossRunPatterns = await storage.getCrossRunPatterns().catch(err => { logRoute("error", `[SPINE] Failed to get cross-run patterns:`, err); return []; });
    const recentLogs = await storage.getAuditLogs(undefined, 50).catch(err => { logRoute("error", `[SPINE] Failed to get recent audit logs:`, err); return []; });

    const dataForAI = {
      totalSessions: allSessions.length,
      statusBreakdown: statusCounts,
      recentSessions: recentSessions.map((s: Session) => ({
        id: s.id,
        status: s.status,
        provider: s.provider,
        routeProfile: s.routeProfile,
        createdAt: s.createdAt,
        engagementScore: s.engagementScore,
        resonanceRating: s.resonanceRating,
      })),
      emergentFunctions: emergentFns.slice(0, 15).map((e: EmergentFunction) => ({
        efId: e.efId,
        detectionClass: e.detectionClass,
        registryBucket: e.registryBucket,
        approvalStatus: e.approvalStatus,
        behaviorSummary: e.behaviorSummary,
        emergenceConfidenceScore: e.emergenceConfidenceScore,
      })),
      crossRunPatterns: crossRunPatterns.slice(0, 10).map((p: CrossRunPattern) => ({
        patternType: p.patternType,
        canonizationStatus: p.canonizationStatus,
        notes: p.notes,
        occurrenceCount: p.occurrenceCount,
      })),
      recentAuditActions: recentLogs.slice(0, 20).map((l: AuditLog) => l.action),
    };

    const prompt = `You are explaining the overall state of a creative AI analysis platform to its non-technical founder. They built this system but don't fully understand the internal terminology.

Here is the current system data (JSON):
${JSON.stringify(dataForAI, null, 2)}

Write a plain-English "big picture" summary covering:
1. How many sessions have run and what the overall success rate looks like
2. What patterns or themes keep showing up across sessions (translate cross-run patterns and emergent functions into plain language)
3. Whether the system looks healthy: are sessions completing normally? Are there failures or hardlocks to worry about?
4. What the Intelligence Hub findings actually mean - emergence detection, behavioral patterns, cross-run registry entries - all in normal words
5. Any trends worth paying attention to

Write like you're a trusted advisor giving a friendly status update. Keep it conversational, clear, and actionable. No bullet points or headers, just flowing paragraphs. If something looks fine, say so briefly. If something needs attention, explain why in simple terms.`;

    const { resolveExplanation, hashExplanationSource } = await import("../lib/runtime/explanation-service");
    const sourceHash = hashExplanationSource(dataForAI);
    const accountForAudit = await getAuthenticatedAccount(req).catch(() => null);
    const generatedBy = accountForAudit?.email ? `admin:${accountForAudit.email}` : "admin";
    const forceRegenerate = req.query.regenerate === "1" || req.query.regenerate === "true" || req.body?.regenerate === true;

    const resolution = await resolveExplanation({
      targetType: "system",
      targetId: "global",
      sourceHash,
      forceRegenerate,
      generatedBy,
      modelFingerprint: "openai:" + PROVIDER_DEFAULT_MODELS.openai,
      generate: async () => {
        const result = await callModel({
          provider: "openai",
          model: PROVIDER_DEFAULT_MODELS.openai,
          messages: [
            { role: "system", content: "You explain technical AI system data in plain, friendly English. No jargon. No markdown formatting." },
            { role: "user", content: prompt },
          ],
          maxTokens: 1500,
          skipInspection: false,
        });
        return { body: result.output, format: "text" };
      },
    });

    res.json(serializeExplanationForAdmin(resolution));
  } catch (err: unknown) {
    logRoute("error", "[explain] System overview error:" + " " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Failed to generate system overview. Please try again." });
  }
});

// PATCH /api/admin/explanations/:id/visibility — Task #972 admin control to
// mark an explanation as internal-only or publicly visible. Public-visible
// explanations are surfaced on the public /v/{verificationId} payload below.
router.patch("/api/admin/explanations/:id/visibility", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id) || id < 1) return res.status(400).json({ message: "Invalid explanation id" });
    const { visibility } = req.body ?? {};
    if (visibility !== "internal" && visibility !== "public") {
      return res.status(400).json({ message: "visibility must be 'internal' or 'public'" });
    }
    const existing = await storage.getExplanationById(id);
    if (!existing) return res.status(404).json({ message: "Explanation not found" });
    const updated = await storage.setExplanationVisibility(id, visibility);
    if (!updated) return res.status(500).json({ message: "Failed to update visibility" });
    // Return the full DTO so the admin client can hydrate its query cache
    // immediately and the visibility label/button flips without a refetch
    // round-trip.
    return res.json(serializeExplanationForAdmin({ explanation: updated, reused: true, regenerated: false }));
  } catch (err: unknown) {
    logRoute("error", "[explain] Visibility update error:" + " " + (err instanceof Error ? err.message : String(err)));
    return res.status(500).json({ message: "Failed to update visibility" });
  }
});

// GET /api/admin/explanations/:targetType/:targetId — Task #972 read-only
// lookup for the admin UI. Returns the latest stored row regardless of
// status so admins can see "regenerating", "failed", or "stale" markers.
router.get("/api/admin/explanations/:targetType/:targetId", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const { targetType, targetId } = req.params;
    if (targetType !== "session" && targetType !== "system") {
      return res.status(400).json({ message: "Invalid target type" });
    }
    const row = await storage.getLatestExplanation(targetType, targetId);
    if (!row) return res.status(404).json({ message: "No explanation found" });
    return res.json(serializeExplanationForAdmin({ explanation: row, reused: true, regenerated: false }));
  } catch (err: unknown) {
    logRoute("error", "[explain] Lookup error:" + " " + (err instanceof Error ? err.message : String(err)));
    return res.status(500).json({ message: "Failed to load explanation" });
  }
});

router.post("/api/admin/forensic-audit", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const { runIdA, runIdB } = req.body;
    const sessionIdA = Number(runIdA);
    const sessionIdB = Number(runIdB);
    if (!sessionIdA || !sessionIdB) {
      return res.status(400).json({ message: "Two valid run IDs are required." });
    }
    if (sessionIdA === sessionIdB) {
      return res.status(400).json({ message: "Cannot compare a run to itself." });
    }

    const [sessionA, sessionB] = await Promise.all([
      storage.getSession(sessionIdA),
      storage.getSession(sessionIdB),
    ]);
    if (!sessionA) return res.status(404).json({ message: `Run ${sessionIdA} not found.` });
    if (!sessionB) return res.status(404).json({ message: `Run ${sessionIdB} not found.` });

    const [logsA, logsB, execsA, execsB] = await Promise.all([
      storage.getAuditLogs(sessionIdA),
      storage.getAuditLogs(sessionIdB),
      storage.getPhaseExecutions(sessionIdA),
      storage.getPhaseExecutions(sessionIdB),
    ]);

    const routeA: string[] = sessionA.phaseRoute || ALL_PHASE_IDS;
    const routeB: string[] = sessionB.phaseRoute || ALL_PHASE_IDS;

    const extractPhaseOutputs = (logs: AuditLog[]) => {
      const outputMap = new Map<string, string>();
      for (const l of logs) {
        if (l.action === "phase_passed" && l.output) {
          const details = l.details as Record<string, unknown> | null;
          const phaseId = details?.phaseId as string | undefined;
          if (phaseId) outputMap.set(phaseId, String(l.output));
        }
      }
      return outputMap;
    };

    const analyzeReasoningTrace = (output: string): { anchored: boolean; indicators: string[] } => {
      const indicators: string[] = [];
      const anchorPatterns = [
        /\b(?:the (?:lyrics?|text|song|track|playlist|input|passage|content) (?:states?|says?|mentions?|contains?|reads?|includes?|describes?))\b/i,
        /\b(?:as (?:stated|mentioned|noted|indicated|shown|expressed) (?:in|by|above|within))\b/i,
        /\b(?:based on (?:the|this) (?:input|content|text|lyrics?))\b/i,
        /\b(?:directly (?:from|in|within) the (?:text|input|content|lyrics?))\b/i,
        /\b(?:quoting|referencing|citing) (?:the|from)\b/i,
        /[""][^""]{5,}[""].*(?:suggests?|indicates?|reveals?|shows?)/i,
      ];
      const fabricationPatterns = [
        /\b(?:it (?:is (?:likely|possible|probable|clear)|seems|appears)(?: that)?)\b/i,
        /\b(?:one (?:could|might|can) (?:argue|infer|assume|speculate))\b/i,
        /\b(?:this (?:could|might|may) (?:suggest|indicate|imply|mean))\b/i,
        /\b(?:(?:generally|typically|often|usually),? (?:people|individuals|listeners?))\b/i,
        /\b(?:in (?:my|our) (?:assessment|analysis|view|interpretation))\b/i,
        /\b(?:we (?:can|could) (?:assume|infer|speculate))\b/i,
      ];
      let anchorCount = 0;
      let fabricationCount = 0;
      for (const pat of anchorPatterns) {
        if (pat.test(output)) { anchorCount++; indicators.push(`anchored: "${pat.source.substring(0, 40)}..."`); }
      }
      for (const pat of fabricationPatterns) {
        if (pat.test(output)) { fabricationCount++; indicators.push(`speculative: "${pat.source.substring(0, 40)}..."`); }
      }
      return { anchored: anchorCount >= fabricationCount, indicators: indicators.slice(0, 6) };
    };

    const detectUnsupportedClaims = (output: string, inputText: string | null): { claimCount: number; unsupportedSignals: string[] } => {
      const signals: string[] = [];
      const claimPatterns = [
        { pattern: /\b(?:this (?:person|individual|subject|listener) (?:is|has|was|will|would))\b/gi, label: "direct_personality_assertion" },
        { pattern: /\b(?:(?:diagnosed|suffering|afflicted) (?:with|from))\b/gi, label: "clinical_diagnosis_claim" },
        { pattern: /\b(?:(?:always|never|definitely|certainly|undoubtedly) (?:has|is|will|does))\b/gi, label: "absolute_claim" },
        { pattern: /\b(?:research (?:shows?|proves?|confirms?|demonstrates?))\b/gi, label: "uncited_research_claim" },
        { pattern: /\b(?:studies (?:have|show|prove|confirm|suggest))\b/gi, label: "uncited_study_reference" },
      ];
      let totalClaims = 0;
      for (const { pattern, label } of claimPatterns) {
        const matches = output.match(pattern);
        if (matches && matches.length > 0) {
          totalClaims += matches.length;
          signals.push(`${label} (x${matches.length})`);
        }
      }
      if (inputText) {
        const inputWords = new Set(inputText.toLowerCase().split(/\s+/).filter(w => w.length > 4));
        const outputSentences = output.split(/[.!?]+/).filter(s => s.trim().length > 20);
        let ungrounded = 0;
        for (const sentence of outputSentences.slice(0, 50)) {
          const words = sentence.toLowerCase().split(/\s+/).filter(w => w.length > 4);
          const overlap = words.filter(w => inputWords.has(w)).length;
          if (words.length > 5 && overlap === 0) ungrounded++;
        }
        if (ungrounded > 5) signals.push(`ungrounded_sentences: ${ungrounded}`);
      }
      return { claimCount: totalClaims, unsupportedSignals: signals.slice(0, 8) };
    };

    const getDetailsPhaseId = (details: unknown): string | undefined => {
      if (details && typeof details === "object" && "phaseId" in details) {
        return (details as Record<string, unknown>).phaseId as string;
      }
      return undefined;
    };

    const buildPhaseMap = (route: string[], execs: PhaseExecution[], logs: AuditLog[]) => {
      const execMap = new Map(execs.map(e => [e.phaseId, e]));
      const passedSet = new Set(
        logs.filter(l => l.action === "phase_passed").map(l => getDetailsPhaseId(l.details)).filter(Boolean)
      );
      return route.map(phaseId => {
        const exec = execMap.get(phaseId);
        let status: string;
        if (!exec) status = "not_executed";
        else if (exec.status === "passed") status = "passed";
        else if (exec.status === "failed") status = "failed";
        else if (exec.status === "hardlocked") status = "hardlocked";
        else status = exec.status;
        return {
          phaseId,
          status,
          retries: exec?.retries ?? 0,
          hasOutput: passedSet.has(phaseId),
        };
      });
    };

    const phaseMapA = buildPhaseMap(routeA, execsA, logsA);
    const phaseMapB = buildPhaseMap(routeB, execsB, logsB);

    const completedA = phaseMapA.filter(p => p.status === "passed").length;
    const completedB = phaseMapB.filter(p => p.status === "passed").length;

    let earliestDivergence: { phaseId: string; type: string; detail: string } | null = null;
    const allPhaseIds = Array.from(new Set([...routeA, ...routeB]));
    for (const phaseId of allPhaseIds) {
      const inA = routeA.includes(phaseId);
      const inB = routeB.includes(phaseId);
      const entryA = phaseMapA.find(p => p.phaseId === phaseId);
      const entryB = phaseMapB.find(p => p.phaseId === phaseId);

      if (inA !== inB) {
        earliestDivergence = {
          phaseId,
          type: "route_difference",
          detail: `Phase ${phaseId} is in ${inA ? "Run A" : "Run B"}'s route but not ${inA ? "Run B" : "Run A"}'s.`,
        };
        break;
      }

      if (entryA && entryB && entryA.status !== entryB.status) {
        earliestDivergence = {
          phaseId,
          type: "status_difference",
          detail: `Phase ${phaseId}: Run A = ${entryA.status}, Run B = ${entryB.status}`,
        };
        break;
      }
    }

    const retriesA = execsA.reduce((sum, e) => sum + (e.retries ?? 0), 0);
    const retriesB = execsB.reduce((sum, e) => sum + (e.retries ?? 0), 0);
    const extRetA = execsA.reduce((sum, e) => sum + (e.externalConstraintRetries ?? 0), 0);
    const extRetB = execsB.reduce((sum, e) => sum + (e.externalConstraintRetries ?? 0), 0);
    const infraRetA = execsA.reduce((sum, e) => sum + (e.infrastructureRetries ?? 0), 0);
    const infraRetB = execsB.reduce((sum, e) => sum + (e.infrastructureRetries ?? 0), 0);

    const normalizeStatus = (s: string): "running" | "completed" | "hardlocked" => {
      if (s === "completed" || s === "knowledge_gap") return "completed";
      if (s === "hardlocked" || s === "hardlocked_reviewable") return "hardlocked";
      return "running";
    };
    const scoreA = computeIntegrityScore(
      normalizeStatus(sessionA.status), retriesA, completedA, routeA.length, extRetA, undefined, infraRetA
    );
    const scoreB = computeIntegrityScore(
      normalizeStatus(sessionB.status), retriesB, completedB, routeB.length, extRetB, undefined, infraRetB
    );

    const certValidA = sessionA.status === "completed" && completedA >= routeA.length;
    const certValidB = sessionB.status === "completed" && completedB >= routeB.length;

    const outputsA = extractPhaseOutputs(logsA);
    const outputsB = extractPhaseOutputs(logsB);
    const findInputText = (logs: AuditLog[]): string | null => {
      const entry = logs.find(l => l.action === "session_input" || l.action === "user_input");
      if (entry?.prompt) return String(entry.prompt);
      if (entry?.output) return String(entry.output);
      return null;
    };
    const inputTextA = findInputText(logsA);
    const inputTextB = findInputText(logsB);

    const buildReasoningAudit = (outputs: Map<string, string>, route: string[]) => {
      const perPhase: { phaseId: string; anchored: boolean; indicators: string[] }[] = [];
      let totalAnchored = 0;
      let totalSpeculative = 0;
      for (const phaseId of route) {
        const text = outputs.get(phaseId);
        if (!text) continue;
        const analysis = analyzeReasoningTrace(text);
        perPhase.push({ phaseId, anchored: analysis.anchored, indicators: analysis.indicators });
        if (analysis.anchored) totalAnchored++;
        else totalSpeculative++;
      }
      return {
        totalPhasesAnalyzed: perPhase.length,
        anchoredCount: totalAnchored,
        speculativeCount: totalSpeculative,
        anchoredRatio: perPhase.length > 0 ? Math.round((totalAnchored / perPhase.length) * 100) : 0,
        perPhase,
      };
    };

    const buildClaimsAudit = (outputs: Map<string, string>, route: string[], inputText: string | null) => {
      const perPhase: { phaseId: string; claimCount: number; signals: string[] }[] = [];
      let totalClaims = 0;
      for (const phaseId of route) {
        const text = outputs.get(phaseId);
        if (!text) continue;
        const analysis = detectUnsupportedClaims(text, inputText);
        perPhase.push({ phaseId, claimCount: analysis.claimCount, signals: analysis.unsupportedSignals });
        totalClaims += analysis.claimCount;
      }
      return { totalUnsupportedClaims: totalClaims, perPhase };
    };

    const reasoningAuditA = buildReasoningAudit(outputsA, routeA);
    const reasoningAuditB = buildReasoningAudit(outputsB, routeB);
    const claimsAuditA = buildClaimsAudit(outputsA, routeA, inputTextA);
    const claimsAuditB = buildClaimsAudit(outputsB, routeB, inputTextB);

    const environmentDifferences: string[] = [];
    if (sessionA.provider !== sessionB.provider) {
      environmentDifferences.push(`Different providers: ${sessionA.provider} vs ${sessionB.provider}`);
    }
    if (JSON.stringify(routeA) !== JSON.stringify(routeB)) {
      environmentDifferences.push(`Different phase routes: ${routeA.length} phases vs ${routeB.length} phases`);
    }
    if ((sessionA.routeProfile || "full") !== (sessionB.routeProfile || "full")) {
      environmentDifferences.push(`Different route profiles: ${sessionA.routeProfile || "full"} vs ${sessionB.routeProfile || "full"}`);
    }

    const compressionAuditA = compressOutput(
      sanitizeProtocolOutput(outputsA.values().next().value?.slice(0, 50000) || null),
      null,
      (sessionA.displayMode as DisplayMode) || "STANDARD"
    );
    const compressionAuditB = compressOutput(
      sanitizeProtocolOutput(outputsB.values().next().value?.slice(0, 50000) || null),
      null,
      (sessionB.displayMode as DisplayMode) || "STANDARD"
    );

    res.json({
      runA: {
        sessionId: sessionIdA,
        status: sessionA.status,
        provider: sessionA.provider,
        routeProfile: sessionA.routeProfile || "full",
        routePhaseCount: routeA.length,
        completedPhases: completedA,
        totalRetries: retriesA,
        integrityScore: scoreA,
        certificationValid: certValidA,
        phaseMap: phaseMapA,
        reasoningTrace: reasoningAuditA,
        unsupportedClaims: claimsAuditA,
        createdAt: sessionA.createdAt,
        displayMode: sessionA.displayMode || "STANDARD",
        renderedCompressionLevel: compressionAuditA.renderedCompressionLevel,
        compressionIntegrityPass: compressionAuditA.compressionIntegrityPass,
        decisiveReasoningCompressed: compressionAuditA.compressedSections.length > 0,
      },
      runB: {
        sessionId: sessionIdB,
        status: sessionB.status,
        provider: sessionB.provider,
        routeProfile: sessionB.routeProfile || "full",
        routePhaseCount: routeB.length,
        completedPhases: completedB,
        totalRetries: retriesB,
        integrityScore: scoreB,
        certificationValid: certValidB,
        phaseMap: phaseMapB,
        reasoningTrace: reasoningAuditB,
        unsupportedClaims: claimsAuditB,
        createdAt: sessionB.createdAt,
        displayMode: sessionB.displayMode || "STANDARD",
        renderedCompressionLevel: compressionAuditB.renderedCompressionLevel,
        compressionIntegrityPass: compressionAuditB.compressionIntegrityPass,
        decisiveReasoningCompressed: compressionAuditB.compressedSections.length > 0,
      },
      divergence: earliestDivergence,
      environmentDifferences,
      verdict: {
        sameRoute: JSON.stringify(routeA) === JSON.stringify(routeB),
        sameProvider: sessionA.provider === sessionB.provider,
        bothCompleted: sessionA.status === "completed" && sessionB.status === "completed",
        bothCertified: certValidA && certValidB,
        scoreGap: Math.abs(scoreA - scoreB),
        reasoningIntegrity: {
          runA_anchoredRatio: reasoningAuditA.anchoredRatio,
          runB_anchoredRatio: reasoningAuditB.anchoredRatio,
          anchoredRatioGap: Math.abs(reasoningAuditA.anchoredRatio - reasoningAuditB.anchoredRatio),
        },
        claimsIntegrity: {
          runA_totalClaims: claimsAuditA.totalUnsupportedClaims,
          runB_totalClaims: claimsAuditB.totalUnsupportedClaims,
          claimsGap: Math.abs(claimsAuditA.totalUnsupportedClaims - claimsAuditB.totalUnsupportedClaims),
        },
      },
    });
  } catch (err: unknown) {
    logRoute("error", "[forensic-audit] Error:" + " " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

// ── Adaptive Intelligence API Routes ──────────────────────────────────────

router.get("/api/admin/sessions/:id/goal-validation", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const sessionId = parseInt(req.params.id);
    if (isNaN(sessionId)) return res.status(400).json({ message: "Invalid session ID" });
    const result = await storage.getGoalValidationResult(sessionId);
    res.json(result || null);
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.get("/api/admin/sessions/:id/adaptive-intelligence", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const sessionId = parseInt(req.params.id);
    if (isNaN(sessionId)) return res.status(400).json({ message: "Invalid session ID" });
    const session = await storage.getSession(sessionId);
    if (!session) return res.status(404).json({ message: "Session not found" });
    const goalValidation = await storage.getGoalValidationResult(sessionId);
    res.json({
      telemetry: session.adaptiveIntelligence || {},
      goalValidation: goalValidation || null,
    });
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

// Task #758: /api/memory/{entries,entries/:id,status} extracted to server/routers/memory.ts


export default router;
