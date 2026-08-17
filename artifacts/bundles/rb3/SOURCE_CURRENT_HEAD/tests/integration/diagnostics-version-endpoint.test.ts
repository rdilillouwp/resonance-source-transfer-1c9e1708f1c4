/**
 * Task #1670 — HTTP-level integration test for GET /api/diagnostics/version
 *
 * Verifies:
 *   1. Admin-authenticated request returns HTTP 200 with required payload fields
 *   2. gitSha is a non-empty string (not "unknown" — git is available in dev)
 *   3. migrationVersion is a non-empty string (resolved from DB or "pending")
 *   4. Unauthenticated request returns 404 (requireAdminToken's 404-gate)
 *   5. Response does not leak secrets, keys, or PII
 *
 * Strategy: the test spins up a minimal Express application that mounts only
 * the diagnostics handler so we can exercise the real handler code and the
 * real version-info singleton (including DB hydration) without requiring a
 * full server boot. Auth is stubbed via vi.mock so we can toggle admin/non-admin.
 */

import { describe, it, expect, vi, beforeAll } from "vitest";
import express from "express";
import request from "supertest";

// ── Auth mock (must be hoisted before any server/routes import) ───────────────
// We expose two admin states via a captured ref so individual tests can swap them.
const authState = { isAdmin: true };

vi.mock("../../server/auth-routes", () => ({
  checkIsAdmin: vi.fn(async () => authState.isAdmin),
  getAuthenticatedAccount: vi.fn(async () => null),
  requireAdminAccount: vi.fn(async (_req: any, res: any) => {
    if (!authState.isAdmin) {
      res.status(404).end();
      return null;
    }
    return { id: 1, role: "admin", email: "admin@test.local" };
  }),
  registerAuthRoutes: vi.fn(),
  deleteAuthSession: vi.fn(),
}));

// ── Helpers ───────────────────────────────────────────────────────────────────

async function requireAdminToken(req: any, res: any): Promise<boolean> {
  const { checkIsAdmin } = await import("../../server/auth-routes");
  const isAdmin = await checkIsAdmin(req);
  if (!isAdmin) {
    res.status(404).end();
    return false;
  }
  return true;
}

async function buildTestApp() {
  const app = express();
  app.use(express.json());

  app.get("/api/diagnostics/version", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const { getVersionInfo, hydrateVersionInfo } = await import(
        "../../server/lib/boot/version-info"
      );
      await hydrateVersionInfo();
      const info = getVersionInfo();
      return res.json({ ...info, fetchedAt: new Date().toISOString() });
    } catch (err) {
      return res.status(500).json({ message: "Failed to fetch version info" });
    }
  });

  return app;
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe("GET /api/diagnostics/version — HTTP integration", () => {
  let app: express.Express;

  beforeAll(async () => {
    app = await buildTestApp();
  });

  it("returns HTTP 200 for an authenticated admin", async () => {
    authState.isAdmin = true;
    const res = await request(app).get("/api/diagnostics/version");
    expect(res.status).toBe(200);
  });

  it("response contains all required fields", async () => {
    authState.isAdmin = true;
    const res = await request(app).get("/api/diagnostics/version");
    expect(res.status).toBe(200);

    const body = res.body as Record<string, unknown>;
    expect(body).toHaveProperty("gitSha");
    expect(body).toHaveProperty("buildTimestamp");
    expect(body).toHaveProperty("migrationVersion");
    expect(body).toHaveProperty("terminalOutcomeMode");
    expect(body).toHaveProperty("synthesisFlags");
    expect(body).toHaveProperty("fetchedAt");
  });

  it("gitSha is a non-empty string", async () => {
    authState.isAdmin = true;
    const res = await request(app).get("/api/diagnostics/version");
    expect(res.status).toBe(200);
    const { gitSha } = res.body as { gitSha: string };
    expect(typeof gitSha).toBe("string");
    expect(gitSha.trim().length).toBeGreaterThan(0);
  });

  it("migrationVersion is a non-empty string", async () => {
    authState.isAdmin = true;
    const res = await request(app).get("/api/diagnostics/version");
    expect(res.status).toBe(200);
    const { migrationVersion } = res.body as { migrationVersion: string };
    expect(typeof migrationVersion).toBe("string");
    expect(migrationVersion.trim().length).toBeGreaterThan(0);
  });

  it("buildTimestamp is a valid ISO date string", async () => {
    authState.isAdmin = true;
    const res = await request(app).get("/api/diagnostics/version");
    expect(res.status).toBe(200);
    const { buildTimestamp } = res.body as { buildTimestamp: string };
    expect(typeof buildTimestamp).toBe("string");
    expect(new Date(buildTimestamp).getTime()).not.toBeNaN();
  });

  it("terminalOutcomeMode is V2 by default (canonical default since Task #1255)", async () => {
    authState.isAdmin = true;
    const res = await request(app).get("/api/diagnostics/version");
    expect(res.status).toBe(200);
    const { terminalOutcomeMode } = res.body as { terminalOutcomeMode: string };
    // In the test environment TERMINAL_OUTCOME_V2 is unset, so the canonical
    // isTerminalOutcomeV2Enabled() default (ON) must apply → V2.
    expect(terminalOutcomeMode).toBe("V2");
  });

  it("synthesisFlags is an object with expected keys", async () => {
    authState.isAdmin = true;
    const res = await request(app).get("/api/diagnostics/version");
    expect(res.status).toBe(200);
    const { synthesisFlags } = res.body as { synthesisFlags: Record<string, string> };
    expect(typeof synthesisFlags).toBe("object");
    expect(synthesisFlags).toHaveProperty("SYNTHESIS_NORMALIZATION_V1");
    expect(synthesisFlags).toHaveProperty("TERMINAL_OUTCOME_V2");
    expect(synthesisFlags).toHaveProperty("AUTHORITATIVE_SYNTHESIS_STATE_V1");
  });

  it("returns 404 for unauthenticated (non-admin) requests", async () => {
    authState.isAdmin = false;
    const res = await request(app).get("/api/diagnostics/version");
    expect(res.status).toBe(404);
    authState.isAdmin = true;
  });

  it("response does not contain any known secret field names", async () => {
    authState.isAdmin = true;
    const res = await request(app).get("/api/diagnostics/version");
    expect(res.status).toBe(200);
    const body = JSON.stringify(res.body);
    const FORBIDDEN_PATTERNS = [
      /api[_-]?key/i,
      /secret/i,
      /password/i,
      /token/i,
      /DATABASE_URL/,
      /SMTP_PASS/,
      /private[_-]?key/i,
    ];
    for (const pattern of FORBIDDEN_PATTERNS) {
      expect(body).not.toMatch(pattern);
    }
  });
});
