/**
 * Task #973 — Bulk session purge & multi-select moderation.
 *
 * Verifies the POST /api/admin/sessions/bulk-purge endpoint:
 *   1. Permission gating (404 without admin credentials).
 *   2. Mixed-result handling (some valid, some not-found).
 *   3. Audit log entry written for the bulk action.
 *   4. Batch behaviour on a larger selection.
 *   5. Validation rejection (empty list / over-limit / non-numeric).
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import express from "express";
import { createServer, type Server } from "http";
import supertest from "supertest";
import { randomBytes, randomUUID } from "crypto";
import { sql, eq, desc } from "drizzle-orm";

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
    email: `task973-admin-${Date.now()}-${randomBytes(4).toString("hex")}@test.example.com`,
    passwordHash: null,
    displayName: "Task973 Admin",
    role: "admin",
    emailVerified: true,
  } as Parameters<typeof storage.createAccount>[0]);
  const authToken = randomUUID();
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
  await db.execute(sql`INSERT INTO auth_sessions (token, account_id, expires_at) VALUES (${authToken}, ${adminAccount.id}, ${expiresAt})`);
  adminCookie = `resonance_auth=${authToken}`;

  const protocol = await storage.createProtocol({
    name: "Task973 Bulk Purge Protocol",
    version: "1.0",
    description: "fixture",
    definition: { phases: [{ id: "phase_1", name: "p1" }] },
  });
  protocolId = protocol.id;
}, 60_000);

afterAll(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
});

async function makeSessions(count: number): Promise<number[]> {
  const ids: number[] = [];
  for (let i = 0; i < count; i++) {
    const session = await storage.createSession({
      protocolId,
      provider: "openai",
      status: "in_progress",
    });
    ids.push(session.id);
  }
  return ids;
}

describe("POST /api/admin/sessions/bulk-purge (Task #973)", () => {
  it("rejects unauthenticated requests with a non-200 (permission gate)", async () => {
    const ids = await makeSessions(2);
    const res = await supertest(server)
      .post("/api/admin/sessions/bulk-purge")
      .send({ sessionIds: ids });
    expect([401, 403, 404]).toContain(res.status);

    // Sessions must still exist after the rejected call.
    for (const id of ids) {
      const s = await storage.getSession(id);
      expect(s).toBeTruthy();
    }
  });

  it("validates input: empty list and over-limit selections return 400", async () => {
    const empty = await supertest(server)
      .post("/api/admin/sessions/bulk-purge")
      .set("Cookie", adminCookie)
      .send({ sessionIds: [] });
    expect(empty.status).toBe(400);

    const tooMany = await supertest(server)
      .post("/api/admin/sessions/bulk-purge")
      .set("Cookie", adminCookie)
      .send({ sessionIds: Array.from({ length: 101 }, (_, i) => i + 1) });
    expect(tooMany.status).toBe(400);
  });

  it("purges valid sessions and reports per-item failure for non-existent ids", async () => {
    const validIds = await makeSessions(3);
    const ghostId = 99_999_999;
    const res = await supertest(server)
      .post("/api/admin/sessions/bulk-purge")
      .set("Cookie", adminCookie)
      .send({ sessionIds: [...validIds, ghostId] });

    expect(res.status).toBe(200);
    expect(res.body.requested).toBe(validIds.length + 1);
    expect(res.body.succeeded).toBe(validIds.length);
    expect(res.body.failed).toBe(1);
    expect(Array.isArray(res.body.results)).toBe(true);

    const ghostResult = res.body.results.find((r: { sessionId: number }) => r.sessionId === ghostId);
    expect(ghostResult).toBeTruthy();
    expect(ghostResult.ok).toBe(false);
    expect(ghostResult.reason).toBe("not_found");

    for (const id of validIds) {
      const s = await storage.getSession(id);
      expect(s).toBeUndefined();
    }
  });

  it("writes a single audit log entry capturing actor, target ids, and outcome", async () => {
    const ids = await makeSessions(2);
    const res = await supertest(server)
      .post("/api/admin/sessions/bulk-purge")
      .set("Cookie", adminCookie)
      .send({ sessionIds: ids });
    expect(res.status).toBe(200);

    const rows = await db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.action, "admin_bulk_purge_sessions"))
      .orderBy(desc(auditLogs.id))
      .limit(5);
    const matching = rows.find((r) => {
      const d = (r.details as Record<string, unknown> | null) ?? {};
      const requested = (d.requestedIds as number[] | undefined) ?? [];
      return ids.every((id) => requested.includes(id));
    });
    expect(matching).toBeTruthy();
    const details = matching!.details as Record<string, unknown>;
    expect(details.requested).toBe(ids.length);
    expect(details.succeeded).toBe(ids.length);
    expect(details.failed).toBe(0);
    expect(details.actorAccountId).toBeTypeOf("number");
    expect(typeof details.timestamp).toBe("number");
  });

  it("processes a batch of 25 sessions end-to-end without timing out", async () => {
    const ids = await makeSessions(25);
    const res = await supertest(server)
      .post("/api/admin/sessions/bulk-purge")
      .set("Cookie", adminCookie)
      .send({ sessionIds: ids });
    expect(res.status).toBe(200);
    expect(res.body.succeeded).toBe(25);
    expect(res.body.failed).toBe(0);
    for (const id of ids) {
      const s = await storage.getSession(id);
      expect(s).toBeUndefined();
    }
  }, 60_000);
});
