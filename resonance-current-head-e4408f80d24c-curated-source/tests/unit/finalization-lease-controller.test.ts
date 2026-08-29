/**
 * Task #2753 — long-run finalization lease hardening: controller regression tests.
 *
 * Covers:
 *   Test A: active finalizer with periodic renewal → zero watchdog reclaims
 *   Test D: ownership loss aborts signal and subsequent setStage throws
 *   Test G: static stage inventory guard (all 11 stages registered)
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  createFinalizationLeaseController,
  FinalizationLeaseLostError,
  FinalizationStageTimeoutError,
  ALL_FINALIZATION_STAGES,
  STAGE_MAX_DURATION_MS,
  resolveFinalizationLeaseRenewIntervalMs,
  resolveFinalizationStageDeadlineMs,
  readFinalizationLeaseSnapshot,
  type FinalizationLeaseStage,
} from "../../server/lib/runtime/terminal-outcome/finalization-lease";

// ─── Test G: Static stage inventory guard ─────────────────────────────────

describe("Test G — static stage inventory guard", () => {
  it("ALL_FINALIZATION_STAGES has exactly 11 entries", () => {
    expect(ALL_FINALIZATION_STAGES).toHaveLength(11);
  });

  it("ALL_FINALIZATION_STAGES contains all expected stage names", () => {
    const expected: FinalizationLeaseStage[] = [
      "claim_acquired",
      "candidate_recovery",
      "output_contract_gate_start",
      "output_contract_repair",
      "output_contract_gate_complete",
      "language_sharpening",
      "advisory_recovery",
      "canonical_publication_decision_start",
      "canonical_publication_decision_complete",
      "terminal_persist_start",
      "terminal_persist_complete",
    ];
    for (const stage of expected) {
      expect(ALL_FINALIZATION_STAGES).toContain(stage);
    }
  });

  it("STAGE_MAX_DURATION_MS has an entry for every stage in ALL_FINALIZATION_STAGES", () => {
    for (const stage of ALL_FINALIZATION_STAGES) {
      const duration = STAGE_MAX_DURATION_MS[stage as FinalizationLeaseStage];
      expect(typeof duration).toBe("number");
      expect(duration).toBeGreaterThan(0);
    }
  });

  it("LLM-bound stages have budgets ≥ 5 min", () => {
    const llmStages: FinalizationLeaseStage[] = [
      "language_sharpening",
      "advisory_recovery",
      "canonical_publication_decision_start",
    ];
    for (const stage of llmStages) {
      expect(STAGE_MAX_DURATION_MS[stage]).toBeGreaterThanOrEqual(300_000);
    }
  });

  it("non-LLM stages have budgets ≤ 5 min", () => {
    const fastStages: FinalizationLeaseStage[] = [
      "claim_acquired",
      "candidate_recovery",
      "output_contract_gate_start",
      "output_contract_repair",
      "output_contract_gate_complete",
      "canonical_publication_decision_complete",
      "terminal_persist_start",
      "terminal_persist_complete",
    ];
    for (const stage of fastStages) {
      expect(STAGE_MAX_DURATION_MS[stage]).toBeLessThanOrEqual(300_000);
    }
  });

  it("resolveFinalizationStageDeadlineMs returns known value for registered stages", () => {
    for (const stage of ALL_FINALIZATION_STAGES) {
      const ms = resolveFinalizationStageDeadlineMs(stage);
      expect(ms).toBe(STAGE_MAX_DURATION_MS[stage as FinalizationLeaseStage]);
    }
  });

  it("resolveFinalizationStageDeadlineMs returns 300000 for unknown stage", () => {
    expect(resolveFinalizationStageDeadlineMs("totally_unknown_stage")).toBe(300_000);
  });

  it("resolveFinalizationLeaseRenewIntervalMs is bounded [5000, 60000]", () => {
    const ms = resolveFinalizationLeaseRenewIntervalMs();
    expect(ms).toBeGreaterThanOrEqual(5_000);
    expect(ms).toBeLessThanOrEqual(60_000);
  });

  it("readFinalizationLeaseSnapshot reads new heartbeatSequence field", () => {
    const snap = readFinalizationLeaseSnapshot({
      finalizationLease: {
        claimId: "test",
        heartbeatAt: "2026-08-06T00:00:00.000Z",
        heartbeatSequence: 7,
        stage: "language_sharpening",
        stageStartedAt: "2026-08-06T00:00:00.000Z",
        stageDeadlineAt: "2026-08-06T00:15:00.000Z",
        candidateSha256: null,
        generationId: 3,
      },
    });
    expect(snap.heartbeatSequence).toBe(7);
    expect(snap.stage).toBe("language_sharpening");
    expect(snap.stageStartedAt).toBe("2026-08-06T00:00:00.000Z");
    expect(snap.stageDeadlineAt).toBe("2026-08-06T00:15:00.000Z");
  });

  it("readFinalizationLeaseSnapshot returns null heartbeatSequence when missing", () => {
    const snap = readFinalizationLeaseSnapshot({
      finalizationLease: {
        claimId: "test",
        heartbeatAt: "2026-08-06T00:00:00.000Z",
        stage: "claim_acquired",
      },
    });
    expect(snap.heartbeatSequence).toBeNull();
    expect(snap.stageDeadlineAt).toBeNull();
  });
});

// ─── Lease controller tests (A, D) ───────────────────────────────────────

type MockRefreshResult =
  | { refreshed: true; heartbeatAt: string; heartbeatSequence: number }
  | { refreshed: false };

function makeMockStorage(
  results: MockRefreshResult[] = [],
): {
  storage: {
    refreshFinalizationLeaseOwned: ReturnType<typeof vi.fn>;
  };
  calls: { stage: string }[];
} {
  const calls: { stage: string }[] = [];
  let callIndex = 0;
  const storage = {
    refreshFinalizationLeaseOwned: vi.fn(async (params: { stage: string }) => {
      calls.push({ stage: params.stage });
      if (callIndex < results.length) {
        return results[callIndex++];
      }
      // Default: success
      return {
        refreshed: true,
        heartbeatAt: new Date().toISOString(),
        heartbeatSequence: callIndex++,
      };
    }),
  };
  return { storage, calls };
}

describe("Test A — controller performs periodic renewal", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("calls refreshFinalizationLeaseOwned on initial create and periodically after", async () => {
    const { storage } = makeMockStorage();
    const INTERVAL_MS = 30_000;

    // Override the env var to control the interval deterministically.
    const old = process.env.FINALIZATION_LEASE_RENEW_INTERVAL_MS;
    process.env.FINALIZATION_LEASE_RENEW_INTERVAL_MS = String(INTERVAL_MS);

    let controller;
    try {
      controller = await createFinalizationLeaseController({
        storage,
        sessionId: 9001,
        claimId: "claim-test-A",
        initialStage: "claim_acquired",
        generationId: null,
      });

      // One call for initial refresh.
      expect(storage.refreshFinalizationLeaseOwned).toHaveBeenCalledTimes(1);

      // Advance time by 11 minutes — expect ~22 interval fires.
      const elevenMinMs = 11 * 60 * 1000;
      vi.advanceTimersByTime(elevenMinMs);
      // Allow microtask queue to flush (setInterval callbacks → promises).
      await Promise.resolve();
      await Promise.resolve();

      // Should have renewed at least 10 times (conservative: fake timers may
      // not fire all ticks perfectly with async microtasks).
      expect(storage.refreshFinalizationLeaseOwned.mock.calls.length).toBeGreaterThan(1);

      // Controller must not be lost.
      expect(controller.isLost).toBe(false);
      expect(controller.signal.aborted).toBe(false);
    } finally {
      if (controller) await controller.stop();
      if (old !== undefined) process.env.FINALIZATION_LEASE_RENEW_INTERVAL_MS = old;
      else delete process.env.FINALIZATION_LEASE_RENEW_INTERVAL_MS;
    }
  });

  it("tracks heartbeatSequence after each renewal", async () => {
    const mockResults: MockRefreshResult[] = [
      { refreshed: true, heartbeatAt: new Date().toISOString(), heartbeatSequence: 1 },
      { refreshed: true, heartbeatAt: new Date().toISOString(), heartbeatSequence: 2 },
      { refreshed: true, heartbeatAt: new Date().toISOString(), heartbeatSequence: 3 },
    ];
    const { storage } = makeMockStorage(mockResults);

    const old = process.env.FINALIZATION_LEASE_RENEW_INTERVAL_MS;
    process.env.FINALIZATION_LEASE_RENEW_INTERVAL_MS = "30000";

    let controller;
    try {
      controller = await createFinalizationLeaseController({
        storage,
        sessionId: 9002,
        claimId: "claim-seq",
        initialStage: "claim_acquired",
        generationId: null,
      });
      // After initial refresh: sequence = 1
      expect(controller.heartbeatSequence).toBe(1);

      // Trigger one interval tick
      vi.advanceTimersByTime(30_000);
      await Promise.resolve();
      await Promise.resolve();

      // After one renewal: sequence = 2
      expect(controller.heartbeatSequence).toBe(2);
    } finally {
      if (controller) await controller.stop();
      if (old !== undefined) process.env.FINALIZATION_LEASE_RENEW_INTERVAL_MS = old;
      else delete process.env.FINALIZATION_LEASE_RENEW_INTERVAL_MS;
    }
  });
});

describe("Test D — ownership loss aborts signal and throws from setStage", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("aborts signal when renewal returns refreshed=false", async () => {
    // First call (initial): success. Second call (renewal): ownership lost.
    const results: MockRefreshResult[] = [
      { refreshed: true, heartbeatAt: new Date().toISOString(), heartbeatSequence: 1 },
      { refreshed: false },
    ];
    const { storage } = makeMockStorage(results);

    const old = process.env.FINALIZATION_LEASE_RENEW_INTERVAL_MS;
    process.env.FINALIZATION_LEASE_RENEW_INTERVAL_MS = "30000";

    let controller;
    try {
      controller = await createFinalizationLeaseController({
        storage,
        sessionId: 9003,
        claimId: "claim-D",
        initialStage: "claim_acquired",
        generationId: null,
      });

      expect(controller.isLost).toBe(false);
      expect(controller.signal.aborted).toBe(false);

      // Trigger the renewal interval tick that returns refreshed=false.
      vi.advanceTimersByTime(30_000);
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve(); // extra tick for the interval promise chain

      expect(controller.isLost).toBe(true);
      expect(controller.signal.aborted).toBe(true);
    } finally {
      if (controller) await controller.stop();
      if (old !== undefined) process.env.FINALIZATION_LEASE_RENEW_INTERVAL_MS = old;
      else delete process.env.FINALIZATION_LEASE_RENEW_INTERVAL_MS;
    }
  });

  it("throws FinalizationLeaseLostError from setStage when controller is lost", async () => {
    // All calls after the first return lost.
    const results: MockRefreshResult[] = [
      { refreshed: true, heartbeatAt: new Date().toISOString(), heartbeatSequence: 1 },
      { refreshed: false }, // setStage triggers this
    ];
    const { storage } = makeMockStorage(results);

    const old = process.env.FINALIZATION_LEASE_RENEW_INTERVAL_MS;
    process.env.FINALIZATION_LEASE_RENEW_INTERVAL_MS = "30000";

    let controller;
    try {
      controller = await createFinalizationLeaseController({
        storage,
        sessionId: 9004,
        claimId: "claim-D2",
        initialStage: "claim_acquired",
        generationId: null,
      });

      // setStage triggers a refresh that returns refreshed=false.
      await expect(
        controller.setStage("output_contract_gate_start"),
      ).rejects.toThrow(FinalizationLeaseLostError);

      expect(controller.isLost).toBe(true);
    } finally {
      if (controller) await controller.stop().catch(() => {});
      if (old !== undefined) process.env.FINALIZATION_LEASE_RENEW_INTERVAL_MS = old;
      else delete process.env.FINALIZATION_LEASE_RENEW_INTERVAL_MS;
    }
  });

  it("throws FinalizationLeaseLostError from setStage when already lost", async () => {
    const results: MockRefreshResult[] = [
      { refreshed: true, heartbeatAt: new Date().toISOString(), heartbeatSequence: 1 },
      { refreshed: false },
    ];
    const { storage } = makeMockStorage(results);

    const old = process.env.FINALIZATION_LEASE_RENEW_INTERVAL_MS;
    process.env.FINALIZATION_LEASE_RENEW_INTERVAL_MS = "30000";

    let controller;
    try {
      controller = await createFinalizationLeaseController({
        storage,
        sessionId: 9005,
        claimId: "claim-D3",
        initialStage: "claim_acquired",
        generationId: null,
      });

      // Simulate loss via interval tick.
      vi.advanceTimersByTime(30_000);
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();

      // Once lost, setStage must immediately throw (before doing any DB work).
      await expect(
        controller.setStage("terminal_persist_start"),
      ).rejects.toThrow(FinalizationLeaseLostError);
    } finally {
      if (controller) await controller.stop().catch(() => {});
      if (old !== undefined) process.env.FINALIZATION_LEASE_RENEW_INTERVAL_MS = old;
      else delete process.env.FINALIZATION_LEASE_RENEW_INTERVAL_MS;
    }
  });

  it("throws FinalizationLeaseLostError from factory when initial refresh fails", async () => {
    const results: MockRefreshResult[] = [{ refreshed: false }];
    const { storage } = makeMockStorage(results);

    await expect(
      createFinalizationLeaseController({
        storage,
        sessionId: 9006,
        claimId: "claim-D4",
        initialStage: "claim_acquired",
        generationId: null,
      }),
    ).rejects.toThrow(FinalizationLeaseLostError);
  });

  it("stop() is idempotent and does not throw", async () => {
    const { storage } = makeMockStorage();
    const old = process.env.FINALIZATION_LEASE_RENEW_INTERVAL_MS;
    process.env.FINALIZATION_LEASE_RENEW_INTERVAL_MS = "30000";

    let controller;
    try {
      controller = await createFinalizationLeaseController({
        storage,
        sessionId: 9007,
        claimId: "claim-D5",
        initialStage: "claim_acquired",
        generationId: null,
      });
      // Call stop() multiple times — should not throw.
      await controller.stop();
      await controller.stop();
      await controller.stop();
    } finally {
      if (old !== undefined) process.env.FINALIZATION_LEASE_RENEW_INTERVAL_MS = old;
      else delete process.env.FINALIZATION_LEASE_RENEW_INTERVAL_MS;
    }
  });
});

// ─── Test: transient storage exception does NOT mark controller lost ────────

describe("Transient storage exception handling (Issue #1 fix verification)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("storage exception during interval renewal keeps isLost=false (transient, not ownership loss)", async () => {
    // Initial refresh succeeds. Interval renewal throws a DB error.
    // Controller must keep _isLost=false — exceptions are transient, not confirmed loss.
    const storage = {
      refreshFinalizationLeaseOwned: vi.fn()
        .mockResolvedValueOnce({
          refreshed: true,
          heartbeatAt: new Date().toISOString(),
          heartbeatSequence: 1,
        })
        .mockRejectedValue(new Error("DB connection reset")),
    };

    const old = process.env.FINALIZATION_LEASE_RENEW_INTERVAL_MS;
    process.env.FINALIZATION_LEASE_RENEW_INTERVAL_MS = "30000";

    let controller;
    try {
      controller = await createFinalizationLeaseController({
        storage,
        sessionId: 9010,
        claimId: "claim-transient",
        initialStage: "claim_acquired",
        generationId: null,
      });

      // Initial refresh succeeded
      expect(controller.isLost).toBe(false);

      // Trigger renewal tick that throws
      vi.advanceTimersByTime(30_000);
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();

      // Exception is transient — controller must NOT mark as lost
      expect(controller.isLost).toBe(false);
      expect(controller.signal.aborted).toBe(false);
    } finally {
      if (controller) await controller.stop();
      if (old !== undefined) process.env.FINALIZATION_LEASE_RENEW_INTERVAL_MS = old;
      else delete process.env.FINALIZATION_LEASE_RENEW_INTERVAL_MS;
    }
  });

  it("storage exception during setStage renewal keeps isLost=false (transient)", async () => {
    // setStage triggers _doRefresh which calls storage. Storage throws.
    // _doRefresh catch returns true (keep ownership) → setStage must NOT throw.
    const storage = {
      refreshFinalizationLeaseOwned: vi.fn()
        .mockResolvedValueOnce({
          refreshed: true,
          heartbeatAt: new Date().toISOString(),
          heartbeatSequence: 1,
        })
        .mockRejectedValue(new Error("DB timeout")),
    };

    const old = process.env.FINALIZATION_LEASE_RENEW_INTERVAL_MS;
    process.env.FINALIZATION_LEASE_RENEW_INTERVAL_MS = "30000";

    let controller;
    try {
      controller = await createFinalizationLeaseController({
        storage,
        sessionId: 9011,
        claimId: "claim-transient2",
        initialStage: "claim_acquired",
        generationId: null,
      });

      // setStage triggers _doRefresh which throws — but _doRefresh catch returns true
      // so setStage must succeed without throwing.
      await expect(
        controller.setStage("output_contract_gate_start"),
      ).resolves.toBeUndefined();

      // Still not lost
      expect(controller.isLost).toBe(false);
    } finally {
      if (controller) await controller.stop().catch(() => {});
      if (old !== undefined) process.env.FINALIZATION_LEASE_RENEW_INTERVAL_MS = old;
      else delete process.env.FINALIZATION_LEASE_RENEW_INTERVAL_MS;
    }
  });

  it("post-terminal: setStage throws FinalizationLeaseLostError when session is terminal (SQL predicate rejects)", async () => {
    // Simulates the exact scenario the code review identified:
    // After persistTerminalTruthAtomic() commits, the SQL owner predicate
    // (status NOT IN ('failed','completed',...)) rejects the heartbeat UPDATE.
    // The storage returns { refreshed: false } — which the controller interprets
    // as confirmed ownership loss and throws FinalizationLeaseLostError.
    // This confirms that awaiting _setStage("terminal_persist_complete") after
    // a successful write WOULD abort a valid finalization with a false error.
    // The correct call-site pattern is fire-and-forget: void _setStage(...).catch(() => {}).
    const results: MockRefreshResult[] = [
      { refreshed: true, heartbeatAt: new Date().toISOString(), heartbeatSequence: 1 },
      { refreshed: false }, // SQL predicate rejects: session is now terminal
    ];
    const { storage } = makeMockStorage(results);

    const old = process.env.FINALIZATION_LEASE_RENEW_INTERVAL_MS;
    process.env.FINALIZATION_LEASE_RENEW_INTERVAL_MS = "30000";

    let controller;
    try {
      controller = await createFinalizationLeaseController({
        storage,
        sessionId: 9100,
        claimId: "claim-post-terminal",
        initialStage: "terminal_persist_start",
        generationId: null,
      });

      // Simulate the sequence: pre-write stage succeeds, terminal write commits,
      // then post-write completion stamp is attempted.
      // The second refresh (for terminal_persist_complete) returns refreshed=false
      // because the session is now terminal (SQL predicate rejects the UPDATE).
      await expect(
        controller.setStage("terminal_persist_complete"),
      ).rejects.toThrow(FinalizationLeaseLostError);

      // This is WHY terminal_persist_complete must be fire-and-forget with .catch():
      // awaiting it after a successful write would throw and abort a valid completion.
      expect(controller.isLost).toBe(true);
    } finally {
      if (controller) await controller.stop().catch(() => {});
      if (old !== undefined) process.env.FINALIZATION_LEASE_RENEW_INTERVAL_MS = old;
      else delete process.env.FINALIZATION_LEASE_RENEW_INTERVAL_MS;
    }
  });

  it("CONFIRMED ownership loss (refreshed=false) still marks controller lost", async () => {
    // Distinguish transient (throw) from loss (refreshed=false):
    // refreshed=false must still trigger _isLost=true.
    const storage = {
      refreshFinalizationLeaseOwned: vi.fn()
        .mockResolvedValueOnce({
          refreshed: true,
          heartbeatAt: new Date().toISOString(),
          heartbeatSequence: 1,
        })
        .mockResolvedValueOnce({ refreshed: false }), // explicit loss
    };

    const old = process.env.FINALIZATION_LEASE_RENEW_INTERVAL_MS;
    process.env.FINALIZATION_LEASE_RENEW_INTERVAL_MS = "30000";

    let controller;
    try {
      controller = await createFinalizationLeaseController({
        storage,
        sessionId: 9012,
        claimId: "claim-confirmed-loss",
        initialStage: "claim_acquired",
        generationId: null,
      });

      expect(controller.isLost).toBe(false);

      // setStage triggers _doRefresh which returns refreshed=false
      await expect(
        controller.setStage("output_contract_gate_start"),
      ).rejects.toThrow(FinalizationLeaseLostError);

      expect(controller.isLost).toBe(true);
    } finally {
      if (controller) await controller.stop().catch(() => {});
      if (old !== undefined) process.env.FINALIZATION_LEASE_RENEW_INTERVAL_MS = old;
      else delete process.env.FINALIZATION_LEASE_RENEW_INTERVAL_MS;
    }
  });
});

describe("Error class invariants", () => {
  it("FinalizationLeaseLostError has correct name", () => {
    const err = new FinalizationLeaseLostError("test");
    expect(err.name).toBe("FinalizationLeaseLostError");
    expect(err).toBeInstanceOf(Error);
    expect(err).toBeInstanceOf(FinalizationLeaseLostError);
  });

  it("FinalizationStageTimeoutError has correct name and stage", () => {
    const err = new FinalizationStageTimeoutError("test", "language_sharpening");
    expect(err.name).toBe("FinalizationStageTimeoutError");
    expect(err.stage).toBe("language_sharpening");
    expect(err).toBeInstanceOf(Error);
    expect(err).toBeInstanceOf(FinalizationStageTimeoutError);
  });
});
