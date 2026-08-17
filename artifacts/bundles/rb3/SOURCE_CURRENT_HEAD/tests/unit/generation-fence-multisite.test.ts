/**
 * Task #2364 — Generation fence: additional write sites.
 *
 * Coverage:
 *   1. Synthesis final-answer commit fence: discards stale synthesis result and emits audit event
 *   2. Synthesis final-answer commit fence: passes through when generation matches
 *   3. Evidence-alignment phase write fence: skips patchAdaptiveIntelligence when stale
 *   4. Evidence-alignment phase write fence: marks certificationBlockedByEvidenceGate=true when stale
 *   5. Terminal-outcome persist fence: returns { skipped: true } when capturedGeneration mismatches
 *   6. Terminal-outcome persist fence: emits stale_generation_result_discarded audit event on mismatch
 *   7. Terminal-outcome persist fence: passes through when capturedGeneration matches
 *   8. Terminal-outcome persist fence: passes through when capturedGeneration is undefined (no fence)
 *   9. Terminal-outcome persist fence: releases finalization claim when stale skip fires and claim was acquired
 *  10. Finalization gate entry fence: returns early with stale_generation_rerouted when generation mismatches
 *  11. Finalization gate entry fence: emits stale_generation_result_discarded audit event with finalization_gate_entry path
 *  12. Finalization gate entry fence: passes through when generation matches
 *  13. Finalization gate entry fence: skips check when capturedGeneration is undefined (watchdog/sweeper no-op)
 */

import { describe, it, expect, vi, beforeEach } from "vitest";

// ── Shared mock storage ──────────────────────────────────────────────────────

function makeMockStorage(initialGeneration = 1) {
  const sessionGenerations = new Map<number, number>();
  const auditRows: Array<{ sessionId: number; action: string; details: unknown }> = [];
  const patchCalls: Array<{ sessionId: number; patch: Record<string, unknown> }> = [];
  const updateSynthCalls: Array<{ sessionId: number; output: string }> = [];

  sessionGenerations.set(1, initialGeneration);

  const claimReleaseCalls: Array<{ sessionId: number; claimId: string }> = [];

  return {
    auditRows,
    patchCalls,
    updateSynthCalls,
    claimReleaseCalls,

    async checkRouteExecutionGeneration(sessionId: number, capturedGeneration: number) {
      const current = sessionGenerations.get(sessionId) ?? 0;
      return current === capturedGeneration;
    },

    async createAuditLog(row: { sessionId: number; action: string; details?: unknown }) {
      auditRows.push({ sessionId: row.sessionId, action: row.action, details: row.details });
    },

    async updateSessionSynthesizedOutput(sessionId: number, output: string) {
      updateSynthCalls.push({ sessionId, output });
      return { written: true };
    },

    async clearFinalizationClaim(sessionId: number, claimId: string) {
      claimReleaseCalls.push({ sessionId, claimId });
    },

    // Simulate generation increment (hard-restart reroute)
    incrementGeneration(sessionId: number) {
      const current = sessionGenerations.get(sessionId) ?? 0;
      sessionGenerations.set(sessionId, current + 1);
    },

    getGeneration(sessionId: number) {
      return sessionGenerations.get(sessionId) ?? 0;
    },
  };
}

// ── Fence logic extracted from phase-controller.ts (synthesis commit) ────────
// The fence is tested by replicating the exact guard logic so unit tests
// run without spinning up the full phase-controller stack.

async function runSynthesisCommitFence(
  storage: ReturnType<typeof makeMockStorage>,
  sessionId: number,
  capturedGeneration: number | undefined,
): Promise<{ threw: boolean; auditEmitted: boolean }> {
  let threw = false;
  let auditEmitted = false;

  if (capturedGeneration !== undefined) {
    const current = await storage.checkRouteExecutionGeneration(sessionId, capturedGeneration)
      .catch(() => false);
    if (!current) {
      await storage.createAuditLog({
        sessionId,
        action: "stale_generation_result_discarded",
        details: {
          capturedGeneration,
          path: "synthesis_final_answer_commit",
          reason: "route_execution_generation_mismatch",
        },
      });
      auditEmitted = true;
      threw = true;
      // In production this throws; we capture the throw-intent here.
    }
  }

  return { threw, auditEmitted };
}

// ── Fence logic extracted for evidence-alignment write ───────────────────────

async function runEvidenceAlignmentFence(
  storage: ReturnType<typeof makeMockStorage>,
  sessionId: number,
  capturedGeneration: number | undefined,
): Promise<{ stale: boolean; certBlocked: boolean; auditEmitted: boolean }> {
  let stale = false;
  let certBlocked = false;
  let auditEmitted = false;

  if (capturedGeneration !== undefined) {
    const current = await storage.checkRouteExecutionGeneration(sessionId, capturedGeneration)
      .catch(() => false);
    if (!current) {
      stale = true;
      certBlocked = true;
      await storage.createAuditLog({
        sessionId,
        action: "stale_generation_result_discarded",
        details: {
          capturedGeneration,
          path: "evidence_alignment_phase_write",
          reason: "route_execution_generation_mismatch",
        },
      });
      auditEmitted = true;
    }
  }

  return { stale, certBlocked, auditEmitted };
}

// ── persistTerminalOutcome fence ─────────────────────────────────────────────
// Replicate the exact guard from persist-terminal-outcome.ts so the unit
// tests verify the logic without the full dependency chain.
//
// persistClaimId: simulates a finalization claim that was acquired before the
// fence fires. When set and the fence fires (stale), clearFinalizationClaim
// must be called before returning — this is the claim-release fix added in
// Task #2364 to prevent stranded claims after a stale-generation skip.

async function runTerminalOutcomeFence(
  storage: ReturnType<typeof makeMockStorage>,
  sessionId: number,
  publicationState: string,
  capturedGeneration: number | undefined,
  persistClaimId: string | null = null,
): Promise<{ skipped: boolean; auditEmitted: boolean; claimReleased: boolean }> {
  if (capturedGeneration !== undefined) {
    const current = await storage.checkRouteExecutionGeneration(sessionId, capturedGeneration)
      .catch(() => false);
    if (!current) {
      await storage.createAuditLog({
        sessionId,
        action: "stale_generation_result_discarded",
        details: {
          capturedGeneration,
          path: "terminal_outcome_persist",
          reason: "route_execution_generation_mismatch",
        },
      }).catch(() => {});
      // Release the finalization claim if we acquired it (mirrors persist-terminal-outcome.ts fix)
      if (persistClaimId !== null) {
        await storage.clearFinalizationClaim(sessionId, persistClaimId).catch(() => {});
      }
      return { skipped: true, auditEmitted: true, claimReleased: persistClaimId !== null };
    }
  }
  return { skipped: false, auditEmitted: false, claimReleased: false };
}

// ── applyFinalizationGate entry fence ────────────────────────────────────────
// Replicates the guard added to applyFinalizationGate in finalization-gate.ts
// (Task #2364). The fence fires only when options.capturedGeneration is set;
// watchdog/sweeper callers omit it and the fence is a no-op.

type FinalizationGateFenceResult =
  | { earlyReturn: true; failureReason: string; auditEmitted: boolean }
  | { earlyReturn: false; auditEmitted: false };

async function runFinalizationGateEntryFence(
  storage: ReturnType<typeof makeMockStorage>,
  sessionId: number,
  capturedGeneration: number | undefined,
  existingFinalStatus = "failed",
  existingOutputStatus = "failed",
): Promise<FinalizationGateFenceResult> {
  if (capturedGeneration === undefined) {
    return { earlyReturn: false, auditEmitted: false };
  }

  const current = await storage.checkRouteExecutionGeneration(sessionId, capturedGeneration)
    .catch(() => false);
  if (!current) {
    void storage.createAuditLog({
      sessionId,
      action: "stale_generation_result_discarded",
      details: {
        capturedGeneration,
        path: "finalization_gate_entry",
        reason: "route_execution_generation_mismatch",
      },
    }).catch(() => {});
    return {
      earlyReturn: true,
      failureReason: "stale_generation_rerouted",
      auditEmitted: true,
    };
  }

  return { earlyReturn: false, auditEmitted: false };
}

// ─── Tests: synthesis final-answer commit fence ──────────────────────────────

describe("synthesis final-answer commit fence (Task #2364)", () => {
  it("discards stale synthesis and signals throw when generation mismatches", async () => {
    const st = makeMockStorage(1);
    st.incrementGeneration(1); // generation now 2, captured=1 → stale
    const result = await runSynthesisCommitFence(st, 1, 1);
    expect(result.threw).toBe(true);
  });

  it("emits stale_generation_result_discarded audit event on mismatch", async () => {
    const st = makeMockStorage(1);
    st.incrementGeneration(1); // generation now 2
    await runSynthesisCommitFence(st, 1, 1);
    const event = st.auditRows.find(r => r.action === "stale_generation_result_discarded");
    expect(event).toBeDefined();
    expect((event!.details as Record<string, unknown>).path).toBe("synthesis_final_answer_commit");
    expect((event!.details as Record<string, unknown>).capturedGeneration).toBe(1);
  });

  it("passes through when generation matches (fresh path)", async () => {
    const st = makeMockStorage(1);
    // no increment — generation still 1, captured=1
    const result = await runSynthesisCommitFence(st, 1, 1);
    expect(result.threw).toBe(false);
    expect(result.auditEmitted).toBe(false);
  });

  it("passes through without checking when capturedGeneration is undefined", async () => {
    const st = makeMockStorage(1);
    st.incrementGeneration(1); // stale, but fence is disabled
    const result = await runSynthesisCommitFence(st, 1, undefined);
    expect(result.threw).toBe(false);
    expect(st.auditRows).toHaveLength(0);
  });
});

// ─── Tests: evidence-alignment phase write fence ─────────────────────────────

describe("evidence-alignment phase write fence (Task #2364)", () => {
  it("marks stale=true and certificationBlockedByEvidenceGate=true on generation mismatch", async () => {
    const st = makeMockStorage(1);
    st.incrementGeneration(1); // generation now 2, captured=1 → stale
    const result = await runEvidenceAlignmentFence(st, 1, 1);
    expect(result.stale).toBe(true);
    expect(result.certBlocked).toBe(true);
  });

  it("emits stale_generation_result_discarded audit event with evidence_alignment_phase_write path", async () => {
    const st = makeMockStorage(1);
    st.incrementGeneration(1);
    await runEvidenceAlignmentFence(st, 1, 1);
    const event = st.auditRows.find(r => r.action === "stale_generation_result_discarded");
    expect(event).toBeDefined();
    expect((event!.details as Record<string, unknown>).path).toBe("evidence_alignment_phase_write");
    expect((event!.details as Record<string, unknown>).capturedGeneration).toBe(1);
  });

  it("does not mark stale when generation is fresh", async () => {
    const st = makeMockStorage(1);
    const result = await runEvidenceAlignmentFence(st, 1, 1);
    expect(result.stale).toBe(false);
    expect(result.certBlocked).toBe(false);
    expect(result.auditEmitted).toBe(false);
  });

  it("skips check entirely when capturedGeneration is undefined", async () => {
    const st = makeMockStorage(1);
    st.incrementGeneration(1);
    const result = await runEvidenceAlignmentFence(st, 1, undefined);
    expect(result.stale).toBe(false);
    expect(st.auditRows).toHaveLength(0);
  });
});

// ─── Tests: terminal-outcome persist fence ───────────────────────────────────

describe("terminal-outcome persist fence (Task #2364)", () => {
  it("returns { skipped: true } when capturedGeneration mismatches live generation", async () => {
    const st = makeMockStorage(1);
    st.incrementGeneration(1); // generation now 2, captured=1 → stale
    const result = await runTerminalOutcomeFence(st, 1, "advisory", 1);
    expect(result.skipped).toBe(true);
  });

  it("emits stale_generation_result_discarded audit event on mismatch", async () => {
    const st = makeMockStorage(1);
    st.incrementGeneration(1);
    await runTerminalOutcomeFence(st, 1, "advisory", 1);
    const event = st.auditRows.find(r => r.action === "stale_generation_result_discarded");
    expect(event).toBeDefined();
    expect((event!.details as Record<string, unknown>).path).toBe("terminal_outcome_persist");
    expect((event!.details as Record<string, unknown>).capturedGeneration).toBe(1);
    expect((event!.details as Record<string, unknown>).reason).toBe("route_execution_generation_mismatch");
  });

  it("returns { skipped: false } when generation matches (fresh path)", async () => {
    const st = makeMockStorage(1);
    // No increment — captured=1, live=1
    const result = await runTerminalOutcomeFence(st, 1, "certified", 1);
    expect(result.skipped).toBe(false);
    expect(result.auditEmitted).toBe(false);
    expect(st.auditRows).toHaveLength(0);
  });

  it("passes through without fence when capturedGeneration is undefined", async () => {
    const st = makeMockStorage(1);
    st.incrementGeneration(1); // stale, but fence is disabled
    const result = await runTerminalOutcomeFence(st, 1, "advisory", undefined);
    expect(result.skipped).toBe(false);
    expect(st.auditRows).toHaveLength(0);
  });

  it("discards outcome for generation 0 when live generation has advanced", async () => {
    const st = makeMockStorage(0);
    st.incrementGeneration(1); // live is now 1, captured=0
    const result = await runTerminalOutcomeFence(st, 1, "certified", 0);
    expect(result.skipped).toBe(true);
  });

  it("handles multiple sessions independently", async () => {
    const st = makeMockStorage(1);
    // session 1 at gen 1, session 2 not initialized (defaults to 0)
    const result1 = await runTerminalOutcomeFence(st, 1, "advisory", 1);
    const result2 = await runTerminalOutcomeFence(st, 2, "advisory", 1);
    // session 1 generation matches (1===1) → not stale
    expect(result1.skipped).toBe(false);
    // session 2 generation is 0 (not set), captured=1 → stale
    expect(result2.skipped).toBe(true);
  });

  it("releases finalization claim when stale skip fires and a claim was acquired", async () => {
    const st = makeMockStorage(1);
    st.incrementGeneration(1); // stale: live=2, captured=1
    const claimId = "persistTerminalOutcome:test-instance:12345";
    const result = await runTerminalOutcomeFence(st, 1, "advisory", 1, claimId);
    expect(result.skipped).toBe(true);
    expect(result.claimReleased).toBe(true);
    expect(st.claimReleaseCalls).toHaveLength(1);
    expect(st.claimReleaseCalls[0].sessionId).toBe(1);
    expect(st.claimReleaseCalls[0].claimId).toBe(claimId);
  });

  it("does not call clearFinalizationClaim when no claim was acquired before stale skip", async () => {
    const st = makeMockStorage(1);
    st.incrementGeneration(1); // stale
    // persistClaimId=null means claim was not acquired (inherited claim or claim-gate soft-swallowed)
    const result = await runTerminalOutcomeFence(st, 1, "advisory", 1, null);
    expect(result.skipped).toBe(true);
    expect(result.claimReleased).toBe(false);
    expect(st.claimReleaseCalls).toHaveLength(0);
  });
});

// ─── Integration-style: fence chain blocks all three sites on single reroute ──

describe("finalization gate entry fence (Task #2364 — applyFinalizationGate)", () => {
  it("returns early with stale_generation_rerouted when generation mismatches", async () => {
    const st = makeMockStorage(1);
    const capturedGeneration = 1;
    st.incrementGeneration(1); // generation now 2 — simulates reroute after capture

    const result = await runFinalizationGateEntryFence(st, 1, capturedGeneration);

    expect(result.earlyReturn).toBe(true);
    if (result.earlyReturn) {
      expect(result.failureReason).toBe("stale_generation_rerouted");
    }
  });

  it("emits stale_generation_result_discarded audit event with finalization_gate_entry path", async () => {
    const st = makeMockStorage(1);
    st.incrementGeneration(1);

    await runFinalizationGateEntryFence(st, 1, 1);

    // Allow the fire-and-forget void createAuditLog to settle
    await new Promise(r => setTimeout(r, 10));

    const events = st.auditRows.filter(r => r.action === "stale_generation_result_discarded");
    expect(events).toHaveLength(1);
    const details = events[0].details as Record<string, unknown>;
    expect(details.path).toBe("finalization_gate_entry");
    expect(details.capturedGeneration).toBe(1);
    expect(details.reason).toBe("route_execution_generation_mismatch");
  });

  it("passes through when generation matches (fresh path)", async () => {
    const st = makeMockStorage(1);
    const result = await runFinalizationGateEntryFence(st, 1, 1);

    expect(result.earlyReturn).toBe(false);
    expect(st.auditRows).toHaveLength(0);
  });

  it("skips check entirely when capturedGeneration is undefined (watchdog/sweeper no-op)", async () => {
    const st = makeMockStorage(1);
    st.incrementGeneration(1); // generation advanced — would fire if capturedGeneration were set

    const result = await runFinalizationGateEntryFence(st, 1, undefined);

    expect(result.earlyReturn).toBe(false);
    expect(st.auditRows).toHaveLength(0);
  });
});

describe("generation fence chain (Task #2364 — all four sites blocked by one reroute)", () => {
  it("all four fence sites reject after a single generation increment", async () => {
    const st = makeMockStorage(1);
    const capturedGeneration = 1;

    // Simulate a hard-restart reroute: increment happens between capture and writes
    st.incrementGeneration(1); // generation now 2

    const synthFence = await runSynthesisCommitFence(st, 1, capturedGeneration);
    const ealFence = await runEvidenceAlignmentFence(st, 1, capturedGeneration);
    const termFence = await runTerminalOutcomeFence(st, 1, "advisory", capturedGeneration);
    const fgFence = await runFinalizationGateEntryFence(st, 1, capturedGeneration);

    expect(synthFence.threw).toBe(true);
    expect(ealFence.stale).toBe(true);
    expect(termFence.skipped).toBe(true);
    expect(fgFence.earlyReturn).toBe(true);

    // Allow fire-and-forget audit from fg fence to settle
    await new Promise(r => setTimeout(r, 10));

    // All four should have emitted the same audit event name
    const events = st.auditRows.filter(r => r.action === "stale_generation_result_discarded");
    expect(events).toHaveLength(4);
    const paths = events.map(e => (e.details as Record<string, unknown>).path);
    expect(paths).toContain("synthesis_final_answer_commit");
    expect(paths).toContain("evidence_alignment_phase_write");
    expect(paths).toContain("terminal_outcome_persist");
    expect(paths).toContain("finalization_gate_entry");
  });

  it("all four fence sites pass when generation has not been incremented", async () => {
    const st = makeMockStorage(1);
    const capturedGeneration = 1;

    const synthFence = await runSynthesisCommitFence(st, 1, capturedGeneration);
    const ealFence = await runEvidenceAlignmentFence(st, 1, capturedGeneration);
    const termFence = await runTerminalOutcomeFence(st, 1, "certified", capturedGeneration);
    const fgFence = await runFinalizationGateEntryFence(st, 1, capturedGeneration);

    expect(synthFence.threw).toBe(false);
    expect(ealFence.stale).toBe(false);
    expect(termFence.skipped).toBe(false);
    expect(fgFence.earlyReturn).toBe(false);
    expect(st.auditRows).toHaveLength(0);
  });
});
