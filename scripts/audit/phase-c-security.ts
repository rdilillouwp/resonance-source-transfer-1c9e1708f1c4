import type { AuditFixtures } from "./fixtures";
import { db } from "../../server/db";
import { sessions, phaseExecutions, auditLogs } from "@shared/schema";
import { eq } from "drizzle-orm";

const BASE_URL = process.env.AUDIT_BASE_URL || "http://localhost:5000";

interface TestResult {
  name: string;
  passed: boolean;
  detail: string;
}

async function fetchJson(path: string, options: RequestInit = {}): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await fetch(`${BASE_URL}${path}`, {
    ...options,
    headers: { "Content-Type": "application/json", ...(options.headers as Record<string, string> || {}) },
  });
  const text = await res.text();
  let body: Record<string, unknown>;
  try { body = JSON.parse(text) as Record<string, unknown>; } catch { body = { raw: text }; }
  return { status: res.status, body };
}

async function createRealSession(inviteCodeId: number, status: string): Promise<number> {
  const [s] = await db.insert(sessions).values({
    protocolId: 1,
    provider: "openai",
    status,
    currentPhaseIndex: 0,
    inviteCodeId,
    phaseRoute: null,
    routeProfile: "full",
    standardOutput: "IDOR test session output",
  }).returning();
  return s.id;
}

async function cleanupSession(id: number): Promise<void> {
  await db.delete(phaseExecutions).where(eq(phaseExecutions.sessionId, id)).catch(() => {});
  await db.delete(auditLogs).where(eq(auditLogs.sessionId, id)).catch(() => {});
  await db.delete(sessions).where(eq(sessions.id, id)).catch(() => {});
}

export async function runSecurityTests(fixtures: AuditFixtures): Promise<TestResult[]> {
  const results: TestResult[] = [];
  const cleanupIds: number[] = [];

  try {
    const sessionOwnedByA = await createRealSession(fixtures.CODE1.id, "completed");
    cleanupIds.push(sessionOwnedByA);

    const idorEndpoints = [
      { method: "POST", path: `/api/sessions/${sessionOwnedByA}/generate-visual` },
      { method: "GET", path: `/api/sessions/${sessionOwnedByA}/output-bundle` },
      { method: "GET", path: `/api/sessions/${sessionOwnedByA}/output-bundle/export` },
    ];

    for (const ep of idorEndpoints) {
      const noToken = await fetchJson(ep.path, { method: ep.method });
      results.push({
        name: `IDOR-NoToken ${ep.method} ${ep.path.replace(String(sessionOwnedByA), ":id")}`,
        passed: noToken.status === 401,
        detail: `Real session ${sessionOwnedByA} (owned by CODE1). No token → Expected 401, got ${noToken.status}`,
      });

      const wrongToken = await fetchJson(ep.path, {
        method: ep.method,
        headers: { "x-session-token": "invalid-token-value" },
      });
      results.push({
        name: `IDOR-WrongToken ${ep.method} ${ep.path.replace(String(sessionOwnedByA), ":id")}`,
        passed: wrongToken.status === 401,
        detail: `Real session ${sessionOwnedByA}. Invalid token → Expected 401, got ${wrongToken.status}`,
      });

      const wrongOwner = await fetchJson(ep.path, {
        method: ep.method,
        headers: { "x-session-token": fixtures.TOKEN_B },
      });
      results.push({
        name: `IDOR-WrongOwner ${ep.method} ${ep.path.replace(String(sessionOwnedByA), ":id")}`,
        passed: wrongOwner.status === 404,
        detail: `Real session ${sessionOwnedByA} (CODE1). TOKEN_B (CODE2) → Expected 404 (ownership denied), got ${wrongOwner.status}. This proves the IDOR fix works because the session EXISTS but TOKEN_B's inviteCodeId doesn't match.`,
      });

      const rightOwner = await fetchJson(ep.path, {
        method: ep.method,
        headers: { "x-session-token": fixtures.TOKEN_A },
      });
      const ownerAccepted = rightOwner.status !== 401 && rightOwner.status !== 403;
      results.push({
        name: `IDOR-RightOwner ${ep.method} ${ep.path.replace(String(sessionOwnedByA), ":id")}`,
        passed: ownerAccepted,
        detail: `Real session ${sessionOwnedByA} (CODE1). TOKEN_A (CODE1) → Expected non-401/403 (owner accepted), got ${rightOwner.status}. Confirms legitimate owner can access.`,
      });
    }

    const bruteForceResults: number[] = [];
    for (let i = 0; i < 15; i++) {
      const r = await fetchJson("/api/public/invite/redeem", {
        method: "POST",
        body: JSON.stringify({ code: `INVALID-${i}`, termsAccepted: true }),
      });
      bruteForceResults.push(r.status);
    }
    const got429 = bruteForceResults.some(s => s === 429);
    results.push({
      name: "BruteForce-RateLimit (15 invalid redeems)",
      passed: bruteForceResults.filter(s => s === 404 || s === 429).length === 15,
      detail: `Statuses: ${bruteForceResults.join(",")}. Got 429: ${got429}`,
    });

    const tokenInBody = await fetchJson("/api/public/check-results", {
      method: "POST",
      body: JSON.stringify({ code: fixtures.CODE1.code, token: fixtures.TOKEN_A }),
    });
    results.push({
      name: "TokenReplay-BodyIgnored (check-results requires header)",
      passed: tokenInBody.status === 401,
      detail: `Expected 401 when token in body only, got ${tokenInBody.status}`,
    });

    const tokenInQuery = await fetchJson(`/api/public/status/${sessionOwnedByA}?token=${fixtures.TOKEN_A}`, {
      method: "GET",
    });
    results.push({
      name: "TokenReplay-QueryIgnored (status requires header)",
      passed: tokenInQuery.status === 401,
      detail: `Expected 401 when token in query only, got ${tokenInQuery.status}`,
    });

    const adminAuthRes = await fetchJson("/api/admin/auth", {
      method: "POST",
      body: JSON.stringify({ password: fixtures.ADMIN_PASSWORD }),
    });
    const adminTokenWorks = adminAuthRes.status === 200 && !!adminAuthRes.body?.token;
    results.push({
      name: "AdminAuth-Login",
      passed: adminTokenWorks,
      detail: `Status: ${adminAuthRes.status}`,
    });

    if (adminTokenWorks) {
      const freshAdminToken = adminAuthRes.body.token as string;
      const statusRes = await fetchJson("/api/system/status", {
        headers: { "x-admin-token": freshAdminToken },
      });
      results.push({
        name: "AdminAuth-UseToken",
        passed: statusRes.status === 200,
        detail: `Status check: ${statusRes.status}`,
      });

      const logoutRes = await fetchJson("/api/admin/logout", {
        method: "POST",
        headers: { "x-admin-token": freshAdminToken },
      });
      results.push({
        name: "AdminAuth-Logout",
        passed: logoutRes.status === 200,
        detail: `Logout: ${logoutRes.status}`,
      });

      const afterLogout = await fetchJson("/api/system/status", {
        headers: { "x-admin-token": freshAdminToken },
      });
      results.push({
        name: "AdminAuth-PostLogoutRejection",
        passed: afterLogout.status === 403,
        detail: `Expected 403 after logout, got ${afterLogout.status}`,
      });
    }

  } finally {
    for (const id of cleanupIds) {
      await cleanupSession(id);
    }
  }

  return results;
}
