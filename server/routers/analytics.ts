import { Router } from "express";
import { logRoute } from "../lib/logging/route-logger";
import { z } from "zod";
import { storage } from "../storage";
import { db } from "../db";
import { sql } from "drizzle-orm";
import { requireAdminToken, logApiError } from "../lib/http/helpers";
import { ALL_PHASE_IDS } from "@shared/constants";

const router = Router();

// --- ADMIN USAGE / COST ---
router.get("/api/admin/usage", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const inputRate = parseFloat(await storage.getSetting("price_input_per_1m") || "2.50");
    const outputRate = parseFloat(await storage.getSetting("price_output_per_1m") || "10.00");
    const waterRate = parseFloat(await storage.getSetting("water_liters_per_1m_tokens") || "0.5");

    const rows = await db.execute(sql`
      SELECT
        al.session_id,
        s.client_ip,
        s.status,
        s.route_profile,
        s.provider,
        s.created_at,
        ic.code AS invite_code,
        ic.label AS invite_label,
        COALESCE(SUM(CASE WHEN (al.details->>'promptTokens') ~ '^\d+$' THEN (al.details->>'promptTokens')::int ELSE 0 END), 0)::int AS prompt_tokens,
        COALESCE(SUM(CASE WHEN (al.details->>'completionTokens') ~ '^\d+$' THEN (al.details->>'completionTokens')::int ELSE 0 END), 0)::int AS completion_tokens
      FROM audit_logs al
      JOIN sessions s ON s.id = al.session_id
      LEFT JOIN invite_codes ic ON ic.id = s.invite_code_id
      WHERE al.action IN ('phase_passed', 'phase_failed')
        AND al.details->>'promptTokens' IS NOT NULL
      GROUP BY al.session_id, s.client_ip, s.status, s.route_profile, s.provider, s.created_at, ic.code, ic.label
      ORDER BY (COALESCE(SUM(CASE WHEN (al.details->>'promptTokens') ~ '^\d+$' THEN (al.details->>'promptTokens')::int ELSE 0 END),0) + COALESCE(SUM(CASE WHEN (al.details->>'completionTokens') ~ '^\d+$' THEN (al.details->>'completionTokens')::int ELSE 0 END),0)) DESC
    `);

    const sessions = (rows.rows as Record<string, unknown>[]).map(r => {
      const promptTokens = Number(r.prompt_tokens);
      const completionTokens = Number(r.completion_tokens);
      const totalTokens = promptTokens + completionTokens;
      const estimatedCostUsd = (promptTokens / 1_000_000) * inputRate + (completionTokens / 1_000_000) * outputRate;
      const estimatedWaterLiters = (totalTokens / 1_000_000) * waterRate;
      return {
        sessionId: Number(r.session_id),
        clientIp: String(r.client_ip ?? "unknown"),
        status: r.status as string,
        routeProfile: r.route_profile as string,
        provider: r.provider as string,
        createdAt: r.created_at,
        accessCode: (r.invite_code as string) ?? null,
        accessLabel: (r.invite_label as string) ?? null,
        promptTokens,
        completionTokens,
        totalTokens,
        estimatedCostUsd: Math.round(estimatedCostUsd * 10000) / 10000,
        estimatedWaterLiters: Math.round(estimatedWaterLiters * 10000) / 10000,
      };
    });

    // Per-IP aggregation
    const ipMap = new Map<string, { sessionCount: number; totalTokens: number; estimatedCostUsd: number; estimatedWaterLiters: number; accessCode: string | null; accessLabel: string | null }>();
    for (const s of sessions) {
      const key = s.clientIp;
      const existing = ipMap.get(key) || { sessionCount: 0, totalTokens: 0, estimatedCostUsd: 0, estimatedWaterLiters: 0, accessCode: null, accessLabel: null };
      if (s.accessCode && !existing.accessCode) {
        existing.accessCode = s.accessCode;
        existing.accessLabel = s.accessLabel;
      }
      ipMap.set(key, {
        ...existing,
        sessionCount: existing.sessionCount + 1,
        totalTokens: existing.totalTokens + s.totalTokens,
        estimatedCostUsd: Math.round((existing.estimatedCostUsd + s.estimatedCostUsd) * 10000) / 10000,
        estimatedWaterLiters: Math.round((existing.estimatedWaterLiters + s.estimatedWaterLiters) * 10000) / 10000,
      });
    }
    const byIpRaw = Array.from(ipMap.entries())
      .map(([clientIp, data]) => ({ clientIp, ...data }))
      .sort((a, b) => b.estimatedCostUsd - a.estimatedCostUsd);

    const usageIps = byIpRaw.map(r => r.clientIp).filter((ip): ip is string => !!ip && ip !== "unknown");
    interface UsageGeoRow { ip: string; city: string | null; country: string | null; country_code: string | null; is_vpn: boolean; }
    const usageGeoRows = usageIps.length > 0
      ? await db.execute(sql`SELECT ip, city, country, country_code, is_vpn FROM ip_intelligence WHERE ip IN (${sql.join(usageIps.map(ip => sql`${ip}`), sql`, `)})`)
      : { rows: [] };
    const usageGeoMap = new Map((usageGeoRows.rows as UsageGeoRow[]).map(r => [r.ip, r]));

    const byIp = byIpRaw.map(r => {
      const geo = r.clientIp ? usageGeoMap.get(r.clientIp) : undefined;
      return {
        ...r,
        city: geo?.city || null,
        country: geo?.country || null,
        countryCode: geo?.country_code || null,
        isVpn: geo?.is_vpn || false,
      };
    });

    const summary = {
      totalSessions: sessions.length,
      totalPromptTokens: sessions.reduce((a, s) => a + s.promptTokens, 0),
      totalCompletionTokens: sessions.reduce((a, s) => a + s.completionTokens, 0),
      totalTokens: sessions.reduce((a, s) => a + s.totalTokens, 0),
      totalCostUsd: Math.round(sessions.reduce((a, s) => a + s.estimatedCostUsd, 0) * 10000) / 10000,
      totalWaterLiters: Math.round(sessions.reduce((a, s) => a + s.estimatedWaterLiters, 0) * 10000) / 10000,
    };

    res.json({ sessions, byIp, summary, waterRateLitersPer1m: waterRate });
  } catch (err: unknown) {
    logApiError(req, err);
    // err.message intentionally not leaked
    res.status(500).json({ message: "Internal server error." });
  }
});

// --- ADMIN SESSION USAGE (per-session cost/water for audit logs) ---
router.get("/api/admin/sessions/usage", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const rawInput = parseFloat(await storage.getSetting("price_input_per_1m") || "2.50");
    const rawOutput = parseFloat(await storage.getSetting("price_output_per_1m") || "10.00");
    const rawWater = parseFloat(await storage.getSetting("water_liters_per_1m_tokens") || "0.5");
    const inputRate = Number.isFinite(rawInput) ? rawInput : 2.50;
    const outputRate = Number.isFinite(rawOutput) ? rawOutput : 10.00;
    const waterRate = Number.isFinite(rawWater) ? rawWater : 0.5;

    const rows = await db.execute(sql`
      SELECT
        al.session_id,
        COALESCE(SUM((al.details->>'promptTokens')::int), 0)::int AS prompt_tokens,
        COALESCE(SUM((al.details->>'completionTokens')::int), 0)::int AS completion_tokens
      FROM audit_logs al
      WHERE al.action IN ('phase_passed', 'phase_failed', 'hardlock_triggered', 'knowledge_gap_detected')
        AND al.details->>'promptTokens' IS NOT NULL
      GROUP BY al.session_id
    `);

    const usage: Record<number, { promptTokens: number; completionTokens: number; totalTokens: number; estimatedCostUsd: number; estimatedWaterMl: number }> = {};
    for (const r of rows.rows as Record<string, unknown>[]) {
      const promptTokens = Number(r.prompt_tokens);
      const completionTokens = Number(r.completion_tokens);
      const totalTokens = promptTokens + completionTokens;
      const estimatedCostUsd = (promptTokens / 1_000_000) * inputRate + (completionTokens / 1_000_000) * outputRate;
      const estimatedWaterMl = ((totalTokens / 1_000_000) * waterRate) * 1000;
      usage[Number(r.session_id)] = {
        promptTokens,
        completionTokens,
        totalTokens,
        estimatedCostUsd: Math.round(estimatedCostUsd * 10000) / 10000,
        estimatedWaterMl: Math.round(estimatedWaterMl * 100) / 100,
      };
    }

    res.json(usage);
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

// --- ADMIN ANALYTICS ---
router.get("/api/admin/analytics", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;

    const fromParam = req.query.from as string | undefined;
    const toParam = req.query.to as string | undefined;
    const bucket = (req.query.bucket as string) === "week" ? "week" : "day";
    const fromDate = fromParam ? new Date(fromParam) : new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
    const toDate = toParam ? new Date(toParam) : new Date();
    if (isNaN(fromDate.getTime()) || isNaN(toDate.getTime())) {
      return res.status(400).json({ error: "Invalid date format for 'from' or 'to' parameter" });
    }

    const sessionsResult = await db.execute(sql`
      SELECT
        s.id, s.status, s.provider, s.client_ip, s.route_profile,
        s.created_at,
        ic.code AS invite_code,
        ic.label AS invite_label,
        COALESCE(pe_agg.total_retries, 0)::int AS total_retries,
        COALESCE(pe_agg.completed_phases, 0)::int AS completed_phases,
        COALESCE(al_agg.prompt_tokens, 0)::int AS prompt_tokens,
        COALESCE(al_agg.completion_tokens, 0)::int AS completion_tokens,
        EXTRACT(EPOCH FROM (s.updated_at - s.created_at))::int AS duration_seconds
      FROM sessions s
      LEFT JOIN invite_codes ic ON ic.id = s.invite_code_id
      LEFT JOIN (
        SELECT session_id,
          SUM(retries)::int AS total_retries,
          COUNT(*) FILTER (WHERE status = 'passed')::int AS completed_phases
        FROM phase_executions GROUP BY session_id
      ) pe_agg ON pe_agg.session_id = s.id
      LEFT JOIN (
        SELECT session_id,
          COALESCE(SUM(CASE WHEN (details->>'promptTokens') ~ '^\d+$' THEN (details->>'promptTokens')::int ELSE 0 END), 0)::int AS prompt_tokens,
          COALESCE(SUM(CASE WHEN (details->>'completionTokens') ~ '^\d+$' THEN (details->>'completionTokens')::int ELSE 0 END), 0)::int AS completion_tokens
        FROM audit_logs
        WHERE action IN ('phase_passed','phase_failed')
          AND details->>'promptTokens' IS NOT NULL
        GROUP BY session_id
      ) al_agg ON al_agg.session_id = s.id
      WHERE s.created_at >= ${fromDate} AND s.created_at <= ${toDate}
      ORDER BY s.created_at ASC
    `);

    const rows = sessionsResult.rows as Array<{
      id: number; status: string; provider: string; client_ip: string | null;
      route_profile: string | null; created_at: Date;
      invite_code: string | null; invite_label: string | null;
      total_retries: number; completed_phases: number;
      prompt_tokens: number; completion_tokens: number;
      duration_seconds: number | null;
    }>;

    const bucketMap = new Map<string, { total: number; completed: number; hardlocked: number; failed: number }>();
    const providerMap = new Map<string, {
      total: number; completed: number; hardlocked: number;
      totalRetries: number; promptTokens: number; completionTokens: number;
      totalDurationSeconds: number; durationCount: number;
    }>();
    const riskBuckets = new Array(10).fill(0);
    const ipMap = new Map<string, { count: number; hardlocks: number; retries: number; accessCode: string | null; accessLabel: string | null }>();

    for (const r of rows) {
      let bucketKey: string;
      const d = new Date(r.created_at);
      if (bucket === "week") {
        const jan1 = new Date(d.getFullYear(), 0, 1);
        const weekNum = Math.ceil(((d.getTime() - jan1.getTime()) / 86400000 + jan1.getDay() + 1) / 7);
        bucketKey = `${d.getFullYear()}-W${String(weekNum).padStart(2, "0")}`;
      } else {
        bucketKey = d.toISOString().slice(0, 10);
      }
      const bucketEntry = bucketMap.get(bucketKey) || { total: 0, completed: 0, hardlocked: 0, failed: 0 };
      bucketEntry.total++;
      if (r.status === "completed") bucketEntry.completed++;
      else if (r.status === "hardlocked" || r.status === "hardlocked_reviewable") bucketEntry.hardlocked++;
      else if (r.status === "failed") bucketEntry.failed++;
      bucketMap.set(bucketKey, bucketEntry);

      const provider = r.provider || "openai";
      const pEntry = providerMap.get(provider) || { total: 0, completed: 0, hardlocked: 0, totalRetries: 0, promptTokens: 0, completionTokens: 0, totalDurationSeconds: 0, durationCount: 0 };
      pEntry.total++;
      if (r.status === "completed") pEntry.completed++;
      if (r.status === "hardlocked" || r.status === "hardlocked_reviewable") pEntry.hardlocked++;
      pEntry.totalRetries += Number(r.total_retries);
      pEntry.promptTokens += Number(r.prompt_tokens);
      pEntry.completionTokens += Number(r.completion_tokens);
      const dur = Number(r.duration_seconds);
      if (dur > 0 && (r.status === "completed" || r.status === "hardlocked" || r.status === "hardlocked_reviewable")) {
        pEntry.totalDurationSeconds += dur;
        pEntry.durationCount++;
      }
      providerMap.set(provider, pEntry);

      const totalPhases = ALL_PHASE_IDS.length;
      const retries = Number(r.total_retries);
      const completedPhases = Number(r.completed_phases);
      let score: number;
      if (r.status === "hardlocked" || r.status === "hardlocked_reviewable") score = 0;
      else if (r.status !== "completed") score = Math.floor((completedPhases / totalPhases) * 70);
      else if (retries === 0) score = 100;
      else if (retries === 1) score = 94;
      else if (retries === 2) score = 88;
      else if (retries <= 4) score = 80;
      else score = Math.max(70, 100 - retries * 4);
      const scoreBucket = Math.min(Math.floor(score / 10), 9);
      riskBuckets[scoreBucket]++;

      const ip = r.client_ip || "unknown";
      const ipEntry = ipMap.get(ip) || { count: 0, hardlocks: 0, retries: 0, accessCode: null, accessLabel: null };
      ipEntry.count++;
      if (r.status === "hardlocked" || r.status === "hardlocked_reviewable") ipEntry.hardlocks++;
      ipEntry.retries += Number(r.total_retries);
      if (r.invite_code && !ipEntry.accessCode) {
        ipEntry.accessCode = r.invite_code;
        ipEntry.accessLabel = r.invite_label;
      }
      ipMap.set(ip, ipEntry);
    }

    const timeSeries = Array.from(bucketMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, data]) => ({ date, ...data }));

    const modelPerformance = Array.from(providerMap.entries()).map(([provider, data]) => ({
      provider,
      total: data.total,
      completed: data.completed,
      hardlocked: data.hardlocked,
      successRate: data.total > 0 ? Math.round((data.completed / data.total) * 100) : 0,
      avgRetries: data.total > 0 ? Math.round((data.totalRetries / data.total) * 100) / 100 : 0,
      avgExecutionTimeSec: data.durationCount > 0 ? Math.round(data.totalDurationSeconds / data.durationCount) : 0,
      promptTokens: data.promptTokens,
      completionTokens: data.completionTokens,
      totalTokens: data.promptTokens + data.completionTokens,
    }));

    const riskDistribution = riskBuckets.map((count, i) => ({
      range: `${i * 10}-${i * 10 + 9}`,
      label: i === 0 ? "0-9" : i === 9 ? "90-100" : `${i * 10}-${i * 10 + 9}`,
      count,
    }));

    const topUsersRaw = Array.from(ipMap.entries())
      .map(([ip, data]) => ({
        ip,
        sessionCount: data.count,
        hardlocks: data.hardlocks,
        totalRetries: data.retries,
        riskFlag: data.hardlocks >= 3 || data.retries >= 10,
        accessCode: data.accessCode,
        accessLabel: data.accessLabel,
      }))
      .sort((a, b) => b.sessionCount - a.sessionCount)
      .slice(0, 20);

    const topIps = topUsersRaw.map(u => u.ip).filter(ip => ip !== "unknown");
    const geoRows = topIps.length > 0
      ? await db.execute(sql`SELECT ip, city, country, country_code, is_vpn FROM ip_intelligence WHERE ip IN (${sql.join(topIps.map(ip => sql`${ip}`), sql`, `)})`)
      : { rows: [] };
    interface GeoRow { ip: string; city: string | null; country: string | null; country_code: string | null; is_vpn: boolean; }
    const geoMap = new Map((geoRows.rows as GeoRow[]).map(r => [r.ip, r]));

    const topUsers = topUsersRaw.map(u => {
      const geo = geoMap.get(u.ip);
      return {
        ...u,
        city: geo?.city || null,
        country: geo?.country || null,
        countryCode: geo?.country_code || null,
        isVpn: geo?.is_vpn || false,
      };
    });

    const totalSessions = rows.length;
    const totalCompleted = rows.filter(r => r.status === "completed").length;
    const totalHardlocked = rows.filter(r => r.status === "hardlocked" || r.status === "hardlocked_reviewable").length;
    const uniqueIpCount = ipMap.size;

    res.json({
      summary: {
        totalSessions,
        totalCompleted,
        totalHardlocked,
        uniqueIpCount,
        successRate: totalSessions > 0 ? Math.round((totalCompleted / totalSessions) * 100) : 0,
        dateRange: { from: fromDate.toISOString(), to: toDate.toISOString() },
      },
      timeSeries,
      modelPerformance,
      riskDistribution,
      topUsers,
    });
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

// --- ENRICHED IP DETAIL ---
router.get("/api/admin/ip-detail/:ip", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const ip = decodeURIComponent(req.params.ip);

    const sessionRows = await db.execute(sql`
      SELECT s.id, s.status, s.route_profile, s.created_at, s.updated_at,
             ic.code AS invite_code, ic.label AS invite_label,
             COALESCE(pe_agg.total_retries, 0)::int AS total_retries,
             COALESCE(pe_agg.completed_phases, 0)::int AS completed_phases,
             COALESCE(al_agg.prompt_tokens, 0)::int AS prompt_tokens,
             COALESCE(al_agg.completion_tokens, 0)::int AS completion_tokens
      FROM sessions s
      LEFT JOIN invite_codes ic ON ic.id = s.invite_code_id
      LEFT JOIN (
        SELECT session_id, SUM(retries)::int AS total_retries,
               COUNT(*) FILTER (WHERE status = 'passed')::int AS completed_phases
        FROM phase_executions GROUP BY session_id
      ) pe_agg ON pe_agg.session_id = s.id
      LEFT JOIN (
        SELECT session_id,
               SUM((details->>'promptTokens')::int)::int AS prompt_tokens,
               SUM((details->>'completionTokens')::int)::int AS completion_tokens
        FROM audit_logs WHERE action IN ('phase_passed','phase_failed') AND details->>'promptTokens' IS NOT NULL
        GROUP BY session_id
      ) al_agg ON al_agg.session_id = s.id
      WHERE s.client_ip = ${ip}
      ORDER BY s.created_at DESC
    `);

    const ipIntelRow = await db.execute(sql`
      SELECT * FROM ip_intelligence WHERE ip = ${ip} LIMIT 1
    `);

    const banRow = await db.execute(sql`
      SELECT * FROM ip_bans WHERE ip = ${ip} LIMIT 1
    `);

    const accessRequestRows = await db.execute(sql`
      SELECT id, full_name, email, company, status, created_at
      FROM access_requests WHERE ip = ${ip}
      ORDER BY created_at DESC LIMIT 5
    `);

    const IpSessionRowSchema = z.object({
      id: z.coerce.number(),
      status: z.string(),
      route_profile: z.string().nullable(),
      created_at: z.coerce.string(),
      updated_at: z.coerce.string(),
      invite_code: z.string().nullable(),
      invite_label: z.string().nullable(),
      total_retries: z.coerce.number(),
      completed_phases: z.coerce.number(),
      prompt_tokens: z.coerce.number(),
      completion_tokens: z.coerce.number(),
    });
    const IpIntelRowSchema = z.object({
      city: z.string().nullable(),
      region: z.string().nullable(),
      country: z.string().nullable(),
      country_code: z.string().nullable(),
      isp: z.string().nullable(),
      org: z.string().nullable(),
      is_vpn: z.coerce.boolean(),
      is_proxy: z.coerce.boolean(),
      is_hosting: z.coerce.boolean(),
      timezone: z.string().nullable(),
    });
    const IpBanRowSchema = z.object({
      offense_count: z.coerce.number(),
      is_permanent: z.coerce.boolean(),
      banned_at: z.coerce.string(),
      updated_at: z.coerce.string(),
    });
    const AccessRequestRowSchema = z.object({
      id: z.coerce.number(),
      full_name: z.string().nullable(),
      email: z.string().nullable(),
      company: z.string().nullable(),
      status: z.string(),
      created_at: z.coerce.string(),
    });

    const sessionParseResult = z.array(IpSessionRowSchema).safeParse(sessionRows.rows);
    if (!sessionParseResult.success) {
      logRoute("info", `[ip-detail] Session rows failed schema validation (${sessionParseResult.error.issues.length} issues)`);
    }
    const sessionData = sessionParseResult.success ? sessionParseResult.data : [];
    const accessCodes = [...new Set(sessionData.filter(r => r.invite_code).map(r => r.invite_code))];
    const accessLabels = [...new Set(sessionData.filter(r => r.invite_label).map(r => r.invite_label))];

    const totalSessions = sessionData.length;
    const completedCount = sessionData.filter(r => r.status === "completed").length;
    const blockedCount = sessionData.filter(r => r.status === "hardlocked" || r.status === "hardlocked_reviewable").length;
    const totalPromptTokens = sessionData.reduce((sum, r) => sum + Number(r.prompt_tokens), 0);
    const totalCompletionTokens = sessionData.reduce((sum, r) => sum + Number(r.completion_tokens), 0);
    const totalTokens = totalPromptTokens + totalCompletionTokens;
    const rawInputRate = parseFloat(await storage.getSetting("price_input_per_1m") || "2.50");
    const rawOutputRate = parseFloat(await storage.getSetting("price_output_per_1m") || "10.00");
    const inputRate = Number.isFinite(rawInputRate) ? rawInputRate : 2.50;
    const outputRate = Number.isFinite(rawOutputRate) ? rawOutputRate : 10.00;
    const estimatedCostUsd = Math.round(((totalPromptTokens / 1_000_000) * inputRate + (totalCompletionTokens / 1_000_000) * outputRate) * 10000) / 10000;

    const intelParseResult = IpIntelRowSchema.safeParse(ipIntelRow.rows[0]);
    if (ipIntelRow.rows[0] && !intelParseResult.success) {
      logRoute("info", `[ip-detail] Intel row failed schema validation (${intelParseResult.error.issues.length} issues)`);
    }
    const intel = intelParseResult.success ? intelParseResult.data : undefined;

    const banParseResult = IpBanRowSchema.safeParse(banRow.rows[0]);
    if (banRow.rows[0] && !banParseResult.success) {
      logRoute("info", `[ip-detail] Ban row failed schema validation (${banParseResult.error.issues.length} issues)`);
    }
    const ban = banParseResult.success ? banParseResult.data : undefined;

    res.json({
      ip,
      accessCodes,
      accessLabels,
      sessions: sessionData.map(r => ({
        id: r.id,
        status: r.status,
        routeProfile: r.route_profile,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
        accessCode: r.invite_code,
        totalRetries: Number(r.total_retries),
        completedPhases: Number(r.completed_phases),
        totalTokens: Number(r.prompt_tokens) + Number(r.completion_tokens),
      })),
      summary: {
        totalSessions,
        completedCount,
        blockedCount,
        totalTokens,
        estimatedCostUsd,
        completionRate: totalSessions > 0 ? Math.round((completedCount / totalSessions) * 100) : 0,
      },
      geo: intel ? {
        city: intel.city, region: intel.region, country: intel.country,
        countryCode: intel.country_code, isp: intel.isp, org: intel.org,
        isVpn: intel.is_vpn, isProxy: intel.is_proxy, isHosting: intel.is_hosting,
        timezone: intel.timezone,
      } : null,
      ban: ban ? {
        offenseCount: ban.offense_count, isPermanent: ban.is_permanent,
        bannedAt: ban.banned_at, updatedAt: ban.updated_at,
      } : null,
      accessRequests: (() => {
        const arParseResult = z.array(AccessRequestRowSchema).safeParse(accessRequestRows.rows);
        if (!arParseResult.success) {
          logRoute("info", `[ip-detail] Access request rows failed schema validation (${arParseResult.error.issues.length} issues)`);
        }
        return (arParseResult.success ? arParseResult.data : []).map(r => ({
          id: r.id, fullName: r.full_name, email: r.email,
          company: r.company, status: r.status, createdAt: r.created_at,
        }));
      })(),
    });
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

// ── Symbol intelligence + creator insights ────────────────────────────────

router.get("/api/admin/symbol-intelligence", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const [symbolFrequency, creatorInsights] = await Promise.all([
      storage.getSymbolFrequency(),
      storage.getAllCreatorInsights(),
    ]);

    const [lensRows, totalSessionsRow] = await Promise.all([
      db.execute(sql`SELECT lens, COUNT(*) as count, COUNT(DISTINCT session_id) as sessions FROM symbol_extractions GROUP BY lens`),
      db.execute(sql`SELECT COUNT(DISTINCT session_id) as total FROM symbol_extractions`),
    ]);

    const totalSessions = Number((totalSessionsRow as { rows?: { total?: unknown }[] }).rows?.[0]?.total ?? 0);

    res.json({
      symbolFrequency: symbolFrequency.slice(0, 100),
      lensBreakdown: (lensRows as { rows?: unknown[] }).rows || [],
      creatorInsights,
      totalSessions,
    });
  } catch (err) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.get("/api/admin/creator-insights", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const insights = await storage.getAllCreatorInsights();
    res.json(insights);
  } catch (err) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

export default router;
