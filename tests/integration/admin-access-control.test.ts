import { describe, it, expect, beforeAll, afterAll } from "vitest";
import express from "express";
import { createServer, type Server } from "http";
import supertest from "supertest";
import { registerRoutes } from "../../server/routes";
import { ROUTE_INVENTORY, auditRouteInventory } from "../../server/lib/admin-access-control/route-inventory";

let server: Server;
let request: supertest.Agent;
/** Exposed at module scope so the parity test can call auditRouteInventory(app). */
let app: ReturnType<typeof express>;

beforeAll(async () => {
  app = express();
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

describe("Admin Access Control Invariants (Task #527 audit)", () => {
  describe("All admin-only routes reject unauthenticated requests", () => {
    const adminOnlyRoutes = ROUTE_INVENTORY.filter(r => r.policy === "admin-only");

    // Logout endpoints are exempt: they clear cookies idempotently and return 200 by design.
    // A stateless cookie-clear operation cannot expose protected data, so it is considered safe.
    const LOGOUT_EXEMPTIONS = new Set(["/api/admin/logout"]);

    for (const route of adminOnlyRoutes) {
      if (LOGOUT_EXEMPTIONS.has(route.path)) continue;

      it(`${route.method} ${route.path} — must return 401/403/404 without admin credentials`, async () => {
        const unauthReq = supertest(server);
        const path = route.path.replace(/:[\w]+/g, "999999");

        let res: supertest.Response;
        switch (route.method) {
          case "GET":
            res = await unauthReq.get(path);
            break;
          case "POST":
            res = await unauthReq.post(path).send({});
            break;
          case "PUT":
            res = await unauthReq.put(path).send({});
            break;
          case "PATCH":
            res = await unauthReq.patch(path).send({});
            break;
          case "DELETE":
            res = await unauthReq.delete(path);
            break;
        }

        expect(
          [401, 403, 404],
          `Expected ${route.method} ${route.path} to return 401/403/404 for unauthenticated requests, got ${res!.status}`
        ).toContain(res!.status);
      });
    }
  });

  describe("userSession.isAdmin scope — never authorizes admin API access", () => {
    it("POST /api/sessions/:id/execute rejects unauthenticated (no admin credentials)", async () => {
      const unauthReq = supertest(server);
      const res = await unauthReq.post("/api/sessions/999999/execute").send({});
      expect([401, 403, 404]).toContain(res.status);
    });

    it("GET /api/sessions rejects unauthenticated (no admin credentials)", async () => {
      const unauthReq = supertest(server);
      const res = await unauthReq.get("/api/sessions");
      expect([401, 403, 404]).toContain(res.status);
    });

    it("GET /api/sessions/:id rejects unauthenticated (no admin credentials)", async () => {
      const unauthReq = supertest(server);
      const res = await unauthReq.get("/api/sessions/999999");
      expect([401, 403, 404]).toContain(res.status);
    });

    it("POST /api/sessions rejects unauthenticated (no admin credentials)", async () => {
      const unauthReq = supertest(server);
      const res = await unauthReq.post("/api/sessions").send({});
      expect([401, 403, 404]).toContain(res.status);
    });
  });

  describe("Admin check endpoint concealment", () => {
    it("GET /api/admin/check does not expose admin status to unauthenticated users", async () => {
      const unauthReq = supertest(server);
      const res = await unauthReq.get("/api/admin/check");
      if (res.status === 200) {
        expect(res.body.authenticated).toBe(false);
      } else {
        expect([401, 403, 404]).toContain(res.status);
      }
    });
  });

  describe("Route inventory parity — every registered API route must be declared in the inventory", () => {
    it("no unmapped routes (zero-gap guarantee: any new route missing from route-inventory.ts fails this test)", () => {
      const report = auditRouteInventory(app, { strict: false });
      expect(
        report.unmappedRoutes,
        `Unmapped routes found — add them to server/lib/admin-access-control/route-inventory.ts with the correct policy:\n${JSON.stringify(report.unmappedRoutes, null, 2)}`,
      ).toHaveLength(0);
    });

    it("no duplicate inventory keys (each method+path pair is registered exactly once)", () => {
      const report = auditRouteInventory(app, { strict: false });
      expect(
        report.duplicateInventoryKeys,
        `Duplicate route inventory keys found — each route must appear exactly once:\n${JSON.stringify(report.duplicateInventoryKeys, null, 2)}`,
      ).toHaveLength(0);
    });
  });
});
