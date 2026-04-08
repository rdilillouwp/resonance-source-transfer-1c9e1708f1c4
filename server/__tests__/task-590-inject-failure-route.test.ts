/**
 * Task #590 — Route-level tests for POST /api/admin/slfl/inject-failure
 *
 * Coverage:
 *  R1: Unauthenticated requests are rejected (401/403/404)
 *  R2: triggerReasons key validation (keys not in failureCodes → 400)
 *  R3: Missing scenarioText and no stored session input → 422
 *  R4: Source selection precedence (stored_session_input preferred)
 *  R5: Dedupe replay — same codes twice returns deduped = true records
 *  R6: Valid request with scenarioText succeeds and returns expected shape
 *  R7: HTTP 207 partial-success when at least one code fails internally
 */

import { vi, describe, it, expect, beforeAll, afterAll } from "vitest";
import express from "express";
import { createServer, type Server } from "http";
import supertest from "supertest";
import { registerRoutes } from "../routes";
import { storage } from "../storage";

// Providers are mocked so no real LLM calls happen in route integration tests.
vi.mock("../lib/runtime/providers", () => ({
  callModel: vi.fn(),
  resolveAdminApiKey: vi.fn(),
  getAdminIntegratedProviders: vi.fn(() => []),
}));

const ADMIN_EMAIL = process.env.ADMIN_EMAIL || "";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "";
const SKIP_AUTHED = !ADMIN_EMAIL || !ADMIN_PASSWORD;

let server: Server;
let unauthReq: ReturnType<typeof supertest>;
let adminAgent: ReturnType<typeof supertest.agent>;
let testProtocolId: number;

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

  unauthReq = supertest(server);

  // Create a shared test protocol so sessions can be created in tests
  const protocol = await storage.createProtocol({
    name: `Route Test Protocol ${Date.now()}`,
    version: "1.0",
    description: "Protocol for inject-failure route tests",
    definition: { phases: [{ id: "phase_1", name: "Decision Phase" }] },
  });
  testProtocolId = protocol.id;

  // Attempt admin login if credentials are available
  if (!SKIP_AUTHED) {
    adminAgent = supertest.agent(server);
    const loginRes = await adminAgent
      .post("/api/auth/login")
      .send({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
    if (![200, 201].includes(loginRes.status)) {
      console.warn(`[route-test] Admin login returned ${loginRes.status} — authed tests will be skipped.`);
    }
  }
}, 30000);

afterAll(async () => {
  if (server) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

// Helper: create a minimal session linked to testProtocolId
async function makeSession() {
  return storage.createSession({
    protocolId: testProtocolId,
    provider: "openai",
    status: "in_progress",
  });
}

// ── R1: Auth rejection ────────────────────────────────────────────────────────

describe("R1 — Unauthenticated requests are rejected", () => {
  it("POST /api/admin/slfl/inject-failure returns 401/403/404 without admin credentials", async () => {
    const res = await unauthReq
      .post("/api/admin/slfl/inject-failure")
      .send({
        sessionId: 99999,
        outputText: "We decided to launch.",
        failureCodes: ["F1"],
        scenarioText: "A simple scenario.",
      });
    expect([401, 403, 404]).toContain(res.status);
  });

  it("POST /api/admin/slfl/inject-failure returns 401/403/404 with empty body", async () => {
    const res = await unauthReq
      .post("/api/admin/slfl/inject-failure")
      .send({});
    expect([400, 401, 403, 404]).toContain(res.status);
  });
});

// ── R2: Request body validation ───────────────────────────────────────────────

describe("R2 — triggerReasons key validation", () => {
  it.skipIf(SKIP_AUTHED)(
    "rejects triggerReasons whose keys are not in failureCodes (→ 400)",
    async () => {
      const session = await makeSession();
      const res = await adminAgent
        .post("/api/admin/slfl/inject-failure")
        .send({
          sessionId: session.id,
          outputText: "We chose to proceed.",
          failureCodes: ["F1"],
          scenarioText: "Scenario for key validation test.",
          triggerReasons: { F2: "F2 is not in failureCodes" },
        });
      expect(res.status).toBe(400);
      expect(res.body.error).toMatch(/triggerReasons/i);
    }
  );

  it.skipIf(SKIP_AUTHED)(
    "accepts triggerReasons whose keys are a subset of failureCodes",
    async () => {
      const session = await makeSession();
      const res = await adminAgent
        .post("/api/admin/slfl/inject-failure")
        .send({
          sessionId: session.id,
          outputText: "We chose to proceed.",
          failureCodes: ["F1", "F3"],
          scenarioText: "Scenario for valid key validation test.",
          triggerReasons: { F1: "F1 reason", F3: "F3 reason" },
        });
      // Must not be 400 (key validation rejection)
      expect(res.status).not.toBe(400);
    }
  );
});

// ── R3: Missing scenarioText + no stored input ────────────────────────────────

describe("R3 — Missing scenarioText returns 422 when no stored session input exists", () => {
  it.skipIf(SKIP_AUTHED)(
    "returns 422 when scenarioText is absent and session has no stored input log",
    async () => {
      const session = await makeSession();
      const res = await adminAgent
        .post("/api/admin/slfl/inject-failure")
        .send({
          sessionId: session.id,
          outputText: "Output text here.",
          failureCodes: ["F2"],
          // No scenarioText, and session has no session_input audit log
        });
      expect(res.status).toBe(422);
      expect(res.body.error).toMatch(/scenarioText/i);
    }
  );
});

// ── R4: Source selection precedence ──────────────────────────────────────────

describe("R4 — Source selection: stored session input is preferred over scenarioText", () => {
  it.skipIf(SKIP_AUTHED)(
    "uses stored_session_input when available, overriding provided scenarioText",
    async () => {
      const storedInput = "This is the original stored scenario from the session.";
      const session = await makeSession();

      // Write a session_input audit log so the route finds stored input
      await storage.createAuditLog({
        action: "session_input",
        sessionId: session.id,
        prompt: storedInput,
        details: {},
      });

      const res = await adminAgent
        .post("/api/admin/slfl/inject-failure")
        .send({
          sessionId: session.id,
          outputText: "We decided to proceed.",
          failureCodes: ["F1"],
          scenarioText: "OVERRIDE — should not be used if stored input found",
        });

      // Route should not 400 (validation) or 422 (missing input)
      expect([200, 201, 207]).toContain(res.status);

      // Verify the source log records stored_session_input
      const logs = await storage.getAuditLogs(session.id);
      const sourceLog = logs.find((l: any) => l.action === "slfl_retrospective_injection_source");
      expect(sourceLog).toBeDefined();
      if (sourceLog) {
        expect((sourceLog.details as any)?.inputSource).toBe("stored_session_input");
      }
    }
  );

  it.skipIf(SKIP_AUTHED)(
    "falls back to provided scenarioText when no stored session input log exists",
    async () => {
      const session = await makeSession();
      const fallbackScenario = "This scenarioText is the only available input.";

      const res = await adminAgent
        .post("/api/admin/slfl/inject-failure")
        .send({
          sessionId: session.id,
          outputText: "We chose to proceed.",
          failureCodes: ["F5"],
          scenarioText: fallbackScenario,
        });

      expect([200, 201, 207]).toContain(res.status);

      const logs = await storage.getAuditLogs(session.id);
      const sourceLog = logs.find((l: any) => l.action === "slfl_retrospective_injection_source");
      expect(sourceLog).toBeDefined();
      if (sourceLog) {
        expect((sourceLog.details as any)?.inputSource).toBe("provided_scenario_text");
      }
    }
  );
});

// ── R5: Dedupe replay ─────────────────────────────────────────────────────────

describe("R5 — Dedupe replay behavior", () => {
  it.skipIf(SKIP_AUTHED)(
    "second injection of same codes marks those records as deduped",
    async () => {
      const session = await makeSession();
      const payload = {
        sessionId: session.id,
        outputText: "We decided to proceed as-is.",
        failureCodes: ["F7"],
        scenarioText: "Scenario for dedupe test.",
      };

      const first = await adminAgent.post("/api/admin/slfl/inject-failure").send(payload);
      const second = await adminAgent.post("/api/admin/slfl/inject-failure").send(payload);

      expect([200, 201, 207]).toContain(first.status);
      expect([200, 201, 207]).toContain(second.status);

      // Second response must mark at least one code as deduped
      if (second.body?.details && Array.isArray(second.body.details)) {
        const dedupedRecord = second.body.details.find((d: any) => d.deduped === true);
        expect(dedupedRecord).toBeDefined();
      }
    }
  );
});

// ── R6: Valid successful request shape ────────────────────────────────────────

describe("R6 — Valid request returns expected response shape", () => {
  it.skipIf(SKIP_AUTHED)(
    "returns { injected, codes, details } on success",
    async () => {
      const scenario = "We have a critical AI system. The team must decide: launch now or cancel.";
      const session = await makeSession();

      const res = await adminAgent
        .post("/api/admin/slfl/inject-failure")
        .send({
          sessionId: session.id,
          outputText: "We decided to proceed with the launch.",
          failureCodes: ["F1", "F3"],
          scenarioText: scenario,
        });

      expect([200, 201, 207]).toContain(res.status);

      if ([200, 201, 207].includes(res.status)) {
        expect(typeof res.body.injected).toBe("number");
        expect(Array.isArray(res.body.codes)).toBe(true);
        expect(Array.isArray(res.body.details)).toBe(true);
        expect(res.body.injected).toBe(res.body.details.length);
        for (const detail of res.body.details) {
          expect(typeof detail.code).toBe("string");
          expect(typeof detail.deduped).toBe("boolean");
        }
      }
    }
  );
});

// ── R7: HTTP 207 partial-success contract ─────────────────────────────────────

describe("R7 — HTTP 207 partial-success when at least one code fails internally", () => {
  it.skipIf(SKIP_AUTHED)(
    "returns 207 and marks the failed code with created=false/updated=false/deduped=false",
    async () => {
      const session = await makeSession();

      // Spy on storage to throw when queried for failure code "F4",
      // simulating a storage-layer failure for the second injected failure code.
      const original = storage.getHardeningMemoryEntryBySignature.bind(storage);
      const spy = vi.spyOn(storage, "getHardeningMemoryEntryBySignature").mockImplementation(
        async (failureCode: string, signature: string) => {
          if (failureCode === "F4") {
            throw new Error("Simulated storage failure for partial-success test");
          }
          return original(failureCode, signature);
        }
      );

      try {
        const res = await adminAgent
          .post("/api/admin/slfl/inject-failure")
          .send({
            sessionId: session.id,
            outputText: "We decided to proceed.",
            failureCodes: ["F1", "F4"],
            scenarioText: "A scenario with two codes, one of which will fail internally.",
          });

        // Route must return 207 when at least one code has created=false, updated=false, deduped=false
        expect(res.status).toBe(207);

        // Response body must still include all codes
        expect(Array.isArray(res.body.details)).toBe(true);
        expect(res.body.details).toHaveLength(2);

        // At least one detail record must have all three flags false (the failed code)
        const failedRecord = res.body.details.find(
          (d: any) => d.created === false && d.updated === false && d.deduped === false
        );
        expect(failedRecord).toBeDefined();
        expect(failedRecord?.code).toBe("F4");

        // The other code must be present in the response
        const successRecord = res.body.details.find((d: any) => d.code === "F1");
        expect(successRecord).toBeDefined();
      } finally {
        spy.mockRestore();
      }
    }
  );
});
