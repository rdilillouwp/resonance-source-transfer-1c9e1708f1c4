/**
 * Task #1073 — dedicated behavioral coverage for
 * `DatabaseStorage.markSessionFailedWithRetry` (server/storage.ts).
 *
 * Pre-#1073, an invalid `maxRetries` (undefined / NaN / 0 / negative)
 * caused the for-loop guard to evaluate `false` on the first iteration,
 * the function returned `false` from its terminal `return false` path
 * without ever issuing the DB writes, and no audit/diagnostic was
 * emitted. The result was a session that "failed silently" — observed
 * in the wild as sessions still showing `executing/retrying` status
 * long after their phases had errored out.
 *
 * Architect review of #1073 specifically called out that the retryQuery
 * wiring tests do not transitively cover this method (different control
 * flow, boolean return, internal DB sequence). This file adds dedicated
 * behavioral coverage for the bound-normalization wiring on this method.
 *
 * Approach: stub the entire `db` module (re-exported by server/storage.ts)
 * via vi.mock so we can deterministically observe how many times the
 * `db.update().set().where()` chain is invoked under each bound input.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const EMPTY_BODY_SHA256 = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
const CANONICAL_DECISION_ID = "cpd-v2-test-mark-session-failed";

// We intercept the `db` re-exports by mocking the source module. storage.ts
// imports `db` from "./db" which is "server/db.ts" relative to repo root.
//
// Chain shape (Task #1675 update): markSessionFailedWithRetry now uses
// .returning({ id }) on the sessions update to detect 0-row no-ops and
// suppress side-effect emissions when the WHERE downgrade-guard fires.
// The mock chain must expose .returning() after .where() and resolve to
// a non-empty array so the happy path (>0 rows) proceeds normally.
const updateMock = vi.fn();
const selectMock = vi.fn();
const fromMock = vi.fn();
const selectWhereMock = vi.fn();
const setMock = vi.fn();
const whereMock = vi.fn();
const returningMock = vi.fn();
const updateChain = { set: setMock };
const selectChain = { from: fromMock };
const fromChain = { where: selectWhereMock };
const setChain = { where: whereMock };
// whereChain is a sync object (Drizzle builder pattern), not a Promise.
// .returning() is called synchronously; the await is on the entire expression.
const whereChain = { returning: returningMock };

vi.mock("../../server/db", () => {
  // Reset the chain on every module instantiation. The chain returns
  // resolved promises so the storage method's `await` resolves and the
  // happy path returns true.
  setMock.mockReturnValue(setChain);
  updateMock.mockReturnValue(updateChain);
  selectMock.mockReturnValue(selectChain);
  fromMock.mockReturnValue(fromChain);
  selectWhereMock.mockResolvedValue([
    {
      status: "failed",
      publicationState: "failed",
      terminalDecisionId: CANONICAL_DECISION_ID,
      terminalDecisionBodySha256: EMPTY_BODY_SHA256,
    },
  ]);
  // .where() returns a builder object (not a promise) so .returning() can chain.
  whereMock.mockReturnValue(whereChain);
  // .returning() resolves to a non-empty array → simulates ≥1 row updated,
  // so the happy-path (>0 rows) branch fires and emitTerminalStateTransition runs.
  returningMock.mockResolvedValue([{ id: 1 }]);
  return {
    db: { update: updateMock, select: selectMock, insert: vi.fn() },
    retryQuery: async <T>(fn: () => Promise<T>) => fn(),
  };
});

let canonicalWriterSpy: ReturnType<typeof vi.spyOn> | null = null;

// drizzle-orm helpers are referenced inside storage.ts top-level imports
// and used by `eq`, `and`, `sql` calls inside the method body. Provide
// no-op stubs so the calls don't blow up.
vi.mock("drizzle-orm", async () => {
  const actual =
    await vi.importActual<typeof import("drizzle-orm")>("drizzle-orm");
  return {
    ...actual,
    eq: vi.fn(() => ({})),
    and: vi.fn(() => ({})),
    or: vi.fn(() => ({})),
    sql: Object.assign(
      ((..._args: unknown[]) => ({})) as unknown as typeof actual.sql,
      { raw: vi.fn(() => ({})) },
    ) as unknown as typeof actual.sql,
  };
});

describe("markSessionFailedWithRetry — invalid bounds still attempt once (Task #1073)", () => {
  let warnSpy: ReturnType<typeof vi.spyOn>;
  let errorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    process.env.DATABASE_URL ??= "postgres://test:test@localhost:5432/test";
    warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    updateMock.mockClear();
    selectMock.mockClear();
    fromMock.mockClear();
    selectWhereMock.mockClear();
    setMock.mockClear();
    whereMock.mockClear();
    returningMock.mockClear();
    setMock.mockReturnValue(setChain);
    updateMock.mockReturnValue(updateChain);
    selectMock.mockReturnValue(selectChain);
    fromMock.mockReturnValue(fromChain);
    selectWhereMock.mockResolvedValue([
      {
        status: "failed",
        publicationState: "failed",
        terminalDecisionId: CANONICAL_DECISION_ID,
        terminalDecisionBodySha256: EMPTY_BODY_SHA256,
      },
    ]);
    if (!canonicalWriterSpy) {
      const { storage } = await import("../../server/storage");
      canonicalWriterSpy = vi.spyOn(storage, "persistNonDeliveryTerminalDecision");
    }
    canonicalWriterSpy.mockReset().mockImplementation(async (args) => ({
      disposition: "committed" as const,
      committed: true as const,
      sessionId: args.sessionId,
      canonicalPublicationDecisionId: CANONICAL_DECISION_ID,
      selectedBodySha256: EMPTY_BODY_SHA256,
      terminalCommittedAt: "2026-08-18T00:00:00.000Z",
      routeExecutionGeneration: 1,
    }));
    // .where() returns a builder object (not a Promise) so .returning() can chain.
    whereMock.mockReturnValue(whereChain);
    // .returning() resolves to a non-empty array → ≥1 row updated → happy path.
    returningMock.mockResolvedValue([{ id: 1 }]);
  });

  afterEach(() => {
    warnSpy.mockRestore();
    errorSpy.mockRestore();
  });

  // NOTE: We deliberately do NOT test `maxRetries === undefined` here —
  // TypeScript's default-parameter syntax `maxRetries: number = 3`
  // substitutes the literal `3` before the function body runs, so
  // undefined never reaches our normalizer. The real risk vector for
  // this method is callers explicitly passing NaN / 0 / negative values
  // (e.g. derived from a config field, runtime arithmetic, or a JSON
  // payload), which is what we exercise below.

  it("attempts the DB write at least once when maxRetries is NaN", async () => {
    const { storage } = await import("../../server/storage");
    const result = await storage.markSessionFailedWithRetry(
      12556,
      0,
      "test",
      Number.NaN,
    );
    expect(result).toBe(true);
    expect(updateMock.mock.calls.length).toBeGreaterThanOrEqual(1);
  });

  it("attempts the DB write at least once when maxRetries is 0", async () => {
    const { storage } = await import("../../server/storage");
    const result = await storage.markSessionFailedWithRetry(
      12557,
      0,
      "test",
      0,
    );
    expect(result).toBe(true);
    expect(updateMock.mock.calls.length).toBeGreaterThanOrEqual(1);
  });

  it("attempts the DB write at least once when maxRetries is -1", async () => {
    const { storage } = await import("../../server/storage");
    const result = await storage.markSessionFailedWithRetry(
      12558,
      0,
      "test",
      -1,
    );
    expect(result).toBe(true);
    expect(updateMock.mock.calls.length).toBeGreaterThanOrEqual(1);
  });

  it("does NOT log normalization warning for a valid maxRetries", async () => {
    const { storage } = await import("../../server/storage");
    await storage.markSessionFailedWithRetry(12559, 0, "test", 3);
    const warned = warnSpy.mock.calls.some((c) =>
      String(c[0]).includes("[markSessionFailedWithRetry-NORMALIZED]"),
    );
    expect(warned).toBe(false);
  });

  it("returns false (not silently true) when the DB write fails on every normalized attempt", async () => {
    // Simulate persistent DB failure. The method should still attempt once
    // (because we normalized to safeMin=1) and then return false from the
    // terminal path — NOT silently return false from a zero-iteration loop.
    // The current writer is the canonical non-delivery authority, so reject
    // that seam to simulate a persistent terminal-write failure.
    canonicalWriterSpy!.mockRejectedValue(new Error("connection refused"));
    const { storage } = await import("../../server/storage");
    const result = await storage.markSessionFailedWithRetry(
      12560,
      0,
      "test",
      Number.NaN,
    );
    expect(result).toBe(false);
    // Critical: the failing path must have actually invoked db.update at
    // least once, proving the loop body executed.
    expect(canonicalWriterSpy!.mock.calls.length).toBeGreaterThanOrEqual(1);
    // And it must have logged the normalization warning before the
    // attempt, so future operators have an audit trail of the bad input.
    const warned = warnSpy.mock.calls.some((c) =>
      String(c[0]).includes("[markSessionFailedWithRetry-NORMALIZED]"),
    );
    expect(warned).toBe(true);
    // And the [CRITICAL] failure error must have been logged.
    const errored = errorSpy.mock.calls.some((c) =>
      String(c[0]).includes("[CRITICAL] Failed to mark session"),
    );
    expect(errored).toBe(true);
  });
});
