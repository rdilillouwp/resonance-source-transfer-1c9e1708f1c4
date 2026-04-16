/**
 * Task #693 — Prevent duplicate stuck-session emails in race conditions.
 *
 * Verifies that concurrent calls to createAuditLogIfAbsent for the
 * 'stuck_session_email_sent' action result in exactly one audit log
 * row, even when both callers read "no row exists" before either has written.
 * This simulates two watchdog ticks firing simultaneously for the same session.
 */
import { describe, it, expect, beforeAll } from "vitest";
import { storage } from "../storage";
import { db } from "../db";
import { sql } from "drizzle-orm";

describe("Task #693 – stuck-session email createAuditLogIfAbsent deduplication", () => {
  let protocolId: number;
  let sessionId: number;

  beforeAll(async () => {
    // Deduplicate any existing rows before creating the unique index — existing data
    // may have duplicates from before this fix was applied.
    await db.execute(sql`
      DELETE FROM audit_logs
      WHERE action = 'stuck_session_email_sent'
        AND id NOT IN (
          SELECT DISTINCT ON (session_id) id
          FROM audit_logs
          WHERE action = 'stuck_session_email_sent'
          ORDER BY session_id, id DESC
        )
    `);
    // Ensure the partial unique index exists — the index is normally created at
    // server startup (registerRoutes), but unit tests bypass that path.
    await db.execute(sql`
      CREATE UNIQUE INDEX IF NOT EXISTS audit_logs_stuck_session_email_sent_unique
        ON audit_logs (session_id)
        WHERE action = 'stuck_session_email_sent'
    `);
  });

  it("setup: create a protocol and session", async () => {
    const protocol = await storage.createProtocol({
      name: "Stuck Session Dedup Test Protocol",
      version: "1.0",
      description: "Used by task-693 race-condition test",
      definition: { phases: [{ id: "phase_1", name: "Phase 1" }] },
    });
    protocolId = protocol.id;

    const session = await storage.createSession({
      protocolId,
      provider: "openai",
      status: "in_progress",
    });
    sessionId = session.id;
  });

  it("concurrent calls result in exactly one audit log row (no duplicate email)", async () => {
    const logEntry = {
      sessionId,
      action: "stuck_session_email_sent" as const,
      details: { sentAt: Date.now(), via: "test" },
    };

    // Fire both inserts concurrently — this is the race window the task fixes.
    const [result1, result2] = await Promise.all([
      storage.createAuditLogIfAbsent(logEntry),
      storage.createAuditLogIfAbsent(logEntry),
    ]);

    // Exactly one caller should have claimed the write; the other is silently skipped.
    const successCount = [result1, result2].filter(Boolean).length;
    expect(successCount).toBe(1);

    // The database must contain exactly one row for this action on this session.
    const logs = await storage.getAuditLogs(sessionId);
    const emailLogs = logs.filter(l => l.action === "stuck_session_email_sent");
    expect(emailLogs).toHaveLength(1);
  });

  it("a third call after the row exists also returns false", async () => {
    const result = await storage.createAuditLogIfAbsent({
      sessionId,
      action: "stuck_session_email_sent" as const,
      details: { sentAt: Date.now(), via: "late" },
    });
    expect(result).toBe(false);

    // Still only one row.
    const logs = await storage.getAuditLogs(sessionId);
    const emailLogs = logs.filter(l => l.action === "stuck_session_email_sent");
    expect(emailLogs).toHaveLength(1);
  });
});
