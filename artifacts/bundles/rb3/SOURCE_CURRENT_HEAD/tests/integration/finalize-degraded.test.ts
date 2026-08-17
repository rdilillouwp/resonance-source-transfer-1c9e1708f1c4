/**
 * Task #844 — finalization on already-degraded sessions.
 *
 * Reproduces and pins the regression: when an earlier path marks a session's
 * finalStatus = 'degraded' (with non-terminal session.status), a later
 * finalization attempt that calls updateSessionStatus(id, 'completed', -1) is
 * rejected by the canonical state machine with:
 *   status='completed' requires finalStatus='certified', got 'degraded'
 *
 * The fix: the finalization caller (server/routes.ts) detects the
 * already-degraded state and routes through degradeSession() instead, which
 * lands the session in 'completed_with_errors' with the degraded signal
 * preserved (finalStatus='degraded', outputStatus='degraded').
 */
import { describe, it, expect, beforeAll } from "vitest";
import { storage } from "../../server/storage";
import { degradeSession } from "../../server/lib/runtime/session-state-transitions";

describe("Task #844 — finalize on already-degraded session", () => {
  let protocolId: number;

  beforeAll(async () => {
    const protocol = await storage.createProtocol({
      name: "Task844 Finalize Degraded Protocol",
      version: "1.0",
      description: "fixture",
      definition: { phases: [{ id: "phase_1", name: "p1" }] },
    });
    protocolId = protocol.id;
  });

  async function makeDegradedSession() {
    const session = await storage.createSession({
      protocolId,
      provider: "openai",
      status: "in_progress",
    });
    // Mark legacy-compatible so CPA-V1 guard allows the legacy direct terminal
    // writers (updateSessionFinalizationStatus, updateSessionStatus) this test
    // exercises. The tests validate state-machine behavior, not the CPA path.
    await storage.updateSessionAdaptiveIntelligence(session.id, {
      canonicalPublicationCompatibility: "legacy_or_resumed_session",
    });
    await storage.updateSessionSynthesizedOutput(
      session.id,
      "Synthesized output for the degraded-finalization test. " +
      "This text is intentionally long enough to satisfy the ADVISORY_OUTPUT_COLLAPSE invariant, " +
      "which requires synthesizedOutput to be at least 750 characters long before a session can be " +
      "finalized as advisory or degraded without the publication invariant correcting the outcome to failed. " +
      "The fixture text deliberately includes enough content to exceed that threshold so the test exercises " +
      "the degradeSession path correctly and the session lands in completed_with_errors with finalStatus=degraded " +
      "and outputStatus=degraded, which is the expected contract for sessions that were already marked degraded " +
      "by an earlier pipeline path before finalization was attempted. " +
      "Additional padding to clear the threshold: the degradation signal was set via updateSessionFinalizationStatus " +
      "before degradeSession is called, and the canonical state machine must route to completed_with_errors.",
    );
    await storage.updateSessionStandardOutput(
      session.id,
      "Baseline standard output for task #844 test fixture — required so the completion-invariant check in storage does not flip the session to degraded for baseline_missing_at_completion.",
    );
    // Earlier pipeline path marked the session degraded at the finalization layer.
    await storage.updateSessionFinalizationStatus(
      session.id,
      "degraded",
      "degraded",
      "earlier_pipeline_degraded",
    );
    return session.id;
  }

  it("regression: direct updateSessionStatus('completed') on a finalStatus=degraded row throws forbidden combination", async () => {
    const sessionId = await makeDegradedSession();
    let err: Error | null = null;
    try {
      await storage.updateSessionStatus(sessionId, "completed", -1);
    } catch (e: any) {
      err = e;
    }
    expect(err, "expected forbidden-combination throw").toBeTruthy();
    expect(err!.message).toMatch(/forbidden combination/);
    expect(err!.message).toMatch(/finalStatus='certified'/);
    expect(err!.message).toMatch(/got 'degraded'/);
  });

  it("fix: routing already-degraded sessions through degradeSession lands in completed_with_errors with degraded preserved", async () => {
    const sessionId = await makeDegradedSession();
    // Simulate the caller-side fix: detect already-degraded and route to
    // completed_with_errors via degradeSession() instead of attempting to
    // upgrade to 'completed'.
    const pre = await storage.getSession(sessionId);
    expect(pre?.finalStatus).toBe("degraded");
    expect(pre?.status).not.toBe("completed");

    await degradeSession(sessionId, -1, pre!.failureReason || "fallback");

    const after = await storage.getSession(sessionId);
    expect(after?.status).toBe("completed_with_errors");
    expect(after?.finalStatus).toBe("degraded");
    expect(after?.outputStatus).toBe("degraded");
  });

  it("fix: direct attempt to upgrade a completed_with_errors session to 'completed' is rejected", async () => {
    const sessionId = await makeDegradedSession();
    await degradeSession(sessionId, -1, "first pass");
    const mid = await storage.getSession(sessionId);
    expect(mid?.status).toBe("completed_with_errors");
    expect(mid?.finalStatus).toBe("degraded");

    // Calling updateSessionStatus("completed") on a row whose finalStatus is
    // already 'degraded' MUST be rejected by the canonical state machine
    // (forbidden combination AND illegal terminal transition). The
    // routes.ts caller-side fix avoids issuing this call in the first place.
    let err: Error | null = null;
    try {
      await storage.updateSessionStatus(sessionId, "completed", -1);
    } catch (e: any) {
      err = e;
    }
    expect(err, "expected canonical-state-machine to reject the upgrade").toBeTruthy();
    expect(err!.message).toMatch(/forbidden combination|illegal transition/);

    const after = await storage.getSession(sessionId);
    expect(after?.status).toBe("completed_with_errors");
    expect(after?.finalStatus).toBe("degraded");
    expect(after?.outputStatus).toBe("degraded");
  });
});
