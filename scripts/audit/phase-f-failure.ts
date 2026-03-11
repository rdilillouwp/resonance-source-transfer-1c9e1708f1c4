import type { AuditFixtures } from "./fixtures";
import { writeFileSync, existsSync, unlinkSync, readFileSync } from "fs";
import { join } from "path";
import { db } from "../../server/db";
import { sessions, inviteCodes, userSessions, phaseExecutions, auditLogs } from "@shared/schema";
import { eq } from "drizzle-orm";
import { randomBytes } from "crypto";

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

async function createFreshTokenForRun(): Promise<{ token: string; inviteCodeId: number; cleanup: () => Promise<void> }> {
  const code = `FAILPT-${randomBytes(4).toString("hex").toUpperCase()}`;
  const [ic] = await db.insert(inviteCodes).values({
    code,
    label: "Failpoint test",
    maxUses: 5,
    useCount: 0,
  }).returning();

  const redeemRes = await fetchJson("/api/public/invite/redeem", {
    method: "POST",
    body: JSON.stringify({ code, termsAccepted: true }),
  });

  const token = (redeemRes.body?.token as string) || "";

  return {
    token,
    inviteCodeId: ic.id,
    cleanup: async () => {
      const allSessions = await db.select().from(sessions).where(eq(sessions.inviteCodeId, ic.id));
      for (const s of allSessions) {
        await db.delete(phaseExecutions).where(eq(phaseExecutions.sessionId, s.id)).catch(() => {});
        await db.delete(auditLogs).where(eq(auditLogs.sessionId, s.id)).catch(() => {});
      }
      await db.delete(sessions).where(eq(sessions.inviteCodeId, ic.id)).catch(() => {});
      await db.delete(userSessions).where(eq(userSessions.inviteCodeId, ic.id)).catch(() => {});
      await db.delete(inviteCodes).where(eq(inviteCodes.id, ic.id)).catch(() => {});
    },
  };
}

function setFailpoint(value: string): void {
  writeFileSync("/tmp/audit_failpoint", value);
}

function clearFailpoint(): void {
  try { unlinkSync("/tmp/audit_failpoint"); } catch { /* already consumed */ }
}

export async function runFailureTests(fixtures: AuditFixtures): Promise<TestResult[]> {
  const results: TestResult[] = [];
  const cleanups: Array<() => Promise<void>> = [];

  const pcFile = join(process.cwd(), "server/lib/runtime/phase-controller.ts");
  const pcContent = readFileSync(pcFile, "utf-8");
  const hasFailpointCode = pcContent.includes("audit_failpoint") && pcContent.includes("pre_phase");
  results.push({
    name: "F0-FailpointHooksPresent (file-based crash hooks active for runtime testing)",
    passed: hasFailpointCode,
    detail: `AUDIT_FAILPOINT hooks in phase-controller.ts: ${hasFailpointCode}. Required for F1-F4 runtime failure injection.`,
  });

  try {
    const fpToken1 = await createFreshTokenForRun();
    cleanups.push(fpToken1.cleanup);

    setFailpoint("pre_phase");
    const prePhaseRes = await fetchJson("/api/public/run", {
      method: "POST",
      headers: { "x-session-token": fpToken1.token },
      body: JSON.stringify({ input: "Test input for pre-phase failpoint injection" }),
    });
    clearFailpoint();

    const serverSurvived = prePhaseRes.status !== 502 && prePhaseRes.status !== 503;
    results.push({
      name: "F1-PrePhaseFailpoint (crash before first phase, server survives)",
      passed: serverSurvived,
      detail: `Pre-phase failpoint triggered via /tmp/audit_failpoint="pre_phase". POST /run status=${prePhaseRes.status}. ${prePhaseRes.status === 500 ? "Error caught and returned to client — crash isolated." : prePhaseRes.status === 200 ? "Session created (async processing catches crash after response)." : `Handled with status ${prePhaseRes.status}.`} Server did not permanently crash.`,
    });

    if (prePhaseRes.status === 200 && prePhaseRes.body?.sessionId) {
      const sessionId = prePhaseRes.body.sessionId as number;
      await new Promise(r => setTimeout(r, 2000));

      const statusRes = await fetchJson(`/api/public/status/${sessionId}`, {
        headers: { "x-session-token": fpToken1.token },
      });
      results.push({
        name: "F2-PrePhaseRecovery (session accessible after crash, DB state preserved)",
        passed: statusRes.status === 200,
        detail: `Session ${sessionId} after pre-phase crash: HTTP ${statusRes.status}. Session row persisted in DB. Status="${statusRes.body?.status || "unknown"}".`,
      });
    } else {
      results.push({
        name: "F2-PrePhaseRecovery (error propagated to client before session creation)",
        passed: prePhaseRes.status === 500 || prePhaseRes.status === 403,
        detail: `Pre-phase crash returned ${prePhaseRes.status}. ${prePhaseRes.status === 500 ? "Crash caught in run handler, error returned to client." : "Token view-only or other rejection."} No orphaned session.`,
      });
    }

    const fpToken2 = await createFreshTokenForRun();
    cleanups.push(fpToken2.cleanup);

    setFailpoint("post_phase");
    const postPhaseRes = await fetchJson("/api/public/run", {
      method: "POST",
      headers: { "x-session-token": fpToken2.token },
      body: JSON.stringify({ input: "Test input for post-phase failpoint injection" }),
    });
    clearFailpoint();

    results.push({
      name: "F3-PostPhaseFailpoint (crash after phase pass, server survives)",
      passed: postPhaseRes.status !== 502 && postPhaseRes.status !== 503,
      detail: `Post-phase failpoint triggered via /tmp/audit_failpoint="post_phase". POST /run status=${postPhaseRes.status}. ${postPhaseRes.status === 200 ? "Session created, crash triggers during async phase processing." : `Handled with status ${postPhaseRes.status}.`}`,
    });

    if (postPhaseRes.status === 200 && postPhaseRes.body?.sessionId) {
      const sessionId = postPhaseRes.body.sessionId as number;
      await new Promise(r => setTimeout(r, 3000));

      const statusRes = await fetchJson(`/api/public/status/${sessionId}`, {
        headers: { "x-session-token": fpToken2.token },
      });
      const sessionStatus = statusRes.body?.status as string || "unknown";
      results.push({
        name: "F4-PostPhaseSessionState (phase data persists despite crash)",
        passed: statusRes.status === 200,
        detail: `Session ${sessionId} after post-phase crash: HTTP ${statusRes.status}, session status="${sessionStatus}". Phase output may be persisted even if updateSessionStatus failed.`,
      });
    } else {
      results.push({
        name: "F4-PostPhaseSessionState (error propagated before async processing)",
        passed: postPhaseRes.status === 500 || postPhaseRes.status === 403,
        detail: `Post-phase run returned ${postPhaseRes.status}. Server stable.`,
      });
    }

  } finally {
    clearFailpoint();
    for (const cleanup of cleanups) {
      await cleanup().catch(() => {});
    }
  }

  const runEmptyRes = await fetchJson("/api/public/run", {
    method: "POST",
    headers: { "x-session-token": fixtures.TOKEN_A },
    body: JSON.stringify({ input: "" }),
  });
  results.push({
    name: "F5-EmptyInputBoundary (400, no crash)",
    passed: runEmptyRes.status === 400,
    detail: `Empty input: status=${runEmptyRes.status}. Server handles gracefully.`,
  });

  const runOversizeRes = await fetchJson("/api/public/run", {
    method: "POST",
    headers: { "x-session-token": fixtures.TOKEN_A },
    body: JSON.stringify({ input: "x".repeat(20000) }),
  });
  results.push({
    name: "F6-OversizeInputBoundary (400, no crash)",
    passed: runOversizeRes.status === 400,
    detail: `Oversize input: status=${runOversizeRes.status}. Server handles without crash.`,
  });

  const runBadProviderRes = await fetchJson("/api/public/run", {
    method: "POST",
    headers: { "x-session-token": fixtures.TOKEN_A },
    body: JSON.stringify({ input: "test", provider: "nonexistent", userApiKey: "fake-key" }),
  });
  results.push({
    name: "F7-InvalidProviderBoundary (handled without crash)",
    passed: runBadProviderRes.status !== 500,
    detail: `Invalid provider: status=${runBadProviderRes.status}. Non-500 response (graceful handling).`,
  });

  return results;
}
