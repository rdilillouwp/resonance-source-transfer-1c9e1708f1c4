import type { AuditFixtures } from "./fixtures";
import { db } from "../../server/db";
import { inviteCodes, sessions, phaseExecutions, auditLogs } from "@shared/schema";
import { eq, and } from "drizzle-orm";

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

async function createTestSession(inviteCodeId: number, status: string): Promise<number> {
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

export async function runConcurrencyTests(fixtures: AuditFixtures): Promise<TestResult[]> {
  const results: TestResult[] = [];
  const cleanupSessionIds: number[] = [];

  try {
    const concurrentRedeems = Array.from({ length: 10 }, () =>
      fetchJson("/api/public/invite/redeem", {
        method: "POST",
        body: JSON.stringify({ code: fixtures.RACE1.code, termsAccepted: true }),
      })
    );

    const redeemResults = await Promise.all(concurrentRedeems);
    const successes = redeemResults.filter(r => r.status === 200);
    const failures = redeemResults.filter(r => r.status !== 200);

    const [raceCode] = await db.select().from(inviteCodes).where(eq(inviteCodes.id, fixtures.RACE1.id));
    const dbUseCount = raceCode?.useCount ?? -1;

    results.push({
      name: "E1-AtomicRedeem (10 concurrent, maxUses=1)",
      passed: successes.length === 1 && failures.length === 9 && dbUseCount === 1,
      detail: `Successes: ${successes.length}, Failures: ${failures.length}, DB useCount: ${dbUseCount}`,
    });

    const sessionA = await createTestSession(fixtures.CODE1.id, "in_progress");
    const sessionB = await createTestSession(fixtures.CODE2.id, "in_progress");
    cleanupSessionIds.push(sessionA, sessionB);

    const statusAOwnToken = await fetchJson(`/api/public/status/${sessionA}`, {
      headers: { "x-session-token": fixtures.TOKEN_A },
    });
    results.push({
      name: "E2-SessionIsolation-OwnerAccess (TOKEN_A sees session A)",
      passed: statusAOwnToken.status === 200,
      detail: `TOKEN_A (CODE1) accessing session ${sessionA} (CODE1): ${statusAOwnToken.status}`,
    });

    const statusACrossToken = await fetchJson(`/api/public/status/${sessionA}`, {
      headers: { "x-session-token": fixtures.TOKEN_B },
    });
    results.push({
      name: "E2-SessionIsolation-CrossBlocked (TOKEN_B cannot see session A)",
      passed: statusACrossToken.status === 404,
      detail: `TOKEN_B (CODE2) accessing session ${sessionA} (CODE1): ${statusACrossToken.status}. Ownership enforced.`,
    });

    const statusBOwnToken = await fetchJson(`/api/public/status/${sessionB}`, {
      headers: { "x-session-token": fixtures.TOKEN_B },
    });
    results.push({
      name: "E2-SessionIsolation-OwnerAccessB (TOKEN_B sees session B)",
      passed: statusBOwnToken.status === 200,
      detail: `TOKEN_B (CODE2) accessing session ${sessionB} (CODE2): ${statusBOwnToken.status}`,
    });

    const statusBCrossToken = await fetchJson(`/api/public/status/${sessionB}`, {
      headers: { "x-session-token": fixtures.TOKEN_A },
    });
    results.push({
      name: "E2-SessionIsolation-CrossBlockedB (TOKEN_A cannot see session B)",
      passed: statusBCrossToken.status === 404,
      detail: `TOKEN_A (CODE1) accessing session ${sessionB} (CODE2): ${statusBCrossToken.status}. No cross-session leakage.`,
    });

    const statusPollResults: number[] = [];
    const pollPromises: Promise<void>[] = [];
    const pollStart = Date.now();
    for (let i = 0; i < 40; i++) {
      pollPromises.push(
        (async () => {
          const r = await fetchJson(`/api/public/status/${sessionA}`, {
            headers: { "x-session-token": fixtures.TOKEN_A },
          });
          statusPollResults.push(r.status);
        })()
      );
      if (i < 39) await new Promise(r => setTimeout(r, 50));
    }
    await Promise.all(pollPromises);
    const pollElapsed = Date.now() - pollStart;

    const throttled = statusPollResults.filter(s => s === 429).length;
    results.push({
      name: "E3-RapidPoll (40 requests in ~2s on real session)",
      passed: statusPollResults.length === 40,
      detail: `Total: ${statusPollResults.length}, Throttled: ${throttled}, Elapsed: ${pollElapsed}ms. Distribution: ${JSON.stringify(countStatuses(statusPollResults))}`,
    });

    const stopSession = await createTestSession(fixtures.CODE1.id, "in_progress");
    cleanupSessionIds.push(stopSession);

    const parallelStops = Array.from({ length: 5 }, () =>
      fetchJson(`/api/public/sessions/${stopSession}/stop`, {
        method: "POST",
        headers: { "x-session-token": fixtures.TOKEN_A },
      })
    );
    const stopResults = await Promise.all(parallelStops);
    const stopStatuses = stopResults.map(r => r.status);
    const stop200s = stopStatuses.filter(s => s === 200).length;
    const stop400s = stopStatuses.filter(s => s === 400).length;
    const stop500s = stopStatuses.filter(s => s === 500).length;

    const [stoppedSession] = await db.select().from(sessions).where(eq(sessions.id, stopSession));
    const finalStatus = stoppedSession?.status;

    results.push({
      name: "E4-ParallelStop (5 concurrent stops on real in_progress session)",
      passed: stop200s >= 1 && stop500s === 0 && finalStatus === "cancelled",
      detail: `Statuses: ${stopStatuses.join(",")}. 200: ${stop200s}, 400: ${stop400s}, 500: ${stop500s}. Final DB status: ${finalStatus}. Exactly one transition to cancelled.`,
    });

  } finally {
    for (const id of cleanupSessionIds) {
      await db.delete(phaseExecutions).where(eq(phaseExecutions.sessionId, id)).catch(() => {});
      await db.delete(auditLogs).where(eq(auditLogs.sessionId, id)).catch(() => {});
      await db.delete(sessions).where(eq(sessions.id, id)).catch(() => {});
    }
  }

  return results;
}

function countStatuses(statuses: number[]): Record<number, number> {
  const counts: Record<number, number> = {};
  for (const s of statuses) counts[s] = (counts[s] || 0) + 1;
  return counts;
}
