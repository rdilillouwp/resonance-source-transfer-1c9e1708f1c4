/**
 * Task #1648 — TERMINAL_STATE_TRANSITION_APPLIED audit instrumentation.
 *
 * Verifies that a TERMINAL_STATE_TRANSITION_APPLIED event is emitted to
 * audit_logs for each canonical terminal-write path:
 *
 *   Path 1 — markSessionFailedWithRetry (plain infrastructure failure)
 *   Path 2 — markSessionFailedWithRetry (watchdog-triggered: watchdogInvolved=true)
 *   Path 3 — markSessionFailedWithRetry (orchestration-cap: orchestrationCapInvolved=true)
 *   Path 4 — repairNullPublicationStates (repair scanner: repairInvolved=true)
 *   Path 5 — double-terminalization detection (terminalStateLocked=true)
 *   Path 6 — atomicFinalizeSession normal-completion (finalization.atomic.success)
 *   Path 7 — atomicFinalizeSession synthesized-output-missing failure
 *   Path 8 — payload schema validation
 *
 * The test does NOT mock audit infrastructure — it writes directly to the DB
 * and then queries audit_logs to confirm the event structure.
 *
 * NOTE: persistTerminalOutcome (the V2 finalization gate) is covered by its
 * own integration test suite (finalize-degraded.test.ts, etc.). This suite
 * focuses on the storage-layer terminal write paths and the structural
 * correctness of the emitted payload fields.
 */
import { describe, it, expect, beforeAll } from "vitest";
import { storage } from "../../server/storage";
import { TERMINAL_STATE_TRANSITION_EVENT } from "../../server/lib/runtime/terminal-state-transition-audit";

const EVENT = TERMINAL_STATE_TRANSITION_EVENT;

let protocolId: number;

async function makeSession(opts: { status?: string; publicationState?: string } = {}) {
  const session = await storage.createSession({
    protocolId,
    provider: "openai",
    status: opts.status ?? "in_progress",
  });
  // Tests exercise legacy direct terminal writers (markSessionFailedWithRetry,
  // atomicFinalizeSession, etc.) which are gated by CPA-V1. Mark sessions as
  // legacy-compatible so the guard allows the calls the test is verifying.
  await storage.updateSessionAdaptiveIntelligence(session.id, {
    canonicalPublicationCompatibility: "legacy_or_resumed_session",
  });
  return session;
}

/** Poll audit_logs for a TERMINAL_STATE_TRANSITION_APPLIED event for the given session.
 *  Retries up to maxMs / 50 times at 50ms intervals to tolerate:
 *  - fire-and-forget Promise settling after return
 *  - first-test cold-start DB connection overhead
 *  Default 2000ms budget covers slow initial connections without making the suite flaky. */
async function waitForTransitionEvent(sessionId: number, maxMs = 2000): Promise<Record<string, unknown> | null> {
  const deadline = Date.now() + maxMs;
  while (Date.now() < deadline) {
    const logs = await storage.getAuditLogs(sessionId);
    const ev = logs.find((l) => l.action === EVENT);
    if (ev) return ev.details as Record<string, unknown>;
    await new Promise((r) => setTimeout(r, 50));
  }
  return null;
}

describe("Task #1648 — TERMINAL_STATE_TRANSITION_APPLIED instrumentation", () => {
  beforeAll(async () => {
    const protocol = await storage.createProtocol({
      name: "Task1648 TerminalAudit Protocol",
      version: "1.0",
      description: "fixture for terminal-state-transition audit tests",
      definition: { phases: [{ id: "phase_1", name: "p1" }] },
    });
    protocolId = protocol.id;
  });

  it("Path 1: markSessionFailedWithRetry emits TERMINAL_STATE_TRANSITION_APPLIED with writerPath=storage.markSessionFailedWithRetry", async () => {
    const session = await makeSession();

    const succeeded = await storage.markSessionFailedWithRetry(
      session.id,
      -1,
      "infrastructure test failure",
    );
    expect(succeeded).toBe(true);

    const details = await waitForTransitionEvent(session.id);
    expect(details, "expected TERMINAL_STATE_TRANSITION_APPLIED event").not.toBeNull();

    expect(details!.writerPath).toBe("storage.markSessionFailedWithRetry");
    expect(details!.sourceSubsystem).toBe("infrastructure");
    expect(details!.nextStatus).toBe("failed");
    expect(details!.nextPublicationState).toBeDefined();
    expect(details!.watchdogInvolved).toBe(false);
    expect(details!.orchestrationCapInvolved).toBe(false);
    expect(details!.repairInvolved).toBe(false);
    expect(details!.sessionId).toBe(session.id);
    expect(typeof details!.timestamp).toBe("string");
  });

  it("Path 2: markSessionFailedWithRetry with 'watchdog' in error sets watchdogInvolved=true", async () => {
    const session = await makeSession();

    const succeeded = await storage.markSessionFailedWithRetry(
      session.id,
      -1,
      "Session stuck — cleaned up by watchdog sweep",
    );
    expect(succeeded).toBe(true);

    const details = await waitForTransitionEvent(session.id);
    expect(details, "expected TERMINAL_STATE_TRANSITION_APPLIED event").not.toBeNull();

    expect(details!.writerPath).toBe("storage.markSessionFailedWithRetry");
    expect(details!.watchdogInvolved).toBe(true);
    expect(details!.orchestrationCapInvolved).toBe(false);
    expect(details!.closureReason).toMatch(/watchdog/i);
  });

  it("Path 3: markSessionFailedWithRetry with 'orchestration' in error sets orchestrationCapInvolved=true", async () => {
    const session = await makeSession();

    const succeeded = await storage.markSessionFailedWithRetry(
      session.id,
      -1,
      "orchestration cap exceeded — session terminated",
    );
    expect(succeeded).toBe(true);

    const details = await waitForTransitionEvent(session.id);
    expect(details, "expected TERMINAL_STATE_TRANSITION_APPLIED event").not.toBeNull();

    expect(details!.writerPath).toBe("storage.markSessionFailedWithRetry");
    expect(details!.orchestrationCapInvolved).toBe(true);
    expect(details!.watchdogInvolved).toBe(false);
    expect(details!.closureReason).toMatch(/orchestration/i);
  });

  it("Path 4: repairNullPublicationStates emits TERMINAL_STATE_TRANSITION_APPLIED with repairInvolved=true", async () => {
    const session = await makeSession({ status: "failed" });

    // Force the session to failed status with no publication_state.
    // markSessionFailedWithRetry sets COALESCE(publication_state, 'failed'),
    // so we need a session whose publication_state is already null and status
    // is terminal — create it and reach into repairNullPublicationStates directly.
    // The WHERE clause in repairNullPublicationStates is `publication_state IS NULL`,
    // so we need to ensure the session has null publication_state.
    // The createSession call leaves publication_state null, so we can call repair
    // directly against a session that is already in a terminal-ish status.

    const repairedCount = await storage.repairNullPublicationStates([
      { id: session.id, targetPublicationState: "failed" },
    ]);
    expect(repairedCount).toBe(1);

    const details = await waitForTransitionEvent(session.id);
    expect(details, "expected TERMINAL_STATE_TRANSITION_APPLIED event from repair scanner").not.toBeNull();

    expect(details!.writerPath).toBe("repair_scanner.repairNullPublicationStates");
    expect(details!.sourceSubsystem).toBe("repair_scanner");
    expect(details!.repairInvolved).toBe(true);
    expect(details!.watchdogInvolved).toBe(false);
    expect(details!.previousPublicationState).toBeNull();
    expect(details!.nextPublicationState).toBe("failed");
    expect(details!.closureReason).toBe("null_publication_state_repair");
  });

  it("Path 5: double-terminalization sets terminalStateLocked=true in the emitted event", async () => {
    // Create and close the session the first time.
    const session = await makeSession();
    const first = await storage.markSessionFailedWithRetry(
      session.id,
      -1,
      "first terminal write",
    );
    expect(first).toBe(true);

    // Clear the first event from audit_logs by reading it (no-op — we'll look
    // for the second event by checking terminalStateLocked). Wait for first event
    // to settle, then issue a second terminal write.
    await waitForTransitionEvent(session.id);

    // Second write on a session now in 'failed' status → should detect locked.
    const second = await storage.markSessionFailedWithRetry(
      session.id,
      -1,
      "second terminal write — double-terminalization",
    );
    expect(second).toBe(true);

    // There will now be 2 TERMINAL_STATE_TRANSITION_APPLIED events for this session.
    // Poll until we have at least 2, then inspect the second one.
    let lockedEvent: Record<string, unknown> | null = null;
    const deadline = Date.now() + 2000;
    while (Date.now() < deadline) {
      const logs = await storage.getAuditLogs(session.id);
      const events = logs.filter((l) => l.action === EVENT);
      if (events.length >= 2) {
        // getAuditLogs returns DESC order (newest first). events[0] is the
        // MOST RECENT event — the one from the second write, which should
        // have terminalStateLocked=true because the session was already failed.
        lockedEvent = events[0].details as Record<string, unknown>;
        break;
      }
      await new Promise((r) => setTimeout(r, 50));
    }

    expect(lockedEvent, "expected second TERMINAL_STATE_TRANSITION_APPLIED event with terminalStateLocked=true").not.toBeNull();
    expect(lockedEvent!.terminalStateLocked).toBe(true);
    expect(lockedEvent!.writerPath).toBe("storage.markSessionFailedWithRetry");
    expect(lockedEvent!.previousStatus).toBe("failed");
  });

  it("Path 6: atomicFinalizeSession normal-completion emits TERMINAL_STATE_TRANSITION_APPLIED with writerPath=finalization.atomic.success", async () => {
    const session = await makeSession();

    // Set synthesized and standard outputs — both required for a clean completion.
    await storage.updateSessionSynthesizedOutput(
      session.id,
      "Synthesized output for Task #1648 atomicFinalizeSession normal-completion test. This is long enough to satisfy any minimum-length guard in the storage layer.",
    );
    await storage.updateSessionStandardOutput(
      session.id,
      "Standard baseline output for Task #1648 atomicFinalizeSession test — required so the session is not downgraded to degraded for baseline_missing_at_completion.",
    );

    // Transition to finalizing so atomicFinalizeSession can proceed.
    await storage.updateSessionStatus(session.id, "finalizing", -1);

    const result = await storage.atomicFinalizeSession(session.id, -1);
    expect(result.success).toBe(true);

    const details = await waitForTransitionEvent(session.id);
    expect(details, "expected TERMINAL_STATE_TRANSITION_APPLIED from atomicFinalizeSession success path").not.toBeNull();

    expect(details!.writerPath).toBe("finalization.atomic.success");
    expect(details!.sourceSubsystem).toBe("finalization");
    expect(details!.previousStatus).toBe("finalizing");
    expect(details!.watchdogInvolved).toBe(false);
    expect(details!.repairInvolved).toBe(false);
    expect(details!.orchestrationCapInvolved).toBe(false);
    expect(details!.terminalStateLocked).toBe(false);
    expect(details!.sessionId).toBe(session.id);
  });

  it("Path 7: atomicFinalizeSession synthesized-output-missing failure emits TERMINAL_STATE_TRANSITION_APPLIED with writerPath=finalization.atomic.synthesized_output_missing", async () => {
    const session = await makeSession();

    // Do NOT set synthesizedOutput — trigger the synthesizedOutput guard.
    // Transition to finalizing so atomicFinalizeSession guard passes.
    await storage.updateSessionStatus(session.id, "finalizing", -1);

    const result = await storage.atomicFinalizeSession(session.id, -1);
    expect(result.success).toBe(false);
    expect(result.reason).toMatch(/synthesizedOutput/i);

    const details = await waitForTransitionEvent(session.id);
    expect(details, "expected TERMINAL_STATE_TRANSITION_APPLIED from atomicFinalizeSession failure path").not.toBeNull();

    expect(details!.writerPath).toBe("finalization.atomic.synthesized_output_missing");
    expect(details!.sourceSubsystem).toBe("finalization");
    expect(details!.nextStatus).toBe("failed");
    expect(details!.closureReason).toBe("synthesizedOutput_null_or_empty");
    expect(details!.previousStatus).toBe("finalizing");
    expect(details!.terminalStateLocked).toBe(false);
    expect(details!.sessionId).toBe(session.id);
  });

  it("payload schema: all required fields present and correctly typed for each event", async () => {
    const session = await makeSession();
    await storage.markSessionFailedWithRetry(session.id, -1, "schema check");

    const details = await waitForTransitionEvent(session.id);
    expect(details).not.toBeNull();

    const requiredFields: Array<[string, string]> = [
      ["sessionId", "number"],
      ["writerPath", "string"],
      ["sourceSubsystem", "string"],
      ["nextStatus", "string"],
      ["v2Enabled", "boolean"],
      ["terminalStateLocked", "boolean"],
      ["watchdogInvolved", "boolean"],
      ["repairInvolved", "boolean"],
      ["orchestrationCapInvolved", "boolean"],
      ["timestamp", "string"],
    ];

    for (const [field, expectedType] of requiredFields) {
      expect(
        typeof details![field],
        `field '${field}' should be ${expectedType}`,
      ).toBe(expectedType);
    }
  });
});
