/**
 * Task #1037 — Admin status panel surfaces outstanding mirror-drift trips.
 *
 * Verifies that GET /api/system/status returns a `mirrorDriftAlerts` block
 * that:
 *   1. Counts recent `publication_state_mirror_drift_*` audit rows.
 *   2. Includes a bounded sample with sessionId, kind, and the
 *      column-vs-mirror diff so admins can triage without raw SQL.
 *   3. Excludes rows older than the 24h window.
 *   4. Aggregates distinct affected sessionIds for direct linking.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import express from "express";
import { createServer, type Server } from "http";
import supertest from "supertest";
import { randomBytes, randomUUID } from "crypto";
import { sql } from "drizzle-orm";

import { storage } from "../../server/storage";
import { db } from "../../server/db";
import { registerRoutes } from "../../server/routes";
import { auditLogs } from "../../shared/schema";

let server: Server;
let adminCookie: string;
let protocolId: number;

beforeAll(async () => {
  const app = express();
  app.set("trust proxy", 1);
  app.use(express.json({ limit: "15mb" }));
  app.use(express.urlencoded({ extended: false }));
  const httpServer = createServer(app);
  await registerRoutes(httpServer, app);
  await new Promise<void>((resolve) => {
    server = httpServer.listen(0, () => resolve());
  });

  const adminAccount = await storage.createAccount({
    email: `task1037-admin-${Date.now()}-${randomBytes(4).toString("hex")}@test.example.com`,
    passwordHash: null,
    displayName: "Task1037 Admin",
    role: "admin",
    emailVerified: true,
  } as Parameters<typeof storage.createAccount>[0]);
  const authToken = randomUUID();
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
  await db.execute(sql`INSERT INTO auth_sessions (token, account_id, expires_at) VALUES (${authToken}, ${adminAccount.id}, ${expiresAt})`);
  adminCookie = `resonance_auth=${authToken}`;

  const protocol = await storage.createProtocol({
    name: "Task1037 Mirror Drift Protocol",
    version: "1.0",
    description: "fixture",
    definition: { phases: [{ id: "phase_1", name: "p1" }] },
  });
  protocolId = protocol.id;
}, 60_000);

afterAll(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
});

async function makeSession(): Promise<number> {
  const session = await storage.createSession({
    protocolId,
    provider: "openai",
    status: "in_progress",
  });
  return session.id;
}

describe("GET /api/system/status — mirrorDriftAlerts (Task #1037)", () => {
  it("aggregates recent mirror-drift trips and surfaces affected sessions", async () => {
    const sidA = await makeSession();
    const sidB = await makeSession();
    const sidStale = await makeSession();

    // Two recent trips on sidA (one of each kind), one on sidB.
    await storage.createAuditLog({
      sessionId: sidA,
      action: "publication_state_mirror_drift_blocked",
      details: {
        columnPublicationState: "draft",
        attemptedMirrorPublicationState: "published",
        mode: "column_mismatch",
      },
    });
    await storage.createAuditLog({
      sessionId: sidA,
      action: "publication_state_view_drift_observed",
      details: {
        columnPublicationState: "published",
        mirrorPublicationState: "draft",
      },
    });
    await storage.createAuditLog({
      sessionId: sidB,
      action: "publication_state_mirror_drift_blocked",
      details: {
        columnPublicationState: null,
        attemptedMirrorPublicationState: "published",
        mode: "column_null",
      },
    });

    // Stale row (>24h ago) should NOT count.
    const stale = new Date(Date.now() - 48 * 60 * 60 * 1000);
    await db.execute(sql`
      INSERT INTO audit_logs (session_id, action, details, created_at)
      VALUES (${sidStale}, ${"publication_state_mirror_drift_blocked"}, ${JSON.stringify({ columnPublicationState: "x", attemptedMirrorPublicationState: "y" })}::json, ${stale})
    `);

    const res = await supertest(server)
      .get("/api/system/status")
      .set("Cookie", adminCookie);
    expect(res.status).toBe(200);

    const md = res.body.mirrorDriftAlerts;
    expect(md).toBeTruthy();
    expect(md.windowMs).toBe(24 * 60 * 60 * 1000);
    // Total at minimum includes the 3 recent trips we just inserted.
    expect(md.totalCount).toBeGreaterThanOrEqual(3);
    expect(md.countsByKind.publication_state_mirror_drift_blocked).toBeGreaterThanOrEqual(2);
    expect(md.countsByKind.publication_state_view_drift_observed).toBeGreaterThanOrEqual(1);

    // Both fresh sessions surface; the stale one must not appear in the
    // sample (it is outside the 24h window).
    expect(md.sessionIds).toEqual(expect.arrayContaining([sidA, sidB]));
    expect(md.sessionIds).not.toContain(sidStale);
    const sampleSessionIds: number[] = md.sample.map((s: { sessionId: number }) => s.sessionId);
    expect(sampleSessionIds).not.toContain(sidStale);

    // Sample rows expose the column / mirror diff.
    const sidAEntry = md.sample.find(
      (s: { sessionId: number; kind: string }) =>
        s.sessionId === sidA && s.kind === "publication_state_mirror_drift_blocked",
    );
    expect(sidAEntry).toBeTruthy();
    expect(sidAEntry.columnPublicationState).toBe("draft");
    expect(sidAEntry.mirrorPublicationState).toBe("published");
    expect(sidAEntry.mode).toBe("column_mismatch");

    const sidBEntry = md.sample.find(
      (s: { sessionId: number; kind: string }) =>
        s.sessionId === sidB && s.kind === "publication_state_mirror_drift_blocked",
    );
    expect(sidBEntry).toBeTruthy();
    expect(sidBEntry.mode).toBe("column_null");
  }, 60_000);

  it("rejects unauthenticated callers (admin-gated)", async () => {
    const res = await supertest(server).get("/api/system/status");
    expect(res.status).toBe(404);
  });
});
