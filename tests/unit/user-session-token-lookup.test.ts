import { beforeEach, describe, expect, it, vi } from "vitest";

type SelectQuery = PromiseLike<unknown[]> & {
  from: () => SelectQuery;
  where: () => SelectQuery;
};

const { dbMock, enqueueSelectRows, resetDb } = vi.hoisted(() => {
  const selectRows: unknown[][] = [];

  const createSelectQuery = (rows: unknown[]): SelectQuery => {
    const query: SelectQuery = {
      then(onfulfilled, onrejected) {
        return Promise.resolve(rows).then(onfulfilled, onrejected);
      },
      from: () => query,
      where: () => query,
    };
    return query;
  };

  const dbMock = {
    select: vi.fn(() => createSelectQuery(selectRows.shift() ?? [])),
  };

  return {
    dbMock,
    enqueueSelectRows: (rows: unknown[]) => selectRows.push(rows),
    resetDb: () => {
      selectRows.length = 0;
    },
  };
});

vi.mock("../../server/db", () => ({
  db: dbMock,
  pool: {},
  retryQuery: vi.fn((fn: () => Promise<unknown>) => fn()),
}));
vi.mock("../../server/lib/auth/recovery-codes", () => ({ compareRecoveryCode: vi.fn() }));

import { DatabaseStorage } from "../../server/storage";

describe("DatabaseStorage.getUserSessionByToken", () => {
  let storage: DatabaseStorage;

  beforeEach(() => {
    vi.clearAllMocks();
    resetDb();
    storage = new DatabaseStorage();
  });

  it("treats an absent token as no user session without querying the database", async () => {
    await expect(storage.getUserSessionByToken(undefined)).resolves.toBeUndefined();
    expect(dbMock.select).not.toHaveBeenCalled();
  });

  it("returns the matching user session for a valid token", async () => {
    const expectedSession = { id: 41, sessionToken: "valid-session-token" };
    enqueueSelectRows([expectedSession]);

    await expect(storage.getUserSessionByToken("valid-session-token")).resolves.toBe(expectedSession);
    expect(dbMock.select).toHaveBeenCalledOnce();
  });
});