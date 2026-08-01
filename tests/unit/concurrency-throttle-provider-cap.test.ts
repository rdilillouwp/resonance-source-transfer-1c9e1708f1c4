// ═══════════════════════════════════════════════════════════════════════════
// PER-PROVIDER CONCURRENCY CEILING — regression tests
//
// Verifies that acquireProviderSlot() enforces the per-provider cap correctly:
//   - Admits up to cap concurrent calls without queuing
//   - Queues the (cap+1)th call until a prior call releases
//   - Drains the queue correctly (FIFO) after a release
//   - Times out queued callers when no slot frees within QUEUE_TIMEOUT_MS
//   - Applies independent limits per provider (OpenAI cap ≠ Anthropic cap)
//   - Reports accurate stats via getProviderCapStats()
//   - Leaves zero active slots after all calls complete (no leaks)
//   - Unknown providers pass through immediately (no sub-limit)
// ═══════════════════════════════════════════════════════════════════════════

import { describe, it, expect, vi, afterEach } from "vitest";

// Global cap set high so it never interferes with provider-cap tests.
process.env.MAX_CONCURRENT_AI_CALLS = "20";
// OpenAI cap = 3 for all tests in this file.
process.env.MAX_AI_CONCURRENT_OPENAI = "3";
// Anthropic unlimited (defaults to MAX_CONCURRENT).
delete process.env.MAX_AI_CONCURRENT_ANTHROPIC;
// Short queue timeout so timeout tests run fast.
process.env.THROTTLE_QUEUE_TIMEOUT_MS = "1200";

// Reset the module registry AFTER env vars are set so concurrency-throttle
// is loaded fresh with the correct provider limits.
vi.resetModules();
const {
  acquireProviderSlot,
  getProviderCapStats,
  ProviderCapTimeoutError,
} = await import("../../server/lib/runtime/concurrency-throttle");

afterEach(() => {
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

  it("rejects queued call with ProviderCapTimeoutError after QUEUE_TIMEOUT_MS", async () => {
    // Hold all 3 slots for longer than the 1200 ms timeout.
    const holders = Array.from({ length: 3 }, () =>
      acquireProviderSlot("openai").then(async (release) => {
        await new Promise(r => setTimeout(r, 1500));
        release();
      }),
    );

    // Capture the error from the SINGLE queued call. Do NOT make a second
    // acquireProviderSlot call: holders release at ~1500 ms and a second call
    // at t≈1200 ms would get admitted (not time out), leaking its release
    // function into subsequent tests that share this module instance.
    let capturedErr: unknown;
    await expect(
      acquireProviderSlot("openai").catch(e => { capturedErr = e; throw e; }),
    ).rejects.toThrow(/Provider cap wait timed out/);

    expect(capturedErr).toBeInstanceOf(ProviderCapTimeoutError);
    expect((capturedErr as InstanceType<typeof ProviderCapTimeoutError>).retryable).toBe(true);
    expect((capturedErr as InstanceType<typeof ProviderCapTimeoutError>).provider).toBe("openai");

    await Promise.allSettled(holders);
  }, 15_000);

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

    // Anthropic should still be admitted immediately.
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

  it("slot is not leaked when a queued waiter times out", async () => {
    // Fill cap.
    const releases = await Promise.all(
      Array.from({ length: 3 }, () => acquireProviderSlot("openai")),
    );

    // Queue one waiter that will time out.
    const timedOut = acquireProviderSlot("openai").catch(() => null);
    // Give it a moment to be queued.
    await new Promise(r => setTimeout(r, 20));
    expect(getProviderCapStats().openai.queued).toBe(1);

    // Wait for timeout.
    await timedOut;
    expect(getProviderCapStats().openai.queued).toBe(0);

    // Release all held slots; active count must return to 0.
    for (const r of releases) r();
    expect(getProviderCapStats().openai.active).toBe(0);
  }, 10_000);

  it("ProviderCapTimeoutError.retryable is true (retry manager can retry it)", async () => {
    const err = new ProviderCapTimeoutError("openai", 1200);
    expect(err.retryable).toBe(true);
    expect(err.ai_slot_release_reason).toBe("provider_cap_timeout");
    expect(err.name).toBe("ProviderCapTimeoutError");
    expect(err.message).toMatch(/openai/);
  });

});
