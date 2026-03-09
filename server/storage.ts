import { db } from "./db";
import { protocols, sessions, phaseExecutions, auditLogs, feedback, ipBans, inviteCodes, userSessions, appSettings, logSessions, type InsertProtocol, type Protocol, type Session, type InsertSession, type PhaseExecution, type AuditLog, type InsertFeedback, type Feedback, type IpBan, type InviteCode, type UserSession, type LogSession, type InsertLogSession } from "@shared/schema";
import { eq, desc, asc, and, gte, count, lt, sql } from "drizzle-orm";
import { randomBytes, randomUUID } from "crypto";

function generateCode(): string {
  return randomBytes(6).toString("hex").toUpperCase();
}

export interface IStorage {
  getProtocols(): Promise<Protocol[]>;
  getProtocol(id: number): Promise<Protocol | undefined>;
  createProtocol(protocol: InsertProtocol): Promise<Protocol>;
  updateProtocol(id: number, protocol: InsertProtocol): Promise<Protocol>;

  getSessions(): Promise<Session[]>;
  getSession(id: number): Promise<Session | undefined>;
  createSession(session: InsertSession): Promise<Session>;
  updateSessionStatus(id: number, status: string, phaseIndex: number): Promise<Session>;

  createPhaseExecution(execution: Omit<PhaseExecution, "id" | "createdAt" | "updatedAt">): Promise<PhaseExecution>;
  updatePhaseExecution(id: number, status: string, retries: number): Promise<PhaseExecution>;
  getPhaseExecutions(sessionId: number): Promise<PhaseExecution[]>;

  getAuditLogs(sessionId?: number, limit?: number): Promise<AuditLog[]>;
  createAuditLog(log: Omit<AuditLog, "id" | "createdAt">): Promise<AuditLog>;

  submitFeedback(data: InsertFeedback): Promise<Feedback>;
  listFeedback(): Promise<Feedback[]>;

  countRecentSessionsByIp(ip: string, windowMinutes: number): Promise<number>;
  countRecentHardlocksByIp(ip: string, windowMinutes: number): Promise<number>;

  getIpBan(ip: string): Promise<IpBan | undefined>;
  recordIpOffense(ip: string): Promise<IpBan>;
  listIpBans(): Promise<IpBan[]>;
  removeIpBan(ip: string): Promise<void>;

  getSetting(key: string): Promise<string | null>;
  setSetting(key: string, value: string): Promise<void>;

  getLogSessions(): Promise<LogSession[]>;
  createLogSession(data: InsertLogSession): Promise<LogSession>;
  deleteLogSession(id: number): Promise<void>;

  cleanupStaleSessions(): Promise<number>;

  createInviteCode(label?: string, maxUses?: number): Promise<InviteCode>;
  listInviteCodes(): Promise<InviteCode[]>;
  redeemInviteCode(code: string): Promise<{ token: string } | null>;
  redeemAdminCode(): Promise<{ token: string }>;
  validateSessionToken(token: string): Promise<boolean>;
  deleteInviteCode(id: number): Promise<void>;
}

export class DatabaseStorage implements IStorage {
  async getProtocols(): Promise<Protocol[]> {
    return await db.select().from(protocols).orderBy(desc(protocols.createdAt));
  }

  async getProtocol(id: number): Promise<Protocol | undefined> {
    const [protocol] = await db.select().from(protocols).where(eq(protocols.id, id));
    return protocol;
  }

  async createProtocol(protocol: InsertProtocol): Promise<Protocol> {
    const [created] = await db.insert(protocols).values(protocol).returning();
    return created;
  }

  async updateProtocol(id: number, protocol: InsertProtocol): Promise<Protocol> {
    const [updated] = await db.update(protocols)
      .set({ ...protocol })
      .where(eq(protocols.id, id))
      .returning();
    return updated;
  }

  async getSessions(): Promise<Session[]> {
    return await db.select().from(sessions).orderBy(desc(sessions.createdAt));
  }

  async getSession(id: number): Promise<Session | undefined> {
    const [session] = await db.select().from(sessions).where(eq(sessions.id, id));
    return session;
  }

  async createSession(session: InsertSession): Promise<Session> {
    const [created] = await db.insert(sessions).values({
      ...session,
      status: "in_progress",
      currentPhaseIndex: 0,
    }).returning();
    return created;
  }

  async updateSessionStatus(id: number, status: string, phaseIndex: number): Promise<Session> {
    const [updated] = await db.update(sessions)
      .set({ status, currentPhaseIndex: phaseIndex, updatedAt: new Date() })
      .where(eq(sessions.id, id))
      .returning();
    return updated;
  }

  async createPhaseExecution(execution: Omit<PhaseExecution, "id" | "createdAt" | "updatedAt">): Promise<PhaseExecution> {
    const [created] = await db.insert(phaseExecutions).values({
      ...execution,
      updatedAt: new Date(),
    }).returning();
    return created;
  }

  async updatePhaseExecution(id: number, status: string, retries: number): Promise<PhaseExecution> {
    const [updated] = await db.update(phaseExecutions)
      .set({ status, retries, updatedAt: new Date() })
      .where(eq(phaseExecutions.id, id))
      .returning();
    return updated;
  }

  async getPhaseExecutions(sessionId: number): Promise<PhaseExecution[]> {
    return await db.select().from(phaseExecutions)
      .where(eq(phaseExecutions.sessionId, sessionId))
      .orderBy(desc(phaseExecutions.createdAt));
  }

  async getAuditLogs(sessionId?: number, limit?: number): Promise<AuditLog[]> {
    let query = db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)) as any;
    if (sessionId) {
      query = db.select().from(auditLogs)
        .where(eq(auditLogs.sessionId, sessionId))
        .orderBy(desc(auditLogs.createdAt));
    }
    return await query;
  }

  async createAuditLog(log: Omit<AuditLog, "id" | "createdAt">): Promise<AuditLog> {
    const [created] = await db.insert(auditLogs).values(log).returning();
    return created;
  }

  async submitFeedback(data: InsertFeedback): Promise<Feedback> {
    const [created] = await db.insert(feedback).values(data).returning();
    return created;
  }

  async listFeedback(): Promise<Feedback[]> {
    return await db.select().from(feedback).orderBy(desc(feedback.createdAt));
  }

  async countRecentSessionsByIp(ip: string, windowMinutes: number): Promise<number> {
    const since = new Date(Date.now() - windowMinutes * 60 * 1000);
    const [result] = await db.select({ total: count() }).from(sessions)
      .where(and(eq(sessions.clientIp, ip), gte(sessions.createdAt, since)));
    return result?.total ?? 0;
  }

  async countRecentHardlocksByIp(ip: string, windowMinutes: number): Promise<number> {
    const since = new Date(Date.now() - windowMinutes * 60 * 1000);
    const [result] = await db.select({ total: count() }).from(sessions)
      .where(and(eq(sessions.clientIp, ip), eq(sessions.status, "hardlocked"), gte(sessions.createdAt, since)));
    return result?.total ?? 0;
  }

  async getIpBan(ip: string): Promise<IpBan | undefined> {
    const [ban] = await db.select().from(ipBans).where(eq(ipBans.ip, ip));
    return ban;
  }

  async recordIpOffense(ip: string): Promise<IpBan> {
    const existing = await this.getIpBan(ip);
    if (!existing) {
      const [created] = await db.insert(ipBans).values({ ip, offenseCount: 1, isPermanent: false }).returning();
      return created;
    }
    const newCount = existing.offenseCount + 1;
    const isPermanent = newCount >= 3;
    const [updated] = await db.update(ipBans)
      .set({ offenseCount: newCount, isPermanent, updatedAt: new Date() })
      .where(eq(ipBans.id, existing.id))
      .returning();
    return updated;
  }

  async listIpBans(): Promise<IpBan[]> {
    return await db.select().from(ipBans).orderBy(desc(ipBans.bannedAt));
  }

  async removeIpBan(ip: string): Promise<void> {
    await db.delete(ipBans).where(eq(ipBans.ip, ip));
  }

  async createInviteCode(label?: string, maxUses: number = 1): Promise<InviteCode> {
    const code = generateCode();
    const [created] = await db.insert(inviteCodes).values({ code, label: label || null, maxUses }).returning();
    return created;
  }

  async listInviteCodes(): Promise<InviteCode[]> {
    return await db.select().from(inviteCodes).orderBy(desc(inviteCodes.createdAt));
  }

  async getSetting(key: string): Promise<string | null> {
    const [row] = await db.select().from(appSettings).where(eq(appSettings.key, key));
    return row ? row.value : null;
  }

  async setSetting(key: string, value: string): Promise<void> {
    await db.insert(appSettings)
      .values({ key, value })
      .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedAt: sql`CURRENT_TIMESTAMP` } });
  }

  async getLogSessions(): Promise<LogSession[]> {
    return await db.select().from(logSessions).orderBy(asc(logSessions.startDate));
  }

  async createLogSession(data: InsertLogSession): Promise<LogSession> {
    const [created] = await db.insert(logSessions).values(data).returning();
    return created;
  }

  async deleteLogSession(id: number): Promise<void> {
    await db.delete(logSessions).where(eq(logSessions.id, id));
  }

  async cleanupStaleSessions(): Promise<number> {
    const userCutoff = new Date(Date.now() - 5 * 60 * 1000);    // 5 min for user sessions
    const testCutoff = new Date(Date.now() - 30 * 60 * 1000);   // 30 min for test-mode sessions

    // 1a. Mark stale user sessions (non-test-mode) older than 5 min as failed
    const staleUserSessions = await db.select({ id: sessions.id })
      .from(sessions)
      .where(and(
        eq(sessions.status, "in_progress"),
        lt(sessions.updatedAt, userCutoff),
        sql`route_profile != 'test_mode'`
      ));

    // 1b. Mark stale test-mode sessions older than 30 min as failed
    const staleTestSessions = await db.select({ id: sessions.id })
      .from(sessions)
      .where(and(
        eq(sessions.status, "in_progress"),
        lt(sessions.updatedAt, testCutoff),
        sql`route_profile = 'test_mode'`
      ));

    const staleSessions = [...staleUserSessions, ...staleTestSessions];

    for (const { id } of staleSessions) {
      await db.update(phaseExecutions)
        .set({ status: "failed", updatedAt: sql`CURRENT_TIMESTAMP` })
        .where(and(eq(phaseExecutions.sessionId, id), sql`status IN ('executing','retrying')`));
      await db.update(sessions)
        .set({ status: "failed", updatedAt: sql`CURRENT_TIMESTAMP` })
        .where(eq(sessions.id, id));
    }

    // 2. Fix phase_executions stuck in retrying/executing for already-terminal sessions
    //    Only apply to sessions older than 30 min to avoid interrupting active runs
    const oldTerminalCutoff = new Date(Date.now() - 30 * 60 * 1000);
    await db.update(phaseExecutions)
      .set({ status: "failed", updatedAt: sql`CURRENT_TIMESTAMP` })
      .where(sql`status IN ('executing','retrying') AND session_id IN (
        SELECT id FROM sessions 
        WHERE status IN ('failed','completed','hardlocked')
        AND updated_at < ${oldTerminalCutoff.toISOString()}
      )`);

    return staleSessions.length;
  }

  async redeemAdminCode(): Promise<{ token: string }> {
    const ADMIN_CODE = "__ADMIN__";
    let [invite] = await db.select().from(inviteCodes).where(eq(inviteCodes.code, ADMIN_CODE));
    if (!invite) {
      [invite] = await db.insert(inviteCodes)
        .values({ code: ADMIN_CODE, label: "Admin master", maxUses: 2147483647 })
        .returning();
    }
    const token = randomUUID();
    await db.insert(userSessions).values({ inviteCodeId: invite.id, sessionToken: token });
    return { token };
  }

  async redeemInviteCode(code: string): Promise<{ token: string } | null> {
    const [invite] = await db.select().from(inviteCodes)
      .where(and(eq(inviteCodes.code, code.toUpperCase()), lt(inviteCodes.useCount, inviteCodes.maxUses)));
    if (!invite) return null;

    const token = randomUUID();

    await db.update(inviteCodes)
      .set({ useCount: invite.useCount + 1 })
      .where(eq(inviteCodes.id, invite.id));

    await db.insert(userSessions).values({ inviteCodeId: invite.id, sessionToken: token });

    return { token };
  }

  async validateSessionToken(token: string): Promise<boolean> {
    const [row] = await db.select({ id: userSessions.id })
      .from(userSessions)
      .where(eq(userSessions.sessionToken, token));
    return !!row;
  }

  async deleteInviteCode(id: number): Promise<void> {
    await db.delete(userSessions).where(eq(userSessions.inviteCodeId, id));
    await db.delete(inviteCodes).where(eq(inviteCodes.id, id));
  }
}

export const storage = new DatabaseStorage();
