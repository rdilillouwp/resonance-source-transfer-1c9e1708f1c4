import { Router } from "express";
import { storage } from "../storage";
import { getLastHealthResult, checkSchemaHealth } from "../lib/schema-health";
import { checkIsAdmin } from "../auth-routes";
import { logRouteError } from "../lib/logging/route-logger";
import {
  getReceiptArchiveMetrics,
  runReceiptArchiveOnce,
} from "../lib/runtime/receipt-archive-scheduler";
import { PROVIDER_RECEIPT_BODY_ARCHIVE_AGE_DAYS } from "../lib/runtime/audit-logger";
import { getRegisteredFailureAlarmSnapshots } from "../lib/background/failure-alarm";

export const systemHealthRouter: Router = Router();

systemHealthRouter.get("/api/admin/schema-health", async (req, res) => {
  if (!(await checkIsAdmin(req))) {
    return res.status(404).end();
  }
  try {
    const refresh = req.query.refresh === "true";
    const result = refresh ? await checkSchemaHealth() : getLastHealthResult();
    if (!result) {
      return res.json({
        valid: true,
        missingTables: [],
        missingColumns: [],
        checkedAt: null,
        message: "No health check has been run yet",
      });
    }
    return res.json(result);
  } catch (err) {
    logRouteError(req, err, "SCHEMA-HEALTH");
    return res.status(500).json({ message: "Internal server error." });
  }
});

systemHealthRouter.get("/api/system/status", async (req, res) => {
  if (!(await checkIsAdmin(req))) {
    return res.status(404).end();
  }
  try {
    const protocols = await storage.getProtocols();
    const sessions = await storage.getSessions();
    const logs = await storage.getAuditLogs();

    return res.json({
      status: "operational",
      version: "1.1",
      section0: "ENFORCED",
      providers: { openai: "ACTIVE" },
      stats: {
        protocols: protocols.length,
        sessions: sessions.length,
        totalLogs: logs.length,
        activeSessions: sessions.filter((s) => s.status === "in_progress").length,
        hardlockedSessions: sessions.filter(
          (s) => s.status === "hardlocked" || s.status === "hardlocked_reviewable",
        ).length,
        completedSessions: sessions.filter((s) => s.status === "completed").length,
      },
      // Task #868: surface the recurring Gemini receipt-body archival job's
      // run counter / last-run snapshot so operators can see how many bodies
      // were archived per run without tailing logs.
      receiptArchive: getReceiptArchiveMetrics(),
      // Task #881: enumerate every background-worker failure alarm
      // (auto-registered via createFailureAlarm) so admins can see at a
      // glance which jobs are currently in alarm. The receiptArchive block
      // above already exposes its own alarm fields — both views read from
      // the same alarm instance, so there is no duplicated state.
      backgroundAlarms: getRegisteredFailureAlarmSnapshots(),
    });
  } catch (err) {
    logRouteError(req, err, "SYSTEM-STATUS");
    return res.status(500).json({ message: "Internal server error." });
  }
});

// Task #875: allow admins to trigger an out-of-band run of the Gemini
// receipt-body archival job from the Audit-Log Archive panel without waiting
// for the next scheduler tick or shelling into the manual CLI script.
systemHealthRouter.post("/api/admin/receipt-archive/run", async (req, res) => {
  if (!(await checkIsAdmin(req))) {
    return res.status(404).end();
  }
  if (PROVIDER_RECEIPT_BODY_ARCHIVE_AGE_DAYS <= 0) {
    return res.status(409).json({
      message: "Receipt archive scheduler is disabled (age threshold <= 0).",
    });
  }
  try {
    const stats = await runReceiptArchiveOnce();
    return res.json({
      ok: true,
      stats,
      receiptArchive: getReceiptArchiveMetrics(),
    });
  } catch (err) {
    logRouteError(req, err, "RECEIPT-ARCHIVE-RUN");
    return res.status(500).json({
      ok: false,
      message: err instanceof Error ? err.message : "Internal server error.",
      receiptArchive: getReceiptArchiveMetrics(),
    });
  }
});
