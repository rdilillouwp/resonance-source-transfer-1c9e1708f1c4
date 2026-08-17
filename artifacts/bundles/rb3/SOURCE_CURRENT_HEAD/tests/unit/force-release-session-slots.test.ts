// ═══════════════════════════════════════════════════════════════════════════
// CONCURRENCY THROTTLE — forceReleaseSessionSlots (Task #2500)
//
// Pins the stall-watchdog slot-reclaim invariant: when a mid-run stalled
// session is terminated by the ghost watchdog, forceReleaseSessionSlots()
// must immediately free every slot the session holds and admit queued callers
// rather than waiting for the hung async path to eventually release them.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, it, expect, vi, afterEach } from "vitest";

process.env.MAX_CONCURRENT_AI_CALLS = "2";
process.env.THROTTLE_QUEUE_TIMEOUT_MS = "2000";
// Disable attribution to prevent the async import inside withConcurrencyThrottle
// from delaying acquire() — if attribution is ON, the throttle awaits two module
// imports before calling acquire(), so C is not yet queued when forceReleaseSessionSlots fires.
process.env.RUNTIME_ATTRIBUTION_ENABLED = "0";

vi.resetModules();
const {
  acquireBatch,
  withConcurrencyThrottle,
  forceReleaseSessionSlots,
  getConcurrencyStats,
} = await import("../../server/lib/runtime/concurrency-throttle");

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("forceReleaseSessionSlots — no-op when session holds no slots", () => {
  it("returns 0 and does not change activeCount when session is unknown", () => {
    const statsBefore = getConcurrencyStats();
    const released = forceReleaseSessionSlots(999_999);
    const statsAfter = getConcurrencyStats();
    expect(released).toBe(0);
    expect(statsAfter.active).toBe(statsBefore.active);
  });
});

describe("forceReleaseSessionSlots — reclaims slot from batch-acquired session", () => {
  it("returns >= 1 and decrements active count when session holds a slot", async () => {
    const SESSION_A = 400_001;

    // acquireBatch acquires 1 slot and tracks it under SESSION_A.
    const releaseBatch = await acquireBatch(1, SESSION_A);
    const statsAfterAcquire = getConcurrencyStats();
    expect(statsAfterAcquire.active).toBeGreaterThanOrEqual(1);

    // Force-release simulates the stall watchdog reclaiming the slot.
    const released = forceReleaseSessionSlots(SESSION_A);
    expect(released).toBeGreaterThanOrEqual(1);

    const statsAfterRelease = getConcurrencyStats();
    expect(statsAfterRelease.active).toBeLessThan(statsAfterAcquire.active);

    // Call the original release — the perSessionForceReleased counter makes
    // it a no-op so that activeCount is NOT double-decremented.
    releaseBatch();
    const statsAfterOriginalRelease = getConcurrencyStats();
    expect(statsAfterOriginalRelease.active).toBe(statsAfterRelease.active);
  });
});

describe("forceReleaseSessionSlots — unblocks queued caller", () => {
  it("admits a queued caller immediately after releasing a stalled session slot", async () => {
    const SESSION_A = 400_002;
    const SESSION_B = 400_003;

    // Acquire both slots (MAX_CONCURRENT=2) to fill the pool.
    const releaseA = await acquireBatch(1, SESSION_A);
    const releaseB = await acquireBatch(1, SESSION_B);
    expect(getConcurrencyStats().active).toBe(2);

    // Start a caller that must wait — both slots are occupied.
    // We use a Promise to track admission separately from the test flow.
    let cAdmitted = false;
    const cPromise = withConcurrencyThrottle(async () => {
      cAdmitted = true;
    });

    // Flush the microtask queue so C's acquire() body has run and C is either
    // queued or waiting for a slot. We do NOT check getConcurrencyStats().queued
    // here because it depends on the ordering of async steps in the test runner.
    await Promise.resolve();
    await Promise.resolve();

    // C must NOT be admitted yet (both slots are still held).
    expect(cAdmitted).toBe(false);

    // Simulate the stall watchdog force-releasing SESSION_A's slot.
    const released = forceReleaseSessionSlots(SESSION_A);
    expect(released).toBe(1);

    // C must be admitted after the force-release drains the queue.
    // Use a tight race: if C isn't admitted within 200ms, the implementation
    // is broken (it would take up to QUEUE_TIMEOUT_MS=2000ms otherwise).
    const admittedOrTimeout = await Promise.race([
      cPromise.then(() => "admitted"),
      new Promise<string>(r => setTimeout(() => r("timeout"), 200)),
    ]);
    expect(admittedOrTimeout).toBe("admitted");
    expect(cAdmitted).toBe(true);

    // Cleanup: release SESSION_B's slot. SESSION_A's force-released lease
    // is already neutralized by the perSessionForceReleased counter.
    releaseA();
    releaseB();
  });
});
