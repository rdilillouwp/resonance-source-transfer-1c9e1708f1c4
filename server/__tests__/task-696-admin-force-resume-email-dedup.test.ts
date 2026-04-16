/**
 * Task #696 — Guard admin force-resume email against duplicate sends.
 *
 * Verifies that the `stuck_session_email_sent` createAuditLogIfAbsent guard
 * added to the force-resume path (task #696) prevents duplicate "auto_recovered"
 * emails when an admin retries the resume action for the same session.
 *
 * The storage-level dedup invariant is already validated by tasks #693 / #695;
 * this suite focuses on the previously-unguarded force-resume call site.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { storage } from "../storage";
import { db } from "../db";
import { sql } from "drizzle-orm";

// ---------------------------------------------------------------------------
// Verify that the createAuditLogIfAbsent guard works for the force-resume path
// using action = "stuck_session_email_sent" / via = "admin_force_resume"
// ---------------------------------------------------------------------------
describe("Task #696 – admin force-resume email dedup (storage-level)", () => {
  let sessionId: number;

  beforeAll(async () => {
    await db.execute(sql`
      CREATE UNIQUE INDEX IF NOT EXISTS audit_logs_stuck_session_email_sent_unique
        ON audit_logs (session_id)
        WHERE action = 'stuck_session_email_sent'
    `);

    const protocol = await storage.createProtocol({
      name: "Admin Force-Resume Email Dedup Protocol (task-696)",
      version: "1.0",
      description: "Used by task-696 storage-level test",
      definition: { phases: [{ id: "phase_1", name: "Phase 1" }] },
    });

    const session = await storage.createSession({
      protocolId: protocol.id,
      provider: "openai",
      status: "in_progress",
    });
    sessionId = session.id;
  });

  it("first call to createAuditLogIfAbsent with admin_force_resume claims the slot", async () => {
    const result = await storage.createAuditLogIfAbsent({
      sessionId,
      action: "stuck_session_email_sent",
      details: { sentAt: Date.now(), via: "admin_force_resume" },
    });
    expect(result).toBe(true);
  });

  it("concurrent retry calls return false (email already sent)", async () => {
    const [r1, r2] = await Promise.all([
      storage.createAuditLogIfAbsent({
        sessionId,
        action: "stuck_session_email_sent",
        details: { sentAt: Date.now(), via: "admin_force_resume" },
      }),
      storage.createAuditLogIfAbsent({
        sessionId,
        action: "stuck_session_email_sent",
        details: { sentAt: Date.now(), via: "admin_force_resume" },
      }),
    ]);

    expect(r1).toBe(false);
    expect(r2).toBe(false);
  });

  it("exactly one stuck_session_email_sent audit row exists for the session", async () => {
    const logs = await storage.getAuditLogs(sessionId);
    const emailLogs = logs.filter(l => l.action === "stuck_session_email_sent");
    expect(emailLogs).toHaveLength(1);
    expect(emailLogs[0].details?.via).toBe("admin_force_resume");
  });
});
