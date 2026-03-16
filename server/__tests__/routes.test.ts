import { describe, it, expect, beforeAll, afterAll } from "vitest";
import express from "express";
import { createServer, type Server } from "http";
import supertest from "supertest";
import { registerRoutes } from "../routes";
import { storage } from "../storage";
import { createHmac, randomBytes } from "crypto";

const API_KEY_SECRET = process.env.API_KEY_HMAC_SECRET || "test-secret";

function hashApiKey(plaintext: string): string {
  return createHmac("sha256", API_KEY_SECRET).update(plaintext).digest("hex");
}

let server: Server;
let request: supertest.Agent;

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

  request = supertest.agent(server);
}, 30000);

afterAll(async () => {
  if (server) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

describe("Admin Auth Flow (real routes)", () => {
  const testPassword = "test-admin-" + Date.now();

  beforeAll(async () => {
    await storage.setSetting("admin_password", testPassword);
  });

  it("should reject wrong password with 401", async () => {
    const res = await request
      .post("/api/admin/auth")
      .send({ password: "wrong-password" });
    expect(res.status).toBe(401);
    expect(res.body.message).toContain("Invalid password");
  });

  it("should return unauthenticated for admin check without token", async () => {
    const unauthReq = supertest(server);
    const res = await unauthReq.get("/api/admin/check");
    expect(res.status).toBe(200);
    expect(res.body.authenticated).toBe(false);
  });

  it("should authenticate with correct password", async () => {
    const res = await request
      .post("/api/admin/auth")
      .send({ password: testPassword });
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.headers["set-cookie"]).toBeDefined();
  });

  it("should pass admin check after login", async () => {
    const res = await request.get("/api/admin/check");
    expect(res.status).toBe(200);
    expect(res.body.authenticated).toBe(true);
  });

  it("should reject admin endpoints without auth", async () => {
    const unauthReq = supertest(server);
    const res = await unauthReq.get("/api/protocols");
    expect(res.status).toBe(401);
  });
});

describe("Session API (real routes)", () => {
  it("should list sessions", async () => {
    const unauthReq = supertest(server);
    const res = await unauthReq.get("/api/sessions");
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
  });

  it("should list protocols (authenticated)", async () => {
    const res = await request.get("/api/protocols");
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
  });
});

describe("API Key Auth Validation", () => {
  let orgId: number;
  const plainApiKey = "rk_test_" + randomBytes(16).toString("hex");
  const keyHash = hashApiKey(plainApiKey);

  beforeAll(async () => {
    const org = await storage.createOrganization({
      name: `Route Org ${Date.now()}`,
      contactEmail: "route@example.com",
    });
    orgId = org.id;

    await storage.createApiKey({
      orgId,
      keyHash,
      keyPrefix: plainApiKey.slice(0, 8),
      label: "Route Key",
      isActive: true,
    });
  });

  it("should verify stored API key can be looked up by hash", async () => {
    const key = await storage.getApiKeyByHash(keyHash);
    expect(key).toBeDefined();
    expect(key!.orgId).toBe(orgId);
    expect(key!.isActive).toBe(true);
  });

  it("should reject requests to v1/parses without API key", async () => {
    const unauthReq = supertest(server);
    const res = await unauthReq.post("/v1/parses").send({});
    expect([401, 429]).toContain(res.status);
  });

  it("should reject requests with invalid API key", async () => {
    const unauthReq = supertest(server);
    const res = await unauthReq
      .post("/v1/parses")
      .set("Authorization", "Bearer rk_invalid_key")
      .send({});
    expect([401, 403, 429]).toContain(res.status);
  });
});

describe("Rate Limiting (real routes)", () => {
  it("should enforce rate limits on repeated requests", async () => {
    const key = `test-rl-route-${Date.now()}`;
    const result1 = await storage.checkAndIncrementRateLimit(key, 2, 60000);
    expect(result1.allowed).toBe(true);
    expect(result1.current).toBe(1);

    const result2 = await storage.checkAndIncrementRateLimit(key, 2, 60000);
    expect(result2.allowed).toBe(true);
    expect(result2.current).toBe(2);

    const result3 = await storage.checkAndIncrementRateLimit(key, 2, 60000);
    expect(result3.allowed).toBe(false);
    expect(result3.current).toBe(3);
  });
});

describe("Invite Code Redemption Flow", () => {
  it("should create and redeem an invite code", async () => {
    const invite = await storage.createInviteCode("Route Flow Test", 2);
    expect(invite.code).toBeDefined();
    expect(invite.maxUses).toBe(2);

    const first = await storage.redeemInviteCode(invite.code);
    expect(first).not.toBeNull();
    expect(first!.token).toBeDefined();
    expect(first!.remainingUses).toBe(2);
  });

  it("should exhaust invite code after incrementing use count to max", async () => {
    const invite = await storage.createInviteCode("Exhaust Flow Test", 1);
    const result = await storage.redeemInviteCode(invite.code);
    expect(result).not.toBeNull();

    await storage.incrementInviteCodeUseCount(invite.id);
    await storage.markSessionTokenUsed(result!.token);

    const exhausted = await storage.redeemInviteCode(invite.code);
    expect(exhausted).toBeNull();
  });
});
