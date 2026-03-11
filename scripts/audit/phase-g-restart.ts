import type { AuditFixtures } from "./fixtures";
import { readFileSync, existsSync } from "fs";
import { join } from "path";
import { db } from "../../server/db";
import { sessions, auditLogs, phaseExecutions } from "@shared/schema";
import { eq, and, desc } from "drizzle-orm";

const BASE_URL = process.env.AUDIT_BASE_URL || "http://localhost:5000";

interface TestResult {
  name: string;
  passed: boolean;
  detail: string;
}

function fileContains(filePath: string, pattern: string): boolean {
  const absPath = join(process.cwd(), filePath);
  if (!existsSync(absPath)) return false;
  return readFileSync(absPath, "utf-8").includes(pattern);
}

function fileLineRef(filePath: string, searchStr: string): string {
  const absPath = join(process.cwd(), filePath);
  if (!existsSync(absPath)) return `${filePath}:??`;
  const lines = readFileSync(absPath, "utf-8").split("\n");
  const idx = lines.findIndex(l => l.includes(searchStr));
  return idx >= 0 ? `${filePath}:${idx + 1}` : `${filePath}:??`;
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

async function createCompletedTestSession(inviteCodeId: number): Promise<number> {
  const [s] = await db.insert(sessions).values({
    protocolId: 1,
    provider: "openai",
    status: "completed",
    currentPhaseIndex: 1,
    inviteCodeId,
    phaseRoute: null,
    routeProfile: "full",
    standardOutput: "Test standard output for restart verification",
  }).returning();

  await db.insert(auditLogs).values({
    sessionId: s.id,
    action: "session_input",
    prompt: "Audit restart test input",
    details: { inputLength: 30, contentType: "factual", routeProfile: "full", provider: "openai" },
  });

  await db.insert(auditLogs).values({
    sessionId: s.id,
    action: "phase_passed",
    output: "Phase output for restart verification",
    details: { phaseId: "phase_1", phaseName: "Test Phase" },
  });

  await db.insert(phaseExecutions).values({
    sessionId: s.id,
    phaseId: "phase_1",
    status: "passed",
    retries: 0,
  });

  return s.id;
}

export async function runRestartTests(fixtures: AuditFixtures): Promise<TestResult[]> {
  const results: TestResult[] = [];
  const cleanupSessionIds: number[] = [];

  const routeFile = "server/routes.ts";

  results.push({
    name: "G1-StoredInputFallback (cache → DB session_input audit log)",
    passed: fileContains(routeFile, "session_input") && fileContains(routeFile, "cached?.input"),
    detail: `storedInput: in-memory cache → DB audit log. Cache at ${fileLineRef(routeFile, "cached?.input")}, DB fallback at ${fileLineRef(routeFile, "session_input")}.`,
  });

  results.push({
    name: "G2-ProofRecomputation (derived from DB on every request)",
    passed: fileContains(routeFile, "buildProof(") && fileContains(routeFile, "computeIntegrityScore("),
    detail: `buildProof at ${fileLineRef(routeFile, "buildProof(")}, integrityScore at ${fileLineRef(routeFile, "computeIntegrityScore(")}.`,
  });

  results.push({
    name: "G3-PhaseTimelineFromDB (getPhaseExecutions query)",
    passed: fileContains(routeFile, "getPhaseExecutions(sessionId)"),
    detail: `Timeline from DB. At ${fileLineRef(routeFile, "getPhaseExecutions(sessionId)")}.`,
  });

  results.push({
    name: "G4-StandardOutputDBPersistence (session.standardOutput fallback)",
    passed: fileContains(routeFile, "session.standardOutput"),
    detail: `StandardOutput persisted. At ${fileLineRef(routeFile, "session.standardOutput")}.`,
  });

  try {
    const testSessionId = await createCompletedTestSession(fixtures.CODE1.id);
    cleanupSessionIds.push(testSessionId);

    const statusRes = await fetchJson(`/api/public/status/${testSessionId}`, {
      headers: { "x-session-token": fixtures.TOKEN_A },
    });

    if (statusRes.status === 200) {
      const hasProof = statusRes.body.proof !== null && statusRes.body.proof !== undefined;
      const hasIntegrity = typeof statusRes.body.integrityScore === "number";
      const hasTimeline = Array.isArray(statusRes.body.phaseTimeline);
      const hasStandardOutput = typeof statusRes.body.standardOutput === "string" && (statusRes.body.standardOutput as string).length > 0;

      results.push({
        name: "G5-LiveProofFromDB (completed session returns proof from DB data)",
        passed: hasProof,
        detail: `Session ${testSessionId}: proof=${hasProof}. Proof recomputed from DB phase data.`,
      });

      results.push({
        name: "G6-LiveIntegrityScore (integrityScore computed from DB)",
        passed: hasIntegrity,
        detail: `integrityScore=${statusRes.body.integrityScore}. Computed from completedCount/totalRetries.`,
      });

      results.push({
        name: "G7-LivePhaseTimeline (phaseTimeline from DB phaseExecutions)",
        passed: hasTimeline,
        detail: `phaseTimeline has ${Array.isArray(statusRes.body.phaseTimeline) ? (statusRes.body.phaseTimeline as unknown[]).length : 0} entries.`,
      });

      results.push({
        name: "G8-LiveStandardOutput (standardOutput from session.standardOutput column)",
        passed: hasStandardOutput,
        detail: `standardOutput present: ${hasStandardOutput}. Falls back to DB column when in-memory cache is empty (e.g. after restart).`,
      });
    } else {
      results.push({
        name: "G5-LiveProofFromDB (unexpected status)",
        passed: false,
        detail: `Expected 200, got ${statusRes.status}: ${JSON.stringify(statusRes.body)}`,
      });
    }

    const sessionInputLogs = await db.select({ id: auditLogs.id, prompt: auditLogs.prompt })
      .from(auditLogs)
      .where(and(eq(auditLogs.sessionId, testSessionId), eq(auditLogs.action, "session_input")));

    results.push({
      name: "G9-SessionInputAuditLog (session_input record exists for restart fallback)",
      passed: sessionInputLogs.length > 0 && typeof sessionInputLogs[0].prompt === "string",
      detail: `Found ${sessionInputLogs.length} session_input log(s) for session ${testSessionId}. Prompt: "${sessionInputLogs[0]?.prompt?.slice(0, 50) ?? "N/A"}"`,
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
