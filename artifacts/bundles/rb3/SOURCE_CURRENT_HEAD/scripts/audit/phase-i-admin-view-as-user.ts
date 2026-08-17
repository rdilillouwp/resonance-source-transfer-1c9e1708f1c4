import type { AuditFixtures } from "./fixtures";
import { db } from "../../server/db";
import { sessions, phaseExecutions, auditLogs, userSessions } from "@shared/schema";
import { eq } from "drizzle-orm";

const BASE_URL = process.env.AUDIT_BASE_URL || "http://localhost:5000";

interface TestResult {
  name: string;
  passed: boolean;
  detail: string;
}

async function fetchJson(
  path: string,
  options: RequestInit = {},
): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await fetch(`${BASE_URL}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...((options.headers as Record<string, string>) || {}),
    },
  });
  const text = await res.text();
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(text) as Record<string, unknown>;
  } catch {
    body = { raw: text };
  }
  return { status: res.status, body };
}

async function getUserSessionId(token: string): Promise<number | null> {
  const [us] = await db
    .select({ id: userSessions.id })
    .from(userSessions)
    .where(eq(userSessions.sessionToken, token));
  return us?.id ?? null;
}

async function createCompletedSession(
  inviteCodeId: number,
  userSessionId: number | null,
): Promise<number> {
  const vals = {
    protocolId: 1,
    provider: "openai" as const,
    status: "completed" as const,
    currentPhaseIndex: 3,
    inviteCodeId,
    phaseRoute: null,
    routeProfile: "full" as const,
    standardOutput: "Baseline AI response for view-as-user test.",
    protocolOutput:
      "[[PROTOCOL_BRIEF]]\nSummary: Admin view as user integration test.\n[[/PROTOCOL_BRIEF]]\n\nDetailed analysis follows here.",
    integrityScore: 85,
    completedCount: 3,
    routePhaseCount: 3,
    totalRetries: 0,
    outputStatus: "delivered" as const,
    ...(userSessionId ? { userSessionId } : {}),
  };

  const [s] = await db.insert(sessions).values(vals).returning();
  return s.id;
}

async function cleanupSession(id: number): Promise<void> {
  await db
    .delete(phaseExecutions)
    .where(eq(phaseExecutions.sessionId, id))
    .catch(() => {});
  await db
    .delete(auditLogs)
    .where(eq(auditLogs.sessionId, id))
    .catch(() => {});
  await db.delete(sessions).where(eq(sessions.id, id)).catch(() => {});
}

export async function runAdminViewAsUserTests(
  fixtures: AuditFixtures,
): Promise<TestResult[]> {
  const results: TestResult[] = [];
  const cleanupIds: number[] = [];

  try {
    const userSessionId = await getUserSessionId(fixtures.TOKEN_A);

    const sessionId = await createCompletedSession(fixtures.CODE1.id, userSessionId);
    cleanupIds.push(sessionId);

    const userHeaders = { "x-session-token": fixtures.TOKEN_A };

    const userRes = await fetchJson(`/api/public/session/${sessionId}/view`, {
      headers: userHeaders,
    });
    results.push({
      name: "User owning session can fetch session view",
      passed: userRes.status === 200,
      detail: `status=${userRes.status}`,
    });

    results.push({
      name: "User view does not expose isAdmin=true",
      passed: userRes.status === 200 && userRes.body.isAdmin !== true,
      detail: `isAdmin=${userRes.body.isAdmin}`,
    });

    const publicRes = await fetchJson(
      `/api/public/session/${sessionId}/view?forcePublic=true`,
      { headers: userHeaders },
    );
    results.push({
      name: "forcePublic=true with non-admin user still returns session data",
      passed: publicRes.status === 200,
      detail: `status=${publicRes.status}`,
    });

    results.push({
      name: "forcePublic=true with non-admin user does not gain isAdmin=true",
      passed: publicRes.status === 200 && publicRes.body.isAdmin !== true,
      detail: `isAdmin=${publicRes.body.isAdmin}`,
    });

    if (userRes.status === 200 && publicRes.status === 200) {
      const sharedFields = [
        "sessionId",
        "status",
        "outputStatus",
        "routeProfile",
        "integrityScore",
        "completedCount",
        "routePhaseCount",
        "totalRetries",
      ];
      const mismatches: string[] = [];
      for (const key of sharedFields) {
        const uVal = JSON.stringify(userRes.body[key]);
        const pVal = JSON.stringify(publicRes.body[key]);
        if (uVal !== pVal) {
          mismatches.push(`${key}: user=${uVal} forcePublic=${pVal}`);
        }
      }
      results.push({
        name: "forcePublic=true output matches regular user view for shared fields",
        passed: mismatches.length === 0,
        detail:
          mismatches.length === 0
            ? `All ${sharedFields.length} shared fields match`
            : `Mismatches: ${mismatches.join("; ")}`,
      });
    } else {
      results.push({
        name: "forcePublic=true output matches regular user view for shared fields",
        passed: false,
        detail: `Could not compare — user=${userRes.status}, forcePublic=${publicRes.status}`,
      });
    }

    const adminOnlyFields = [
      "phaseExecutions",
      "retryLog",
      "rawPhaseOutputs",
      "internalTrace",
      "adminNotes",
    ];
    const leakedInUser: string[] = [];
    const leakedInForcePublic: string[] = [];
    for (const field of adminOnlyFields) {
      if (userRes.body[field] !== undefined && userRes.body[field] !== null) {
        leakedInUser.push(field);
      }
      if (publicRes.body[field] !== undefined && publicRes.body[field] !== null) {
        leakedInForcePublic.push(field);
      }
    }
    results.push({
      name: "User view does not expose admin-only internal fields",
      passed: leakedInUser.length === 0,
      detail:
        leakedInUser.length === 0
          ? "No admin-only fields exposed to user"
          : `Exposed fields: ${leakedInUser.join(", ")}`,
    });
    results.push({
      name: "forcePublic=true view does not expose admin-only internal fields",
      passed: leakedInForcePublic.length === 0,
      detail:
        leakedInForcePublic.length === 0
          ? "No admin-only fields leaked via forcePublic"
          : `Leaked fields: ${leakedInForcePublic.join(", ")}`,
    });

    const unauthRes = await fetchJson(
      `/api/public/session/${sessionId}/view?forcePublic=true`,
      {},
    );
    results.push({
      name: "Unauthenticated request with forcePublic=true is rejected",
      passed: unauthRes.status === 404 || unauthRes.status === 401,
      detail: `status=${unauthRes.status}`,
    });

    if (userRes.status === 200 && userRes.body.proof) {
      const proof = userRes.body.proof as Record<string, unknown>;
      const noHashesInPublicProof =
        proof.inputHash === undefined && proof.executionHash === undefined;
      results.push({
        name: "User-facing proof does not expose raw hash fields",
        passed: noHashesInPublicProof,
        detail: `inputHash=${proof.inputHash}, executionHash=${proof.executionHash}`,
      });
    }
  } finally {
    for (const id of cleanupIds) {
      await cleanupSession(id);
    }
  }

  return results;
}
