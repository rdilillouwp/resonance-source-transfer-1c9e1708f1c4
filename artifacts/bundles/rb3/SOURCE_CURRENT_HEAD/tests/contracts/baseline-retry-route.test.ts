/**
 * Task #1103 — Contract test for `POST /api/sessions/:id/baseline/retry`.
 *
 * The route is the manual-recourse half of the new baseline lifecycle.
 * Production run #93 left baselines stuck on a free-text "temporary
 * error, please retry." with no machine-readable status and no manual
 * retry endpoint. The new lifecycle persists `baselineStatus` +
 * `baselineRetryAvailable` + `baselineRetryCount`, and this route is the
 * single way the UI can re-trigger a baseline call without re-running
 * the entire deep-analysis path.
 *
 * The route is only complete iff its branching matches the lifecycle
 * contract:
 *
 *   • 404 — caller is not the session owner (or no session exists).
 *     Same opaque 404 the rest of the public surface uses so we don't
 *     leak existence.
 *
 *   • 409 — session exists but baseline is NOT in a retryable state:
 *       (a) baselineStatus !== "failed"  OR
 *       (b) baselineRetryAvailable === false  (e.g. missing-key)  OR
 *       (c) baselineRetryCount has reached the hard cap of 3.
 *
 *   • 200 — happy path: lifecycle transitions to "succeeded" and the
 *     response surfaces the new status + retry count.
 *
 * The provider call is mocked via vi.mock so the test exercises only
 * the route's auth/branching/persistence wiring — no network, no
 * provider keys required.
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import express from "express";
import { createServer, type Server } from "http";
import supertest from "supertest";
import { inArray, eq } from "drizzle-orm";

// ── Mock callModel BEFORE importing routes so the registered route picks
// up the mocked module. The mock starts as a noop and individual tests
// override `callModelMock.mockImplementationOnce(...)`.
const callModelMock = vi.fn();
vi.mock("../../server/lib/runtime/providers", async () => {
  const actual = await vi.importActual<typeof import("../../server/lib/runtime/providers")>(
    "../../server/lib/runtime/providers",
  );
  return {
    ...actual,
    callModel: (...args: unknown[]) => callModelMock(...args),
  };
});

import { registerRoutes, seedDatabase } from "../../server/routes";
import { db } from "../../server/db";
import { storage } from "../../server/storage";
import {
  sessions,
  userSessions,
  inviteCodes,
  auditLogs,
  protocols,
} from "@shared/schema";

let server: Server;
let request: ReturnType<typeof supertest>;

const inviteCodeIds: number[] = [];
const userSessionIds: number[] = [];
const ownedSessionIds: number[] = [];

let ownerToken = "";
let nonOwnerToken = "";
let ownerUserSessionId = 0;
let protocolId = 0;

const PROMPT = "Compare three cloud providers for a single-engineer SaaS.";

beforeAll(async () => {
  const app = express();
  app.set("trust proxy", 1);
  app.use(express.json({ limit: "5mb" }));
  app.use(express.urlencoded({ extended: false }));
  const httpServer = createServer(app);
  await registerRoutes(httpServer, app);
  await seedDatabase();
  const [proto] = await db.select().from(protocols).limit(1);
  if (!proto) throw new Error("seedDatabase produced no protocol");
  protocolId = proto.id;

  await new Promise<void>(resolve => {
    server = httpServer.listen(0, () => resolve());
  });
  request = supertest(server);

  const stamp = Date.now();
  const ownerInvite = await storage.createInviteCode(`task-1103-owner-${stamp}`, 1);
  inviteCodeIds.push(ownerInvite.id);
  const nonOwnerInvite = await storage.createInviteCode(`task-1103-other-${stamp}`, 1);
  inviteCodeIds.push(nonOwnerInvite.id);

  const ownerRedeem = await storage.redeemInviteCode(ownerInvite.code);
  if (!ownerRedeem?.token) throw new Error("owner invite redeem failed");
  ownerToken = ownerRedeem.token;
  const nonOwnerRedeem = await storage.redeemInviteCode(nonOwnerInvite.code);
  if (!nonOwnerRedeem?.token) throw new Error("non-owner invite redeem failed");
  nonOwnerToken = nonOwnerRedeem.token;

  const ownerUserSession = await storage.getUserSessionByToken(ownerToken);
  const nonOwnerUserSession = await storage.getUserSessionByToken(nonOwnerToken);
  if (!ownerUserSession || !nonOwnerUserSession) throw new Error("user sessions missing");
  ownerUserSessionId = ownerUserSession.id;
  userSessionIds.push(ownerUserSession.id, nonOwnerUserSession.id);
}, 60_000);

afterAll(async () => {
  try {
    if (ownedSessionIds.length > 0) {
      await db.delete(auditLogs).where(inArray(auditLogs.sessionId, ownedSessionIds));
      await db.delete(sessions).where(inArray(sessions.id, ownedSessionIds));
    }
    if (userSessionIds.length > 0) {
      await db.delete(userSessions).where(inArray(userSessions.id, userSessionIds));
    }
    if (inviteCodeIds.length > 0) {
      await db.delete(inviteCodes).where(inArray(inviteCodes.id, inviteCodeIds));
    }
  } catch (err) {
    console.error("[task-1103 cleanup] failed:", err);
  }
  if (server) await new Promise<void>(resolve => server.close(() => resolve()));
}, 30_000);

beforeEach(() => {
  vi.clearAllMocks();
});

/**
 * Helper: insert a fresh session row owned by the owner user-session,
 * with the requested baseline lifecycle fields, and a `session_input`
 * audit row carrying the prompt (the route reads this to recover the
 * original input for the manual retry call).
 */
async function seedSession(opts: {
  baselineStatus: "pending" | "running" | "retrying" | "succeeded" | "failed";
  baselineRetryAvailable: boolean;
  baselineRetryCount: number;
  baselineLastError?: string | null;
}): Promise<number> {
  const [s] = await db.insert(sessions).values({
    protocolId,
    provider: "openai",
    status: "completed",
    // Migration 0057 enforces: terminal sessions must have non-null publication_state.
    // These fixture rows are completed stubs; "certified" is the safe sentinel value.
    publicationState: "certified",
    currentPhaseIndex: 0,
    userSessionId: ownerUserSessionId,
    hasUserInput: true,
    verificationId: `t1103-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    standardOutput: "",
    standardError: opts.baselineLastError ?? null,
    baselineStatus: opts.baselineStatus,
    baselineRetryAvailable: opts.baselineRetryAvailable,
    baselineRetryCount: opts.baselineRetryCount,
    baselineLastError: opts.baselineLastError ?? null,
  }).returning();
  ownedSessionIds.push(s.id);
  await db.insert(auditLogs).values({
    sessionId: s.id,
    action: "session_input",
    prompt: PROMPT,
    details: { prompt: PROMPT },
  });
  return s.id;
}

describe("POST /api/sessions/:id/baseline/retry — auth and ownership", () => {
  it("returns 404 to a non-owner caller (no existence leak)", async () => {
    const sid = await seedSession({
      baselineStatus: "failed",
      baselineRetryAvailable: true,
      baselineRetryCount: 1,
      baselineLastError: "Baseline unavailable — temporary error, please retry.",
    });
    const res = await request
      .post(`/api/sessions/${sid}/baseline/retry`)
      .set("x-session-token", nonOwnerToken);
    expect(res.status).toBe(404);
    // callModel must NOT fire for an unauthorized caller.
    expect(callModelMock).not.toHaveBeenCalled();
  });

  it("returns 400 for a non-numeric session id", async () => {
    const res = await request
      .post(`/api/sessions/not-a-number/baseline/retry`)
      .set("x-session-token", ownerToken);
    expect(res.status).toBe(400);
  });
});

describe("POST /api/sessions/:id/baseline/retry — refuse non-retryable states", () => {
  it("409 when baselineStatus is not 'failed' (e.g. still running)", async () => {
    const sid = await seedSession({
      baselineStatus: "running",
      baselineRetryAvailable: true,
      baselineRetryCount: 0,
    });
    const res = await request
      .post(`/api/sessions/${sid}/baseline/retry`)
      .set("x-session-token", ownerToken);
    expect(res.status).toBe(409);
    expect(res.body.baselineStatus).toBe("running");
    expect(callModelMock).not.toHaveBeenCalled();
  });

  it("409 when baselineRetryAvailable is false (permanent failure, e.g. missing key)", async () => {
    const sid = await seedSession({
      baselineStatus: "failed",
      baselineRetryAvailable: false,
      baselineRetryCount: 0,
      baselineLastError: "Baseline unavailable — API key not configured.",
    });
    const res = await request
      .post(`/api/sessions/${sid}/baseline/retry`)
      .set("x-session-token", ownerToken);
    expect(res.status).toBe(409);
    expect(res.body.baselineLastError).toMatch(/API key/);
    expect(callModelMock).not.toHaveBeenCalled();
  });

  it("409 when baselineRetryCount has reached the hard cap (3)", async () => {
    const sid = await seedSession({
      baselineStatus: "failed",
      baselineRetryAvailable: true,
      baselineRetryCount: 3,
      baselineLastError: "Baseline unavailable — temporary error, please retry.",
    });
    const res = await request
      .post(`/api/sessions/${sid}/baseline/retry`)
      .set("x-session-token", ownerToken);
    expect(res.status).toBe(409);
    expect(res.body.baselineRetryCount).toBe(3);
    expect(callModelMock).not.toHaveBeenCalled();
  });
});

describe("POST /api/sessions/:id/baseline/retry — happy path", () => {
  it("retries successfully → 200, lifecycle moves to succeeded, output is persisted", async () => {
    const sid = await seedSession({
      baselineStatus: "failed",
      baselineRetryAvailable: true,
      baselineRetryCount: 1,
      baselineLastError: "Baseline unavailable — temporary error, please retry.",
    });
    callModelMock.mockResolvedValueOnce({ output: "manual-retry succeeded body — 12345." });

    const res = await request
      .post(`/api/sessions/${sid}/baseline/retry`)
      .set("x-session-token", ownerToken);

    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.baselineStatus).toBe("succeeded");
    expect(res.body.outputLength).toBeGreaterThan(0);

    // Persisted state matches the response.
    const [row] = await db.select().from(sessions).where(eq(sessions.id, sid));
    expect(row.baselineStatus).toBe("succeeded");
    expect(row.baselineRetryAvailable).toBe(false);
    expect(row.standardOutput).toBe("manual-retry succeeded body — 12345.");
    expect(callModelMock).toHaveBeenCalledTimes(1);
  });
});
