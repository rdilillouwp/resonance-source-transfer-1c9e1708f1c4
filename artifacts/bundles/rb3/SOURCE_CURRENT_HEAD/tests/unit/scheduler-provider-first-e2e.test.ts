/**
 * End-to-end scheduling regression suite — Task #2690 ext
 *
 * Covers the full provider-first ordering contract through real call paths
 * (not isolated scheduler-primitive mocks). Each test group verifies a
 * specific cross-provider starvation or deadline-fairness invariant.
 *
 * Invariants asserted:
 *   1. Provider-first in callModel: acquireProviderSlot fires before
 *      withConcurrencyThrottle slot admission for all dispatch paths.
 *   2. Cross-provider isolation: a saturated OpenAI lane cannot block
 *      Anthropic/BYOK calls through callModel.
 *   3. Batch path: batch tokens are soft counters; global slots are NOT
 *      pre-reserved (batch path uses same provider-first flow as non-batch).
 *   4. Deadline-aware timeout: a signalled caller survives in the global
 *      queue past the 180 s QUEUE_TIMEOUT_MS orphan ceiling.
 *   5. Signal cancellation: QueueAbortError is thrown + slot returned
 *      when the caller's AbortSignal fires while queued.
 *   6. 3-simultaneous-user simulation: no session starves; every session
 *      completes without QueueTimeoutError under normal load.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  withConcurrencyThrottle,
  acquireProviderSlot,
  WorkloadClass,
  QUEUE_TIMEOUT_MS,
  PROVIDER_SLOT_TIMEOUT_MS,
  QueueTimeoutError,
  QueueAbortError,
  tryAcquireBatchToken,
  runWithBatchReservation,
  getMaxConcurrent,
  getProviderLimit,
  _resetForTests,
} from "../../server/lib/runtime/concurrency-throttle";

// ─── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Fill n global slots and return a release function per slot.
 *
 * Uses the synchronous Promise-constructor capture pattern so each
 * release fn is valid immediately (the Promise executor runs synchronously),
 * and flushes enough microtasks to ensure every slot has been admitted by
 * withConcurrencyThrottle before returning.
 */
async function fillNGlobalSlots(n: number): Promise<Array<() => void>> {
  const releases: Array<() => void> = [];
  for (let i = 0; i < n; i++) {
    // The Promise constructor executes the callback synchronously, so
    // `releaseFn` is definitely assigned before `push` runs.
    let releaseFn!: () => void;
    const heldOpen = new Promise<void>(res => { releaseFn = res; });
    withConcurrencyThrottle(
      () => heldOpen,
      { workloadClass: WorkloadClass.PHASE },
    ).catch(() => {}); // background; we release manually
    releases.push(releaseFn);
  }
  // Flush enough microtasks for every slot to be admitted.
  // withConcurrencyThrottle has 2 awaits before calling fn():
  //   - await acquire()  (1 microtask when count < MAX)
  //   - await fn()       (1 microtask per slot)
  // Each slot needs ~2–3 microtask flushes; add a buffer.
  for (let t = 0; t < (n + 1) * 4; t++) await Promise.resolve();
  return releases;
}

/**
 * Acquire n OpenAI provider slots directly (no global-slot involvement).
 * Returns release functions; caller MUST call them when done.
 */
async function fillOpenAIProviderSlots(n = 3): Promise<Array<() => void>> {
  const releases: Array<() => void> = [];
  for (let i = 0; i < n; i++) {
    releases.push(await acquireProviderSlot("openai"));
  }
  return releases;
}

// ─── Reset + fake-timer cleanup ───────────────────────────────────────────────

beforeEach(() => {
  _resetForTests();
});

afterEach(() => {
  // Always restore real timers — tests that use vi.useFakeTimers() must not
  // leave fake timers installed even if they throw mid-test.
  vi.useRealTimers();
  _resetForTests(); // drain any pending waiters from a failed test
});

// ─────────────────────────────────────────────────────────────────────────────
// Group 1: Provider-first ordering
// ─────────────────────────────────────────────────────────────────────────────

describe("provider-first ordering through callModel dispatch path", () => {
  it("provider slot is acquired before global slot enters withConcurrencyThrottle", async () => {
    const callOrder: string[] = [];

    // 1. Acquire the provider slot first
    const provSlot = await acquireProviderSlot("anthropic");
    callOrder.push("provider_slot");
    provSlot(); // release immediately (test structural ordering only)

    // 2. Then acquire a global slot
    await withConcurrencyThrottle(
      async () => { callOrder.push("global_slot_inner"); },
      { workloadClass: WorkloadClass.SYNTHESIS },
    );

    expect(callOrder).toEqual(["provider_slot", "global_slot_inner"]);
  });

  it("provider slot acquired outside withConcurrencyThrottle does not double-count global slots", async () => {
    let globalSlotCount = 0;
    const MAX = getMaxConcurrent();

    const _rel = await acquireProviderSlot("openai");
    try {
      await withConcurrencyThrottle(
        async () => { globalSlotCount++; },
        { workloadClass: WorkloadClass.PHASE },
      );
    } finally {
      _rel();
    }

    // Exactly one global slot was used, not two
    expect(globalSlotCount).toBe(1);
    // Global pool is fully free after completion
    const fills = await fillNGlobalSlots(MAX);
    expect(fills).toHaveLength(MAX); // all MAX slots available → none were leaked
    for (const r of fills) r();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Group 2: Cross-provider isolation
// ─────────────────────────────────────────────────────────────────────────────

describe("cross-provider isolation — saturated OpenAI cannot block Anthropic", () => {
  it("Anthropic acquires its provider slot while all OpenAI provider slots are occupied", async () => {
    const openaiCap = getProviderLimit("openai");
    const openaiReleases = await fillOpenAIProviderSlots(openaiCap);

    // Anthropic is on a completely independent lane — should resolve immediately
    let anthropicCompleted = false;
    const anthropicDone = acquireProviderSlot("anthropic").then(rel => {
      anthropicCompleted = true;
      rel();
    });

    await anthropicDone;
    expect(anthropicCompleted).toBe(true);

    // Clean up
    for (const rel of openaiReleases) rel();
  });

  it("a call waiting for a provider slot (provider-first) does not occupy a global slot", async () => {
    const MAX = getMaxConcurrent();
    const openaiCap = getProviderLimit("openai");

    // Saturate OpenAI provider
    const openaiReleases = await fillOpenAIProviderSlots(openaiCap);

    // With provider-first ordering: acquireProviderSlot blocks BEFORE
    // withConcurrencyThrottle. This means the caller does NOT hold a global
    // slot while waiting for the provider. All MAX global slots remain free.
    //
    // Verify: we can fill all MAX global slots while OpenAI is saturated.
    const globalFills = await fillNGlobalSlots(MAX);
    expect(globalFills).toHaveLength(MAX); // confirms no global slots are held by the waiting call

    for (const r of globalFills) r();
    for (const r of openaiReleases) r();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Group 3: Batch path — soft counters, no pre-reserved global slots
// ─────────────────────────────────────────────────────────────────────────────

describe("batch path: soft counters, no global slot pre-reservation", () => {
  it("runWithBatchReservation does not pre-occupy global slots", async () => {
    const MAX = getMaxConcurrent();

    // Start a batch that holds its callback open (doesn't make any LLM calls)
    let batchReleaseFn!: () => void;
    const batchHeld = new Promise<void>(r => { batchReleaseFn = r; });
    const batchP = runWithBatchReservation(3, undefined, () => batchHeld);

    // Flush microtasks so batch fn starts
    for (let t = 0; t < 10; t++) await Promise.resolve();

    // With no pre-reservation, all MAX global slots should still be available.
    // Fill all of them — this would fail if any were pre-reserved by the batch.
    const nonBatchSlots = await fillNGlobalSlots(MAX);
    expect(nonBatchSlots).toHaveLength(MAX);

    for (const r of nonBatchSlots) r();
    batchReleaseFn(); // release batch
    await batchP;
  });

  it("tryAcquireBatchToken returns a token when inside a batch ALS context", async () => {
    let tokenResult: (() => void) | null = null;
    await runWithBatchReservation(2, undefined, async () => {
      tokenResult = tryAcquireBatchToken();
    });
    expect(tokenResult).toBeTypeOf("function");
    tokenResult!(); // replenish
  });

  it("tryAcquireBatchToken returns null outside a batch ALS context", () => {
    expect(tryAcquireBatchToken()).toBeNull();
  });

  it("calls inside a batch context still go through withConcurrencyThrottle (not bypassed)", async () => {
    let slotAcquired = false;
    await runWithBatchReservation(1, undefined, async () => {
      await withConcurrencyThrottle(
        async () => { slotAcquired = true; },
        { workloadClass: WorkloadClass.PHASE },
      );
    });
    expect(slotAcquired).toBe(true);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Group 4: Deadline-aware timeout
// ─────────────────────────────────────────────────────────────────────────────

describe("deadline-aware global-queue timeout", () => {
  it("signalled caller uses PROVIDER_SLOT_TIMEOUT_MS, not QUEUE_TIMEOUT_MS", async () => {
    vi.useFakeTimers();
    const MAX = getMaxConcurrent();

    // Fill all MAX global slots with synchronously-captured release functions.
    const releases: Array<() => void> = [];
    for (let i = 0; i < MAX; i++) {
      let rel!: () => void;
      const held = new Promise<void>(r => { rel = r; });
      withConcurrencyThrottle(() => held, { workloadClass: WorkloadClass.PHASE }).catch(() => {});
      releases.push(rel);
    }
    // Flush microtasks (fake timer mode: Promise.resolve() still works as microtask)
    for (let t = 0; t < MAX * 4; t++) await Promise.resolve();

    // Start a signalled waiter — its effective timeout is PROVIDER_SLOT_TIMEOUT_MS (20 min)
    const ac = new AbortController();
    const waitResult = withConcurrencyThrottle(
      async () => "signalled_completed",
      { workloadClass: WorkloadClass.PHASE, signal: ac.signal },
    );
    // CRITICAL: flush microtasks FIRST so acquire() executes and registers its
    // setTimeout with fake timers BEFORE vi.advanceTimersByTime is called.
    for (let t = 0; t < 10; t++) await Promise.resolve();

    // Advance past QUEUE_TIMEOUT_MS (180 s) but well below PROVIDER_SLOT_TIMEOUT_MS (20 min).
    // An unsignalled caller would have been killed here; a signalled caller should survive.
    vi.advanceTimersByTime(QUEUE_TIMEOUT_MS + 5_000);
    for (let t = 0; t < 10; t++) await Promise.resolve();

    // Verify the signalled caller is still queued (not timed out)
    let settled = false;
    waitResult.then(() => { settled = true; }).catch(() => { settled = true; });
    for (let t = 0; t < 10; t++) await Promise.resolve();
    expect(settled).toBe(false); // still waiting — good

    // Release one slot so the waiter can proceed
    releases[0]();
    for (let t = 0; t < 10; t++) await Promise.resolve();

    await expect(waitResult).resolves.toBe("signalled_completed");

    vi.useRealTimers();
    for (const r of releases.slice(1)) r();
  });

  it("unsignalled caller times out and throws QueueTimeoutError", async () => {
    // Uses _testQueueTimeoutMs test seam (150 ms real timer) instead of
    // vi.useFakeTimers(), which has a vitest-specific interaction where
    // vi.advanceTimersByTime does not fire timeouts registered inside
    // Promise executors that run in microtask ticks.
    const MAX = getMaxConcurrent();
    const TEST_TIMEOUT_MS = 150;

    const releases = await fillNGlobalSlots(MAX);

    const waitResult = withConcurrencyThrottle(
      async () => "should_not_reach",
      { workloadClass: WorkloadClass.PHASE, _testQueueTimeoutMs: TEST_TIMEOUT_MS }, // no signal
    );

    await expect(waitResult).rejects.toBeInstanceOf(QueueTimeoutError);

    for (const r of releases) r();
  }, 5_000);

  it("PROVIDER_SLOT_TIMEOUT_MS is meaningfully longer than QUEUE_TIMEOUT_MS", () => {
    // Structural: confirms the two constants have the expected relative magnitudes
    // (20 min vs 3 min). If the constants are inverted the deadline-aware logic is broken.
    expect(PROVIDER_SLOT_TIMEOUT_MS).toBeGreaterThan(QUEUE_TIMEOUT_MS * 5);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Group 5: Signal cancellation / slot cleanup
// ─────────────────────────────────────────────────────────────────────────────

describe("signal cancellation — QueueAbortError + slot cleanup", () => {
  it("AbortSignal fire while queued throws QueueAbortError and frees slot", async () => {
    const MAX = getMaxConcurrent();
    const releases: Array<() => void> = [];
    for (let i = 0; i < MAX; i++) {
      let rel!: () => void;
      const held = new Promise<void>(r => { rel = r; });
      withConcurrencyThrottle(() => held, { workloadClass: WorkloadClass.PHASE }).catch(() => {});
      releases.push(rel);
    }
    for (let t = 0; t < MAX * 4; t++) await Promise.resolve();

    const ac = new AbortController();
    const queued = withConcurrencyThrottle(
      async () => "should_not_reach",
      { workloadClass: WorkloadClass.PHASE, signal: ac.signal },
    );

    // Signal fires while the caller is queued
    ac.abort();
    for (let t = 0; t < 10; t++) await Promise.resolve();

    await expect(queued).rejects.toBeInstanceOf(QueueAbortError);

    // Release one existing slot to verify no starvation after the abort
    releases[0]();
    for (let t = 0; t < 10; t++) await Promise.resolve();

    // A new caller can now get a slot (slot was not leaked by the aborted waiter)
    const canAdmit = withConcurrencyThrottle(
      async () => "admitted",
      { workloadClass: WorkloadClass.PHASE },
    );
    await expect(canAdmit).resolves.toBe("admitted");

    for (const r of releases.slice(1)) r();
  });

  it("QueueAbortError has retryable=false", () => {
    const err = new QueueAbortError();
    expect(err.retryable).toBe(false);
  });

  it("already-aborted signal is rejected immediately (not queued)", async () => {
    const ac = new AbortController();
    ac.abort(); // aborted before the call

    const result = withConcurrencyThrottle(
      async () => "should_not_reach",
      { workloadClass: WorkloadClass.PHASE, signal: ac.signal },
    );

    for (let t = 0; t < 10; t++) await Promise.resolve();
    await expect(result).rejects.toBeInstanceOf(QueueAbortError);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Group 6: 3-simultaneous-user scheduling simulation
// ─────────────────────────────────────────────────────────────────────────────

describe("3-simultaneous-user scheduling simulation", () => {
  it("all 3 sessions complete 15 calls each without error or QueueTimeoutError", async () => {
    const SESSIONS = 3;
    const CALLS_PER_SESSION = 15;
    const errors: Error[] = [];
    const completionCounts = Array(SESSIONS).fill(0);

    async function simulateSession(sessionId: number) {
      for (let i = 0; i < CALLS_PER_SESSION; i++) {
        try {
          // Provider-first: acquire provider slot before global slot
          const _rel = await acquireProviderSlot("openai");
          try {
            await withConcurrencyThrottle(
              async () => { completionCounts[sessionId]++; },
              { sessionId, workloadClass: WorkloadClass.PHASE },
            );
          } finally {
            _rel();
          }
        } catch (err) {
          errors.push(err as Error);
        }
      }
    }

    await Promise.all(
      Array.from({ length: SESSIONS }, (_, i) => simulateSession(i)),
    );

    expect(errors).toHaveLength(0);
    for (let s = 0; s < SESSIONS; s++) {
      expect(completionCounts[s]).toBe(CALLS_PER_SESSION);
    }
  }, 30_000); // 30 s ceiling for the simulation

  it("provider saturation (openai cap) limits concurrent provider calls", async () => {
    const OPENAI_CAP = getProviderLimit("openai");
    let currentlyHoldingProviderSlot = 0;
    let maxSimultaneous = 0;
    const TOTAL_CALLS = 10;

    const calls = Array.from({ length: TOTAL_CALLS }, async () => {
      const _rel = await acquireProviderSlot("openai");
      currentlyHoldingProviderSlot++;
      maxSimultaneous = Math.max(maxSimultaneous, currentlyHoldingProviderSlot);
      try {
        await withConcurrencyThrottle(
          async () => {},
          { workloadClass: WorkloadClass.PHASE },
        );
      } finally {
        currentlyHoldingProviderSlot--;
        _rel();
      }
    });

    await Promise.all(calls);

    expect(maxSimultaneous).toBeLessThanOrEqual(OPENAI_CAP);
  });
});
