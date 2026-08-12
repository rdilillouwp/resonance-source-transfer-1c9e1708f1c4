/**
 * Task #1052 step 8 — completion invariant guard in storage.updateSessionStatus.
 *
 * Verifies that storage refuses to persist a session as `completed` /
 * `completed_with_errors` when `standardOutput` (the canonical baseline
 * contract anchor) is missing. The shared helper
 * `validateCompletionInvariants` is now invoked inside
 * `storage.updateSessionStatus` and a violation must throw rather than be
 * silently demoted, so any future caller that loses its baseline mid-flight
 * fails loudly at the persistence boundary.
 */
import { describe, it, expect, beforeAll } from "vitest";
import { storage } from "../../server/storage";

describe("Task #1052 step 8 — updateSessionStatus completion invariants", () => {
  let protocolId: number;

  beforeAll(async () => {
    const protocol = await storage.createProtocol({
      name: "Task1052 Completion Invariants Protocol",
      version: "1.0",
      description: "fixture",
      definition: { phases: [{ id: "phase_1", name: "p1" }] },
    });
    protocolId = protocol.id;
  });

  it("refuses completed_with_errors when standardOutput is missing", async () => {
    const session = await storage.createSession({
      protocolId,
      provider: "openai",
      status: "in_progress",
    });
    // Mark legacy-compatible so the CPA-V1 guard passes and lets the test reach
    // the completion-invariant check it's actually validating.
    await storage.updateSessionAdaptiveIntelligence(session.id, {
      canonicalPublicationCompatibility: "legacy_or_resumed_session",
    });
    // Synthesized output present, but no standardOutput baseline. The
    // existing "completed" path silently demoted to degraded; the
    // "completed_with_errors" path historically wrote without checking
    // this at all, which is exactly the gap we close here.
    await storage.updateSessionSynthesizedOutput(
      session.id,
      "Synthesized output text long enough to clear any minimum-length checks the storage layer may apply to the synthesized column when finalizing a session.",
    );

    await expect(
      storage.updateSessionStatus(session.id, "completed_with_errors", -1),
    ).rejects.toThrow(/completion invariant violation/i);
  });

  it("permits completed_with_errors when standardOutput is present", async () => {
    const session = await storage.createSession({
      protocolId,
      provider: "openai",
      status: "in_progress",
    });
    await storage.updateSessionAdaptiveIntelligence(session.id, {
      canonicalPublicationCompatibility: "legacy_or_resumed_session",
    });
    await storage.updateSessionStandardOutput(
      session.id,
      "Baseline standard output for the completion-invariant pass case — this text is well over the trim-empty threshold the invariant uses to decide whether the baseline anchor is present.",
    );
    await storage.updateSessionSynthesizedOutput(
      session.id,
      "Synthesized output text long enough to clear any minimum-length checks the storage layer may apply to the synthesized column when finalizing a session.",
    );

    const updated = await storage.updateSessionStatus(
      session.id,
      "completed_with_errors",
      -1,
    );
    expect(updated.status).toBe("completed_with_errors");
  });
});
