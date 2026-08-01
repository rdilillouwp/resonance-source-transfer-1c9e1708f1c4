// ═══════════════════════════════════════════════════════════════════════════
// PER-PROVIDER CONCURRENCY CEILING — regression tests
//
// Verifies that acquireProviderSlot() enforces the per-provider cap correctly:
//   - Admits up to cap concurrent calls without queuing
//   - Queues the (cap+1)th call until a prior call releases (work-conserving)
//   - Drains the queue correctly (FIFO) after a release
//   - Times out queued callers only when an EXPLICIT short timeout is passed
//     (the DEFAULT timeout is PROVIDER_SLOT_TIMEOUT_MS ~20 min, not QUEUE_TIMEOUT_MS)
//   - Applies independent limits per provider (OpenAI cap = 3; others = MAX_CONCURRENT)
//   - Reports accurate stats via getProviderCapStats()
//   - Leaves zero active slots after all calls complete (no leaks)
//   - Unknown providers pass through without a blunt sub-limit
// ═══════════════════════════════════════════════════════════════════════════

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// Global cap set high so it never interferes with provider-cap tests.
process.env.MAX_CONCURRENT_AI_CALLS = "20";
// OpenAI cap = 3 for all tests in this file.
process.env.MAX_AI_CONCURRENT_OPENAI = "3";
// Anthropic and Gemini use MAX_CONCURRENT (no blunt sub-limit — corrected design).
delete process.env.MAX_AI_CONCURRENT_ANTHROPIC;
delete process.env.MAX_AI_CONCURRENT_GEMINI;
// Keep THROTTLE_QUEUE_TIMEOUT_MS at a short value for the GLOBAL queue tests elsewhere,
// but note: provider slot timeout is now controlled by PROVIDER_SLOT_TIMEOUT_MS,
// NOT by THROTTLE_QUEUE_TIMEOUT_MS. See PROVIDER_SLOT_TIMEOUT_MS comments in
// concurrency-throttle.ts for the design rationale.
process.env.THROTTLE_QUEUE_TIMEOUT_MS = "1200";

// Reset the module registry AFTER env vars are set so concurrency-throttle
// is loaded fresh with the correct provider limits.
vi.resetModules();
const {
  acquireProviderSlot,
  getProviderCapStats,
  resetProviderCapForTesting,
  ProviderCapTimeoutError,
} = await import("../../server/lib/runtime/concurrency-throttle");

// Clean up ALL held slots between tests — prevents one leaked release function
// from deadlocking subsequent tests that share the same module instance.
beforeEach(() => resetProviderCapForTesting());
afterEach(() => {
  resetProviderCapForTesting();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

// ─── Helper: run N concurrent acquisitions, returning peak observed count ──
async function peakConcurrent(
  provider: string,
  count: number,
  holdMs = 80,
): Promise<number> {
  let active = 0;
  let peak = 0;

  const run = async () => {
    const release = await acquireProviderSlot(provider);
    active++;
    peak = Math.max(peak, active);
    await new Promise(r => setTimeout(r, holdMs));
    active--;
    release();
  };

  await Promise.allSettled(Array.from({ length: count }, run));
  return peak;
}

// ─────────────────────────────────────────────────────────────────────────────
describe("acquireProviderSlot — OpenAI cap = 3", () => {

  it("admits up to 3 concurrent OpenAI calls without queuing", async () => {
    const started: number[] = [];
    const promises = Array.from({ length: 3 }, (_, i) =>
      acquireProviderSlot("openai").then(async (release) => {
        started.push(i);
        await new Promise(r => setTimeout(r, 60));
        release();
      }),
    );
    // At 20 ms, all 3 should have been admitted (they don't need to queue).
    await new Promise(r => setTimeout(r, 20));
    expect(started).toHaveLength(3);
    await Promise.all(promises);
  });

  it("queues the 4th call when 3 are active", async () => {
    let fourthStarted = false;
    const holders = Array.from({ length: 3 }, () =>
      acquireProviderSlot("openai").then(async (release) => {
        // Hold for 300 ms — well above the 20 ms check below.
        await new Promise(r => setTimeout(r, 300));
        release();
      }),
    );
    const fourth = acquireProviderSlot("openai").then(async (release) => {
      fourthStarted = true;
      release();
    });

    // 20 ms: all 3 holders running, 4th must still be queued.
    await new Promise(r => setTimeout(r, 20));
    expect(fourthStarted).toBe(false);

    const stats = getProviderCapStats();
    expect(stats.openai.active).toBe(3);
    expect(stats.openai.queued).toBe(1);

    // After holders release, 4th should be admitted.
    await Promise.all([...holders, fourth]);
    expect(fourthStarted).toBe(true);
  });

  it("peak concurrent count never exceeds cap under 9 simultaneous calls", async () => {
    const peak = await peakConcurrent("openai", 9);
    expect(peak).toBeLessThanOrEqual(3);
    expect(peak).toBeGreaterThan(0);
  });

  it("rejects queued call with ProviderCapTimeoutError when an EXPLICIT short timeout is passed", async () => {
    // IMPORTANT: The default provider-slot timeout is PROVIDER_SLOT_TIMEOUT_MS (~20 min),
    // NOT QUEUE_TIMEOUT_MS. Long-running phases must be able to hold a slot for 8–12 min
    // without timing out callers behind them. To test the timeout mechanism, pass an
    // explicit short timeoutMs argument — exactly as health probes do.
    const holders = Array.from({ length: 3 }, () =>
      acquireProviderSlot("openai").then(async (release) => {
        await new Promise(r => setTimeout(r, 600));
        release();
      }),
    );

    let capturedErr: unknown;
    await expect(
      // Explicit 200 ms timeout — simulating a health probe or operator override.
      acquireProviderSlot("openai", 200).catch(e => { capturedErr = e; throw e; }),
    ).rejects.toThrow(/Provider cap wait timed out/);

    expect(capturedErr).toBeInstanceOf(ProviderCapTimeoutError);
    expect((capturedErr as InstanceType<typeof ProviderCapTimeoutError>).retryable).toBe(true);
    expect((capturedErr as InstanceType<typeof ProviderCapTimeoutError>).provider).toBe("openai");

    await Promise.allSettled(holders);
  });

  it("queued call with DEFAULT timeout is admitted when slot eventually frees (no false timeout)", async () => {
    // Regression: the old code used QUEUE_TIMEOUT_MS (3 min) as the provider-slot
    // timeout. If an active phase held the slot for > 3 min, the queued call got
    // a false ProviderCapTimeoutError. Verify the corrected behaviour: a queued
    // call with the default timeout is admitted (not rejected) when the slot frees.
    const holders = Array.from({ length: 3 }, () =>
      acquireProviderSlot("openai").then(async (release) => {
        await new Promise(r => setTimeout(r, 80));
        release();
      }),
    );

    let resolved = false;
    let rejected = false;
    const queued = acquireProviderSlot("openai") // default PROVIDER_SLOT_TIMEOUT_MS
      .then(r => { resolved = true; r(); })
      .catch(() => { rejected = true; });

    await new Promise(r => setTimeout(r, 10));
    expect(resolved).toBe(false); // still queued
    expect(rejected).toBe(false); // NOT timed out

    await Promise.all([...holders, queued]);
    expect(resolved).toBe(true);  // was eventually admitted
    expect(rejected).toBe(false); // was never rejected
  });

  it("drains the queue FIFO — all queued callers are eventually admitted", async () => {
    const admitted: number[] = [];

    // Fill the cap.
    const holders = Array.from({ length: 3 }, () =>
      acquireProviderSlot("openai").then(async (release) => {
        await new Promise(r => setTimeout(r, 200));
        release();
      }),
    );

    // Queue 5 more in order.
    const queued = Array.from({ length: 5 }, (_, i) =>
      acquireProviderSlot("openai").then(async (release) => {
        admitted.push(i);
        await new Promise(r => setTimeout(r, 10));
        release();
      }),
    );

    await Promise.all([...holders, ...queued]);
    // All 5 queued callers must have been admitted.
    expect(admitted).toHaveLength(5);
    // They should all have run in FIFO index order.
    expect(admitted).toEqual([0, 1, 2, 3, 4]);
  });

  it("getProviderCapStats returns correct counts", async () => {
    const holdersP: Promise<() => void>[] = Array.from({ length: 3 }, () =>
      acquireProviderSlot("openai"),
    );
    const releases = await Promise.all(holdersP);

    const stats = getProviderCapStats();
    expect(stats.openai.active).toBe(3);
    expect(stats.openai.limit).toBe(3);
    expect(stats.openai.queued).toBe(0);

    for (const r of releases) r();

    const after = getProviderCapStats();
    expect(after.openai.active).toBe(0);
  });

  it("no active slots leak after all calls complete", async () => {
    await peakConcurrent("openai", 6, 30);
    const stats = getProviderCapStats();
    expect(stats.openai.active).toBe(0);
    expect(stats.openai.queued).toBe(0);
  });

});

// ─────────────────────────────────────────────────────────────────────────────
describe("acquireProviderSlot — provider independence", () => {

  it("Anthropic cap is independent from OpenAI — saturating OpenAI does not block Anthropic", async () => {
    // Fill OpenAI cap.
    const openaiReleases = await Promise.all(
      Array.from({ length: 3 }, () => acquireProviderSlot("openai")),
    );
    const stats = getProviderCapStats();
    expect(stats.openai.active).toBe(3);

    // Anthropic should still be admitted immediately (no tight sub-limit).
    let anthropicAdmitted = false;
    const anthropicPromise = acquireProviderSlot("anthropic").then(release => {
      anthropicAdmitted = true;
      release();
    });
    await anthropicPromise;
    expect(anthropicAdmitted).toBe(true);

    for (const r of openaiReleases) r();
  });

  it("Gemini cap is independent from OpenAI", async () => {
    const openaiReleases = await Promise.all(
      Array.from({ length: 3 }, () => acquireProviderSlot("openai")),
    );

    let geminiAdmitted = false;
    const geminiPromise = acquireProviderSlot("gemini").then(release => {
      geminiAdmitted = true;
      release();
    });
    await geminiPromise;
    expect(geminiAdmitted).toBe(true);

    for (const r of openaiReleases) r();
  });

  it("unknown provider passes through immediately (no sub-limit)", async () => {
    let admitted = false;
    const release = await acquireProviderSlot("unknown-future-provider");
    admitted = true;
    release();
    expect(admitted).toBe(true);
  });

});

// ─────────────────────────────────────────────────────────────────────────────
describe("acquireProviderSlot — timed-out waiter removed cleanly", () => {

  it("slot is not leaked when a queued waiter times out (explicit timeout)", async () => {
    // Fill cap.
    const releases = await Promise.all(
      Array.from({ length: 3 }, () => acquireProviderSlot("openai")),
    );

    // Queue one waiter with an explicit short timeout — simulates health probe.
    const timedOut = acquireProviderSlot("openai", 200).catch(() => null);
    // Give it a moment to be queued.
    await new Promise(r => setTimeout(r, 20));
    expect(getProviderCapStats().openai.queued).toBe(1);

    // Wait for explicit timeout.
    await timedOut;
    expect(getProviderCapStats().openai.queued).toBe(0);

    // Release all held slots; active count must return to 0.
    for (const r of releases) r();
    expect(getProviderCapStats().openai.active).toBe(0);
  });

  it("ProviderCapTimeoutError.retryable is true (retry manager can retry it)", async () => {
    const err = new ProviderCapTimeoutError("openai", 1200);
    expect(err.retryable).toBe(true);
    expect(err.ai_slot_release_reason).toBe("provider_cap_timeout");
    expect(err.name).toBe("ProviderCapTimeoutError");
    expect(err.message).toMatch(/openai/);
  });

});
