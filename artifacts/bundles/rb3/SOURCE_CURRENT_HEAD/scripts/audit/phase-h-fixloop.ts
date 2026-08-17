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
  let body: Record<string, unknown>;
  const text = await res.text();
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
  }).returning();
  return s.id;
}

async function cleanupSession(id: number): Promise<void> {
  await db.delete(phaseExecutions).where(eq(phaseExecutions.sessionId, id)).catch(() => {});
  await db.delete(auditLogs).where(eq(auditLogs.sessionId, id)).catch(() => {});
  await db.delete(sessions).where(eq(sessions.id, id)).catch(() => {});
}

export async function runFixLoopTests(fixtures: AuditFixtures): Promise<TestResult[]> {
  const results: TestResult[] = [];
  const cleanupIds: number[] = [];

  try {
    const redeemRes = await fetchJson("/api/public/invite/redeem", {
      method: "POST",
      body: JSON.stringify({ code: fixtures.CODE1.code, termsAccepted: true }),
    });
    results.push({
      name: "H1-InviteRedeemRegression (normal flow)",
      passed: redeemRes.status === 200 && !!redeemRes.body?.token,
      detail: `Status: ${redeemRes.status}, hasToken: ${!!redeemRes.body?.token}`,
    });

    const sessionA = await createRealSession(fixtures.CODE1.id, "completed");
    const sessionB = await createRealSession(fixtures.CODE2.id, "completed");
    cleanupIds.push(sessionA, sessionB);

    const statusNoToken = await fetchJson(`/api/public/status/${sessionA}`);
    results.push({
      name: "H2-StatusNoToken (401 on real session)",
      passed: statusNoToken.status === 401,
      detail: `Real session ${sessionA}: Expected 401, got ${statusNoToken.status}`,
    });

    const statusWrongOwner = await fetchJson(`/api/public/status/${sessionA}`, {
      headers: { "x-session-token": fixtures.TOKEN_B },
    });
    results.push({
      name: "H3-StatusWrongOwner (404 on real session, cross-owner blocked)",
      passed: statusWrongOwner.status === 404,
      detail: `Real session ${sessionA} (CODE1), TOKEN_B (CODE2): Expected 404, got ${statusWrongOwner.status}`,
    });

    const statusRightOwner = await fetchJson(`/api/public/status/${sessionA}`, {
      headers: { "x-session-token": fixtures.TOKEN_A },
    });
    results.push({
      name: "H4-StatusRightOwner (200 on real session, owner accepted)",
      passed: statusRightOwner.status === 200,
      detail: `Real session ${sessionA} (CODE1), TOKEN_A (CODE1): Expected 200, got ${statusRightOwner.status}`,
    });

    const phasesNoToken = await fetchJson(`/api/public/sessions/${sessionA}/phases`);
    results.push({
      name: "H5-PhasesNoToken (401 on real session)",
      passed: phasesNoToken.status === 401,
      detail: `Real session ${sessionA}: Expected 401, got ${phasesNoToken.status}`,
    });

    const stopNoToken = await fetchJson(`/api/public/sessions/${sessionA}/stop`, { method: "POST" });
    results.push({
      name: "H6-StopNoToken (401 on real session)",
      passed: stopNoToken.status === 401,
      detail: `Real session ${sessionA}: Expected 401, got ${stopNoToken.status}`,
    });

    const adminNoToken = await fetchJson("/api/system/status");
    results.push({
      name: "H7-AdminNoToken (401 regression)",
      passed: adminNoToken.status === 401,
      detail: `Expected 401, got ${adminNoToken.status}`,
    });

    const adminWithToken = await fetchJson("/api/system/status", {
      headers: { "x-admin-token": fixtures.ADMIN_TOKEN },
    });
    results.push({
      name: "H8-AdminWithToken (200 regression)",
      passed: adminWithToken.status === 200,
      detail: `Expected 200, got ${adminWithToken.status}`,
    });

    const genVisNoToken = await fetchJson(`/api/sessions/${sessionA}/generate-visual`, { method: "POST" });
    const bundleNoToken = await fetchJson(`/api/sessions/${sessionA}/output-bundle`);
    const exportNoToken = await fetchJson(`/api/sessions/${sessionA}/output-bundle/export`);
    results.push({
      name: "H9-IDOREndpointsNoToken (all 401 on real sessions)",
      passed: genVisNoToken.status === 401 && bundleNoToken.status === 401 && exportNoToken.status === 401,
      detail: `Real session ${sessionA}: generate-visual=${genVisNoToken.status}, output-bundle=${bundleNoToken.status}, export=${exportNoToken.status}`,
    });

    const genVisWrongOwner = await fetchJson(`/api/sessions/${sessionA}/generate-visual`, {
      method: "POST",
      headers: { "x-session-token": fixtures.TOKEN_B },
    });
    const bundleWrongOwner = await fetchJson(`/api/sessions/${sessionA}/output-bundle`, {
      headers: { "x-session-token": fixtures.TOKEN_B },
    });
    const exportWrongOwner = await fetchJson(`/api/sessions/${sessionA}/output-bundle/export`, {
      headers: { "x-session-token": fixtures.TOKEN_B },
    });
    results.push({
      name: "H10-IDOREndpointsCrossOwner (all 404 on real sessions)",
      passed: genVisWrongOwner.status === 404 && bundleWrongOwner.status === 404 && exportWrongOwner.status === 404,
      detail: `Real session ${sessionA} (CODE1), TOKEN_B (CODE2): generate-visual=${genVisWrongOwner.status}, output-bundle=${bundleWrongOwner.status}, export=${exportWrongOwner.status}. IDOR ownership check confirmed.`,
    });

  } finally {
    for (const id of cleanupIds) {
      await cleanupSession(id);
    }
  }

  return results;
}
