import { db } from "./db";
import { protocols, sessions, phaseExecutions, auditLogs, type InsertProtocol, type Protocol, type Session, type InsertSession, type PhaseExecution, type AuditLog } from "@shared/schema";
import { eq, desc } from "drizzle-orm";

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
}

export const storage = new DatabaseStorage();
