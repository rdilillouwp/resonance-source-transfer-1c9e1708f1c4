/**
 * Task #936 — finalization persists TerminalAssessment atomically.
 *
 * Asserts that calling updateSessionFinalizationStatus writes
 * sessions.terminalAssessment in the same transition, so /status and /view
 * never need to compute it on the fly for sessions completed after this
 * change.
 */
import { describe, it, expect, beforeAll } from "vitest";
import { storage } from "../../server/storage";

describe("Task #936 — updateSessionFinalizationStatus persists terminalAssessment", () => {
  let protocolId: number;

  beforeAll(async () => {
    const protocol = await storage.createProtocol({
      name: "Task936 Persist TerminalAssessment Protocol",
      version: "1.0",
      description: "fixture",
      definition: { phases: [{ id: "phase_1", name: "p1" }] },
    });
    protocolId = protocol.id;
  });

  async function makeSeededSession() {
    const session = await storage.createSession({
      protocolId,
      provider: "openai",
      status: "in_progress",
    });
    // Mark legacy-compatible so CPA-V1 guard allows updateSessionFinalizationStatus
    // calls. This test validates that the legacy writer persists terminalAssessment,
    // not that the CPA path is taken.
    await storage.updateSessionAdaptiveIntelligence(session.id, {
      canonicalPublicationCompatibility: "legacy_or_resumed_session",
    });
    await storage.updateSessionSynthesizedOutput(
      session.id,
      "Synthesized output for the terminal-assessment persistence test. This text is long enough to satisfy any minimum-length guard the storage layer enforces on the synthesized output column when finalizing a session.",
    );
    await storage.updateSessionStandardOutput(
      session.id,
      "Baseline standard output for task #936 fixture — required so the completion-invariant check in storage does not flip the session to degraded for baseline_missing_at_completion.",
    );
    return session.id;
  }

  it("certified/delivered finalization writes terminalAssessment in the same call", async () => {
    const sessionId = await makeSeededSession();
    const before = await storage.getSession(sessionId);
    expect(before?.terminalAssessment).toBeNull();

    await storage.updateSessionFinalizationStatus(sessionId, "certified", "delivered", null);

    const after = await storage.getSession(sessionId);
    expect(after?.terminalAssessment).not.toBeNull();
    const ta = after?.terminalAssessment as Record<string, unknown> | null;
    expect(ta).toBeTruthy();
    // The canonical assessment must include a delivery_tier label string.
    expect(typeof ta?.delivery_tier).toBe("string");
  });

  it("knowledge_gap/withheld finalization also writes terminalAssessment", async () => {
    const sessionId = await makeSeededSession();
    await storage.updateSessionFinalizationStatus(sessionId, "knowledge_gap", "withheld", "test_withheld");

    const after = await storage.getSession(sessionId);
    expect(after?.terminalAssessment).not.toBeNull();
    expect(after?.finalStatus).toBe("knowledge_gap");
    expect(after?.outputStatus).toBe("withheld");
  });

  it("degraded finalization also writes terminalAssessment", async () => {
    const sessionId = await makeSeededSession();
    await storage.updateSessionFinalizationStatus(sessionId, "degraded", "degraded", "test_degraded");

    const after = await storage.getSession(sessionId);
    expect(after?.terminalAssessment).not.toBeNull();
    expect(after?.finalStatus).toBe("degraded");
    expect(after?.outputStatus).toBe("degraded");
  });
});
