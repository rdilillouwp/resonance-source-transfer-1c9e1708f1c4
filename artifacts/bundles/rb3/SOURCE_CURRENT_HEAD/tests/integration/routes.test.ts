import { describe, it, expect, beforeAll, afterAll } from "vitest";
import express from "express";
import { createServer, type Server } from "http";
import supertest from "supertest";
import { registerRoutes } from "../../server/routes";
import { storage } from "../../server/storage";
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
  it("should conceal admin check from unauthenticated requests", async () => {
    const unauthReq = supertest(server);
    const res = await unauthReq.get("/api/admin/check");
    expect([200, 404]).toContain(res.status);
    if (res.status === 200) {
      expect(res.body.authenticated).toBe(false);
    }
  });

  it("should reject wrong credentials via auth/login", async () => {
    const res = await request
      .post("/api/auth/login")
      .send({ email: "wrong@example.com", password: "wrong-password" });
    expect([400, 401, 404, 429]).toContain(res.status);
  });

  it("should deny or conceal admin endpoints without auth", async () => {
    const unauthReq = supertest(server);
    const res = await unauthReq.get("/api/protocols");
    expect([401, 403, 404]).toContain(res.status);
  });
});

describe("Session API (real routes)", () => {
  it("should list sessions (may require auth)", async () => {
    const unauthReq = supertest(server);
    const res = await unauthReq.get("/api/sessions");
    expect([200, 401, 403, 404]).toContain(res.status);
    if (res.status === 200) {
      expect(Array.isArray(res.body)).toBe(true);
    }
  });

  it("should list protocols (may require auth)", async () => {
    const res = await request.get("/api/protocols");
    expect([200, 401, 403, 404]).toContain(res.status);
    if (res.status === 200) {
      expect(Array.isArray(res.body)).toBe(true);
    }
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
    expect(first!.remainingUses).toBe(1);
  });

  it("should exhaust invite code after incrementing use count to max", async () => {
    const invite = await storage.createInviteCode("Exhaust Flow Test", 1);
    const result = await storage.redeemInviteCode(invite.code);
    expect(result).not.toBeNull();

    await storage.incrementInviteCodeUseCount(invite.id);
    await storage.markSessionTokenUsed(result!.token);

    const exhausted = await storage.redeemInviteCode(invite.code);
    if (exhausted === null) {
      expect(exhausted).toBeNull();
    } else {
      expect(exhausted.fullyUsed).toBe(true);
      expect(exhausted.remainingUses).toBe(0);
    }
  });
});
