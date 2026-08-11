import { Router } from "express";
import { logRoute } from "../lib/logging/route-logger";
import { z } from "zod";
import { storage } from "../storage";
import { db } from "../db";
import { sql } from "drizzle-orm";
import { requireAdminToken, logApiError } from "../lib/http/helpers";
import { loadProtocolDefinition } from "../lib/http/route-helpers";
import { logSessionEvent } from "../lib/runtime/audit-logger";
import { injectRetrospectiveFailure, precomputeInjectionSignatures, type FailureCode } from "../lib/runtime/failure-hardening-engine";
import { OPENAI_DEFAULT_MODEL } from "../lib/runtime/providers/model-defaults";

const router = Router();

// ── Per-query row interfaces for raw SQL results ───────────────────────────

interface ModelCostRow {
  model: unknown;
  prompt_tokens: unknown;
  completion_tokens: unknown;
}

interface LatencySummaryRow {
  duration_seconds: unknown;
}

interface PhaseSkipRow {
  session_id: unknown;
  route_profile: unknown;
  route_length: unknown;
}

interface RouteRow {
  route_profile: unknown;
  session_count: unknown;
  sessions_with_data: unknown;
  total_prompt_tokens: unknown;
  total_completion_tokens: unknown;
}

interface PhaseAggRow {
  phaseId: unknown;
  phaseName: unknown;
  model: unknown;
  provider: unknown;
  promptTokens: unknown;
  completionTokens: unknown;
  retries: unknown;
  status: unknown;
  createdAt: unknown;
}

interface SessionRow {
  id: unknown;
  status: unknown;
  provider: unknown;
  route_profile: unknown;
  created_at: unknown;
  updated_at: unknown;
  duration_seconds: unknown;
  route_length: unknown;
  phases: unknown;
}

interface ModelUsageRow {
  model: unknown;
  provider: unknown;
  call_count: unknown;
  total_prompt_tokens: unknown;
  total_completion_tokens: unknown;
}

interface TrendRow {
  day: unknown;
  session_count: unknown;
  total_prompt_tokens: unknown;
  total_completion_tokens: unknown;
  phase_calls: unknown;
}

// ── Operations Dashboard (Cost & Speed) ────────────────────────────────────
router.get("/api/admin/operations/summary", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const result = await db.execute(sql`
      SELECT
        COUNT(DISTINCT a.session_id) AS total_sessions,
        COALESCE(SUM((a.details->>'promptTokens')::int), 0) AS total_prompt_tokens,
        COALESCE(SUM((a.details->>'completionTokens')::int), 0) AS total_completion_tokens
      FROM audit_logs a
      WHERE a.action IN ('phase_passed', 'phase_failed')
        AND a.details->>'promptTokens' IS NOT NULL
    `);

    const routeResult = await db.execute(sql`
      SELECT
        s.route_profile,
        COUNT(DISTINCT s.id) AS session_count,
        COALESCE(SUM((a.details->>'promptTokens')::int), 0) AS total_prompt_tokens,
        COALESCE(SUM((a.details->>'completionTokens')::int), 0) AS total_completion_tokens,
        COUNT(DISTINCT a.session_id) AS sessions_with_data
      FROM sessions s
      LEFT JOIN audit_logs a ON a.session_id = s.id
        AND a.action IN ('phase_passed', 'phase_failed')
        AND a.details->>'promptTokens' IS NOT NULL
      WHERE s.status IN ('completed', 'hardlocked', 'hardlocked_reviewable', 'running', 'in_progress')
      GROUP BY s.route_profile
      ORDER BY session_count DESC
    `);

    const phaseSkipResult = await db.execute(sql`
      SELECT
        s.id AS session_id,
        s.route_profile,
        array_length(COALESCE(s.phase_route::text[], ARRAY[]::text[]), 1) AS route_length
      FROM sessions s
      WHERE s.status = 'completed'
        AND s.phase_route IS NOT NULL
      ORDER BY s.created_at DESC
      LIMIT 500
    `);

    const latencyResult = await db.execute(sql`
      SELECT
        s.id AS session_id,
        s.route_profile,
        EXTRACT(EPOCH FROM (s.updated_at - s.created_at)) AS duration_seconds
      FROM sessions s
      WHERE s.status = 'completed'
      ORDER BY s.created_at DESC
      LIMIT 500
    `);

    const row = (result as { rows: Record<string, unknown>[] }).rows?.[0] || {};
    const totalSessions = parseInt(String(row.total_sessions ?? "0"), 10);
    const totalPromptTokens = parseInt(String(row.total_prompt_tokens ?? "0"), 10);
    const totalCompletionTokens = parseInt(String(row.total_completion_tokens ?? "0"), 10);

    const { estimateCost } = await import("../lib/pricing-lookup");

    const modelCostResult = await db.execute(sql`
      SELECT
        COALESCE(a.details->>'model', ${sql.raw("'" + OPENAI_DEFAULT_MODEL + "'")}) AS model,
        COALESCE(SUM((a.details->>'promptTokens')::int), 0) AS prompt_tokens,
        COALESCE(SUM((a.details->>'completionTokens')::int), 0) AS completion_tokens
      FROM audit_logs a
      WHERE a.action IN ('phase_passed', 'phase_failed')
        AND a.details->>'promptTokens' IS NOT NULL
      GROUP BY COALESCE(a.details->>'model', ${sql.raw("'" + OPENAI_DEFAULT_MODEL + "'")})
    `);
    const modelCostRows = (modelCostResult as unknown as { rows: ModelCostRow[] }).rows || [];
    const totalCost = modelCostRows.reduce((sum: number, r: ModelCostRow) => {
      return sum + estimateCost(parseInt(String(r.prompt_tokens ?? "0"), 10), parseInt(String(r.completion_tokens ?? "0"), 10), String(r.model ?? OPENAI_DEFAULT_MODEL));
    }, 0);
    const avgCostPerSession = totalSessions > 0 ? totalCost / totalSessions : 0;

    const latencyRows = (latencyResult as unknown as { rows: LatencySummaryRow[] }).rows || [];
    const validLatencies = latencyRows.filter((r: LatencySummaryRow) => parseFloat(String(r.duration_seconds ?? "0")) > 0 && parseFloat(String(r.duration_seconds ?? "0")) < 7200);
    const avgLatencySeconds = validLatencies.length > 0
      ? validLatencies.reduce((sum: number, r: LatencySummaryRow) => sum + parseFloat(String(r.duration_seconds ?? "0")), 0) / validLatencies.length
      : 0;

    const protocolDef = loadProtocolDefinition();
    const totalAllPhases = protocolDef.phases.filter((p: { order?: number | null; id?: string | null }) => p.order != null && p.id).length;
    const skipRows = (phaseSkipResult as unknown as { rows: PhaseSkipRow[] }).rows || [];
    const avgRouteLength = skipRows.length > 0
      ? skipRows.reduce((sum: number, r: PhaseSkipRow) => sum + parseInt(String(r.route_length ?? "0"), 10), 0) / skipRows.length
      : totalAllPhases;
    const avgSkippedPhases = totalAllPhases - avgRouteLength;
    const skipRate = totalAllPhases > 0 ? avgSkippedPhases / totalAllPhases : 0;

    const routeRows = (routeResult as unknown as { rows: RouteRow[] }).rows || [];
    const routeCostResult = await db.execute(sql`
      SELECT
        s.route_profile,
        COALESCE(a.details->>'model', ${sql.raw("'" + OPENAI_DEFAULT_MODEL + "'")}) AS model,
        COALESCE(SUM((a.details->>'promptTokens')::int), 0) AS prompt_tokens,
        COALESCE(SUM((a.details->>'completionTokens')::int), 0) AS completion_tokens
      FROM sessions s
      JOIN audit_logs a ON a.session_id = s.id
        AND a.action IN ('phase_passed', 'phase_failed')
        AND a.details->>'promptTokens' IS NOT NULL
      WHERE s.status IN ('completed', 'hardlocked', 'hardlocked_reviewable', 'running', 'in_progress')
      GROUP BY s.route_profile, COALESCE(a.details->>'model', ${sql.raw("'" + OPENAI_DEFAULT_MODEL + "'")})
    `);
    const routeCostRows = (routeCostResult as { rows: Record<string, unknown>[] }).rows || [];
    const routeCostMap = new Map<string, number>();
    for (const r of routeCostRows) {
      const rp = String(r.route_profile ?? "unknown");
      const cost = estimateCost(parseInt(String(r.prompt_tokens ?? "0"), 10), parseInt(String(r.completion_tokens ?? "0"), 10), String(r.model ?? OPENAI_DEFAULT_MODEL));
      routeCostMap.set(rp, (routeCostMap.get(rp) || 0) + cost);
    }
    const routeProfiles = routeRows.map((r: RouteRow) => {
      const rp = String(r.route_profile ?? "unknown");
      const sessionCount = parseInt(String(r.session_count ?? "0"), 10);
      const sessionsWithData = parseInt(String(r.sessions_with_data ?? "0"), 10);
      const totalCostForRoute = routeCostMap.get(rp) || 0;
      return {
        routeProfile: rp,
        sessionCount,
        totalPromptTokens: parseInt(String(r.total_prompt_tokens ?? "0"), 10),
        totalCompletionTokens: parseInt(String(r.total_completion_tokens ?? "0"), 10),
        avgCost: sessionsWithData > 0 ? totalCostForRoute / sessionsWithData : 0,
      };
    });

    const avgSavingsPerSession = avgSkippedPhases * avgCostPerSession / (avgRouteLength > 0 ? avgRouteLength : 1);

    res.json({
      totalSessions,
      totalPromptTokens,
      totalCompletionTokens,
      totalCost,
      avgCostPerSession,
      avgLatencySeconds,
      avgSkippedPhases: Math.round(avgSkippedPhases * 10) / 10,
      phaseSkipRate: Math.round(skipRate * 1000) / 10,
      avgSavingsPerSession: Math.round(avgSavingsPerSession * 10000) / 10000,
      routeProfiles,
    });
  } catch (err: unknown) {
    logRoute("error", "[operations] summary error:" + " " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Failed to load operations summary" });
  }
});

router.get("/api/admin/operations/sessions", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const limit = Math.min(parseInt(req.query.limit as string || "50", 10), 200);
    const offset = parseInt(req.query.offset as string || "0", 10);

    const result = await db.execute(sql`
      SELECT
        s.id,
        s.status,
        s.provider,
        s.route_profile,
        s.created_at,
        s.updated_at,
        EXTRACT(EPOCH FROM (s.updated_at - s.created_at)) AS duration_seconds,
        array_length(COALESCE(s.phase_route::text[], ARRAY[]::text[]), 1) AS route_length,
        (
          SELECT json_agg(json_build_object(
            'phaseId', a.details->>'phaseId',
            'phaseName', a.details->>'phaseName',
            'model', a.details->>'model',
            'provider', a.details->>'provider',
            'promptTokens', (a.details->>'promptTokens')::int,
            'completionTokens', (a.details->>'completionTokens')::int,
            'retries', (a.details->>'retries')::int,
            'status', a.action,
            'createdAt', a.created_at
          ) ORDER BY a.created_at)
          FROM audit_logs a
          WHERE a.session_id = s.id
            AND a.action IN ('phase_passed', 'phase_failed')
            AND a.details->>'phaseId' IS NOT NULL
        ) AS phases
      FROM sessions s
      WHERE s.status IN ('completed', 'hardlocked', 'hardlocked_reviewable', 'running', 'in_progress', 'failed')
      ORDER BY s.created_at DESC
      LIMIT ${limit} OFFSET ${offset}
    `);

    const { estimateCost } = await import("../lib/pricing-lookup");

    const rows = ((result as unknown as { rows: SessionRow[] }).rows || []).map((r: SessionRow) => {
      const phases = (Array.isArray(r.phases) ? (r.phases as PhaseAggRow[]) : []).map((p: PhaseAggRow) => {
        const pt = typeof p.promptTokens === "number" ? p.promptTokens : 0;
        const ct = typeof p.completionTokens === "number" ? p.completionTokens : 0;
        return {
          ...p,
          promptTokens: pt,
          completionTokens: ct,
          estimatedCost: (pt > 0 || ct > 0)
            ? estimateCost(pt, ct, String(p.model ?? OPENAI_DEFAULT_MODEL))
            : 0,
        };
      });
      const totalPrompt = phases.reduce((s: number, p) => s + (typeof p.promptTokens === "number" ? p.promptTokens : 0), 0);
      const totalCompletion = phases.reduce((s: number, p) => s + (typeof p.completionTokens === "number" ? p.completionTokens : 0), 0);
      const totalCost = phases.reduce((s: number, p) => s + (typeof p.estimatedCost === "number" ? p.estimatedCost : 0), 0);

      return {
        id: r.id,
        status: r.status,
        provider: r.provider,
        routeProfile: r.route_profile,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
        durationSeconds: parseFloat(String(r.duration_seconds ?? "0")),
        routeLength: parseInt(String(r.route_length ?? "0"), 10),
        totalPromptTokens: totalPrompt,
        totalCompletionTokens: totalCompletion,
        totalCost,
        phases,
      };
    });

    res.json(rows);
  } catch (err: unknown) {
    logRoute("error", "[operations] sessions error:" + " " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Failed to load session details" });
  }
});

router.get("/api/admin/operations/models", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const result = await db.execute(sql`
      SELECT
        a.details->>'model' AS model,
        a.details->>'provider' AS provider,
        COUNT(*) AS call_count,
        COALESCE(SUM((a.details->>'promptTokens')::int), 0) AS total_prompt_tokens,
        COALESCE(SUM((a.details->>'completionTokens')::int), 0) AS total_completion_tokens
      FROM audit_logs a
      WHERE a.action IN ('phase_passed', 'phase_failed')
        AND a.details->>'model' IS NOT NULL
      GROUP BY a.details->>'model', a.details->>'provider'
      ORDER BY total_prompt_tokens DESC
    `);

    const { estimateCost, getModelPricing } = await import("../lib/pricing-lookup");

    const rows = ((result as unknown as { rows: ModelUsageRow[] }).rows || []).map((r: ModelUsageRow) => {
      const promptTokens = parseInt(String(r.total_prompt_tokens ?? "0"), 10);
      const completionTokens = parseInt(String(r.total_completion_tokens ?? "0"), 10);
      const modelName = String(r.model ?? "unknown");
      const pricing = getModelPricing(modelName);
      return {
        model: modelName,
        displayName: pricing.displayName,
        provider: r.provider != null ? String(r.provider) : pricing.provider,
        callCount: parseInt(String(r.call_count ?? "0"), 10),
        totalPromptTokens: promptTokens,
        totalCompletionTokens: completionTokens,
        totalTokens: promptTokens + completionTokens,
        estimatedCost: estimateCost(promptTokens, completionTokens, modelName),
        inputPer1k: pricing.inputPer1k,
        outputPer1k: pricing.outputPer1k,
      };
    });

    res.json(rows);
  } catch (err: unknown) {
    logRoute("error", "[operations] models error:" + " " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Failed to load model usage" });
  }
});

router.get("/api/admin/operations/trends", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const sessionCountResult = await db.execute(sql`
      SELECT
        DATE(a.created_at) AS day,
        COUNT(DISTINCT a.session_id) AS session_count,
        COALESCE(SUM((a.details->>'promptTokens')::int), 0) AS total_prompt_tokens,
        COALESCE(SUM((a.details->>'completionTokens')::int), 0) AS total_completion_tokens,
        COUNT(*) AS phase_calls
      FROM audit_logs a
      WHERE a.action IN ('phase_passed', 'phase_failed')
        AND a.details->>'promptTokens' IS NOT NULL
        AND a.created_at >= NOW() - INTERVAL '30 days'
      GROUP BY DATE(a.created_at)
      ORDER BY day ASC
    `);

    const modelCostByDayResult = await db.execute(sql`
      SELECT
        DATE(a.created_at) AS day,
        COALESCE(a.details->>'model', ${sql.raw("'" + OPENAI_DEFAULT_MODEL + "'")}) AS model,
        COALESCE(SUM((a.details->>'promptTokens')::int), 0) AS prompt_tokens,
        COALESCE(SUM((a.details->>'completionTokens')::int), 0) AS completion_tokens
      FROM audit_logs a
      WHERE a.action IN ('phase_passed', 'phase_failed')
        AND a.details->>'promptTokens' IS NOT NULL
        AND a.created_at >= NOW() - INTERVAL '30 days'
      GROUP BY DATE(a.created_at), COALESCE(a.details->>'model', ${sql.raw("'" + OPENAI_DEFAULT_MODEL + "'")})
    `);

    const latencyResult = await db.execute(sql`
      SELECT
        DATE(s.created_at) AS day,
        AVG(EXTRACT(EPOCH FROM (s.updated_at - s.created_at))) AS avg_latency_seconds
      FROM sessions s
      WHERE s.status = 'completed'
        AND s.created_at >= NOW() - INTERVAL '30 days'
      GROUP BY DATE(s.created_at)
      ORDER BY day ASC
    `);

    const { estimateCost } = await import("../lib/pricing-lookup");

    const latencyMap = new Map<string, number>();
    for (const r of ((latencyResult as { rows: Record<string, unknown>[] }).rows || [])) {
      const dayKey = r.day instanceof Date ? r.day.toISOString().split("T")[0] : String(r.day);
      latencyMap.set(dayKey, parseFloat(String(r.avg_latency_seconds ?? "0")));
    }

    const dayCostMap = new Map<string, number>();
    for (const r of ((modelCostByDayResult as { rows: Record<string, unknown>[] }).rows || [])) {
      const dayStr = r.day instanceof Date ? r.day.toISOString().split("T")[0] : String(r.day);
      const cost = estimateCost(parseInt(String(r.prompt_tokens ?? "0"), 10), parseInt(String(r.completion_tokens ?? "0"), 10), String(r.model ?? OPENAI_DEFAULT_MODEL));
      dayCostMap.set(dayStr, (dayCostMap.get(dayStr) || 0) + cost);
    }

    const rows = ((sessionCountResult as unknown as { rows: TrendRow[] }).rows || []).map((r: TrendRow) => {
      const dayStr = r.day instanceof Date ? r.day.toISOString().split("T")[0] : String(r.day);
      return {
        day: dayStr,
        sessionCount: parseInt(String(r.session_count ?? "0"), 10),
        totalPromptTokens: parseInt(String(r.total_prompt_tokens ?? "0"), 10),
        totalCompletionTokens: parseInt(String(r.total_completion_tokens ?? "0"), 10),
        phaseCalls: parseInt(String(r.phase_calls ?? "0"), 10),
        estimatedCost: dayCostMap.get(dayStr) || 0,
        avgLatencySeconds: latencyMap.get(dayStr) ?? null,
      };
    });

    res.json(rows);
  } catch (err: unknown) {
    logRoute("error", "[operations] trends error:" + " " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Failed to load trend data" });
  }
});

// --- MULTI-PERSONA LIVE EVALUATION RUNNER ---
router.post("/api/admin/evaluation/run", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;

    const { inviteCode } = req.body;
    if (!inviteCode || typeof inviteCode !== "string" || !inviteCode.trim()) {
      return res.status(400).json({ message: "inviteCode is required" });
    }

    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders();
    // Task #1735 — disable Node's per-request timeout for this SSE connection.
    const { exemptStreamFromRequestTimeout } = await import("../lib/config/infra-timeouts");
    exemptStreamFromRequestTimeout(req);

    const baseUrl = `http://127.0.0.1:${process.env.PORT || 5000}`;

    const { runEvaluation } = await import("../lib/evaluation/runner");

    const sendEvent = (data: unknown) => {
      try {
        res.write(`data: ${JSON.stringify(data)}\n\n`);
        if ((res as any).flush) (res as any).flush();
      } catch (e) {
        logRoute("error", "[EVAL] Failed to write SSE event:" + " " + (e instanceof Error ? e.message : String(e)));
      }
    };

    sendEvent({ type: "started", totalPersonas: 17 });

    let finalProgress: any = null;
    await runEvaluation(inviteCode.trim(), baseUrl, (progress) => {
      finalProgress = progress;
      sendEvent({ type: "progress", progress });
    });

    if (finalProgress) {
      const { generateReport } = await import("../lib/evaluation/report-generator");
      const report = generateReport(finalProgress);
      const terminalType = finalProgress.status === "complete" ? "complete" : "error";
      sendEvent({ type: terminalType, progress: finalProgress, report: { json: report.json, markdown: report.markdown } });
    }

    res.end();
  } catch (err: unknown) {
    logRoute("error", "[EVAL] Error in evaluation run:" + " " + (err instanceof Error ? err.message : String(err)));
    try {
      res.write(`data: ${JSON.stringify({ type: "error", message: err instanceof Error ? err.message : "Internal server error" })}\n\n`);
      res.end();
    } catch (writeErr) {
      logRoute("error", "[EVAL] Failed to write error event:" + " " + (writeErr instanceof Error ? writeErr.message : String(writeErr)));
    }
  }
});

// ── TASK #582: ADES + SLFL Admin Routes ─────────────────────────────────
// Admin-only endpoints for viewing hardening logs, memory entries, and stats.
// All routes require admin token.
// ──────────────────────────────────────────────────────────────────────────

router.get("/api/admin/hardening/logs", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const limit = Math.min(parseInt((req.query.limit as string) || "100"), 500);
    const logs = await storage.getRunHardeningLogs(limit);
    res.json({ logs });
  } catch (err) {
    logRoute("error", "[HARDENING-ADMIN] Failed to fetch hardening logs:" + " " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ error: "Failed to fetch hardening logs" });
  }
});

router.get("/api/admin/hardening/memory", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const limit = Math.min(parseInt((req.query.limit as string) || "100"), 500);
    const entries = await storage.getHardeningMemoryEntries(limit);
    res.json({ entries });
  } catch (err) {
    logRoute("error", "[HARDENING-ADMIN] Failed to fetch memory entries:" + " " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ error: "Failed to fetch memory entries" });
  }
});

router.get("/api/admin/hardening/stats", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const stats = await storage.getHardeningStats();
    res.json(stats);
  } catch (err) {
    logRoute("error", "[HARDENING-ADMIN] Failed to fetch hardening stats:" + " " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ error: "Failed to fetch hardening stats" });
  }
});

router.get("/api/admin/hardening/rules", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const rules = await storage.getActiveHardeningRules();
    res.json({ rules });
  } catch (err) {
    logRoute("error", "[HARDENING-ADMIN] Failed to fetch active rules:" + " " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ error: "Failed to fetch active rules" });
  }
});

// TASK #582: Root-pattern escalation visibility (threshold D).
// Returns audit log entries with action = slfl_root_pattern_escalation, representing
// failure codes that have reached the highest recurrence threshold and been flagged for
// systemic review. These are distinct from threshold-C corrective rule activations.
router.get("/api/admin/hardening/escalations", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const limit = Math.min(parseInt((req.query.limit as string) || "100"), 500);
    const allLogs = await storage.getAuditLogs(undefined);
    const escalations = allLogs
      .filter(l => l.action === "slfl_root_pattern_escalation")
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, limit);
    res.json({ escalations });
  } catch (err) {
    logRoute("error", "[HARDENING-ADMIN] Failed to fetch root-pattern escalations:" + " " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ error: "Failed to fetch escalations" });
  }
});

// --- SLFL RETROSPECTIVE FAILURE INJECTION ---
// TASK #590: Allow admins to inject missed failures retroactively into SLFL memory,
// using the same severity, recurrence, and escalation pipeline as live failures.
router.post("/api/admin/slfl/inject-failure", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;

  const bodySchema = z.object({
    sessionId: z.number().int().positive(),
    outputText: z.string().min(1),
    failureCodes: z.array(
      z.enum(["F1","F2","F3","F4","F5","F6","F7","F8","F9","F10","F11","F12"])
    ).min(1),
    scenarioText: z.string().optional(),
    triggerReasons: z.record(z.string()).optional(),
  });

  const parsed = bodySchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Invalid request body.", issues: parsed.error.issues });
  }

  const { sessionId, outputText, failureCodes, triggerReasons } = parsed.data;
  let { scenarioText } = parsed.data;

  let inputSource = "provided_scenario_text";
  try {
    const logs = await storage.getAuditLogs(sessionId);
    const inputLog = logs.find(l => l.action === "session_input");
    if (inputLog?.prompt) {
      scenarioText = inputLog.prompt;
      inputSource = "stored_session_input";
    }
  } catch (err: unknown) {
    console.warn('[OPERATIONS] non-fatal operation failed:', err instanceof Error ? err.message : String(err));
    // Fall through to provided scenarioText
  }

  if (!scenarioText) {
    return res.status(422).json({ error: "Could not find original session input and no scenarioText fallback provided." });
  }

  // Log which input source was used (spec 2.3: log source used)
  await logSessionEvent(sessionId, "slfl_retrospective_injection_source", {
    inputSource,
    failureCodes,
    scenarioTextLength: scenarioText.length,
  }).catch((err: unknown) => console.warn('[OPERATIONS] non-fatal operation failed:', err instanceof Error ? err.message : String(err)));

  // Validate that all triggerReasons keys belong to failureCodes (spec 2.3)
  if (triggerReasons) {
    const invalidKeys = Object.keys(triggerReasons).filter(k => !failureCodes.includes(k as FailureCode));
    if (invalidKeys.length > 0) {
      return res.status(400).json({ error: `triggerReasons contains keys not in failureCodes: ${invalidKeys.join(", ")}` });
    }
  }

  // Precompute normalized signatures once per request — reused across all codes to avoid
  // redundant normalizeForSignature calls proportional to the number of failure codes.
  const precomputed = precomputeInjectionSignatures(scenarioText, outputText);

  const results: Array<{ code: string; created: boolean; updated: boolean; deduped: boolean; recurrenceCount: number }> = [];

  for (const code of failureCodes) {
    const reason = triggerReasons?.[code] || `Retrospective admin injection for failure code ${code}`;
    try {
      const result = await injectRetrospectiveFailure(
        scenarioText,
        outputText,
        code as FailureCode,
        reason,
        sessionId,
        precomputed,
      );

      results.push({
        code,
        created: result.created,
        updated: result.updated,
        deduped: result.deduped,
        recurrenceCount: result.recurrenceCount,
      });
    } catch (err) {
      logRoute("error", `[SLFL-ADMIN] Failed to inject failure ${code} for session ${sessionId}:` + " " + (err instanceof Error ? err.message : String(err)));
      results.push({ code, created: false, updated: false, deduped: false, recurrenceCount: 0 });
    }
  }

  const injectedCount = results.filter(r => r.created || r.updated).length;
  const httpStatus = results.some(r => !r.created && !r.updated && !r.deduped) ? 207 : 200;
  return res.status(httpStatus).json({
    injected: injectedCount,
    codes: results.map(r => r.code),
    results: results,
    details: results,
  });
});

// --- ADMIN ISSUE REPORTS ---
router.get("/api/admin/reports/count", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const counts = await storage.countUserReportsByStatus();
    return res.json(counts);
  } catch (err: unknown) {
    logRoute("error", "[REPORTS] GET /api/admin/reports/count error:" + " " + (err instanceof Error ? err.message : String(err)));
    return res.status(500).json({ error: "Internal server error." });
  }
});

router.get("/api/admin/reports", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const status = typeof req.query.status === "string" && req.query.status !== "all" ? req.query.status : undefined;
    const category = typeof req.query.category === "string" && req.query.category !== "all" ? req.query.category : undefined;
    const limit = Math.min(parseInt((req.query.limit as string) || "50", 10), 200);
    const offset = parseInt((req.query.offset as string) || "0", 10);
    const result = await storage.listUserReports({ status, category, limit, offset });
    return res.json(result);
  } catch (err: unknown) {
    logRoute("error", "[REPORTS] GET /api/admin/reports error:" + " " + (err instanceof Error ? err.message : String(err)));
    return res.status(500).json({ error: "Internal server error." });
  }
});

router.patch("/api/admin/reports/:id", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) return res.status(400).json({ error: "Invalid report ID." });
    const schema = z.object({
      status: z.enum(["open", "investigating", "resolved", "dismissed"]).optional(),
      adminNote: z.string().max(5000).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid data." });
    const updateData: Record<string, unknown> = { ...parsed.data };
    if (parsed.data.status === "resolved") updateData.resolvedAt = new Date();
    const updated = await storage.updateUserReport(id, parsed.data);
    return res.json(updated);
  } catch (err: unknown) {
    logRoute("error", "[REPORTS] PATCH /api/admin/reports/:id error:" + " " + (err instanceof Error ? err.message : String(err)));
    return res.status(500).json({ error: "Internal server error." });
  }
});

// ── Admin log-sessions, pricing, and shielded-mode settings ───────────────

router.get("/api/admin/log-sessions", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const sessions = await storage.getLogSessions();
    res.json(sessions);
  } catch (err) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.post("/api/admin/log-sessions", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const { title, startDate } = req.body;
    if (!title?.trim()) return res.status(400).json({ message: "Title is required" });
    if (!startDate) return res.status(400).json({ message: "Start date is required" });
    const session = await storage.createLogSession({ title: title.trim(), startDate: new Date(startDate) });
    res.json(session);
  } catch (err) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.delete("/api/admin/log-sessions/:id", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    await storage.deleteLogSession(Number(req.params.id));
    res.status(204).send();
  } catch (err) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.get("/api/admin/settings/pricing", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const inputPer1m = parseFloat(await storage.getSetting("price_input_per_1m") || "2.50");
    const outputPer1m = parseFloat(await storage.getSetting("price_output_per_1m") || "10.00");
    const waterLitersPer1m = parseFloat(await storage.getSetting("water_liters_per_1m_tokens") || "0.5");
    res.json({ inputPer1m, outputPer1m, waterLitersPer1m });
  } catch (err) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.post("/api/admin/settings/pricing", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const { inputPer1m, outputPer1m, waterLitersPer1m } = req.body;
    if (inputPer1m !== undefined) {
      const val = parseFloat(inputPer1m);
      if (!Number.isFinite(val) || val < 0) return res.status(400).json({ message: "Invalid input rate" });
      await storage.setSetting("price_input_per_1m", String(val));
    }
    if (outputPer1m !== undefined) {
      const val = parseFloat(outputPer1m);
      if (!Number.isFinite(val) || val < 0) return res.status(400).json({ message: "Invalid output rate" });
      await storage.setSetting("price_output_per_1m", String(val));
    }
    if (waterLitersPer1m !== undefined) {
      const val = parseFloat(waterLitersPer1m);
      if (!Number.isFinite(val) || val < 0) return res.status(400).json({ message: "Invalid water rate" });
      await storage.setSetting("water_liters_per_1m_tokens", String(val));
    }
    await storage.createAuditLog({ sessionId: null, action: "admin_pricing_updated", details: { inputPer1m, outputPer1m, waterLitersPer1m, timestamp: new Date().toISOString() } });
    res.json({ ok: true });
  } catch (err) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.get("/api/admin/settings/shielded", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  res.json({ enabled: true, mode: "deep-shield", locked: true });
});

router.post("/api/admin/settings/shielded", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  res.json({ ok: true, enabled: true, mode: "deep-shield", locked: true, message: "Shield is always active (deep-shield). This setting cannot be changed." });
});

export default router;
