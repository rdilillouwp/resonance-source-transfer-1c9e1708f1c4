import { beforeEach, describe, expect, it, vi } from "vitest";

const { dbMock, selectResults, updateResults, observedSets } = vi.hoisted(() => {
  const selectResults: unknown[][] = [];
  const updateResults: unknown[][] = [];
  const observedSets: Array<Record<string, unknown>> = [];

  function chain(result: unknown[], captureSet = false) {
    const value: Record<string, unknown> & PromiseLike<unknown[]> = {
      then(resolve, reject) {
        return Promise.resolve(result).then(resolve, reject);
      },
    };
    const self = () => value;
    value.from = self;
    value.where = self;
    value.limit = self;
    value.returning = self;
    value.set = (updates: Record<string, unknown>) => {
      if (captureSet) observedSets.push(updates);
      return value;
    };
    return value;
  }

  const dbMock = {
    select: vi.fn(() => chain(selectResults.shift() ?? [])),
    update: vi.fn(() => chain(updateResults.shift() ?? [], true)),
    transaction: vi.fn(),
  };

  return { dbMock, selectResults, updateResults, observedSets };
});

vi.mock("../../server/db", () => ({
  db: dbMock,
  pool: { connect: vi.fn(), query: vi.fn() },
  retryQuery: vi.fn((operation: () => Promise<unknown>) => operation()),
}));

vi.mock("../../server/lib/runtime/session-events", () => ({
  publishSessionChange: vi.fn(),
}));

import { DatabaseStorage } from "../../server/storage";

function session(status: string, phase = 8) {
  return {
    id: 45244,
    status,
    currentPhaseIndex: phase,
    adaptiveIntelligence: {},
  } as never;
}

describe("DatabaseStorage interrupted resume CAS", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    selectResults.length = 0;
    updateResults.length = 0;
    observedSets.length = 0;
  });

  it("atomically moves interrupted → in_progress when interrupted is still observed", async () => {
    const interrupted = session("interrupted");
    const resumed = session("in_progress", 6);
    selectResults.push(
      [interrupted],
      [{ status: "interrupted" }],
    );
    updateResults.push([resumed]);

    const result = await new DatabaseStorage().tryUpdateSessionStatus(
      45244,
      "in_progress",
      6,
      "interrupted",
    );

    expect(result.updated).toBe(true);
    expect(result.session).toBe(resumed);
    expect(observedSets).toEqual([
      expect.objectContaining({ status: "in_progress", currentPhaseIndex: 6 }),
    ]);
  });

  it("rejects a stale recovered worker heartbeat without changing the current row", async () => {
    // The generation predicate belongs to the UPDATE itself.  An old recovered
    // worker cannot turn this into a successful write by observing a matching
    // generation before another owner advances it.
    updateResults.push([]);

    const written = await new DatabaseStorage()
      .touchSessionHeartbeatIfGenerationMatches(45244, 3);

    expect(written).toBe(false);
    expect(observedSets).toHaveLength(1);
    expect(observedSets[0]).toEqual(expect.objectContaining({
      updatedAt: expect.any(Date),
    }));
  });

  it("rolls back the status/reset/generation claim when its receipt insert fails", async () => {
    const parked = {
      ...session("interrupted"),
      routeExecutionGeneration: 7,
      phaseRoute: ["phase_1"],
      adaptiveIntelligence: { keep: "me" },
    };
    let durableRow = { ...parked };
    let stagedRow = durableRow;
    let receiptCommitted = false;
    const tx = {
      execute: vi.fn().mockResolvedValue({ rows: [] }),
      select: vi.fn(() => ({
        from: () => ({ where: async () => [durableRow] }),
      })),
      update: vi.fn(() => ({
        set: (changes: Record<string, unknown>) => ({
          where: () => ({
            returning: async () => {
              stagedRow = { ...durableRow, ...changes };
              return [stagedRow];
            },
          }),
        }),
      })),
      insert: vi.fn(() => ({
        // The receipt is the final substep.  Simulate its constraint failure.
        values: async () => { throw new Error("receipt insert failed"); },
      })),
    };
    dbMock.transaction.mockImplementationOnce(async (operation: (tx: typeof tx) => Promise<unknown>) => {
      const before = durableRow;
      try {
        const result = await operation(tx);
        durableRow = stagedRow;
        receiptCommitted = true;
        return result;
      } catch (error) {
        stagedRow = before;
        durableRow = before;
        throw error;
      }
    });

    const result = await new DatabaseStorage().claimInterruptedRecovery(45244, {
      mode: "restart_fresh",
      expectedGeneration: 7,
      resumePhaseIndex: 0,
      reason: "test",
      checkpoint: { disposition: "new_generation_required", provenance: "test" },
      liveness: { provenance: "test", action: "phase_passed", at: new Date().toISOString(), ageMs: 1 },
    });

    expect(result).toEqual({ claimed: false, reason: "claim_error" });
    expect(durableRow).toEqual(parked);
    expect(receiptCommitted).toBe(false);
  });
});
