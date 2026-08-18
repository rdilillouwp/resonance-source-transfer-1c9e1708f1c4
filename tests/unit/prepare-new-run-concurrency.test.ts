/**
 * Task #2481 — prepareNewRun race condition fix.
 *
 * These tests verify that the account-path in prepareNewRun correctly closes
 * the concurrent-approval race via SELECT … FOR UPDATE + inline deduction, and
 * that idempotency and consistent lock ordering are preserved.
 *
 * Test scenarios:
 *  1. Two concurrent requests with balance=1: only the first returns ok:true.
 *     The second sees the post-deduction balance (0) and is rejected.
 *  2. Two sequential requests with balance=2: both return ok:true, balance
 *     decrements correctly each time.
 *  3. Single request with balance=0: returns ok:false immediately.
 *  4. Single request with balance=1 + extraCreditCost=1 (requires 2):
 *     returns ok:false (insufficient).
 *  5. Single request with balance=2 + extraCreditCost=1 (requires 2):
 *     returns ok:true, deducts 2, returns newBalance=0.
 *  6. Admin session bypasses balance check entirely.
 *  7. Active-session guard: if a session is already in_progress, returns ok:false.
 *  8. Account not found returns ok:false.
 *  9. Defensive floor guard: if deduction fails despite the balance appearing
 *     sufficient (should not happen under the lock, but guard is present),
 *     returns ok:false.
 * 10. Idempotent: a second prepareNewRun call when reservedRunBalance is already
 *     non-null returns ok:true without performing a second deduction.
 */

import { vi, describe, it, expect, beforeEach } from "vitest";

// ─── DB mock (hoisted so vi.mock factory can reference the same objects) ──────

// The mock works by letting each test push a sequence of results. Each
// db.transaction call drains one entry from txSequence; within that
// transaction, select() calls drain selectQueue and update() calls drain
// updateQueue in order.

const {
  selectQueue,
  updateQueue,
  enqueueTransaction,
  txCallCount,
  dbMock,
} = vi.hoisted(() => {
  // Each entry is { selects: any[][], updates: any[][] } — one per transaction call.
  const txQueue: Array<{ selects: any[][]; updates: any[][]; executes: any[][] }> = [];
  let _txCallCount = 0;

  // makeChain: builds a fluent Drizzle-style chainable that resolves to `result`
  // when awaited. Every chaining method returns the same object so `.from()`,
  // `.where()`, `.for()`, `.limit()`, `.set()`, `.returning()` all work.
  const makeChain = (result: any) => {
    const chain: any = {
      then(resolve: (v: any) => any, reject?: (e: any) => any) {
        return Promise.resolve(result).then(resolve, reject);
      },
    };
    const selfReturn = () => chain;
    chain.from = selfReturn;
    chain.where = selfReturn;
    chain.for = selfReturn;
    chain.limit = selfReturn;
    chain.set = selfReturn;
    chain.returning = selfReturn;
    chain.orderBy = selfReturn;
    chain.leftJoin = selfReturn;
    chain.innerJoin = selfReturn;
    chain.groupBy = selfReturn;
    return chain;
  };

  const dbMock = {
    transaction: vi.fn().mockImplementation(async (cb: (tx: any) => Promise<any>) => {
      const entry = txQueue[_txCallCount++];
      if (!entry) throw new Error(`Unexpected db.transaction call #${_txCallCount}`);

      let selectIdx = 0;
      let updateIdx = 0;
      let executeIdx = 0;

      const tx: any = {
        select: vi.fn().mockImplementation(() => {
          const result = entry.selects[selectIdx++] ?? [];
          return makeChain(result);
        }),
        update: vi.fn().mockImplementation(() => {
          const result = entry.updates[updateIdx++] ?? [];
          return makeChain(result);
        }),
        delete: vi.fn().mockImplementation(() => makeChain([])),
        insert: vi.fn().mockImplementation(() => makeChain([])),
        execute: vi.fn().mockImplementation(async () => ({ rows: entry.executes[executeIdx++] ?? [] })),
      };

      return cb(tx);
    }),
    // top-level db.select / db.update (used by some methods but not prepareNewRun)
    select: vi.fn().mockImplementation(() => makeChain([])),
    update: vi.fn().mockImplementation(() => makeChain([])),
  };

  const selectQueue: any[][] = [];
  const updateQueue: any[][] = [];

  // Enqueue a transaction with its sequence of select and update results.
  const enqueueTransaction = (
    selects: any[][],
    updates: any[][],
    executes: any[][] = [],
  ) => {
    txQueue.push({ selects, updates, executes });
  };

  const txCallCountRef = { get: () => _txCallCount, reset: () => { _txCallCount = 0; txQueue.length = 0; } };

  return { selectQueue, updateQueue, enqueueTransaction, txCallCount: txCallCountRef, dbMock };
});

vi.mock("../../server/db", () => ({
  db: dbMock,
  pool: { connect: vi.fn() },
  retryQuery: vi.fn().mockImplementation((fn: any) => fn()),
}));

// Mock every heavy import that DatabaseStorage's module-level code pulls in.
// We only need prepareNewRun to run; other methods are irrelevant here.
vi.mock("../../server/lib/auth/recovery-codes", () => ({
  compareRecoveryCode: vi.fn(),
}));
vi.mock("../../server/lib/output-sanitizer", () => ({
  stripInternalCritique: vi.fn((x: any) => x),
  containsInternalArtifacts: vi.fn(() => false),
  sanitizeProtocolOutput: vi.fn((x: any) => x),
}));
vi.mock("../../server/lib/runtime/output-tail-cleanup", () => ({
  cleanOutputTail: vi.fn((x: any) => x),
}));
vi.mock("../../server/lib/runtime/feature-flags", () => ({
  featureFlags: {},
}));
vi.mock("../../server/lib/util/normalize-loop-bound", () => ({
  normalizeLoopBound: vi.fn((x: any) => x),
}));
vi.mock("../../server/lib/runtime/session-state-guards", () => ({
  PROTECTED_TERMINAL_STATUSES: [],
  NON_TERMINAL_TARGETS: [],
  validateCompletionInvariants: vi.fn(),
}));
vi.mock("../../server/lib/runtime/status-taxonomy", () => ({
  TERMINAL_GUARD_STATUS_SET: new Set(),
  PROTECTED_TERMINAL_STATUS_SET: new Set(),
}));
vi.mock("../../server/lib/runtime/terminal-state-transition-audit", () => ({
  emitTerminalStateTransition: vi.fn(),
  isTerminalStatusForAudit: vi.fn(() => false),
}));
vi.mock("../../server/lib/runtime/terminal-outcome/feature-flag", () => ({
  isTerminalOutcomeV2Enabled: vi.fn(() => false),
}));
vi.mock("../../server/lib/runtime/terminal-outcome/publication-tuple-integrity", () => ({
  normalizeSynthValidationStateTuple: vi.fn((x: any) => x),
  isPublicationTupleContradictory: vi.fn(() => false),
}));
vi.mock("../../server/lib/runtime/adaptive-intelligence-guards", () => ({
  checkExecutionCoverageOverwrite: vi.fn(),
  checkV1MirrorLegacyWriter: vi.fn(),
}));
vi.mock("@shared/session-state-machine", () => ({
  isCanonicalCombination: vi.fn(() => true),
  isLegalSessionTransition: vi.fn(() => true),
  NON_TERMINAL_SESSION_STATUSES: [],
  assertCanonicalPublicationStateTuple: vi.fn(),
}));
vi.mock("@shared/decision-recovery-contract", () => ({
  assertStrictWithholdCodeForWrite: vi.fn(),
}));

// ─── Import DatabaseStorage after mocks are in place ─────────────────────────

import { DatabaseStorage } from "../../server/storage";

// ─── Helpers ─────────────────────────────────────────────────────────────────

// A minimal userSession row for the account path.
const makeAccountSession = (overrides: Record<string, any> = {}) => ({
  id: 1,
  sessionToken: "tok-abc",
  accountId: 42,
  inviteCodeId: null,
  isAdmin: false,
  hasRun: false,
  activeRunClaimId: null,
  ...overrides,
});

// A minimal lockedSession row (returned by the FOR UPDATE select on userSessions).
const makeLockedSession = (reservedRunBalance: number | null = null, activeRunClaimId: string | null = null) => ({
  id: 1,
  hasRun: false,
  reservedRunBalance,
  activeRunClaimId,
});

// The four selects inside prepareNewRun (account path, normal run):
//   1. userSessions plain read
//   2. active sessions check (returns [])
//   3. userSessions FOR UPDATE (idempotency / lock-order check)
//   4. accounts balance lookup (FOR UPDATE)
const accountSelects = (runBalance: number, reservedRunBalance: number | null = null) => [
  [makeAccountSession()],                    // select 1: userSessions plain read
  [],                                        // select 2: active sessions (none)
  [makeLockedSession(reservedRunBalance)],   // select 3: userSessions FOR UPDATE
  [{ runBalance }],                          // select 4: accounts balance (FOR UPDATE)
];

// The two updates inside prepareNewRun (account path, happy path):
//   1. accounts deduction (returns [{newBalance}])
//   2. userSessions hasRun reset + reservedRunBalance stamp (returns [])
const accountUpdates = (newBalance: number) => [
  [{ newBalance }],   // update 1: accounts deduction
  [],                 // update 2: userSessions.hasRun = false + reservedRunBalance stamp
];

// ─── Tests ───────────────────────────────────────────────────────────────────

describe("prepareNewRun — concurrency and account balance guardrails", () => {
  let stor: DatabaseStorage;

  beforeEach(() => {
    vi.clearAllMocks();
    txCallCount.reset();
    stor = new DatabaseStorage();
  });

  // ── 1. Race-closed: two serialized calls with balance=1, first wins ────────
  it("1. two concurrent requests serialized with balance=1: only first returns ok:true", async () => {
    // Transaction 1 (first concurrent caller acquires FOR UPDATE lock):
    //   selects runBalance=1, deduction succeeds → newBalance=0
    enqueueTransaction(
      accountSelects(1),
      accountUpdates(0),
    );
    // Transaction 2 (second concurrent caller, after lock release, reads updated balance=0):
    //   selects runBalance=0, balance check fails → no deduction performed
    enqueueTransaction(
      accountSelects(0),
      [],  // no update calls because balance check fails first
    );

    const [result1, result2] = await Promise.all([
      stor.prepareNewRun("tok-abc", 1, undefined, 0),
      stor.prepareNewRun("tok-abc", 1, undefined, 0),
    ]);

    // Exactly one should succeed.
    const successes = [result1, result2].filter(r => r.ok);
    const failures = [result1, result2].filter(r => !r.ok);

    expect(successes).toHaveLength(1);
    expect(successes[0].creditBalance).toBe(0);
    expect(successes[0].creditCost).toBe(1);

    expect(failures).toHaveLength(1);
    expect(failures[0].ok).toBe(false);
    expect(failures[0].viewOnly).toBe(true);
  });

  // ── 2. Two sequential calls with balance=2: both succeed ──────────────────
  it("2. two sequential calls with balance=2: both ok:true, balance decrements", async () => {
    enqueueTransaction(accountSelects(2), accountUpdates(1));
    enqueueTransaction(accountSelects(1), accountUpdates(0));

    const result1 = await stor.prepareNewRun("tok-abc", 1, undefined, 0);
    const result2 = await stor.prepareNewRun("tok-abc", 1, undefined, 0);

    expect(result1.ok).toBe(true);
    expect(result1.creditBalance).toBe(1);

    expect(result2.ok).toBe(true);
    expect(result2.creditBalance).toBe(0);
  });

  // ── 3. Balance=0: immediate rejection, no deduction ───────────────────────
  it("3. balance=0: returns ok:false without attempting deduction", async () => {
    enqueueTransaction(
      accountSelects(0),
      [],  // no updates expected
    );

    const result = await stor.prepareNewRun("tok-abc", 1, undefined, 0);

    expect(result.ok).toBe(false);
    expect(result.viewOnly).toBe(true);
    expect(result.reason).toMatch(/No runs remaining/i);
  });

  // ── 4. Insufficient balance for escalation (balance=1, needs 2) ───────────
  it("4. balance=1 with extraCreditCost=1 (needs 2): returns ok:false", async () => {
    enqueueTransaction(
      accountSelects(1),
      [],  // no updates expected
    );

    const result = await stor.prepareNewRun("tok-abc", 1, undefined, 1);

    expect(result.ok).toBe(false);
    expect(result.viewOnly).toBe(true);
    expect(result.reason).toMatch(/2 runs/i);
  });

  // ── 5. Escalation with sufficient balance (balance=2, needs 2) ────────────
  it("5. balance=2 with extraCreditCost=1 (needs 2): ok:true, deducts 2", async () => {
    enqueueTransaction(
      accountSelects(2),
      accountUpdates(0),
    );

    const result = await stor.prepareNewRun("tok-abc", 1, undefined, 1);

    expect(result.ok).toBe(true);
    expect(result.creditBalance).toBe(0);
    expect(result.creditCost).toBe(1);
    expect(result.reasoningEscalationCost).toBe(1);
  });

  // ── 6. Admin session bypasses balance check entirely ─────────────────────
  it("6. admin session: returns ok:true without touching accounts balance", async () => {
    // Only one select (userSessions) — no accounts query, no updates.
    enqueueTransaction(
      [[makeAccountSession({ isAdmin: true })]],  // just the userSession select
      [],
    );

    const result = await stor.prepareNewRun("tok-abc", 1, undefined, 0);

    expect(result.ok).toBe(true);
    // No creditBalance returned for admin bypass
    expect(result.creditBalance).toBeUndefined();
  });

  // ── 7. Active-session guard blocks concurrent run ─────────────────────────
  it("7. in-progress session: returns ok:false before touching balance", async () => {
    enqueueTransaction(
      [
        [makeAccountSession()],           // select 1: userSessions
        [{ id: 999 }],                    // select 2: active sessions (one found)
        // select 3 (userSessions FOR UPDATE) never reached
        // select 4 (accounts) never reached
      ],
      [],  // no updates
    );

    const result = await stor.prepareNewRun("tok-abc", 1, undefined, 0);

    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/in progress/i);
  });

  // ── 8. Account not found returns ok:false ────────────────────────────────
  it("8. account row not found: returns ok:false", async () => {
    enqueueTransaction(
      [
        [makeAccountSession()],          // userSessions plain read
        [],                              // active sessions (none)
        [makeLockedSession(null)],       // userSessions FOR UPDATE (no reservation)
        [],                              // accounts (empty — row not found)
      ],
      [],
    );

    const result = await stor.prepareNewRun("tok-abc", 1, undefined, 0);

    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/Account not found/i);
  });

  // ── 9. Defensive floor guard: deduction returns empty (race re-entrancy) ──
  it("9. deduction returns no rows (floor guard): returns ok:false", async () => {
    // The accounts SELECT returns balance=1 (check passes) but the UPDATE
    // WHERE runBalance >= amount returns no rows — simulates an extremely
    // unlikely re-entrancy scenario the defensive WHERE guard is designed for.
    enqueueTransaction(
      accountSelects(1),
      [
        [],  // update 1: deduction returns no rows (floor guard fires)
        // update 2 (userSessions reset) is never reached
      ],
    );

    const result = await stor.prepareNewRun("tok-abc", 1, undefined, 0);

    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/Insufficient run balance/i);
    expect(result.viewOnly).toBe(true);
  });

  // ── 10. Idempotent: second call with existing reservation skips deduction ─
  it("10. idempotent: reservedRunBalance already set returns ok:true without deducting again", async () => {
    // The userSessions FOR UPDATE select returns a row with reservedRunBalance=1,
    // indicating a prior prepareNewRun already deducted. No accounts lock or
    // deduction should occur.
    enqueueTransaction(
      [
        [makeAccountSession({ reservedRunBalance: 1, activeRunClaimId: "claim-1" })],
      ],
      [],  // no updates expected
      [[{
        status: "reserved",
        source: "account",
        account_id: 42,
        amount: 1,
        session_id: null,
        comparison_group_id: null,
        expected_session_count: null,
        binding_complete: false,
      }]],
    );

    const result = await stor.prepareNewRun("tok-abc", 1, undefined, 0);

    // Must succeed without deducting a second time.
    expect(result.ok).toBe(true);
    // No creditBalance in the idempotent return (balance not re-read).
    expect(result.creditBalance).toBeUndefined();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// atomicClaimSessionToken — cost-mismatch regression tests (Task #2481)
//
// Covers the case where escalationExtraCost differs between the prepare call
// and the run call, which would previously cause undercharging.
// ─────────────────────────────────────────────────────────────────────────────

describe("atomicClaimSessionToken — prepare/run cost mismatch", () => {
  let stor: InstanceType<typeof DatabaseStorage>;

  beforeEach(async () => {
    txCallCount.reset();
    const { DatabaseStorage } = await import("../../server/storage");
    stor = new DatabaseStorage();
  });

  // Helper: locked userSessions row for atomicClaimSessionToken
  const makeLockedClaim = (reservedRunBalance: number | null) => ({
    id: 1,
    accountId: 42,
    hasRun: false,
    reservedRunBalance,
    activeRunClaimId: reservedRunBalance === null ? null : "claim-1",
  });

  const reservedClaim = (amount: number = 1) => ({
    claim_id: "claim-1",
    user_session_id: 1,
    source: "account",
    account_id: 42,
    amount,
    status: "reserved",
    expected_session_count: null,
  });

  // ── 11. Normal path: reserved === amount, no shortfall ────────────────────
  it("11. reserved === amount: claims token, no extra deduction", async () => {
    enqueueTransaction(
      [
        [makeLockedClaim(1)],            // userSessions FOR UPDATE
        // accounts NOT locked — no shortfall
      ],
      [
        [{ id: "sid-1" }],              // userSessions claim
      ],
      [[reservedClaim(1)], [{ claim_id: "claim-1" }]],
    );

    const result = await stor.atomicClaimSessionToken("tok-abc", 42, 1);
    expect(result.ok).toBe(true);
  });

  // ── 12. Undercharge prevention: reserved < amount (shortfall), balance ok ─
  it("12. reserved=1 run=2 with balance=5: deducts shortfall, returns ok:true", async () => {
    enqueueTransaction(
      [
        [makeLockedClaim(1)],            // userSessions FOR UPDATE (reserved=1)
        [{ runBalance: 5 }],            // accounts FOR UPDATE (shortfall check)
      ],
      [
        [{ newBalance: 4 }],            // accounts deduction (shortfall=1)
        [{ id: "sid-1" }],             // userSessions claim
      ],
      [[reservedClaim(1)], [{ claim_id: "claim-1" }]],
    );

    const result = await stor.atomicClaimSessionToken("tok-abc", 42, 2);
    expect(result.ok).toBe(true);
  });

  // ── 13. Undercharge prevention: reserved < amount, balance insufficient ───
  it("13. reserved=1 run=2 with balance=0: insufficient shortfall, returns ok:false", async () => {
    enqueueTransaction(
      [
        [makeLockedClaim(1)],            // userSessions FOR UPDATE (reserved=1)
        [{ runBalance: 0 }],            // accounts FOR UPDATE (balance=0, shortfall=1)
      ],
      [],                               // no updates — rejected before deduction
      [[reservedClaim(1)]],
    );

    const result = await stor.atomicClaimSessionToken("tok-abc", 42, 2);
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/escalation cost/i);
  });

  // ── 14. Bypass path: no reservation, balance sufficient ──────────────────
  it("14. bypass (no reservation): deducts full amount from accounts, claims token", async () => {
    enqueueTransaction(
      [
        [makeLockedClaim(null)],         // userSessions FOR UPDATE (no reservation)
        [{ runBalance: 3 }],            // accounts FOR UPDATE
      ],
      [
        [{ newBalance: 2 }],            // accounts deduction
        [{ id: "sid-1" }],             // userSessions claim
      ],
      [[]],
    );

    const result = await stor.atomicClaimSessionToken("tok-abc", 42, 1);
    expect(result.ok).toBe(true);
  });
});
