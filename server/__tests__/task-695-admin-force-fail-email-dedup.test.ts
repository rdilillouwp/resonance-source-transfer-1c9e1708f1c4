/**
 * Task #695 — Guard admin force-fail email against duplicate sends.
 *
 * Two test suites:
 *
 * 1. Storage-level: verifies createAuditLogIfAbsent race-condition safety (same
 *    pattern as task #693, applied to admin_force_fail origin).
 *
 * 2. Route-level: fires two concurrent POST /api/admin/sessions/:id/force-fail
 *    requests against a real Express server and asserts that
 *    sendStuckSessionNotification is invoked exactly once regardless of the race.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import express from "express";
import { createServer, type Server } from "http";
import supertest from "supertest";
import { storage } from "../storage";
import { db } from "../db";
import { sql } from "drizzle-orm";

// ---------------------------------------------------------------------------
// Module-level mocks — must be declared before any imports that pull in routes
// ---------------------------------------------------------------------------

// Bypass admin authentication so tests don't need real account sessions.
vi.mock("../auth-routes", async (importOriginal) => {
  const original = await importOriginal<typeof import("../auth-routes")>();
  return {
    ...original,
    checkIsAdmin: vi.fn().mockResolvedValue(true),
  };
});

// Replace the email helper with a spy so we can count invocations without SMTP.
const sendStuckSessionNotificationSpy = vi.fn().mockResolvedValue(undefined);
vi.mock("../lib/email-service", async (importOriginal) => {
  const original = await importOriginal<typeof import("../lib/email-service")>();
  return {
    ...original,
    sendStuckSessionNotification: sendStuckSessionNotificationSpy,
  };
});

// ---------------------------------------------------------------------------
// Import routes AFTER mocks are in place
// ---------------------------------------------------------------------------
const { registerRoutes } = await import("../routes");

// ---------------------------------------------------------------------------
// Suite 1 — storage-level dedup invariant
// ---------------------------------------------------------------------------
describe("Task #695 – storage-level: createAuditLogIfAbsent dedup", () => {
  let storageProtocolId: number;
  let storageSessionId: number;

  beforeAll(async () => {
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
    await db.execute(sql`
      CREATE UNIQUE INDEX IF NOT EXISTS audit_logs_stuck_session_email_sent_unique
        ON audit_logs (session_id)
        WHERE action = 'stuck_session_email_sent'
    `);
  });

  it("setup: create protocol and session", async () => {
    const protocol = await storage.createProtocol({
      name: "Admin Force-Fail Email Dedup Protocol (storage)",
      version: "1.0",
      description: "Used by task-695 storage-level test",
      definition: { phases: [{ id: "phase_1", name: "Phase 1" }] },
    });
    storageProtocolId = protocol.id;

    const session = await storage.createSession({
      protocolId: storageProtocolId,
      provider: "openai",
      status: "in_progress",
    });
    storageSessionId = session.id;
  });

  it("concurrent calls result in exactly one audit log row", async () => {
    const logEntry = {
      sessionId: storageSessionId,
      action: "stuck_session_email_sent" as const,
      details: { sentAt: Date.now(), via: "admin_force_fail" },
    };

    const [r1, r2] = await Promise.all([
      storage.createAuditLogIfAbsent(logEntry),
      storage.createAuditLogIfAbsent(logEntry),
    ]);

    expect([r1, r2].filter(Boolean)).toHaveLength(1);

    const logs = await storage.getAuditLogs(storageSessionId);
    expect(logs.filter(l => l.action === "stuck_session_email_sent")).toHaveLength(1);
  });

  it("a later call also returns false", async () => {
    const result = await storage.createAuditLogIfAbsent({
      sessionId: storageSessionId,
      action: "stuck_session_email_sent" as const,
      details: { sentAt: Date.now(), via: "admin_force_fail_retry" },
    });
    expect(result).toBe(false);

    const logs = await storage.getAuditLogs(storageSessionId);
    expect(logs.filter(l => l.action === "stuck_session_email_sent")).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// Suite 2 — route-level: two concurrent HTTP requests fire exactly one email
// ---------------------------------------------------------------------------
describe("Task #695 – route-level: admin force-fail endpoint idempotency", () => {
  let server: Server;
  let request: ReturnType<typeof supertest>;
  let routeProtocolId: number;
  let routeSessionId: number;

  beforeAll(async () => {
    const app = express();
    app.use(express.json({ limit: "15mb" }));
    app.use(express.urlencoded({ extended: false }));

    const httpServer = createServer(app);
    await registerRoutes(httpServer, app);

    await new Promise<void>((resolve) => {
      server = httpServer.listen(0, () => resolve());
    });

    request = supertest(server);

    const protocol = await storage.createProtocol({
      name: "Admin Force-Fail Email Dedup Protocol (route)",
      version: "1.0",
      description: "Used by task-695 route-level test",
      definition: { phases: [{ id: "phase_1", name: "Phase 1" }] },
    });
    routeProtocolId = protocol.id;
  }, 30000);

  afterAll(async () => {
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("setup: create an in_progress session", async () => {
    const session = await storage.createSession({
      protocolId: routeProtocolId,
      provider: "openai",
      status: "in_progress",
    });
    routeSessionId = session.id;
  });

  it("two concurrent force-fail requests send exactly one email", async () => {
    sendStuckSessionNotificationSpy.mockClear();

    // Fire both requests concurrently — simulates admin double-click or UI retry.
    const [res1, res2] = await Promise.all([
      request.post(`/api/admin/sessions/${routeSessionId}/force-fail`).send({}),
      request.post(`/api/admin/sessions/${routeSessionId}/force-fail`).send({}),
    ]);

    // In a true race both requests may read "in_progress" before either commits
    // the "failed" status update, so both can return 200. Alternatively, one
    // arrives after the other and gets 400. Either outcome is valid — the
    // critical invariant is that the email guard below fires exactly once.
    const statuses = [res1.status, res2.status].sort();
    expect([200, 400]).toEqual(expect.arrayContaining(statuses.slice(0, 1)));
    expect(statuses.every(s => [200, 400].includes(s))).toBe(true);

    // Allow fire-and-forget email promises to settle.
    await new Promise((resolve) => setTimeout(resolve, 100));

    // Only one email should have been sent regardless of the race outcome.
    expect(sendStuckSessionNotificationSpy).toHaveBeenCalledTimes(1);

    // Exactly one stuck_session_email_sent audit log row for this session.
    const logs = await storage.getAuditLogs(routeSessionId);
    const emailLogs = logs.filter(l => l.action === "stuck_session_email_sent");
    expect(emailLogs).toHaveLength(1);
  });
});
