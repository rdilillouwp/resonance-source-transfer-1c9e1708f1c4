import { db } from "../../db";
import { sessions, auditLogs, phaseExecutions, inviteCodes, userSessions } from "@shared/schema";
import { eq, desc, and, count, sql } from "drizzle-orm";
import type { Session } from "@shared/schema";

export interface BehavioralSummary {
  totalSessions: number;
  completedSessions: number;
  failedSessions: number;
  hardlockedSessions: number;
  inProgressSessions: number;
  completionRate: number;
  hardlockRate: number;
  contentTypes: Record<string, number>;
  avgPhaseDepth: number;
  maxPhaseDepth: number;
  totalTokensConsumed: number;
  routeProfiles: Record<string, number>;
  activityTimeline: { date: string; count: number }[];
  firstSeen: string | null;
  lastSeen: string | null;
  relatedIps: string[];
  relatedInviteCodes: string[];
}

interface AuditLogDetails {
  promptTokens?: number;
  completionTokens?: number;
  contentType?: string;
}

export async function aggregateBehavior(opts: {
  inviteCodeId?: number;
  ip?: string;
}): Promise<BehavioralSummary> {
  const { inviteCodeId, ip } = opts;

  let sessionRows: Session[] = [];

  if (inviteCodeId) {
    sessionRows = await db.select().from(sessions)
      .where(eq(sessions.inviteCodeId, inviteCodeId))
      .orderBy(desc(sessions.createdAt));
  } else if (ip) {
    sessionRows = await db.select().from(sessions)
      .where(eq(sessions.clientIp, ip))
      .orderBy(desc(sessions.createdAt));
  }

  if (sessionRows.length === 0) {
    return emptyBehavior();
  }

  const sessionIds = sessionRows.map((s) => s.id);

  const completed = sessionRows.filter((s) => s.status === "completed").length;
  const failed = sessionRows.filter((s) => s.status === "failed").length;
  const hardlocked = sessionRows.filter((s) => s.status === "hardlocked").length;
  const inProgress = sessionRows.filter((s) => s.status === "in_progress").length;

  const contentTypes: Record<string, number> = {};
  const routeProfiles: Record<string, number> = {};
  let totalPhaseDepth = 0;
  let maxPhaseDepth = 0;

  for (const s of sessionRows) {
    const profile = s.routeProfile || "unknown";
    routeProfiles[profile] = (routeProfiles[profile] || 0) + 1;
    totalPhaseDepth += s.currentPhaseIndex || 0;
    maxPhaseDepth = Math.max(maxPhaseDepth, s.currentPhaseIndex || 0);
  }

  let totalTokens = 0;
  const allAuditLogs = await db.select().from(auditLogs)
    .where(
      and(
        sql`${auditLogs.sessionId} IN (${sql.join(sessionIds.map(id => sql`${id}`), sql`, `)})`,
        sql`${auditLogs.action} IN ('phase_passed', 'session_input')`
      )
    );

  for (const log of allAuditLogs) {
    if (log.action === "phase_passed") {
      const details = log.details as AuditLogDetails | null;
      totalTokens += (details?.promptTokens || 0) + (details?.completionTokens || 0);
    } else if (log.action === "session_input") {
      const details = log.details as AuditLogDetails | null;
      const ct = details?.contentType || "unknown";
      contentTypes[ct] = (contentTypes[ct] || 0) + 1;
    }
  }

  const dateMap = new Map<string, number>();
  for (const s of sessionRows) {
    const d = new Date(s.createdAt).toISOString().split("T")[0];
    dateMap.set(d, (dateMap.get(d) || 0) + 1);
  }
  const activityTimeline = Array.from(dateMap.entries())
    .map(([date, count]) => ({ date, count }))
    .sort((a, b) => a.date.localeCompare(b.date));

  const relatedIps = Array.from(new Set(sessionRows.map((s) => s.clientIp).filter((ip): ip is string => !!ip)));

  let relatedInviteCodes: string[] = [];
  const inviteCodeIds = Array.from(new Set(sessionRows.map((s) => s.inviteCodeId).filter((id): id is number => !!id)));
  if (inviteCodeIds.length > 0) {
    const codes = await db.select().from(inviteCodes)
      .where(sql`${inviteCodes.id} IN (${sql.join(inviteCodeIds.map(id => sql`${id}`), sql`, `)})`);
    relatedInviteCodes = codes
      .filter(ic => ic.code !== "__ADMIN__")
      .map(ic => ic.code);
  }

  return {
    totalSessions: sessionRows.length,
    completedSessions: completed,
    failedSessions: failed,
    hardlockedSessions: hardlocked,
    inProgressSessions: inProgress,
    completionRate: sessionRows.length > 0 ? Math.round((completed / sessionRows.length) * 100) : 0,
    hardlockRate: sessionRows.length > 0 ? Math.round((hardlocked / sessionRows.length) * 100) : 0,
    contentTypes,
    avgPhaseDepth: sessionRows.length > 0 ? Math.round(totalPhaseDepth / sessionRows.length) : 0,
    maxPhaseDepth,
    totalTokensConsumed: totalTokens,
    routeProfiles,
    activityTimeline,
    firstSeen: sessionRows.length > 0 ? sessionRows[sessionRows.length - 1].createdAt.toISOString() : null,
    lastSeen: sessionRows.length > 0 ? sessionRows[0].createdAt.toISOString() : null,
    relatedIps,
    relatedInviteCodes,
  };
}

function emptyBehavior(): BehavioralSummary {
  return {
    totalSessions: 0,
    completedSessions: 0,
    failedSessions: 0,
    hardlockedSessions: 0,
    inProgressSessions: 0,
    completionRate: 0,
    hardlockRate: 0,
    contentTypes: {},
    avgPhaseDepth: 0,
    maxPhaseDepth: 0,
    totalTokensConsumed: 0,
    routeProfiles: {},
    activityTimeline: [],
    firstSeen: null,
    lastSeen: null,
    relatedIps: [],
    relatedInviteCodes: [],
  };
}
