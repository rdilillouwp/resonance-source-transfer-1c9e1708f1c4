import { beforeEach, describe, expect, it, vi } from "vitest";

const { dbMock, enqueueTx, enqueueTopExecute, resetDb } = vi.hoisted(() => {
  type TxEntry = { selects?: unknown[][]; updates?: unknown[][]; executes?: unknown[][]; inserts?: unknown[][] };
  const txQueue: TxEntry[] = [];
  const topExecuteQueue: unknown[][] = [];

  const chain = (result: unknown) => {
    const value: any = {
      then(resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) {
        return Promise.resolve(result).then(resolve, reject);
      },
    };
    for (const method of [
      "from", "where", "for", "limit", "orderBy", "set", "values",
      "returning", "onConflictDoNothing", "leftJoin", "innerJoin", "groupBy",
    ]) value[method] = () => value;
    return value;
  };

  const dbMock: any = {
    transaction: vi.fn(async (callback: (tx: any) => Promise<unknown>) => {
      const entry = txQueue.shift();
      if (!entry) throw new Error("unexpected transaction");
      let selectIndex = 0;
      let updateIndex = 0;
      let executeIndex = 0;
      let insertIndex = 0;
      const tx = {
        select: vi.fn(() => chain(entry.selects?.[selectIndex++] ?? [])),
        update: vi.fn(() => chain(entry.updates?.[updateIndex++] ?? [])),
        insert: vi.fn(() => chain(entry.inserts?.[insertIndex++] ?? [])),
        delete: vi.fn(() => chain([])),
        execute: vi.fn(async () => ({ rows: entry.executes?.[executeIndex++] ?? [] })),
      };
      return callback(tx);
    }),
    execute: vi.fn(async () => ({ rows: topExecuteQueue.shift() ?? [] })),
    select: vi.fn(() => chain([])),
    update: vi.fn(() => chain([])),
    insert: vi.fn(() => chain([])),
  };
  return {
    dbMock,
    enqueueTx: (entry: TxEntry) => txQueue.push(entry),
    enqueueTopExecute: (rows: unknown[]) => topExecuteQueue.push(rows),
    resetDb: () => {
      txQueue.length = 0;
      topExecuteQueue.length = 0;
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

const claimedDebit = (overrides: Record<string, unknown> = {}) => ({
  claim_id: "claim-a",
  user_session_id: 1,
  source: "account",
  account_id: 42,
  invite_code_id: null,
  amount: 1,
  status: "claimed",
  session_id: 10,
  comparison_group_id: null,
  expected_session_count: 1,
  binding_complete: true,
  ...overrides,
});

const failedMember = (id: number, claimId = "claim-a") => ({
  id,
  user_session_id: 1,
  status: "failed",
  publication_state: "failed",
  public_run_claim_id: claimId,
  has_active_positive_publication: false,
});

describe("public-run debit receipt lifecycle", () => {
  let storage: DatabaseStorage;

  beforeEach(() => {
    vi.clearAllMocks();
    resetDb();
    storage = new DatabaseStorage();
  });

  it("claims, binds, and refunds an account debit exactly once", async () => {
    enqueueTx({
      selects: [
        [{ id: 1, accountId: 42, hasRun: false, reservedRunBalance: null, activeRunClaimId: null }],
        [{ runBalance: 3 }],
      ],
      updates: [[{ newBalance: 2 }], [{ id: 1 }]],
      executes: [[]],
    });
    const claim = await storage.atomicClaimSessionToken("token-a", 42, 1);
    expect(claim.ok).toBe(true);
    expect(claim.claimId).toMatch(/^[0-9a-f-]{36}$/);

    enqueueTx({ executes: [
      [{ user_session_id: 1 }],
      [{ id: 1 }],
      [{ user_session_id: 1, status: "claimed", session_id: null, comparison_group_id: null, expected_session_count: 1, binding_complete: false }],
      [{ id: 10, user_session_id: 1, comparison_group_id: null, public_run_claim_id: claim.claimId }],
      [{ claim_id: claim.claimId }],
    ] });
    expect(await storage.bindPublicRunDebit(claim.claimId!, { sessionId: 10 })).toBe(true);

    enqueueTx({
      executes: [
        [{ user_session_id: 1 }], [{ id: 1 }],
        [claimedDebit({ claim_id: claim.claimId })],
        [failedMember(10, claim.claimId)],
        [],
        [{ claim_id: claim.claimId }], [{ id: 42 }], [],
      ],
      inserts: [[{ id: 500 }]],
    });
    expect(await storage.restoreSessionCredits(10, "test_failure", { requireZeroPassedWork: true })).toBe(true);

    enqueueTx({ executes: [
      [{ user_session_id: 1 }], [{ id: 1 }],
      [claimedDebit({ claim_id: claim.claimId, status: "refunded" })],
    ] });
    expect(await storage.restoreSessionCredits(10, "duplicate")).toBe(false);
  });

  it("claims, binds, and refunds an invite debit through the invite source only", async () => {
    enqueueTx({ executes: [
      [{ id: 2, invite_code_id: 9, has_run: false, active_run_claim_id: null }],
      [{ id: 9, use_count: 0, max_uses: 3 }],
      [], [], [{ id: 2 }],
    ] });
    const claim = await storage.atomicClaimInviteRun("token-i", 9, 1);
    expect(claim.ok).toBe(true);

    enqueueTx({ executes: [
      [{ user_session_id: 2 }], [{ id: 2 }],
      [{ user_session_id: 2, status: "claimed", session_id: null, comparison_group_id: null, expected_session_count: 1, binding_complete: false }],
      [{ id: 20, user_session_id: 2, comparison_group_id: null, public_run_claim_id: claim.claimId }],
      [{ claim_id: claim.claimId }],
    ] });
    expect(await storage.bindPublicRunDebit(claim.claimId!, { sessionId: 20 })).toBe(true);

    enqueueTx({
      executes: [
        [{ user_session_id: 2 }], [{ id: 2 }],
        [claimedDebit({ claim_id: claim.claimId, user_session_id: 2, source: "invite", account_id: null, invite_code_id: 9, session_id: 20 })],
        [{ ...failedMember(20, claim.claimId), user_session_id: 2 }],
        [{ claim_id: claim.claimId }], [{ id: 9 }], [],
      ],
      inserts: [[{ id: 501 }]],
    });
    expect(await storage.restoreSessionCredits(20, "invite_failure")).toBe(true);
  });

  it("refuses an incomplete group, refunds an all-failed complete group, and never refunds a positive member", async () => {
    enqueueTx({ executes: [
      [{ user_session_id: 1 }], [{ id: 1 }],
      [{ user_session_id: 1, status: "claimed", session_id: null, comparison_group_id: null, expected_session_count: 2, binding_complete: false }],
      [{ user_session_id: 1, public_run_claim_id: "claim-g" }],
    ] });
    expect(await storage.bindPublicRunDebit("claim-g", { comparisonGroupId: "group-g", expectedSessionCount: 2 })).toBe(false);

    enqueueTx({ executes: [
      [{ user_session_id: 1 }], [{ id: 1 }],
      [{ user_session_id: 1, status: "claimed", session_id: null, comparison_group_id: null, expected_session_count: 2, binding_complete: false }],
      [
        { user_session_id: 1, public_run_claim_id: "claim-g" },
        { user_session_id: 1, public_run_claim_id: "claim-g" },
      ],
      [{ claim_id: "claim-g" }],
    ] });
    expect(await storage.bindPublicRunDebit("claim-g", { comparisonGroupId: "group-g", expectedSessionCount: 2 })).toBe(true);

    enqueueTx({
      executes: [
        [{ user_session_id: 1 }], [{ id: 1 }],
        [claimedDebit({ claim_id: "claim-g", session_id: null, comparison_group_id: "group-g", expected_session_count: 2 })],
        [failedMember(31, "claim-g"), failedMember(32, "claim-g")],
        [{ claim_id: "claim-g" }], [{ id: 42 }], [],
      ],
      inserts: [[{ id: 502 }]],
    });
    expect(await storage.restoreSessionCredits(31, "group_failed")).toBe(true);

    enqueueTx({ executes: [
      [{ user_session_id: 1 }], [{ id: 1 }],
      [claimedDebit({ claim_id: "claim-p", session_id: null, comparison_group_id: "group-p", expected_session_count: 2 })],
      [
        failedMember(41, "claim-p"),
        { ...failedMember(42, "claim-p"), status: "completed", publication_state: "certified", has_active_positive_publication: true },
      ],
    ] });
    expect(await storage.restoreSessionCredits(41, "must_not_refund_positive")).toBe(false);
  });

  it("cancels a stale no-session claim through the recurring exact reconciler", async () => {
    enqueueTopExecute([{ claim_id: "claim-stale" }]);
    enqueueTopExecute([]);
    enqueueTx({ executes: [
      [{ user_session_id: 1 }], [{ id: 1 }],
      [claimedDebit({ claim_id: "claim-stale", status: "reserved", session_id: null, binding_complete: false })],
      [], [{ id: 42 }], [], [],
    ] });
    const result = await storage.reconcilePublicRunDebitReceipts({ expireUnboundBefore: new Date() });
    expect(result).toEqual({ examined: 1, refunded: 0, cancelled: 1, errors: 0 });
  });

  it("repairs a bound terminal non-delivery after a lost callback", async () => {
    enqueueTopExecute([]);
    enqueueTopExecute([{ claim_id: "claim-repair", representative_session_id: 70 }]);
    enqueueTx({
      executes: [
        [{ user_session_id: 1 }], [{ id: 1 }],
        [claimedDebit({ claim_id: "claim-repair", session_id: 70 })],
        [failedMember(70, "claim-repair")],
        [{ claim_id: "claim-repair" }], [{ id: 42 }], [],
      ],
      inserts: [[{ id: 503 }]],
    });
    const result = await storage.reconcilePublicRunDebitReceipts();
    expect(result).toEqual({ examined: 1, refunded: 1, cancelled: 0, errors: 0 });
  });

  it("refuses a zero-work refund when a canonical pass settles before the locked refund check", async () => {
    enqueueTx({ executes: [
      [{ user_session_id: 1 }], [{ id: 1 }],
      [claimedDebit({ claim_id: "claim-race", session_id: 80 })],
      [failedMember(80, "claim-race")],
      [{ passed: 1 }],
    ] });
    expect(await storage.restoreSessionCredits(
      80,
      "stop_race",
      { requireZeroPassedWork: true },
    )).toBe(false);
  });

  it("blocks invite deletion before any child delete when immutable debit authority exists", async () => {
    enqueueTx({ executes: [[{ id: 9 }], [{ exists: 1 }]] });
    await expect(storage.deleteInviteCode(9)).rejects.toMatchObject({
      code: "INVITE_FINANCIAL_DELETE_FORBIDDEN",
    });
  });

  it("rejects a retained revoked credential before any database lookup", async () => {
    expect(await storage.validateSessionToken("revoked:old-principal")).toBe(false);
    expect(dbMock.select).not.toHaveBeenCalled();
  });

  it("rechecks immutable financial authority under the session lock before safe deletion", async () => {
    enqueueTopExecute([{}]);
    enqueueTopExecute([]);
    enqueueTx({ executes: [[{ id: 99 }], [{ exists: 1 }]] });
    await expect(storage.deleteSessionSafely(99)).rejects.toMatchObject({
      code: "SESSION_FINANCIAL_PURGE_FORBIDDEN",
    });
  });
});
