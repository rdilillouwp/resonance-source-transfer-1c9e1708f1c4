import { Router } from "express";
import { logRoute } from "../lib/logging/route-logger";
import { storage } from "../storage";
import { requireAdminToken, logApiError } from "../lib/http/helpers";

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


export default router;
