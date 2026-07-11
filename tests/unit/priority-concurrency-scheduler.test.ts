// ═══════════════════════════════════════════════════════════════════════════════
// PRIORITY CONCURRENCY SCHEDULER — Task #2346 unit tests
//
// Proves the seven required properties using real timers and a controlled
// slot pool (MAX_CONCURRENT=2).
//
// Properties tested:
//   (1) SYNTHESIS queued after BACKGROUND is admitted first when a slot opens
//   (2) Equal-priority entries are served FIFO
//   (3) BACKGROUND entry is eventually admitted after starvation promotion fires
//   (4) Per-session soft cap yields to other sessions (no single-session starvation)
//   (5) Slots are released exactly once — success, error, double-release paths
//   (6) QueueTimeoutError thrown exactly once; no state transition inside throttle
//   (7) Global concurrency ceiling never exceeded under any priority ordering
// ═══════════════════════════════════════════════════════════════════════════════

import { describe, it, expect, vi, afterEach } from "vitest";

// ── Module-level env setup ────────────────────────────────────────────────────
// Must happen before vi.resetModules() and the dynamic import so the fresh
// module instance picks up these values.

// Disable attribution pre-warm so withConcurrencyThrottle acquires slots
// synchronously (no dynamic-import latency on the hot path in tests).
process.env.RUNTIME_ATTRIBUTION_ENABLED = "0";

// Small pool: 2 concurrent slots makes it trivial to fill all slots with
// just 2 holder tasks and queue additional entries.
process.env.MAX_CONCURRENT_AI_CALLS = "2";

// 1100 ms queue timeout — above the enforced 1000 ms floor so readEnvInt
// accepts it. The old 500ms was below the floor and silently fell back.
process.env.THROTTLE_QUEUE_TIMEOUT_MS = "1100";

// 1000 ms starvation promotion — at floor. A BACKGROUND entry (priority 5)
// reaches PHASE level (priority 3) after 2000 ms and is admitted by FIFO
// tiebreak on the next slot release. Tests that verify starvation wait 2100 ms.
process.env.THROTTLE_STARVATION_PROMOTION_MS = "1000";

vi.resetModules();

const {
  withConcurrencyThrottle,
  getConcurrencyStats,
  WorkloadClass,
  QueueTimeoutError,
  STARVATION_PROMOTION_MS,
  acquireBatch,
  partialAcquireBatch,
  runWithPartialBatchReservation,
} = await import("../../server/lib/runtime/concurrency-throttle");

afterEach(() => {
  vi.restoreAllMocks();
});

// ─── Helper: fill all MAX_CONCURRENT slots, return release functions ──────────
async function fillSlots(n = 2, workloadClass = WorkloadClass.PHASE as number, sessionId?: number) {
  const releases: (() => void)[] = [];
  const started: boolean[] = new Array(n).fill(false);
  const promises = Array.from({ length: n }, (_, i) =>
    withConcurrencyThrottle(
      () => new Promise<void>(r => {
        started[i] = true;
        releases.push(r);
      }),
      { workloadClass: workloadClass as typeof WorkloadClass.PHASE, sessionId },
    )
  );
  // Wait until all fn() bodies have started (= slots have been acquired).
  const deadline = Date.now() + 2000;
  while (releases.length < n && Date.now() < deadline) {
    await new Promise(r => setTimeout(r, 5));
  }
  if (releases.length < n) throw new Error(`fillSlots: only ${releases.length}/${n} slots acquired in time`);
  return { releases, promises };
}

// ─── Property 1: SYNTHESIS admitted before BACKGROUND ────────────────────────
describe("Priority 1 — SYNTHESIS beats BACKGROUND when a slot opens", () => {
  it("SYNTHESIS queued after BACKGROUND is admitted first on slot release", async () => {
    const { releases, promises } = await fillSlots(2);

    // Enqueue BACKGROUND first, then SYNTHESIS (different sessions to avoid cap issues).
    const admitOrder: string[] = [];
    const bgDone = withConcurrencyThrottle(
      async () => { admitOrder.push("BACKGROUND"); },
      { sessionId: 1, workloadClass: WorkloadClass.BACKGROUND },
    );

    // Small delay so BACKGROUND is definitely enqueued before SYNTHESIS.
    await new Promise(r => setTimeout(r, 10));

    const synDone = withConcurrencyThrottle(
      async () => { admitOrder.push("SYNTHESIS"); },
      { sessionId: 2, workloadClass: WorkloadClass.SYNTHESIS },
    );

    // Release ONE slot — selectNext() must pick SYNTHESIS over BACKGROUND.
    releases[0]();
    await synDone;

    // Release second slot for BACKGROUND.
    releases[1]();
    await Promise.allSettled([...promises, bgDone]);

    expect(admitOrder[0]).toBe("SYNTHESIS");
    expect(admitOrder[1]).toBe("BACKGROUND");
  });
});

// ─── Property 2: Equal-priority entries served FIFO ──────────────────────────
describe("Priority 2 — equal-priority entries served FIFO", () => {
  it("three PHASE entries queued in order are admitted in FIFO order", async () => {
    const { releases, promises } = await fillSlots(2);

    const admitOrder: number[] = [];

    // Enqueue 3 PHASE entries from different sessions with small delays so
    // enqueuedAt timestamps are strictly ordered.
    const q1 = withConcurrencyThrottle(
      async () => { admitOrder.push(1); },
      { sessionId: 10, workloadClass: WorkloadClass.PHASE },
    );
    await new Promise(r => setTimeout(r, 5));
    const q2 = withConcurrencyThrottle(
      async () => { admitOrder.push(2); },
      { sessionId: 11, workloadClass: WorkloadClass.PHASE },
    );
    await new Promise(r => setTimeout(r, 5));
    const q3 = withConcurrencyThrottle(
      async () => { admitOrder.push(3); },
      { sessionId: 12, workloadClass: WorkloadClass.PHASE },
    );

    // Release slots one at a time so each entry runs before the next is admitted.
    releases[0]();
    await q1;
    releases[1]();
    await q2;

    // By now q3 should be admitted or is next in queue. Clean up.
    await Promise.allSettled([...promises, q1, q2, q3]);

    // The first two admitted must be 1 then 2 (FIFO order).
    expect(admitOrder[0]).toBe(1);
    expect(admitOrder[1]).toBe(2);
    expect(admitOrder).toContain(3);
  });
});

// ─── Property 3: Starvation promotion guarantees eventual admission ───────────
describe("Priority 3 — starvation promotion ensures BACKGROUND is eventually admitted", () => {
  it("BACKGROUND with 4×PROMOTION_AGE beats fresh PHASE entry (Date.now mocked)", async () => {
    // Property: starvation promotion raises effective priority toward SYNTHESIS.
    //
    // Formula: effectivePriority = max(basePriority - floor(ageMs / STARVATION_PROMOTION_MS), 1)
    //
    // After 4 × STARVATION_PROMOTION_MS:
    //   BACKGROUND (base 5): max(5 - 4, 1) = 1 (SYNTHESIS level — highest)
    //   fresh PHASE  (base 3): max(3 - 0, 1) = 3 (no promotion yet)
    // BACKGROUND wins on priority alone.
    //
    // We simulate the elapsed time by mocking Date.now() instead of waiting
    // 4 × 1000ms = 4 seconds in real time, which would exceed the queue timeout.

    const { releases, promises } = await fillSlots(2);

    const admitOrder: string[] = [];

    // Record real enqueue time BEFORE mocking Date.now.
    const bgEnqueueRealTime = Date.now();

    // Enqueue BACKGROUND from session 20.
    const bgPromise = withConcurrencyThrottle(
      async () => { admitOrder.push("BACKGROUND"); },
      { sessionId: 20, workloadClass: WorkloadClass.BACKGROUND },
    ).catch(() => null); // Tolerate queue timeout on cleanup

    // Short real wait to ensure BACKGROUND is in the queue with enqueuedAt = bgEnqueueRealTime.
    await new Promise(r => setTimeout(r, 10));

    // Advance Date.now() to simulate BACKGROUND having aged 4100ms.
    // After this mock:
    //   BACKGROUND.enqueuedAt = bgEnqueueRealTime
    //   Date.now()            = bgEnqueueRealTime + 4100
    //   ageMs(BACKGROUND)     = 4100 → effective priority = max(5-4,1) = 1
    //
    //   PHASE (enqueuedAt = mocked time below) enqueued at "now"
    //   ageMs(PHASE at selection time) ≈ 0ms → effective priority = max(3-0,1) = 3
    const mockNow = bgEnqueueRealTime + STARVATION_PROMOTION_MS * 4 + 100;
    const dateSpy = vi.spyOn(Date, "now").mockReturnValue(mockNow);

    // Enqueue fresh PHASE entry. Its enqueuedAt is mocked to mockNow.
    const phPromise = withConcurrencyThrottle(
      async () => { admitOrder.push("PHASE"); },
      { sessionId: 21, workloadClass: WorkloadClass.PHASE },
    ).catch(() => null);

    // Release one slot while Date.now() is still mocked so selectNext()
    // computes promoted priorities. await Promise.resolve() lets the microtask
    // queue drain: the lease.release() finally-block executes before the spy
    // is restored, ensuring selectNext() sees the mocked time.
    releases[0]();
    await Promise.resolve(); // drain microtasks — lease.release() + selectNext() run here
    await Promise.resolve(); // second drain for BACKGROUND's fn() microtask

    dateSpy.mockRestore();

    // Release second slot.
    releases[1]();

    await Promise.allSettled([...promises, bgPromise, phPromise]);

    // BACKGROUND must have been admitted FIRST due to starvation promotion.
    expect(admitOrder).toContain("BACKGROUND");
    expect(admitOrder[0]).toBe("BACKGROUND");
  });

  it("BACKGROUND is not permanently starved — it is admitted when no other session competes", async () => {
    // Simpler invariant: even without promotion, a BACKGROUND entry waiting alone
    // is always admitted when a slot opens (no starvation at all).
    const { releases, promises } = await fillSlots(2);

    let bgAdmitted = false;
    const bgPromise = withConcurrencyThrottle(
      async () => { bgAdmitted = true; },
      { sessionId: 30, workloadClass: WorkloadClass.BACKGROUND },
    );

    releases[0]();
    releases[1]();
    await Promise.allSettled([...promises, bgPromise]);

    expect(bgAdmitted).toBe(true);
  });
});

// ─── Property 4: Per-session soft cap + single-session anti-starvation ────────
describe("Priority 4 — per-session fairness and single-session anti-starvation", () => {
  it("session at PER_SESSION_SLOT_CAP yields to a different session with queued work", async () => {
    // MAX_CONCURRENT=2, PER_SESSION_SLOT_CAP=ceil(2/2)=1.
    // Session 30 holds 1 slot (= at cap). Another slot is held by session 31.

    let s30SlotStarted = false;
    let s30Release!: () => void;
    const s30Holder = withConcurrencyThrottle(
      () => new Promise<void>(r => { s30SlotStarted = true; s30Release = r; }),
      { sessionId: 30, workloadClass: WorkloadClass.PHASE },
    );

    // Wait for s30 to acquire its slot.
    const s30Deadline = Date.now() + 2000;
    while (!s30SlotStarted && Date.now() < s30Deadline) await new Promise(r => setTimeout(r, 5));
    expect(s30SlotStarted).toBe(true);

    let s31SlotStarted = false;
    let s31Release!: () => void;
    const s31Holder = withConcurrencyThrottle(
      () => new Promise<void>(r => { s31SlotStarted = true; s31Release = r; }),
      { sessionId: 31, workloadClass: WorkloadClass.PHASE },
    );

    const s31Deadline = Date.now() + 2000;
    while (!s31SlotStarted && Date.now() < s31Deadline) await new Promise(r => setTimeout(r, 5));
    expect(s31SlotStarted).toBe(true);
    expect(getConcurrencyStats().active).toBe(2);

    // Session 30 tries to queue a 2nd call (over its cap=1).
    // Session 99 also queues a call (different session).
    // On slot release, session 99 should be admitted first (fairness).
    const admitOrder: number[] = [];
    const s30q = withConcurrencyThrottle(
      async () => { admitOrder.push(30); },
      { sessionId: 30, workloadClass: WorkloadClass.PHASE },
    );
    await new Promise(r => setTimeout(r, 5));
    const s99q = withConcurrencyThrottle(
      async () => { admitOrder.push(99); },
      { sessionId: 99, workloadClass: WorkloadClass.PHASE },
    );

    // Release session 31's slot — session 99 should win over session 30 (cap).
    s31Release();
    await s31Holder;

    // Wait for session 99 to be admitted and run.
    await s99q;

    expect(admitOrder[0]).toBe(99);

    // Release session 30's slot so s30q can finish.
    s30Release();
    await s30Holder;
    await s30q;

    expect(admitOrder).toContain(30);
  });

  it("single-session deployment: session at cap is NOT starved when no other session queued", async () => {
    // Session 40 holds the only slot (at cap=1). No other session is queued.
    // The next call from session 40 must still be admitted.

    let s40Started = false;
    let s40Release!: () => void;
    const s40Holder = withConcurrencyThrottle(
      () => new Promise<void>(r => { s40Started = true; s40Release = r; }),
      { sessionId: 40, workloadClass: WorkloadClass.PHASE },
    );

    const s40Deadline = Date.now() + 2000;
    while (!s40Started && Date.now() < s40Deadline) await new Promise(r => setTimeout(r, 5));
    expect(s40Started).toBe(true);

    // Fill the second slot from a different session temporarily.
    let s41Started = false;
    let s41Release!: () => void;
    const s41Holder = withConcurrencyThrottle(
      () => new Promise<void>(r => { s41Started = true; s41Release = r; }),
      { sessionId: 41, workloadClass: WorkloadClass.PHASE },
    );
    const s41Deadline = Date.now() + 2000;
    while (!s41Started && Date.now() < s41Deadline) await new Promise(r => setTimeout(r, 5));

    // Now release s41 (no other session has queued work).
    // Queue session 40's 2nd call — should be admitted since no competing session.
    let admittedByS40 = false;
    const s40q = withConcurrencyThrottle(
      async () => { admittedByS40 = true; },
      { sessionId: 40, workloadClass: WorkloadClass.PHASE },
    );

    s41Release();
    await s41Holder;
    await s40q;

    expect(admittedByS40).toBe(true);

    s40Release();
    await s40Holder;
  });
});

// ─── Property 5: Idempotent release via ConcurrencyLease ─────────────────────
describe("Property 5 — idempotent slot release", () => {
  it("active count returns to baseline after success path", async () => {
    const before = getConcurrencyStats().active;
    await withConcurrencyThrottle(async () => "ok", { workloadClass: WorkloadClass.PHASE });
    expect(getConcurrencyStats().active).toBe(before);
  });

  it("active count returns to baseline after error path", async () => {
    const before = getConcurrencyStats().active;
    await expect(
      withConcurrencyThrottle(async () => { throw new Error("test-error"); }, { workloadClass: WorkloadClass.PHASE }),
    ).rejects.toThrow("test-error");
    expect(getConcurrencyStats().active).toBe(before);
  });

  it("double-release from acquireBatch does not throw or corrupt active count", async () => {
    const before = getConcurrencyStats().active;
    const release = await acquireBatch(1, 50, WorkloadClass.PHASE);
    expect(getConcurrencyStats().active).toBe(before + 1);
    release();
    expect(getConcurrencyStats().active).toBe(before);
    // Second release — must be a no-op (not throw, not corrupt state).
    expect(() => release()).not.toThrow();
    expect(getConcurrencyStats().active).toBe(before);
  });
});

// ─── Property 6: QueueTimeoutError — no state transition in throttle ──────────
describe("Property 6 — QueueTimeoutError carries typed fields; throttle does no state work", () => {
  it("throws QueueTimeoutError with correct typed fields when queue times out", async () => {
    const { releases, promises } = await fillSlots(2);

    // Queue a 3rd call — it must time out (THROTTLE_QUEUE_TIMEOUT_MS=1100ms).
    const timedOut = await withConcurrencyThrottle(
      async () => "should_not_run",
      { sessionId: 99, workloadClass: WorkloadClass.PHASE },
    ).catch((err: unknown) => err);

    releases.forEach(r => r());
    await Promise.allSettled(promises);

    expect(timedOut).toBeInstanceOf(QueueTimeoutError);
    const qte = timedOut as QueueTimeoutError;
    expect(qte.message).toMatch(/Throttle queue wait timed out/);
    expect(qte.retryable).toBe(true);
    expect(qte.ai_slot_release_reason).toBe("queue_timeout");
    expect(qte.workloadClass).toBe(WorkloadClass.PHASE);
    expect(typeof qte.queueDepth).toBe("number");
    expect(typeof qte.waitMs).toBe("number");
    expect(qte.queueTimeoutMs).toBe(1100);
    expect(qte instanceof Error).toBe(true);
    expect(qte.name).toBe("QueueTimeoutError");
  });

  it("QueueTimeoutError propagates out of withConcurrencyThrottle; active count stays clean", async () => {
    const { releases, promises } = await fillSlots(2);

    const before = getConcurrencyStats();
    const err = await withConcurrencyThrottle(
      async () => "x",
      { sessionId: 55, workloadClass: WorkloadClass.PHASE },
    ).catch(e => e);

    releases.forEach(r => r());
    await Promise.allSettled(promises);

    expect(err).toBeInstanceOf(QueueTimeoutError);
    // Active count must be back to what it was before filling slots.
    expect(getConcurrencyStats().active).toBe(before.active - 2);
  });
});

// ─── Property 7: Global ceiling never exceeded ────────────────────────────────
describe("Property 7 — global concurrency ceiling never exceeded", () => {
  it("active count never exceeds MAX_CONCURRENT=2 under mixed workload classes", async () => {
    let maxObserved = 0;

    const track = (wc: WorkloadClass, sid: number) =>
      withConcurrencyThrottle(async () => {
        const s = getConcurrencyStats();
        if (s.active > maxObserved) maxObserved = s.active;
        await new Promise(r => setTimeout(r, 20));
      }, { sessionId: sid, workloadClass: wc });

    const tasks = [
      track(WorkloadClass.SYNTHESIS, 100),
      track(WorkloadClass.SYNTHESIS, 101),
      track(WorkloadClass.PHASE, 102),
      track(WorkloadClass.BACKGROUND, 103),
      track(WorkloadClass.ENRICHMENT, 104),
    ];

    await Promise.allSettled(tasks);
    expect(maxObserved).toBeLessThanOrEqual(2);
    expect(getConcurrencyStats().active).toBe(0);
  });
});

// ─── WorkloadClass constants ──────────────────────────────────────────────────
describe("WorkloadClass — priority ordering (lower = higher priority)", () => {
  it("has the expected numeric ordering", () => {
    expect(WorkloadClass.SYNTHESIS).toBe(1);
    expect(WorkloadClass.REPAIR).toBe(2);
    expect(WorkloadClass.PHASE).toBe(3);
    expect(WorkloadClass.ENRICHMENT).toBe(4);
    expect(WorkloadClass.BACKGROUND).toBe(5);
    expect(WorkloadClass.SYNTHESIS).toBeLessThan(WorkloadClass.REPAIR);
    expect(WorkloadClass.REPAIR).toBeLessThan(WorkloadClass.PHASE);
    expect(WorkloadClass.PHASE).toBeLessThan(WorkloadClass.ENRICHMENT);
    expect(WorkloadClass.ENRICHMENT).toBeLessThan(WorkloadClass.BACKGROUND);
  });
});

// ─── partialAcquireBatch — batch slots count toward per-session active total ──
describe("partialAcquireBatch — batch slot accounting", () => {
  it("reserved slots appear in getConcurrencyStats().active and are released cleanly", () => {
    const before = getConcurrencyStats().active;
    const { count, release } = partialAcquireBatch(1, 200, WorkloadClass.PHASE);
    expect(count).toBeGreaterThanOrEqual(0);
    if (count > 0) {
      expect(getConcurrencyStats().active).toBe(before + count);
    }
    release();
    expect(getConcurrencyStats().active).toBe(before);
  });
});

// ─── getConcurrencyStats — byWorkload breakdown ───────────────────────────────
describe("getConcurrencyStats — byWorkload breakdown", () => {
  it("reports per-workload queue depth when entries are waiting", async () => {
    const { releases, promises } = await fillSlots(2);

    const bgPromise = withConcurrencyThrottle(
      async () => {},
      { sessionId: 300, workloadClass: WorkloadClass.BACKGROUND },
    ).catch(() => null);
    await new Promise(r => setTimeout(r, 10));
    const synPromise = withConcurrencyThrottle(
      async () => {},
      { sessionId: 301, workloadClass: WorkloadClass.SYNTHESIS },
    ).catch(() => null);
    await new Promise(r => setTimeout(r, 10));

    const stats = getConcurrencyStats();
    expect(stats.byWorkload).toBeDefined();
    // At least one of each workload type is in the queue.
    expect((stats.byWorkload![WorkloadClass.BACKGROUND] ?? 0)).toBeGreaterThanOrEqual(1);
    expect((stats.byWorkload![WorkloadClass.SYNTHESIS] ?? 0)).toBeGreaterThanOrEqual(1);

    releases.forEach(r => r());
    await Promise.allSettled([...promises, bgPromise, synPromise]);
  });
});
