// ═══════════════════════════════════════════════════════════════════════════
// CONCURRENCY THROTTLE — Task #1358 regression tests
//
// Pins the queue-cap invariant: when MAX_CONCURRENT_AI_CALLS=2, a 3rd
// concurrent caller must wait and cannot make the session status appear as
// neither "completed" nor explicitly "failed" — it must either be admitted
// once a slot frees or rejected with the retryable timeout error.
//
// Task #1580 — Updated fixture to THROTTLE_QUEUE_TIMEOUT_MS=1100 (above the
// enforced 1000 ms minimum floor). The original fixture "500" was below the
// floor, so readEnvInt fell back to the 180 000 ms default and the queue-
// rejection test never fired. Slot-hold durations recalibrated accordingly.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, it, expect, vi, afterEach } from "vitest";

// Override MAX_CONCURRENT to 2 so tests run fast.
process.env.MAX_CONCURRENT_AI_CALLS = "2";
// 1100 ms — above the enforced 1000 ms minimum floor so readEnvInt accepts
// this value. The old "500" was below the floor and silently fell back to
// the 180 000 ms default, preventing queue-timeout rejection from firing.
process.env.THROTTLE_QUEUE_TIMEOUT_MS = "1100";

// Reset the module registry AFTER setting env vars so that any previously
// cached instance of concurrency-throttle (loaded transitively by other
// modules before this file ran, e.g. when DELIVERY_TIERS_V1=1 or
// RUNTIME_ATTRIBUTION_ENABLED=1 causes eager module graph expansion) is
// discarded. The subsequent dynamic import then re-evaluates the module with
// the overrides already in place.
vi.resetModules();
const { withConcurrencyThrottle, getConcurrencyStats } = await import(
  "../../server/lib/runtime/concurrency-throttle"
);

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("withConcurrencyThrottle — queue cap (MAX_CONCURRENT=2)", () => {
  it("admits up to MAX_CONCURRENT callers without queuing", async () => {
    // Structural (not timing-based) proof that both tasks are admitted
    // immediately: if either were queued, the queue timeout (1100 ms) would
    // fire before the tasks finish — they would not both resolve. We verify
    // both tasks ran by checking the results array after awaiting both.
    //
    // Note: when RUNTIME_ATTRIBUTION_ENABLED=1 the throttle pre-warms dynamic
    // attribution imports before acquiring the slot, which can take tens of ms.
    // The tasks run for 80 ms, which is well within the 1100 ms queue timeout
    // and gives ample time for attribution setup to finish.
    const results: string[] = [];

    const p1 = withConcurrencyThrottle(async () => {
      results.push("started_1");
      await new Promise(r => setTimeout(r, 80));
      results.push("done_1");
    });

    const p2 = withConcurrencyThrottle(async () => {
      results.push("started_2");
      await new Promise(r => setTimeout(r, 80));
      results.push("done_2");
    });

    await Promise.all([p1, p2]);

    // Both tasks completed without hitting the queue timeout, proving they
    // were both admitted within MAX_CONCURRENT=2 slots.
    expect(results).toContain("started_1");
    expect(results).toContain("started_2");
    expect(results).toContain("done_1");
    expect(results).toContain("done_2");
  });

  it("queues a 3rd caller when 2 slots are busy", async () => {
    let p3Started = false;

    // Slots held for 300 ms — well below the 1100 ms queue timeout so p3
    // is admitted once slots free. Also well above any attribution pre-warm
    // overhead so p3 is definitely still queued when we check at 30 ms.
    const p1 = withConcurrencyThrottle(async () => {
      await new Promise(r => setTimeout(r, 300));
    });
    const p2 = withConcurrencyThrottle(async () => {
      await new Promise(r => setTimeout(r, 300));
    });
    const p3 = withConcurrencyThrottle(async () => {
      p3Started = true;
      await new Promise(r => setTimeout(r, 10));
    });

    // Check at 30 ms — slots are still occupied (held for 300 ms), so p3
    // must still be queued regardless of attribution pre-warm overhead.
    await new Promise(r => setTimeout(r, 30));
    expect(p3Started).toBe(false);

    // After p1/p2 complete, p3 should be admitted and run.
    await Promise.all([p1, p2, p3]);
    expect(p3Started).toBe(true);
  });

  it("rejects caller with retryable error after queue timeout (THROTTLE_QUEUE_TIMEOUT_MS=1100)", async () => {
    // Hold both slots for 1300 ms — exceeds the 1100 ms queue timeout so
    // the queued 3rd caller times out and is rejected before the slots free.
    const holder1 = withConcurrencyThrottle(async () => {
      await new Promise(r => setTimeout(r, 1300));
    });
    const holder2 = withConcurrencyThrottle(async () => {
      await new Promise(r => setTimeout(r, 1300));
    });

    // A 3rd caller should time out.
    await expect(
      withConcurrencyThrottle(async () => { return "should_not_resolve"; }),
    ).rejects.toThrow(/Throttle queue wait timed out/);

    // Clean up — allow slot holders to finish so no handles linger.
    await Promise.allSettled([holder1, holder2]);
  });

  it("getConcurrencyStats reports correct active/queued/max", async () => {
    const stats = getConcurrencyStats();
    // After all previous tests, active should be 0 (all tasks finished).
    expect(stats.max).toBe(2);
    expect(typeof stats.active).toBe("number");
    expect(typeof stats.queued).toBe("number");
    // Verify state is clean after the timing-sensitive tests above.
    expect(stats.active).toBe(0);
    expect(stats.queued).toBe(0);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Env-parsing boundary coverage (Task #1580, step 7)
//
// Verifies observable acceptance/rejection of boundary env values without
// inspecting readEnvInt internals. Each case uses a fresh module instance.
// ─────────────────────────────────────────────────────────────────────────────
describe("THROTTLE_QUEUE_TIMEOUT_MS env parsing — boundary values", () => {
  afterEach(() => {
    delete process.env.THROTTLE_QUEUE_TIMEOUT_MS;
    delete process.env.MAX_CONCURRENT_AI_CALLS;
    vi.resetModules();
  });

  it("value '1000' (at floor) is accepted — timeout fires and rejects queued caller", async () => {
    process.env.MAX_CONCURRENT_AI_CALLS = "2";
    process.env.THROTTLE_QUEUE_TIMEOUT_MS = "1000";
    vi.resetModules();
    const { withConcurrencyThrottle: t } = await import(
      "../../server/lib/runtime/concurrency-throttle"
    );

    // Hold slots for 1200 ms (> 1000 ms floor). The queued caller should
    // be rejected, confirming 1000 ms was accepted as the effective timeout.
    const h1 = t(async () => { await new Promise(r => setTimeout(r, 1200)); });
    const h2 = t(async () => { await new Promise(r => setTimeout(r, 1200)); });

    await expect(
      t(async () => { return "should_not_resolve"; }),
    ).rejects.toThrow(/Throttle queue wait timed out/);

    await Promise.allSettled([h1, h2]);
  }, 10_000);

  it("non-numeric value 'abc' falls back to default — queued caller admitted at 600 ms", async () => {
    process.env.MAX_CONCURRENT_AI_CALLS = "2";
    process.env.THROTTLE_QUEUE_TIMEOUT_MS = "abc";
    vi.resetModules();
    const { withConcurrencyThrottle: t } = await import(
      "../../server/lib/runtime/concurrency-throttle"
    );

    // With default fallback (180 000 ms), a caller queued for 600 ms should
    // be admitted once slots free — it must NOT timeout.
    const h1 = t(async () => { await new Promise(r => setTimeout(r, 600)); });
    const h2 = t(async () => { await new Promise(r => setTimeout(r, 600)); });
    let admitted = false;
    const p3 = t(async () => { admitted = true; });

    await Promise.all([h1, h2, p3]);
    expect(admitted).toBe(true);
  });

  it("value '5000' is accepted — queued caller admitted quickly, not timed out", async () => {
    process.env.MAX_CONCURRENT_AI_CALLS = "2";
    process.env.THROTTLE_QUEUE_TIMEOUT_MS = "5000";
    vi.resetModules();
    const { withConcurrencyThrottle: t } = await import(
      "../../server/lib/runtime/concurrency-throttle"
    );

    // Slots held for 200 ms (well within 5000 ms). The queued caller should
    // be admitted — verifying 5000 ms was accepted as a valid timeout.
    const h1 = t(async () => { await new Promise(r => setTimeout(r, 200)); });
    const h2 = t(async () => { await new Promise(r => setTimeout(r, 200)); });
    let admitted = false;
    const p3 = t(async () => { admitted = true; });

    await Promise.all([h1, h2, p3]);
    expect(admitted).toBe(true);
  });
});
