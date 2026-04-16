/**
 * Task #686 — Automated tests for the clarification pause flow
 *
 * Coverage:
 *  C1: evaluateConfidence mock returns Low when mocked — verifies mock contract
 *  C2: finalizeSession trigger path — when evaluateConfidence returns Low on a
 *      session with standardOutput > 50 chars, the session becomes
 *      awaiting_clarification with question and deadline set
 *  C3: setSessionClarification storage round-trip (including clear)
 *  C4: POST /api/sessions/:id/clarify resets status back to in_progress
 *  C5: POST /api/sessions/:id/clarify rejects non-awaiting-clarification sessions
 *  C6: POST /api/sessions/:id/clarify rejects unauthorized requests (403)
 *  C7: runClarificationWatchdogTick() auto-resumes overdue sessions
 *  C8: Watchdog deduplication guard — skips already-handled sessions
 */

import { vi, describe, it, expect, beforeAll, afterAll } from "vitest";
import express from "express";
import { createServer, type Server } from "http";
import supertest from "supertest";
import { registerRoutes, runClarificationWatchdogTick } from "../routes";
import { storage } from "../storage";

// ── Mocks ─────────────────────────────────────────────────────────────────────
// Prevent real LLM calls in all tests.
vi.mock("../lib/runtime/providers", () => ({
  callModel: vi.fn().mockResolvedValue({
    output: "What specific outcome are you trying to achieve with this decision?",
    usage: { prompt_tokens: 50, completion_tokens: 20, total_tokens: 70 },
  }),
  resolveAdminApiKey: vi.fn(),
  getAdminIntegratedProviders: vi.fn(() => []),
}));

// Mock evaluateConfidence to always return Low — tests the real trigger path without LLM.
vi.mock("../lib/runtime/confidence-evaluator", () => ({
  evaluateConfidence: vi.fn().mockResolvedValue({
    level: "Low",
    justification: "Input is vague and lacks essential context for a reliable analysis.",
    uncertaintySection: "WHERE THIS ANALYSIS MAY BE WRONG\n\nAssumptions:\n- Input is complete",
    assumptions: ["The input context has been interpreted correctly"],
    unknowns: ["Whether external factors affect the conclusion"],
    failurePoints: ["Conclusions may not generalize beyond the stated context"],
  }),
}));

// Mock phase-controller so the watchdog IIFE does not re-run finalizeSession
// and race against the status assertion in C7 tests. The watchdog calls
// finalizeSession via a dynamic import — this mock intercepts it.
// C2 tests that need the real finalizeSession import it via vi.importActual below.
vi.mock("../lib/runtime/phase-controller", () => ({
  finalizeSession: vi.fn().mockResolvedValue({ ecpeSummary: null }),
  runPhase: vi.fn().mockResolvedValue(undefined),
}));

// ── Server setup ──────────────────────────────────────────────────────────────

let server: Server;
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

  const protocol = await storage.createProtocol({
    name: `Clarification Pause Test Protocol ${Date.now()}`,
    version: "1.0",
    description: "Protocol for clarification pause tests",
    definition: { phases: [{ id: "phase_1", name: "Analysis Phase" }] },
  });
  testProtocolId = protocol.id;
}, 30000);

afterAll(async () => {
  if (server) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

// ── Helper: create a session linked to an invite code so we have a valid token ──
async function makeAuthedSession(): Promise<{
  sessionId: number;
  token: string;
}> {
  const invite = await storage.createInviteCode(
    `Clarification Test ${Date.now()}`,
    5,
  );
  const redeemed = await storage.redeemInviteCode(invite.code);
  if (!redeemed || !redeemed.token) {
    throw new Error("Failed to redeem invite code for test");
  }

  const session = await storage.createSession({
    protocolId: testProtocolId,
    provider: "openai",
    status: "in_progress",
    inviteCodeId: invite.id,
  });

  return { sessionId: session.id, token: redeemed.token };
}

// ── C1: evaluateConfidence mock returns Low ───────────────────────────────────

describe("C1 — evaluateConfidence mock returns Low confidence", () => {
  it("mock resolves with level=Low and populated fields", async () => {
    const { evaluateConfidence } = await import(
      "../lib/runtime/confidence-evaluator"
    );
    const result = await evaluateConfidence("some protocol output text that is long enough to test", "vague input");
    expect(result.level).toBe("Low");
    expect(typeof result.justification).toBe("string");
    expect(result.justification.length).toBeGreaterThan(0);
    expect(Array.isArray(result.assumptions)).toBe(true);
    expect(Array.isArray(result.unknowns)).toBe(true);
    expect(Array.isArray(result.failurePoints)).toBe(true);
  });
});

// ── C2: finalizeSession trigger path → awaiting_clarification ────────────────

describe("C2 — finalizeSession trigger path: Low confidence → awaiting_clarification", () => {
  it("session becomes awaiting_clarification when evaluateConfidence returns Low on long standardOutput", async () => {
    // Use the real finalizeSession (vi.importActual bypasses the phase-controller mock).
    const { finalizeSession: realFinalizeSession } = await vi.importActual<typeof import("../lib/runtime/phase-controller")>("../lib/runtime/phase-controller");

    // Set up a session with standardOutput > 50 chars and no phase route
    // so the hard phase gate passes (totalRoutePhases = 0 skips the gate).
    const session = await storage.createSession({
      protocolId: testProtocolId,
      provider: "openai",
      status: "in_progress",
    });

    // Set standardOutput to a string > 50 chars so the clarification check activates.
    const longOutput = "This is a sufficiently long baseline output that meets the minimum length requirement for the clarification confidence check to run. It contains enough text to be considered valid by the system.";
    await storage.updateSessionStandardOutput(session.id, longOutput);

    // Ensure phaseRoute is empty so the hard phase gate is a no-op (totalRoutePhases = 0).
    await storage.updateSessionPhaseRoute(session.id, []);

    const preFinalizeSession = await storage.getSession(session.id);
    expect(preFinalizeSession!.status).toBe("in_progress");
    expect(preFinalizeSession!.clarificationQuestion).toBeNull();

    // Call the real finalizeSession — evaluateConfidence and callModel are mocked.
    const result = await realFinalizeSession(session.id, "my vague input");

    // When the clarification pause fires, finalizeSession returns { ecpeSummary: null }
    // and sets the session to awaiting_clarification.
    expect(result.ecpeSummary).toBeNull();

    const updated = await storage.getSession(session.id);
    expect(updated).toBeDefined();
    expect(updated!.status).toBe("awaiting_clarification");
    expect(updated!.clarificationQuestion).toBeDefined();
    expect(typeof updated!.clarificationQuestion).toBe("string");
    expect((updated!.clarificationQuestion as string).length).toBeGreaterThan(10);
    expect(updated!.clarificationDeadline).toBeDefined();
    expect(new Date(updated!.clarificationDeadline!).getTime()).toBeGreaterThan(Date.now());
  });

  it("second call to finalizeSession with clarificationQuestion already set skips the pause check", async () => {
    // Use the real finalizeSession for this trigger-path test.
    const { finalizeSession: realFinalizeSession } = await vi.importActual<typeof import("../lib/runtime/phase-controller")>("../lib/runtime/phase-controller");

    const session = await storage.createSession({
      protocolId: testProtocolId,
      provider: "openai",
      status: "in_progress",
    });
    const longOutput = "This is a sufficiently long baseline output that meets the minimum length requirement for the clarification confidence check to run on this session.";
    await storage.updateSessionStandardOutput(session.id, longOutput);
    await storage.updateSessionPhaseRoute(session.id, []);

    // Simulate a session that already has a clarification question set
    // (the "re-entry guard" at the top of the clarification block).
    const existingQuestion = "What is the core decision you need to make?";
    const deadline = new Date(Date.now() + 5 * 60 * 1000);
    await storage.setSessionClarification(session.id, existingQuestion, deadline);

    // Status is awaiting_clarification — set it to in_progress to simulate resume.
    await storage.updateSessionStatus(session.id, "in_progress", -1);

    const sessionAfterResume = await storage.getSession(session.id);
    // clarificationQuestion should still be set from the first pause
    expect(sessionAfterResume!.clarificationQuestion).toBe(existingQuestion);

    // On resume, finalizeSession should skip the clarification block because
    // clarificationQuestion is already set — avoiding an infinite pause loop.
    const result = await realFinalizeSession(session.id, "my vague input");
    // The function proceeds past the clarification check and may fail/complete
    // normally (not pause again). ecpeSummary being null here is fine as long
    // as status is NOT awaiting_clarification.
    const post = await storage.getSession(session.id);
    expect(post!.status).not.toBe("awaiting_clarification");
  });
});

// ── C3: Storage round-trip for setSessionClarification ───────────────────────

describe("C3 — setSessionClarification storage round-trip", () => {
  it("sets status to awaiting_clarification with question and deadline", async () => {
    const session = await storage.createSession({
      protocolId: testProtocolId,
      provider: "openai",
      status: "in_progress",
    });

    const question = "What specific outcome are you trying to achieve?";
    const deadline = new Date(Date.now() + 5 * 60 * 1000);
    await storage.setSessionClarification(session.id, question, deadline);

    const updated = await storage.getSession(session.id);
    expect(updated!.status).toBe("awaiting_clarification");
    expect(updated!.clarificationQuestion).toBe(question);
    expect(new Date(updated!.clarificationDeadline!).getTime()).toBeGreaterThan(Date.now());
  });

  it("clearing fields sets question and deadline to null", async () => {
    const session = await storage.createSession({
      protocolId: testProtocolId,
      provider: "openai",
      status: "in_progress",
    });
    await storage.setSessionClarification(session.id, "A question?", new Date(Date.now() + 5 * 60 * 1000));
    await storage.setSessionClarification(session.id, null, null);

    const cleared = await storage.getSession(session.id);
    expect(cleared!.clarificationQuestion).toBeNull();
    expect(cleared!.clarificationDeadline).toBeNull();
  });
});

// ── C4: POST /api/sessions/:id/clarify → status resets to in_progress ─────────

describe("C4 — POST /api/sessions/:id/clarify resets status to in_progress", () => {
  it("answering transitions status back to in_progress immediately", async () => {
    const { sessionId, token } = await makeAuthedSession();

    const question = "What is your primary goal for this decision?";
    await storage.setSessionClarification(sessionId, question, new Date(Date.now() + 5 * 60 * 1000));

    const pre = await storage.getSession(sessionId);
    expect(pre!.status).toBe("awaiting_clarification");

    const res = await supertest(server)
      .post(`/api/sessions/${sessionId}/clarify`)
      .set("x-session-token", token)
      .send({ answer: "My primary goal is to reduce operational costs by 20%." });

    expect(res.status).toBe(200);
    expect(res.body.started).toBe(true);
    expect(res.body.sessionId).toBe(sessionId);
    expect(res.body.skipped).toBe(false);

    const post = await storage.getSession(sessionId);
    expect(post!.status).toBe("in_progress");
  });

  it("skipping (empty answer) also transitions status to in_progress", async () => {
    const { sessionId, token } = await makeAuthedSession();
    await storage.setSessionClarification(sessionId, "What constraints apply?", new Date(Date.now() + 5 * 60 * 1000));

    const res = await supertest(server)
      .post(`/api/sessions/${sessionId}/clarify`)
      .set("x-session-token", token)
      .send({ answer: "" });

    expect(res.status).toBe(200);
    expect(res.body.started).toBe(true);
    expect(res.body.skipped).toBe(true);

    const post = await storage.getSession(sessionId);
    expect(post!.status).toBe("in_progress");
  });

  it("clarification_answer audit log is created with correct question and answer", async () => {
    const { sessionId, token } = await makeAuthedSession();
    const question = "Who are the primary stakeholders?";
    await storage.setSessionClarification(sessionId, question, new Date(Date.now() + 5 * 60 * 1000));

    await supertest(server)
      .post(`/api/sessions/${sessionId}/clarify`)
      .set("x-session-token", token)
      .send({ answer: "The stakeholders are the finance and operations teams." });

    const logs = await storage.getAuditLogs(sessionId);
    const answerLog = logs.find((l) => l.action === "clarification_answer");
    expect(answerLog).toBeDefined();
    expect((answerLog!.details as Record<string, unknown>).question).toBe(question);
    expect((answerLog!.details as Record<string, unknown>).answer).toBe(
      "The stakeholders are the finance and operations teams.",
    );
  });
});

// ── C5: POST /api/sessions/:id/clarify rejects non-awaiting sessions ──────────

describe("C5 — Clarify endpoint rejects sessions not awaiting clarification", () => {
  it("returns 400 when session status is in_progress", async () => {
    const { sessionId, token } = await makeAuthedSession();

    const res = await supertest(server)
      .post(`/api/sessions/${sessionId}/clarify`)
      .set("x-session-token", token)
      .send({ answer: "Some answer" });

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/not awaiting clarification/i);
  });

  it("returns 404 for a non-existent session ID", async () => {
    const invite = await storage.createInviteCode(`Ghost Test ${Date.now()}`, 2);
    const redeemed = await storage.redeemInviteCode(invite.code);

    const res = await supertest(server)
      .post("/api/sessions/9999999/clarify")
      .set("x-session-token", redeemed!.token)
      .send({ answer: "answer" });

    expect([404, 403]).toContain(res.status);
  });
});

// ── C6: Unauthorized requests are rejected ─────────────────────────────────────

describe("C6 — Clarify endpoint rejects unauthorized requests", () => {
  it("returns 403 when no session token is provided", async () => {
    const session = await storage.createSession({
      protocolId: testProtocolId,
      provider: "openai",
      status: "in_progress",
    });
    await storage.setSessionClarification(session.id, "Unauthorized test question?", new Date(Date.now() + 5 * 60 * 1000));

    const res = await supertest(server)
      .post(`/api/sessions/${session.id}/clarify`)
      .send({ answer: "An answer without auth" });

    expect(res.status).toBe(403);
  });

  it("returns 403 when token belongs to a different invite code than the session", async () => {
    const inviteA = await storage.createInviteCode(`Auth InviteA ${Date.now()}`, 2);
    const sessionA = await storage.createSession({
      protocolId: testProtocolId,
      provider: "openai",
      status: "in_progress",
      inviteCodeId: inviteA.id,
    });
    await storage.setSessionClarification(sessionA.id, "Cross-invite question?", new Date(Date.now() + 5 * 60 * 1000));

    const inviteB = await storage.createInviteCode(`Auth InviteB ${Date.now()}`, 2);
    const redeemedB = await storage.redeemInviteCode(inviteB.code);

    const res = await supertest(server)
      .post(`/api/sessions/${sessionA.id}/clarify`)
      .set("x-session-token", redeemedB!.token)
      .send({ answer: "Unauthorized attempt" });

    expect(res.status).toBe(403);
  });
});

// ── C7: runClarificationWatchdogTick auto-resumes overdue sessions ─────────────

describe("C7 — runClarificationWatchdogTick() auto-resumes overdue sessions", () => {
  it("transitions an overdue awaiting_clarification session to in_progress", async () => {
    const session = await storage.createSession({
      protocolId: testProtocolId,
      provider: "openai",
      status: "in_progress",
    });

    const expiredDeadline = new Date(Date.now() - 60 * 1000);
    await storage.setSessionClarification(
      session.id,
      "What is the intended scope of this decision?",
      expiredDeadline,
    );

    const pre = await storage.getSession(session.id);
    expect(pre!.status).toBe("awaiting_clarification");
    expect(new Date(pre!.clarificationDeadline!).getTime()).toBeLessThan(Date.now());

    const result = await runClarificationWatchdogTick();
    expect(result.processed).toBeGreaterThanOrEqual(1);

    // The watchdog synchronously updates status to in_progress, then fires an
    // async IIFE (finalizeSession) that may transition to another state. Assert
    // the session has left awaiting_clarification — the key invariant.
    const post = await storage.getSession(session.id);
    expect(post!.status).not.toBe("awaiting_clarification");
  });

  it("writes a clarification_answer audit log with timeout marker", async () => {
    const session = await storage.createSession({
      protocolId: testProtocolId,
      provider: "openai",
      status: "in_progress",
    });

    const question = "Which stakeholder group has final authority?";
    const expiredDeadline = new Date(Date.now() - 90 * 1000);
    await storage.setSessionClarification(session.id, question, expiredDeadline);

    await runClarificationWatchdogTick();

    const logs = await storage.getAuditLogs(session.id);
    const timeoutLog = logs.find((l) => l.action === "clarification_answer");
    expect(timeoutLog).toBeDefined();
    expect((timeoutLog!.details as Record<string, unknown>).answer).toBe(
      "(timeout — auto-resumed)",
    );
    expect((timeoutLog!.details as Record<string, unknown>).question).toBe(question);
  });
});

// ── C8: Watchdog deduplication guard ─────────────────────────────────────────

describe("C8 — Watchdog deduplication guard skips already-handled sessions", () => {
  it("skips a session whose clarification_answer log was already written (audit log guard)", async () => {
    // Create an overdue awaiting_clarification session.
    const session = await storage.createSession({
      protocolId: testProtocolId,
      provider: "openai",
      status: "in_progress",
    });

    const question = "What is the timeline for this decision?";
    const expiredDeadline = new Date(Date.now() - 30 * 1000);
    await storage.setSessionClarification(session.id, question, expiredDeadline);

    // The session is still in awaiting_clarification, but a clarification_answer log
    // already exists — simulating the race where the endpoint wrote the log but the
    // status update hasn't arrived yet (audit log secondary guard).
    await storage.createAuditLog({
      sessionId: session.id,
      action: "clarification_answer",
      details: { question, answer: "(endpoint handled)", answeredAt: Date.now() },
    });

    const result = await runClarificationWatchdogTick();

    // The session must be skipped — audit log guard fires.
    expect(result.skipped).toBeGreaterThanOrEqual(1);

    // Only one clarification_answer log — no duplicate from the watchdog.
    const logs = await storage.getAuditLogs(session.id);
    const answerLogs = logs.filter((l) => l.action === "clarification_answer");
    expect(answerLogs).toHaveLength(1);
  });

  it("does not write duplicate clarification_answer logs when watchdog runs twice on the same session", async () => {
    // Create an overdue session and let the watchdog process it once.
    const session = await storage.createSession({
      protocolId: testProtocolId,
      provider: "openai",
      status: "in_progress",
    });

    const expiredDeadline = new Date(Date.now() - 45 * 1000);
    await storage.setSessionClarification(
      session.id,
      "What resources are available for this decision?",
      expiredDeadline,
    );

    // First tick — processes the session.
    await runClarificationWatchdogTick();

    // After the first tick the session has left awaiting_clarification.
    // The async IIFE (finalizeSession) may transition it further; any non-
    // awaiting_clarification state is acceptable here.
    const postFirstTick = await storage.getSession(session.id);
    expect(postFirstTick!.status).not.toBe("awaiting_clarification");

    const logsAfterFirst = await storage.getAuditLogs(session.id);
    const firstAnswerLogs = logsAfterFirst.filter((l) => l.action === "clarification_answer");
    expect(firstAnswerLogs).toHaveLength(1);

    // Second tick — session is no longer awaiting_clarification, so it's
    // not even selected by the watchdog query.
    await runClarificationWatchdogTick();

    const logsAfterSecond = await storage.getAuditLogs(session.id);
    const secondAnswerLogs = logsAfterSecond.filter((l) => l.action === "clarification_answer");

    // Still exactly one clarification_answer log — no duplicate.
    expect(secondAnswerLogs).toHaveLength(1);
  });
});
