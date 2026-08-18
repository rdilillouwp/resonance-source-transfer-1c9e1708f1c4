import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockDb } = vi.hoisted(() => ({
  mockDb: {
    transaction: vi.fn(),
    update: vi.fn(),
    select: vi.fn(),
  },
}));

vi.mock("../../server/db", () => ({ db: mockDb, pool: {} }));

import { DatabaseStorage } from "../../server/storage";

describe("legacy public-run credit/token writers are retired", () => {
  let storage: DatabaseStorage;

  beforeEach(() => {
    vi.clearAllMocks();
    storage = new DatabaseStorage();
  });

  const retiredCalls: Array<[string, () => Promise<unknown>, RegExp]> = [
    ["atomicReserveAccountRun", () => storage.atomicReserveAccountRun(1, "token", 1), /RAW_PUBLIC_RUN_CLAIM_RETIRED/],
    ["deductAccountRun", () => storage.deductAccountRun(1, 1), /RAW_PUBLIC_RUN_CLAIM_RETIRED/],
    ["addAccountRunBalance", () => storage.addAccountRunBalance(1, 1), /RAW_PUBLIC_RUN_REFUND_RETIRED/],
    ["incrementInviteCodeUseCount", () => storage.incrementInviteCodeUseCount(1, 1), /RAW_PUBLIC_RUN_CLAIM_RETIRED/],
    ["deductInviteCodeCredits", () => storage.deductInviteCodeCredits(1, 1), /RAW_PUBLIC_RUN_CLAIM_RETIRED/],
    ["decrementInviteCodeUseCount", () => storage.decrementInviteCodeUseCount(1, 1), /RAW_PUBLIC_RUN_REFUND_RETIRED/],
    ["restoreInviteCodeCredits", () => storage.restoreInviteCodeCredits(1, 1), /RAW_PUBLIC_RUN_REFUND_RETIRED/],
    ["restoreRunCredits", () => storage.restoreRunCredits(1), /RAW_PUBLIC_RUN_REFUND_RETIRED/],
    ["markSessionTokenUsed", () => storage.markSessionTokenUsed("token"), /RAW_PUBLIC_RUN_CLAIM_RETIRED/],
    ["tryMarkSessionTokenUsed", () => storage.tryMarkSessionTokenUsed("token"), /RAW_PUBLIC_RUN_CLAIM_RETIRED/],
    ["unmarkSessionTokenUsed", () => storage.unmarkSessionTokenUsed("token"), /RAW_PUBLIC_RUN_REFUND_RETIRED/],
    ["tryUnmarkSessionTokenUsed", () => storage.tryUnmarkSessionTokenUsed("token"), /RAW_PUBLIC_RUN_REFUND_RETIRED/],
  ];

  for (const [name, invoke, error] of retiredCalls) {
    it(`${name} fails before any database mutation`, async () => {
      await expect(invoke()).rejects.toThrow(error);
      expect(mockDb.transaction).not.toHaveBeenCalled();
      expect(mockDb.update).not.toHaveBeenCalled();
      expect(mockDb.select).not.toHaveBeenCalled();
    });
  }
});
