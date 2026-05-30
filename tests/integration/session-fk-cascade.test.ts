import { describe, it, expect } from "vitest";
import { db } from "../../server/db";
import { storage } from "../../server/storage";
import {
  auditLogs,
  phaseExecutions,
  feedback,
  symbolExtractions,
  generatedAssets,
  evidenceItems,
  evidenceObjects,
  sessions,
} from "@shared/schema";
import { eq } from "drizzle-orm";
import { sql } from "drizzle-orm";

describe("Session FK cascade delete", () => {
  let protocolId: number;
  let sessionId: number;

  it("creates a protocol and session for cascade testing", async () => {
    const protocol = await storage.createProtocol({
      name: "Cascade Delete Test Protocol",
      version: "1.0",
      description: "Protocol used for FK cascade delete test",
      definition: { phases: [{ id: "phase_1", name: "Test Phase" }] },
    });
    protocolId = protocol.id;
    expect(protocolId).toBeDefined();

    const session = await storage.createSession({
      protocolId,
      provider: "openai",
      status: "in_progress",
    });
    sessionId = session.id;
    expect(sessionId).toBeDefined();
  });

  it("inserts child rows in all 7 cascade tables", async () => {
    await db.insert(auditLogs).values({
      sessionId,
      action: "cascade_test_audit",
    });

    await db.insert(phaseExecutions).values({
      sessionId,
      phaseId: "cascade_test_phase",
      status: "completed",
    });

    await db.insert(feedback).values({
      sessionId,
      rating: 5,
      comment: "cascade delete test feedback",
    });

    await db.insert(symbolExtractions).values({
      sessionId,
      lens: "cascade_test_lens",
      symbols: ["test_symbol"],
    });

    await db.insert(generatedAssets).values({
      sessionId,
      imageBase64: "dGVzdA==",
      prompt: "cascade delete test asset",
      size: "1024x1024",
    });

    await db.insert(evidenceItems).values({
      sessionId,
      evidenceItemId: `cascade-ev-${sessionId}`,
      rawText: "cascade test evidence",
      sourceType: "test",
      evidenceType: "factual",
    });

    await db.insert(evidenceObjects).values({
      sessionId,
      runId: `cascade-run-${sessionId}`,
      sourceType: "test",
      evidenceType: "factual",
      rawContent: "cascade test evidence object",
    });

    const [alCount] = await db.select({ c: sql<number>`count(*)::int` }).from(auditLogs).where(eq(auditLogs.sessionId, sessionId));
    expect(alCount.c).toBeGreaterThanOrEqual(1);
  });

  it("deletes the session and cascades to all 7 child tables", async () => {
    await db.delete(sessions).where(eq(sessions.id, sessionId));

    const [alCount] = await db.select({ c: sql<number>`count(*)::int` }).from(auditLogs).where(eq(auditLogs.sessionId, sessionId));
    expect(alCount.c).toBe(0);

    const [peCount] = await db.select({ c: sql<number>`count(*)::int` }).from(phaseExecutions).where(eq(phaseExecutions.sessionId, sessionId));
    expect(peCount.c).toBe(0);

    const [fbCount] = await db.select({ c: sql<number>`count(*)::int` }).from(feedback).where(eq(feedback.sessionId, sessionId));
    expect(fbCount.c).toBe(0);

    const [seCount] = await db.select({ c: sql<number>`count(*)::int` }).from(symbolExtractions).where(eq(symbolExtractions.sessionId, sessionId));
    expect(seCount.c).toBe(0);

    const [gaCount] = await db.select({ c: sql<number>`count(*)::int` }).from(generatedAssets).where(eq(generatedAssets.sessionId, sessionId));
    expect(gaCount.c).toBe(0);

    const [eiCount] = await db.select({ c: sql<number>`count(*)::int` }).from(evidenceItems).where(eq(evidenceItems.sessionId, sessionId));
    expect(eiCount.c).toBe(0);

    const [eoCount] = await db.select({ c: sql<number>`count(*)::int` }).from(evidenceObjects).where(eq(evidenceObjects.sessionId, sessionId));
    expect(eoCount.c).toBe(0);
  });
});
