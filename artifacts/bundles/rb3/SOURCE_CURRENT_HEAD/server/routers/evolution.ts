import { Router } from "express";
import { logRoute } from "../lib/logging/route-logger";
import { storage } from "../storage";
import { requireAdminToken, getSessionToken, logApiError } from "../lib/http/helpers";

const router = Router();

// ── System Evolution Layer Admin Endpoints (#651–#654) ───────────────────

router.get("/api/admin/benchmark-cases", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const { terminalClass, routeType, since, until, limit } = req.query as Record<string, string | undefined>;
    const filters: { terminalClass?: string; routeType?: string; since?: Date; until?: Date; limit?: number } = {};
    if (terminalClass) filters.terminalClass = terminalClass;
    if (routeType) filters.routeType = routeType;
    if (since) { const d = new Date(since); if (!isNaN(d.getTime())) filters.since = d; }
    if (until) { const d = new Date(until); if (!isNaN(d.getTime())) filters.until = d; }
    if (limit) { const n = parseInt(limit, 10); if (!isNaN(n) && n > 0) filters.limit = Math.min(n, 500); }
    const cases = await storage.getAutoBenchmarkCases(filters);
    return res.json({ cases, total: cases.length });
  } catch (err) {
    logApiError(req, err, "benchmark-cases");
    return res.status(500).json({ message: "Internal error" });
  }
});

router.get("/api/admin/anomaly-clusters", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const minOccurrences = req.query.minOccurrences ? parseInt(req.query.minOccurrences as string, 10) : 3;
    const routeType = req.query.routeType as string | undefined;
    const clusterKeyPrefix = req.query.clusterKeyPrefix as string | undefined;
    const sinceParam = req.query.since as string | undefined;
    const untilParam = req.query.until as string | undefined;

    const filters: { routeType?: string; since?: Date; until?: Date; clusterKeyPrefix?: string } = {};
    if (routeType) filters.routeType = routeType;
    if (clusterKeyPrefix) filters.clusterKeyPrefix = clusterKeyPrefix;
    if (sinceParam) {
      const d = new Date(sinceParam);
      if (!isNaN(d.getTime())) filters.since = d;
    }
    if (untilParam) {
      const d = new Date(untilParam);
      if (!isNaN(d.getTime())) filters.until = d;
    }

    const clusters = await storage.getAnomalyClusters(
      isNaN(minOccurrences) ? 3 : Math.max(1, minOccurrences),
      filters,
    );
    return res.json({ clusters, total: clusters.length });
  } catch (err) {
    logApiError(req, err, "anomaly-clusters");
    return res.status(500).json({ message: "Internal error" });
  }
});

router.get("/api/admin/snapshot-diff", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const sessionAParam = req.query.sessionA as string | undefined;
    const sessionBParam = req.query.sessionB as string | undefined;
    if (!sessionAParam || !sessionBParam) {
      return res.status(400).json({ message: "sessionA and sessionB query params are required" });
    }
    const sessionAId = parseInt(sessionAParam, 10);
    const sessionBId = parseInt(sessionBParam, 10);
    if (isNaN(sessionAId) || isNaN(sessionBId)) {
      return res.status(400).json({ message: "sessionA and sessionB must be valid session IDs" });
    }

    const rawA = await storage.getTerminalTruthSnapshot(sessionAId);
    const rawB = await storage.getTerminalTruthSnapshot(sessionBId);

    if (!rawA) return res.status(404).json({ message: `No snapshot found for session ${sessionAId}` });
    if (!rawB) return res.status(404).json({ message: `No snapshot found for session ${sessionBId}` });

    let snapshotA = rawA;
    let snapshotB = rawB;

    const correctionHistoryA = await storage.getSnapshotCorrectionHistory(sessionAId).catch(() => []);
    const correctionHistoryB = await storage.getSnapshotCorrectionHistory(sessionBId).catch(() => []);

    if (correctionHistoryA.length > 0) {
      const superseded = correctionHistoryA.find(c => c.superseded === false);
      if (superseded) snapshotA = superseded.snapshotData as Record<string, unknown>;
    }
    if (correctionHistoryB.length > 0) {
      const superseded = correctionHistoryB.find(c => c.superseded === false);
      if (superseded) snapshotB = superseded.snapshotData as Record<string, unknown>;
    }

    const { diffSnapshots } = await import("../lib/runtime/snapshot-diff");
    const diffResult = diffSnapshots(snapshotA, snapshotB);

    logRoute("info", `[SNAPSHOT-DIFF-COMPUTED] sessionA=${sessionAId} sessionB=${sessionBId} changedFields=${diffResult.changedFields.length}`);

    return res.json({
      sessionA: sessionAId,
      sessionB: sessionBId,
      changedFields: diffResult.changedFields,
      before: diffResult.before,
      after: diffResult.after,
      summary: {
        totalChanges: diffResult.changedFields.length,
        sessionASnapshotId: (snapshotA as Record<string, unknown>).snapshotId,
        sessionBSnapshotId: (snapshotB as Record<string, unknown>).snapshotId,
      },
    });
  } catch (err) {
    logApiError(req, err, "snapshot-diff");
    return res.status(500).json({ message: "Internal error" });
  }
});

router.post("/api/admin/replay-session/:id", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const sessionId = parseInt(req.params.id, 10);
    if (!sessionId || isNaN(sessionId)) {
      return res.status(400).json({ message: "Invalid session ID" });
    }

    const replayRecord = await storage.getSessionReplay(sessionId);
    if (!replayRecord) {
      return res.status(404).json({ message: `No replay record for session ${sessionId}. Replay data is captured automatically after session finalization.` });
    }

    const { executeReplay } = await import("../lib/runtime/session-replay-engine");
    const result = await executeReplay(sessionId);

    return res.json({
      originalSessionId: sessionId,
      newSnapshot: result.newSnapshot,
      diffFromOriginal: result.diffFromOriginal,
      changedFields: result.changedFields,
      regressionDetected: result.regressionDetected,
    });
  } catch (err) {
    logApiError(req, err, "replay-session");
    return res.status(500).json({ message: err instanceof Error ? err.message : "Internal error" });
  }
});

// ── Patent Validation Campaign endpoints (Task #850) ─────────────────────
// Capability-gated by the PATENT_FULL_VALIDATION invite code. The redeemed
// user_session must reference an invite whose code === "PATENT_FULL_VALIDATION".
// The capability code does NOT bypass any enforcement gate inside individual
// sessions launched by the orchestrator — every campaign-launched session
// flows through the standard public pipeline.

async function requirePatentCapability(req: import("express").Request, res: import("express").Response): Promise<boolean> {
  const { requirePatentCapability: requirePatentCapabilityShared } = await import("../lib/validation/capability-gate");
  return requirePatentCapabilityShared(req, res, getSessionToken);
}

router.get("/api/validation/suites", async (req, res) => {
  try {
    if (!(await requirePatentCapability(req, res))) return;
    const { listSuites } = await import("../lib/validation/suite-loader");
    const suites = await listSuites();
    res.json({ suites });
  } catch (err) {
    logApiError(req, err, "VALIDATION/suites");
    res.status(500).json({ message: "Internal server error." });
  }
});

router.post("/api/validation/campaigns", async (req, res) => {
  try {
    if (!(await requirePatentCapability(req, res))) return;
    const { listSuites, loadSuite } = await import("../lib/validation/suite-loader");
    const { runCampaign } = await import("../lib/validation/campaign-runner");

    const suiteId = typeof req.body?.suiteId === "string" && req.body.suiteId.trim().length > 0
      ? req.body.suiteId.trim()
      : "patent_readiness_suite_v1";
    const suite = await loadSuite(suiteId);
    if (!suite) return res.status(404).json({ message: `Unknown validation suite: ${suiteId}` });

    const campaignId = `${suite.suite_id}__${new Date().toISOString().replace(/[:.]/g, "-")}__${Math.random().toString(36).slice(2, 8)}`;
    const proto = (req.headers["x-forwarded-proto"] as string | undefined)?.split(",")[0]?.trim() || (req.secure ? "https" : "http");
    const host = (req.headers["x-forwarded-host"] as string | undefined)?.split(",")[0]?.trim() || req.headers.host || `localhost:${process.env.PORT || 5000}`;
    const baseUrl = `${proto}://${host}`;

    runCampaign({ campaignId, suite, baseUrl }).catch(err => {
      logRoute("error", `[VALIDATION] Campaign ${campaignId} failed`, { error: err instanceof Error ? err.message : String(err) });
    });

    await storage.createAuditLog({
      sessionId: null,
      action: "patent_validation_campaign_started",
      details: { campaignId, suiteId: suite.suite_id, suiteVersion: suite.version, totalPrompts: suite.prompts.length },
    });

    res.status(202).json({ campaignId, suiteId: suite.suite_id, suiteVersion: suite.version, totalPrompts: suite.prompts.length });
  } catch (err) {
    logApiError(req, err, "VALIDATION/campaigns/start");
    res.status(500).json({ message: "Internal server error." });
  }
});

router.get("/api/validation/campaigns", async (req, res) => {
  try {
    if (!(await requirePatentCapability(req, res))) return;
    const { listAllCampaigns } = await import("../lib/validation/registry");
    const list = await listAllCampaigns();
    res.json({ campaigns: list });
  } catch (err) {
    logApiError(req, err, "VALIDATION/campaigns/list");
    res.status(500).json({ message: "Internal server error." });
  }
});

router.get("/api/validation/campaigns/:id", async (req, res) => {
  try {
    if (!(await requirePatentCapability(req, res))) return;
    const { getLiveCampaign, readPersistedCampaign } = await import("../lib/validation/registry");
    const id = req.params.id;
    const live = getLiveCampaign(id);
    if (live) return res.json({ summary: live, source: "live" });
    const persisted = await readPersistedCampaign(id);
    if (!persisted) return res.status(404).json({ message: "Campaign not found." });
    res.json({ summary: persisted, source: "disk" });
  } catch (err) {
    logApiError(req, err, "VALIDATION/campaigns/:id");
    res.status(500).json({ message: "Internal server error." });
  }
});

router.get("/api/validation/campaigns/:id/report", async (req, res) => {
  try {
    if (!(await requirePatentCapability(req, res))) return;
    const { loadSummaryFromDisk } = await import("../lib/validation/registry");
    const id = req.params.id;
    const summaryJson = await loadSummaryFromDisk(id);
    if (!summaryJson) return res.status(404).json({ message: "Final report not yet available." });
    res.json(summaryJson);
  } catch (err) {
    logApiError(req, err, "VALIDATION/campaigns/:id/report");
    res.status(500).json({ message: "Internal server error." });
  }
});

router.get("/api/validation/campaigns/:id/artifacts/:promptId", async (req, res) => {
  try {
    if (!(await requirePatentCapability(req, res))) return;
    const { readPersistedArtifact } = await import("../lib/validation/registry");
    const { campaignDir } = await import("../lib/validation/report-writer");
    const { promises: fsp } = await import("fs");
    const pathMod = await import("path");
    const id = req.params.id;
    const pid = req.params.promptId.replace(/[^a-zA-Z0-9_-]/g, "");
    const fromDb = await readPersistedArtifact(id, pid);
    if (fromDb) {
      res.type("application/json").send(JSON.stringify(fromDb));
      return;
    }
    const file = pathMod.join(campaignDir(id), pid, "artifact.json");
    const raw = await fsp.readFile(file, "utf8").catch(() => null);
    if (!raw) return res.status(404).json({ message: "Artifact not found." });
    res.type("application/json").send(raw);
  } catch (err) {
    logApiError(req, err, "VALIDATION/campaigns/:id/artifacts/:promptId");
    res.status(500).json({ message: "Internal server error." });
  }
});

router.get("/api/validation/campaigns/:id/download/:file", async (req, res) => {
  try {
    if (!(await requirePatentCapability(req, res))) return;
    const { campaignDir } = await import("../lib/validation/report-writer");
    const { promises: fsp } = await import("fs");
    const pathMod = await import("path");
    const id = req.params.id;
    const allowed = new Set(["validation_summary.json", "validation_summary.md", "fix_ledger.json", "fix_ledger.md", "campaign.json"]);
    const file = req.params.file;
    if (!allowed.has(file)) return res.status(400).json({ message: "Disallowed file." });
    const fp = pathMod.join(campaignDir(id), file);
    const raw = await fsp.readFile(fp, "utf8").catch(() => null);
    if (!raw) return res.status(404).json({ message: "File not found." });
    res.type(file.endsWith(".json") ? "application/json" : "text/markdown").send(raw);
  } catch (err) {
    logApiError(req, err, "VALIDATION/campaigns/:id/download/:file");
    res.status(500).json({ message: "Internal server error." });
  }
});

export default router;
