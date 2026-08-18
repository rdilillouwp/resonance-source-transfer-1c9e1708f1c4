import { beforeEach, describe, expect, it, vi } from "vitest";

const { dbMock, publishSessionChange, selectResults, updateResults } = vi.hoisted(() => {
  const selectResults: unknown[][] = [];
  const updateResults: unknown[][] = [];

  function chain(result: unknown[]) {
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
    value.set = self;
    return value;
  }

  return {
    dbMock: {
      select: vi.fn(() => chain(selectResults.shift() ?? [])),
      update: vi.fn(() => chain(updateResults.shift() ?? [])),
    },
    publishSessionChange: vi.fn(),
    selectResults,
    updateResults,
  };
});

vi.mock("../../server/db", () => ({
  db: dbMock,
  pool: { connect: vi.fn(), query: vi.fn() },
  retryQuery: vi.fn((operation: () => Promise<unknown>) => operation()),
}));

vi.mock("../../server/lib/runtime/session-events", () => ({
  publishSessionChange,
}));

import { DatabaseStorage } from "../../server/storage";

function session(status: string) {
  return {
    id: 45244,
    status,
    currentPhaseIndex: 8,
    adaptiveIntelligence: {},
  } as never;
}

describe("session status CAS write receipt", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    selectResults.length = 0;
    updateResults.length = 0;
  });

  it("does not report success when another claimant already wrote the same target status", async () => {
    const interrupted = session("interrupted");
    const competingWinner = session("in_progress");
    selectResults.push(
      [interrupted],
      [{ status: "interrupted" }],
      [competingWinner],
    );
    updateResults.push([]);

    const result = await new DatabaseStorage().tryUpdateSessionStatus(
      45244,
      "in_progress",
      8,
      "interrupted",
    );

    expect(result).toEqual({
      updated: false,
      session: competingWinner,
      reason: "expected_status_mismatch",
    });
    expect(publishSessionChange).not.toHaveBeenCalled();
  });

  it("returns the competing row without issuing an update when the expected state already changed", async () => {
    const interrupted = session("interrupted");
    const competingWinner = session("in_progress");
    selectResults.push([interrupted], [competingWinner]);

    const result = await new DatabaseStorage().tryUpdateSessionStatus(
      45244,
      "in_progress",
      8,
      "interrupted",
    );

    expect(result).toEqual({
      updated: false,
      session: competingWinner,
      reason: "expected_status_mismatch",
    });
    expect(dbMock.update).not.toHaveBeenCalled();
    expect(publishSessionChange).not.toHaveBeenCalled();
  });
});
