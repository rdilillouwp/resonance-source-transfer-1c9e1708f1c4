import { Router } from "express";
import { and, desc, gte, inArray, isNotNull, sql } from "drizzle-orm";
import { db } from "../db";
import { auditLogs } from "@shared/schema";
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
import { MIRROR_DRIFT_AUDIT_KINDS, type MirrorDriftKind } from "../lib/alerts/mirror-drift-alert";
import { getProviderHealth, runProviderHealthChecks } from "../lib/provider-health";
import { getAnthropicFailoverStats } from "../lib/runtime/providers";
import {
  runModelStalenessCheck,
  getLastModelStalenessResult,
  getActiveModelAlerts,
  dismissModelAlert,
  type ModelStalenessCheckResult,
} from "../lib/model-staleness-monitor";

// Task #1037 — recent-window for admin mirror-drift triage.
const MIRROR_DRIFT_WINDOW_MS = 24 * 60 * 60 * 1000;
const MIRROR_DRIFT_SAMPLE_LIMIT = 20;

interface MirrorDriftAlertSample {
  id: number;
  sessionId: number;
  kind: MirrorDriftKind;
  createdAt: string;
  columnPublicationState: string | null;
  mirrorPublicationState: string | null;
  mode: string | null;
}

interface MirrorDriftStatus {
  windowMs: number;
  windowStart: string;
  totalCount: number;
  countsByKind: Record<MirrorDriftKind, number>;
  sessionIds: number[];
  sessionCount: number;
  sample: MirrorDriftAlertSample[];
  truncated: boolean;
}

async function buildMirrorDriftStatus(): Promise<MirrorDriftStatus> {
  const windowStart = new Date(Date.now() - MIRROR_DRIFT_WINDOW_MS);
  const countsByKind: Record<MirrorDriftKind, number> = {
    publication_state_mirror_drift_blocked: 0,
    publication_state_view_drift_observed: 0,
  };

  const baseWhere = and(
    inArray(auditLogs.action, MIRROR_DRIFT_AUDIT_KINDS as unknown as string[]),
    gte(auditLogs.createdAt, windowStart),
    isNotNull(auditLogs.sessionId),
  );

  const totals = await db
    .select({ action: auditLogs.action, c: sql<number>`count(*)::int` })
    .from(auditLogs)
    .where(baseWhere)
    .groupBy(auditLogs.action);

  let totalCount = 0;
  for (const row of totals) {
    const k = row.action as MirrorDriftKind;
    if (k in countsByKind) {
      countsByKind[k] = Number(row.c) || 0;
      totalCount += countsByKind[k];
    }
  }

  // Distinct affected sessions across the full window (not just the
  // bounded sample) so the panel reports complete impacted-session
  // visibility even when row volume exceeds the sample limit.
  const distinctSessionRows = await db
    .selectDistinct({ sessionId: auditLogs.sessionId })
    .from(auditLogs)
    .where(baseWhere);
  const allSessionIds: number[] = [];
  for (const r of distinctSessionRows) {
    if (r.sessionId != null) allSessionIds.push(r.sessionId as number);
  }
  allSessionIds.sort((a, b) => b - a);

  // Pull a bounded sample for the UI (most recent first).
  const rawSample = await db
    .select()
    .from(auditLogs)
    .where(baseWhere)
    .orderBy(desc(auditLogs.createdAt))
    .limit(MIRROR_DRIFT_SAMPLE_LIMIT);

  const sample: MirrorDriftAlertSample[] = rawSample
    .filter((r) => r.sessionId != null)
    .map((r) => {
      const details = (r.details as Record<string, unknown> | null) ?? null;
      const get = (k: string): string | null => {
        if (!details) return null;
        const v = details[k];
        return typeof v === "string" ? v : v == null ? null : String(v);
      };
      return {
        id: r.id,
        sessionId: r.sessionId as number,
        kind: r.action as MirrorDriftKind,
        createdAt: (r.createdAt as Date).toISOString(),
        columnPublicationState: get("columnPublicationState"),
        mirrorPublicationState:
          get("mirrorPublicationState") ?? get("attemptedMirrorPublicationState"),
        mode: get("mode"),
      };
    });

  return {
    windowMs: MIRROR_DRIFT_WINDOW_MS,
    windowStart: windowStart.toISOString(),
    totalCount,
    countsByKind,
    // Distinct sessionIds across the full window — complete coverage,
    // independent of the bounded sample size.
    sessionIds: allSessionIds,
    sessionCount: allSessionIds.length,
    sample,
    truncated: totalCount > sample.length,
  };
}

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
    // Task #1037 — aggregate recent mirror-drift trips for the admin
    // status panel so on-call can triage without raw SQL.
    let mirrorDriftAlerts: MirrorDriftStatus | null = null;
    try {
      mirrorDriftAlerts = await buildMirrorDriftStatus();
    } catch (err) {
      logRouteError(req, err, "SYSTEM-STATUS-MIRROR-DRIFT");
    }

    return res.json({
      status: "operational",
      version: "1.1",
      section0: "ENFORCED",
      providers: { openai: "ACTIVE" },
      // Task #1321 — per-provider live health derived from startup probes.
      providerHealth: getProviderHealth(),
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
      // Task #1037 — recent mirror-drift trips (publication_state guard).
      mirrorDriftAlerts,
      // Task #1987 — daily Anthropic failover budget (counter + circuit-breaker state).
      anthropicFailoverBudget: getAnthropicFailoverStats(),
    });
  } catch (err) {
    logRouteError(req, err, "SYSTEM-STATUS");
    return res.status(500).json({ message: "Internal server error." });
  }
});

// Task #1321 — allow admins to manually re-probe all AI providers without
// restarting the server (e.g. after rotating an API key or to confirm a
// degraded provider has recovered).
systemHealthRouter.post("/api/admin/provider-health/refresh", async (req, res) => {
  if (!(await checkIsAdmin(req))) {
    return res.status(404).end();
  }
  try {
    const health = await runProviderHealthChecks();
    return res.json({ ok: true, providerHealth: health });
  } catch (err) {
    logRouteError(req, err, "PROVIDER-HEALTH-REFRESH");
    return res.status(500).json({
      ok: false,
      message: err instanceof Error ? err.message : "Internal server error.",
    });
  }
});

// Task #1934 — Model staleness check results + active alerts.
systemHealthRouter.get("/api/admin/model-versions", async (req, res) => {
  if (!(await checkIsAdmin(req))) {
    return res.status(404).end();
  }
  try {
    const [inMemory, activeAlerts] = await Promise.all([
      Promise.resolve(getLastModelStalenessResult()),
      getActiveModelAlerts(),
    ]);
    return res.json({
      lastResult: inMemory,
      activeAlerts,
    });
  } catch (err) {
    logRouteError(req, err, "MODEL-VERSIONS-GET");
    return res.status(500).json({ message: "Internal server error." });
  }
});

// Task #1934 — Trigger a manual model staleness check.
systemHealthRouter.post("/api/admin/model-versions/check", async (req, res) => {
  if (!(await checkIsAdmin(req))) {
    return res.status(404).end();
  }
  try {
    const result = await runModelStalenessCheck();
    const activeAlerts = await getActiveModelAlerts();
    return res.json({ ok: true, result, activeAlerts });
  } catch (err) {
    logRouteError(req, err, "MODEL-VERSIONS-CHECK");
    return res.status(500).json({
      ok: false,
      message: err instanceof Error ? err.message : "Internal server error.",
    });
  }
});

// Task #1934 — Dismiss a model staleness alert for a given provider.
systemHealthRouter.post("/api/admin/model-versions/dismiss/:provider", async (req, res) => {
  if (!(await checkIsAdmin(req))) {
    return res.status(404).end();
  }
  const provider = req.params.provider;
  if (!["openai", "anthropic", "gemini"].includes(provider)) {
    return res.status(400).json({ message: "Invalid provider." });
  }
  try {
    await dismissModelAlert(provider);
    const [lastResult, activeAlerts] = await Promise.all([
      Promise.resolve(getLastModelStalenessResult()),
      getActiveModelAlerts(),
    ]);
    return res.json({ ok: true, lastResult, activeAlerts });
  } catch (err) {
    logRouteError(req, err, "MODEL-VERSIONS-DISMISS");
    return res.status(500).json({
      ok: false,
      message: err instanceof Error ? err.message : "Internal server error.",
    });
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
