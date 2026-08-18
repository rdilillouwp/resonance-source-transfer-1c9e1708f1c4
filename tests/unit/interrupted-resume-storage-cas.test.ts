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
});
