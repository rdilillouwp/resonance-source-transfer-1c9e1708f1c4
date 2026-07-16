import { describe, it, expect, beforeAll, afterAll } from "vitest";
import express from "express";
import cookieParser from "cookie-parser";
import supertest from "supertest";
import type { Server } from "http";
import { csrfProtection, CSRF_COOKIE, CSRF_HEADER } from "../../server/lib/csrf";

function buildApp() {
  const app = express();
  app.use(cookieParser());
  app.use(express.json());
  app.use(csrfProtection({ secureCookie: false }));

  app.get("/api/ping", (_req, res) => res.json({ ok: true }));
  app.post("/api/echo", (req, res) => res.json({ body: req.body }));
  app.post("/api/admin/do-thing", (_req, res) => res.json({ ok: true }));
  app.post("/v1/parses", (_req, res) => res.json({ ok: true }));
  app.post("/api/public/evaluate/abc", (_req, res) => res.json({ ok: true }));
  return app;
}

function csrfCookieFromRes(res: supertest.Response): string {
  const setCookie = res.headers["set-cookie"];
  const arr = Array.isArray(setCookie) ? setCookie : (setCookie ? [setCookie] : []);
  const m = arr.map(c => c.match(new RegExp(`${CSRF_COOKIE}=([^;]+)`))).find(Boolean);
  if (!m || !m[1]) throw new Error("no csrf cookie issued");
  return m[1];
}

let app: express.Express;
let server: Server;
let agent: supertest.Agent;

beforeAll(async () => {
  app = buildApp();
  server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  agent = supertest.agent(server);
});

afterAll(async () => {
  if (server) {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
});

describe("CSRF middleware", () => {
  it("issues a token cookie on first contact", async () => {
    const res = await supertest(server).get("/api/ping");
    expect(res.status).toBe(200);
    const token = csrfCookieFromRes(res);
    expect(token).toMatch(/^[0-9a-f]{64}$/);
  });

  it("does not require a token on safe methods", async () => {
    const res = await supertest(server).get("/api/ping");
    expect(res.status).toBe(200);
  });

  it("accepts a state-changing request when the header matches the cookie", async () => {
    const seed = await agent.get("/api/ping");
    const token = csrfCookieFromRes(seed);
    const res = await agent
      .post("/api/echo")
      .set(CSRF_HEADER, token)
      .set("Origin", "http://127.0.0.1")
      .set("Host", "127.0.0.1")
      .send({ hello: "world" });
    expect(res.status).toBe(200);
    expect(res.body.body).toEqual({ hello: "world" });
  });

  it("rejects a state-changing request that omits the header", async () => {
    const a = supertest.agent(server);
    await a.get("/api/ping");
    const res = await a.post("/api/echo").send({ x: 1 });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe("CSRF_TOKEN_INVALID");
  });

  it("rejects a state-changing request whose header does not match the cookie", async () => {
    const a = supertest.agent(server);
    await a.get("/api/ping");
    const res = await a
      .post("/api/echo")
      .set(CSRF_HEADER, "ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff")
      .send({ x: 1 });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe("CSRF_TOKEN_INVALID");
  });

  it("rejects requests whose Origin host differs from the request host", async () => {
    const a = supertest.agent(server);
    const seed = await a.get("/api/ping");
    const token = csrfCookieFromRes(seed);
    const res = await a
      .post("/api/echo")
      .set(CSRF_HEADER, token)
      .set("Origin", "https://evil.example.com")
      .send({ x: 1 });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe("CSRF_ORIGIN_REJECTED");
  });

  it("rejects requests whose Referer host differs from the request host", async () => {
    const a = supertest.agent(server);
    const seed = await a.get("/api/ping");
    const token = csrfCookieFromRes(seed);
    const res = await a
      .post("/api/echo")
      .set(CSRF_HEADER, token)
      .set("Referer", "https://attacker.test/login")
      .send({ x: 1 });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe("CSRF_ORIGIN_REJECTED");
  });

  it("requires an Origin/Referer for /api/admin routes by default", async () => {
    const prev = process.env.CSRF_ALLOW_MISSING_ORIGIN;
    delete process.env.CSRF_ALLOW_MISSING_ORIGIN;
    try {
      const a = supertest.agent(server);
      const seed = await a.get("/api/ping");
      const token = csrfCookieFromRes(seed);
      const res = await a
        .post("/api/admin/do-thing")
        .set(CSRF_HEADER, token)
        .send({ x: 1 });
      expect(res.status).toBe(403);
      expect(res.body.code).toBe("CSRF_ORIGIN_REQUIRED");
    } finally {
      if (prev !== undefined) process.env.CSRF_ALLOW_MISSING_ORIGIN = prev;
    }
  });

  it("allows /api/admin when Origin matches the request host", async () => {
    const a = supertest.agent(server);
    const seed = await a.get("/api/ping");
    const token = csrfCookieFromRes(seed);
    const res = await a
      .post("/api/admin/do-thing")
      .set(CSRF_HEADER, token)
      .set("Origin", "http://127.0.0.1")
      .set("Host", "127.0.0.1")
      .send({ x: 1 });
    expect(res.status).toBe(200);
  });

  it("exempts /v1/* from CSRF (external API surface)", async () => {
    const res = await supertest(server).post("/v1/parses").send({ x: 1 });
    expect(res.status).toBe(200);
  });

  it("exempts /api/public/evaluate/:token from CSRF", async () => {
    const res = await supertest(server).post("/api/public/evaluate/abc").send({ x: 1 });
    expect(res.status).toBe(200);
  });

  it("allows non-admin state-changing requests when Origin/Referer are absent", async () => {
    // The same-origin check tolerates absent Origin/Referer on non-sensitive
    // paths so the internal validation harness in
    // server/lib/validation/campaign-runner.ts (and similar non-browser
    // callers) can still drive non-admin endpoints. CSRF token is still
    // required and validated.
    const a = supertest.agent(server);
    const seed = await a.get("/api/ping");
    const token = csrfCookieFromRes(seed);
    const res = await a
      .post("/api/echo")
      .set(CSRF_HEADER, token)
      .send({ x: 1 });
    expect(res.status).toBe(200);
  });
});
