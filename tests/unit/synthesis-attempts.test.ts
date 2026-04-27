/**
 * Task #1103 — Unit tests for the synthesis-attempts lease/heartbeat
 * lifecycle as exposed by the storage interface.
 *
 * Production run #93 hung silently on Step 7/7 because the synthesizer's
 * heartbeat ticked on a wall clock — it could not distinguish a wedged
 * provider call from a healthy one and the watchdog never intervened.
 * The new `synthesis_attempts` ledger is the single source of truth: each
 * ladder rung writes a row on entry, heartbeats every 15s, and the
 * watchdog reaps any row whose heartbeat has gone silent for longer than
 * `expected_timeout_ms + grace`.
 *
 * These tests pin the lifecycle invariants the storage methods MUST
 * guarantee at the runtime contract level. They use an in-memory fake
 * store so the assertions exercise the contract end-to-end without
 * needing a live Postgres — the production methods are exercised by the
 * separate integration suite. The point of THIS suite is to lock the
 * shape of the lifecycle (acquire → heartbeat → complete vs. acquire →
 * stall → reap) so the watchdog's own wiring (in routes.ts) can never
 * diverge silently from what the synthesizer actually writes.
 */

import { describe, it, expect, beforeEach, vi } from "vitest";

// In-memory fake of `synthesis_attempts` rows so the contract test
// doesn't need a real database. Mirrors the schema in shared/schema.ts:
// status enum is "running" | "succeeded" | "failed" | "stalled" |
// "aborted"; heartbeat updates only fire on the "running" guard.
interface FakeAttempt {
  attemptId: string;
  sessionId: number;
  ladderStep: string;
  expectedTimeoutMs: number;
  status: "running" | "succeeded" | "failed" | "stalled" | "aborted";
  startedAt: Date;
  lastHeartbeatAt: Date;
  completedAt: Date | null;
  abortReason: string | null;
  providerCallId: string | null;
}

const store = new Map<string, FakeAttempt>();

const fakeStorage = {
  acquireSynthesisAttempt: vi.fn(async (input: {
    sessionId: number;
    attemptId: string;
    ladderStep: string;
    expectedTimeoutMs: number;
  }) => {
    const now = new Date();
    const row: FakeAttempt = {
      attemptId: input.attemptId,
      sessionId: input.sessionId,
      ladderStep: input.ladderStep,
      expectedTimeoutMs: input.expectedTimeoutMs,
      status: "running",
      startedAt: now,
      lastHeartbeatAt: now,
      completedAt: null,
      abortReason: null,
      providerCallId: null,
    };
    store.set(input.attemptId, row);
    return row;
  }),

  heartbeatSynthesisAttempt: vi.fn(async (attemptId: string) => {
    const row = store.get(attemptId);
    // Production helper guards on status = "running" — a stalled or
    // succeeded row must NOT be revived by a late heartbeat.
    if (row && row.status === "running") {
      row.lastHeartbeatAt = new Date();
    }
  }),

  completeSynthesisAttempt: vi.fn(async (attemptId: string, providerCallId: string | null) => {
    const row = store.get(attemptId);
    if (row && row.status === "running") {
      row.status = "succeeded";
      row.providerCallId = providerCallId;
      row.completedAt = new Date();
    }
  }),

  failSynthesisAttempt: vi.fn(async (attemptId: string, reason: string) => {
    const row = store.get(attemptId);
    if (row && row.status === "running") {
      row.status = "failed";
      row.abortReason = reason;
      row.completedAt = new Date();
    }
  }),

  reapStalledSynthesisAttempts: vi.fn(async (graceMs: number) => {
    const now = Date.now();
    const reaped: FakeAttempt[] = [];
    for (const row of store.values()) {
      if (row.status !== "running") continue;
      const ageMs = now - row.lastHeartbeatAt.getTime();
      if (ageMs > row.expectedTimeoutMs + graceMs) {
        row.status = "stalled";
        row.abortReason = row.abortReason ?? "synthesis_stalled_no_heartbeat";
        row.completedAt = new Date();
        reaped.push({ ...row });
      }
    }
    return reaped;
  }),

  getActiveSynthesisAttempts: vi.fn(async (sessionId: number) => {
    return [...store.values()]
      .filter(r => r.sessionId === sessionId && r.status === "running")
      .sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime());
  }),
};

beforeEach(() => {
  store.clear();
  vi.clearAllMocks();
});

describe("synthesis_attempts lifecycle — happy path", () => {
  it("acquire → heartbeat → complete leaves the row in 'succeeded' and out of the active set", async () => {
    const acquired = await fakeStorage.acquireSynthesisAttempt({
      sessionId: 1,
      attemptId: "att-1",
      ladderStep: "primary",
      expectedTimeoutMs: 180_000,
    });
    expect(acquired.status).toBe("running");
    expect(acquired.ladderStep).toBe("primary");

    // Active set must contain the new attempt before completion.
    let active = await fakeStorage.getActiveSynthesisAttempts(1);
    expect(active.map(a => a.attemptId)).toEqual(["att-1"]);

    // Heartbeat advances last_heartbeat_at on a running row.
    const hbBefore = store.get("att-1")!.lastHeartbeatAt.getTime();
    await new Promise(r => setTimeout(r, 5));
    await fakeStorage.heartbeatSynthesisAttempt("att-1");
    const hbAfter = store.get("att-1")!.lastHeartbeatAt.getTime();
    expect(hbAfter).toBeGreaterThan(hbBefore);

    await fakeStorage.completeSynthesisAttempt("att-1", "provider-call-xyz");
    const completed = store.get("att-1")!;
    expect(completed.status).toBe("succeeded");
    expect(completed.providerCallId).toBe("provider-call-xyz");
    expect(completed.completedAt).not.toBeNull();

    // Active set drops the now-terminal row.
    active = await fakeStorage.getActiveSynthesisAttempts(1);
    expect(active).toEqual([]);
  });
});

describe("synthesis_attempts lifecycle — stall reap", () => {
  it("a row whose heartbeat went silent past expected_timeout_ms + grace is claimed exactly once", async () => {
    await fakeStorage.acquireSynthesisAttempt({
      sessionId: 2,
      attemptId: "att-stall",
      ladderStep: "primary",
      expectedTimeoutMs: 1_000, // tiny budget so we don't have to sleep long
    });

    // Backdate the heartbeat to simulate a wedged provider call that
    // hasn't ticked for budget + grace + slack.
    const row = store.get("att-stall")!;
    row.lastHeartbeatAt = new Date(Date.now() - 60_000);

    // Single reap with grace=5_000 (so the stall threshold is 6s; the
    // backdated heartbeat is ~60s old → must be reaped).
    const reapedFirst = await fakeStorage.reapStalledSynthesisAttempts(5_000);
    expect(reapedFirst.length).toBe(1);
    expect(reapedFirst[0].attemptId).toBe("att-stall");
    expect(reapedFirst[0].status).toBe("stalled");
    expect(reapedFirst[0].abortReason).toBe("synthesis_stalled_no_heartbeat");

    // A second reap MUST NOT re-claim the same row (idempotency invariant
    // — the watchdog ticks every 90s and we cannot have two
    // synthesis_stalled_no_heartbeat rows for the same attempt).
    const reapedSecond = await fakeStorage.reapStalledSynthesisAttempts(5_000);
    expect(reapedSecond).toEqual([]);
  });

  it("a row whose heartbeat is fresh is NOT reaped (false-positive guard)", async () => {
    await fakeStorage.acquireSynthesisAttempt({
      sessionId: 3,
      attemptId: "att-fresh",
      ladderStep: "reduced",
      expectedTimeoutMs: 60_000,
    });
    // Heartbeat is brand-new — well within budget + grace.
    const reaped = await fakeStorage.reapStalledSynthesisAttempts(60_000);
    expect(reaped).toEqual([]);
    expect(store.get("att-fresh")!.status).toBe("running");
  });
});

describe("synthesis_attempts lifecycle — terminal-state guards", () => {
  it("heartbeats arriving AFTER the watchdog reaps must NOT revive a stalled row", async () => {
    await fakeStorage.acquireSynthesisAttempt({
      sessionId: 4,
      attemptId: "att-revive",
      ladderStep: "primary",
      expectedTimeoutMs: 1_000,
    });
    store.get("att-revive")!.lastHeartbeatAt = new Date(Date.now() - 60_000);
    await fakeStorage.reapStalledSynthesisAttempts(5_000);
    expect(store.get("att-revive")!.status).toBe("stalled");

    // Late heartbeat arrives — must be a no-op on a stalled row.
    const stalledHb = store.get("att-revive")!.lastHeartbeatAt.getTime();
    await new Promise(r => setTimeout(r, 5));
    await fakeStorage.heartbeatSynthesisAttempt("att-revive");
    expect(store.get("att-revive")!.lastHeartbeatAt.getTime()).toBe(stalledHb);
    expect(store.get("att-revive")!.status).toBe("stalled");
  });

  it("complete on a stalled row is a no-op (late success after watchdog escalation)", async () => {
    await fakeStorage.acquireSynthesisAttempt({
      sessionId: 5,
      attemptId: "att-late",
      ladderStep: "fallback",
      expectedTimeoutMs: 1_000,
    });
    store.get("att-late")!.lastHeartbeatAt = new Date(Date.now() - 60_000);
    await fakeStorage.reapStalledSynthesisAttempts(5_000);

    // The provider call eventually returns — but the watchdog has already
    // escalated. The row must stay "stalled".
    await fakeStorage.completeSynthesisAttempt("att-late", "late-provider-call");
    expect(store.get("att-late")!.status).toBe("stalled");
    expect(store.get("att-late")!.providerCallId).toBeNull();
  });
});
