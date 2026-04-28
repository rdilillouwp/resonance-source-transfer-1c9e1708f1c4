/**
 * Task #1159 — unit coverage for the heartbeat-aware session poller
 * extracted into `scripts/qa/_session-poller.ts`.
 *
 * Covers the three behaviors the task spec calls out:
 *   1. `snapshotChanged` equality — null prev counts as "changed",
 *      identical scalars count as "unchanged", any one differing scalar
 *      counts as "changed".
 *   2. `isTerminalSnapshot` — a session is terminal iff its `status` is
 *      in TERMINAL_STATUSES OR its adaptiveIntelligence.deliveryState
 *      starts with one of the terminal-delivery prefixes.
 *   3. `recheckMissedTerminals` (the B→C re-check branch) — a row tagged
 *      B_STALE_WATCHDOG whose session has since reached terminal is
 *      demoted to C_TERMINAL_MISSED, the `stale_watchdog: …` error
 *      suffix is scrubbed, and `terminalAt` prefers the snapshot's
 *      `lastPhaseCompletedAt` over wall-clock.
 *
 * The poller queries the `sessions` table via the shared `db` handle.
 * The test stubs `../../server/db` so the chain
 * `db.select(...).from(sessions).where(...)` returns canned snapshot
 * rows without needing a real database. `drizzle-orm`'s `eq` is stubbed
 * to a no-op so the where-predicate construction does not blow up.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

// `pollOne` and `fetchDiagnosticSnapshot` ultimately call
// `db.select({...}).from(sessions).where(eq(sessions.id, sessionId))`.
// We stub the chain so each call resolves to whatever the test pushed
// onto `nextRows`. Each entry is the array `pollOne` destructures the
// first element from — push `[]` for "row vanished".
//
// vi.mock factories are hoisted to the top of the module, so the mock
// objects must be declared via vi.hoisted() to be available inside
// them.
const { nextRows, selectMock, fromMock, whereMock } = vi.hoisted(() => {
  const nextRows: Array<Array<Record<string, unknown>>> = [];
  const whereMock = vi.fn(async () => {
    if (nextRows.length === 0) {
      throw new Error(
        "test bug: db.where() called but no nextRows entry was queued",
      );
    }
    return nextRows.shift();
  });
  const fromMock = vi.fn(() => ({ where: whereMock }));
  const selectMock = vi.fn(() => ({ from: fromMock }));
  return { nextRows, selectMock, fromMock, whereMock };
});

vi.mock("../../server/db", () => ({
  db: { select: selectMock },
}));

vi.mock("drizzle-orm", () => ({
  eq: () => ({}),
}));

// Schema columns are accessed as object properties for the select()
// projection. The poller only reads them — it never inspects their
// runtime shape — so plain string sentinels are sufficient.
vi.mock("../../shared/schema", () => ({
  sessions: new Proxy(
    {},
    {
      get: (_target, prop) => `col:${String(prop)}`,
    },
  ),
}));

// Import AFTER vi.mock so the stubs are in place when the module's
// top-level imports resolve.
import {
  isTerminalSnapshot,
  snapshotChanged,
  recheckMissedTerminals,
  type SessionSnapshot,
  type PollableRow,
} from "../../scripts/qa/_session-poller.js";

function snap(overrides: Partial<SessionSnapshot> = {}): SessionSnapshot {
  return {
    status: "executing",
    finalStatus: null,
    outputStatus: null,
    currentPhaseIndex: 1,
    completedCount: 1,
    lastPhaseCompletedAt: "2026-04-28T12:00:00.000Z",
    updatedAt: "2026-04-28T12:00:05.000Z",
    deliveryState: "in_progress",
    ...overrides,
  };
}

beforeEach(() => {
  nextRows.length = 0;
  selectMock.mockClear();
  fromMock.mockClear();
  whereMock.mockClear();
});

describe("snapshotChanged", () => {
  it("treats a null prev snapshot as 'changed' (first observation)", () => {
    expect(snapshotChanged(null, snap())).toBe(true);
  });

  it("returns false when every tracked scalar is identical", () => {
    const a = snap();
    const b = snap();
    expect(snapshotChanged(a, b)).toBe(false);
  });

  it("returns true when status differs", () => {
    expect(snapshotChanged(snap({ status: "executing" }), snap({ status: "completed" }))).toBe(true);
  });

  it("returns true when finalStatus differs", () => {
    expect(snapshotChanged(snap({ finalStatus: null }), snap({ finalStatus: "completed" }))).toBe(true);
  });

  it("returns true when outputStatus differs", () => {
    expect(snapshotChanged(snap({ outputStatus: null }), snap({ outputStatus: "ready" }))).toBe(true);
  });

  it("returns true when currentPhaseIndex differs", () => {
    expect(snapshotChanged(snap({ currentPhaseIndex: 1 }), snap({ currentPhaseIndex: 2 }))).toBe(true);
  });

  it("returns true when lastPhaseCompletedAt differs", () => {
    expect(
      snapshotChanged(
        snap({ lastPhaseCompletedAt: "2026-04-28T12:00:00.000Z" }),
        snap({ lastPhaseCompletedAt: "2026-04-28T12:00:30.000Z" }),
      ),
    ).toBe(true);
  });

  it("returns true when updatedAt differs", () => {
    expect(
      snapshotChanged(
        snap({ updatedAt: "2026-04-28T12:00:05.000Z" }),
        snap({ updatedAt: "2026-04-28T12:00:10.000Z" }),
      ),
    ).toBe(true);
  });

  it("returns true when deliveryState differs", () => {
    expect(
      snapshotChanged(snap({ deliveryState: "in_progress" }), snap({ deliveryState: "delivered_full" })),
    ).toBe(true);
  });

  it("ignores deep churn inside fields it does not track", () => {
    // `completedCount` is a duplicate of `currentPhaseIndex` and is not
    // part of the scalar comparison set. Two snapshots that differ ONLY
    // on a field outside the tracked set must read as "unchanged".
    const a = snap({ completedCount: 1 });
    const b = snap({ completedCount: 99 });
    expect(snapshotChanged(a, b)).toBe(false);
  });
});

describe("isTerminalSnapshot", () => {
  it("returns false for an in-progress session", () => {
    expect(
      isTerminalSnapshot(snap({ status: "executing", deliveryState: "in_progress" })),
    ).toBe(false);
  });

  it("returns true when status is in TERMINAL_STATUSES", () => {
    expect(
      isTerminalSnapshot(snap({ status: "completed", deliveryState: "in_progress" })),
    ).toBe(true);
    expect(
      isTerminalSnapshot(snap({ status: "hardlocked", deliveryState: null })),
    ).toBe(true);
    expect(
      isTerminalSnapshot(snap({ status: "withheld", deliveryState: null })),
    ).toBe(true);
  });

  it("returns true when deliveryState starts with a terminal prefix", () => {
    // Status non-terminal but deliveryState terminal → terminal.
    expect(
      isTerminalSnapshot(snap({ status: "executing", deliveryState: "delivered_full" })),
    ).toBe(true);
    expect(
      isTerminalSnapshot(snap({ status: "executing", deliveryState: "no_artifact_x" })),
    ).toBe(true);
  });

  it("returns false when both status and deliveryState are null", () => {
    expect(
      isTerminalSnapshot(snap({ status: null, deliveryState: null })),
    ).toBe(false);
  });
});

describe("recheckMissedTerminals — B→C re-check branch", () => {
  it("demotes B_STALE_WATCHDOG to C_TERMINAL_MISSED when the session is now terminal", async () => {
    const onPersist = vi.fn();
    const log = vi.fn();
    const rows: PollableRow[] = [
      {
        idx: 1,
        sessionId: 42,
        failureMode: "B_STALE_WATCHDOG",
        terminalStatus: "STALL",
        error: "boom | stale_watchdog: no progress for 130s, updatedAt age 130s",
      },
    ];
    // pollOne queries the DB once for this row. Return a terminal row
    // with a known `lastPhaseCompletedAt` so we can assert that
    // terminalAt prefers the snapshot's value over wall-clock.
    nextRows.push([
      {
        status: "completed",
        finalStatus: "completed",
        outputStatus: "ready",
        currentPhaseIndex: 7,
        lastPhaseCompletedAt: new Date("2026-04-28T12:34:56.000Z"),
        updatedAt: new Date("2026-04-28T12:34:57.000Z"),
        ai: { deliveryState: "delivered_full" },
      },
    ]);

    await recheckMissedTerminals(rows, { onPersist, log });

    expect(rows[0].failureMode).toBe("C_TERMINAL_MISSED");
    expect(rows[0].terminalStatus).toBe("completed");
    expect(rows[0].terminalAt).toBe("2026-04-28T12:34:56.000Z");
    // The `stale_watchdog: …` suffix must be scrubbed but the prior
    // pipe-separated context is preserved.
    expect(rows[0].error).toBe("boom");
    // onPersist is invoked exactly once for the demoted row.
    expect(onPersist).toHaveBeenCalledTimes(1);
    // A demotion log line is emitted.
    expect(log).toHaveBeenCalledWith(
      expect.stringContaining("demoted to C_TERMINAL_MISSED"),
    );
  });

  it("nulls the error field when the only content was the stale_watchdog suffix", async () => {
    const rows: PollableRow[] = [
      {
        idx: 2,
        sessionId: 43,
        failureMode: "B_STALE_WATCHDOG",
        terminalStatus: "STALL",
        // Matches the exact shape pollUntilTerminalHeartbeat appends
        // when the original `error` was null/empty: a stripped leading
        // " | stale_watchdog: …" segment with no other context.
        error: "| stale_watchdog: no progress for 130s, updatedAt age 130s",
      },
    ];
    nextRows.push([
      {
        status: "completed",
        finalStatus: "completed",
        outputStatus: "ready",
        currentPhaseIndex: 7,
        lastPhaseCompletedAt: new Date("2026-04-28T13:00:00.000Z"),
        updatedAt: new Date("2026-04-28T13:00:00.000Z"),
        ai: { deliveryState: "delivered_full" },
      },
    ]);

    await recheckMissedTerminals(rows, { log: () => {} });

    expect(rows[0].failureMode).toBe("C_TERMINAL_MISSED");
    expect(rows[0].error).toBeNull();
  });

  it("leaves a B_STALE_WATCHDOG row untouched when the session is still non-terminal on re-check", async () => {
    const onPersist = vi.fn();
    const log = vi.fn();
    const rows: PollableRow[] = [
      {
        idx: 3,
        sessionId: 44,
        failureMode: "B_STALE_WATCHDOG",
        terminalStatus: "STALL",
        error: "stale_watchdog: no progress for 130s, updatedAt age 130s",
      },
    ];
    nextRows.push([
      {
        status: "executing",
        finalStatus: null,
        outputStatus: null,
        currentPhaseIndex: 3,
        lastPhaseCompletedAt: new Date("2026-04-28T12:00:00.000Z"),
        updatedAt: new Date("2026-04-28T12:00:05.000Z"),
        ai: { deliveryState: "in_progress" },
      },
    ]);

    await recheckMissedTerminals(rows, { onPersist, log });

    expect(rows[0].failureMode).toBe("B_STALE_WATCHDOG");
    expect(rows[0].terminalStatus).toBe("STALL");
    expect(rows[0].error).toContain("stale_watchdog:");
    expect(onPersist).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
  });

  it("skips rows that are not B_STALE_WATCHDOG without polling the DB", async () => {
    const rows: PollableRow[] = [
      { idx: 4, sessionId: 45, failureMode: "A_PROGRESSING_TERMINAL", terminalStatus: "completed" },
      { idx: 5, sessionId: null, failureMode: "D_SUBMISSION_FAILURE" },
      { idx: 6, sessionId: 46, failureMode: "C_TERMINAL_MISSED", terminalStatus: "completed" },
    ];

    await recheckMissedTerminals(rows, { log: () => {} });

    // No DB calls: every row was filtered out by the guard.
    expect(selectMock).not.toHaveBeenCalled();
    expect(rows[0].failureMode).toBe("A_PROGRESSING_TERMINAL");
    expect(rows[1].failureMode).toBe("D_SUBMISSION_FAILURE");
    expect(rows[2].failureMode).toBe("C_TERMINAL_MISSED");
  });

  it("falls back to wall-clock terminalAt when the snapshot has neither lastPhaseCompletedAt nor updatedAt", async () => {
    const rows: PollableRow[] = [
      {
        idx: 7,
        sessionId: 47,
        failureMode: "B_STALE_WATCHDOG",
        terminalStatus: "STALL",
      },
    ];
    nextRows.push([
      {
        status: "completed",
        finalStatus: "completed",
        outputStatus: "ready",
        currentPhaseIndex: 7,
        lastPhaseCompletedAt: null,
        updatedAt: null,
        ai: { deliveryState: null },
      },
    ]);

    const before = Date.now();
    await recheckMissedTerminals(rows, { log: () => {} });
    const after = Date.now();

    expect(rows[0].failureMode).toBe("C_TERMINAL_MISSED");
    expect(rows[0].terminalAt).toBeDefined();
    const ts = new Date(rows[0].terminalAt!).getTime();
    expect(ts).toBeGreaterThanOrEqual(before);
    expect(ts).toBeLessThanOrEqual(after);
  });
});
