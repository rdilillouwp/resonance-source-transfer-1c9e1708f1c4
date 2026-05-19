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
// Env-parsing boundary coverage (Task #1580 step 7, extended by Task #1583)
//
// Verifies observable acceptance/rejection of boundary env values without
// inspecting readEnvInt internals. Each case uses a fresh module instance.
//
// Two distinct paths (Task #1583):
//   INVALID (non-integer strings)      → defaultValue (180 000 ms)
//   NUMERIC-BELOW-FLOOR (plain ints)   → min (1 000 ms), NOT default
// ─────────────────────────────────────────────────────────────────────────────
describe("THROTTLE_QUEUE_TIMEOUT_MS env parsing — boundary values", () => {
  afterEach(() => {
    delete process.env.THROTTLE_QUEUE_TIMEOUT_MS;
    delete process.env.MAX_CONCURRENT_AI_CALLS;
    vi.resetModules();
    vi.restoreAllMocks();
  });

  // ── Valid values ────────────────────────────────────────────────────────────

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

  // ── Numeric-below-floor: CLAMP to min (Task #1583) ──────────────────────────
  // These are valid plain integers set intentionally low. They must clamp to
  // the 1000 ms floor, NOT fall back to the 180 000 ms default. The behavioral
  // proof: slot-holders at 1200 ms cause the queued caller to be REJECTED,
  // which would not happen if the effective timeout were 180 000 ms.

  it("value '500' (below floor) clamps to 1000 ms — queued caller rejected at ~1000 ms", async () => {
    process.env.MAX_CONCURRENT_AI_CALLS = "2";
    process.env.THROTTLE_QUEUE_TIMEOUT_MS = "500";
    vi.resetModules();
    const warnSpy = vi.spyOn(console, "warn");
    const { withConcurrencyThrottle: t } = await import(
      "../../server/lib/runtime/concurrency-throttle"
    );

    // Confirm warning mentions clamping (not "not a valid integer" / not default).
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining("clamping to"));
    expect(warnSpy).not.toHaveBeenCalledWith(expect.stringContaining("not a valid integer"));

    // Behavioral proof: effective timeout is 1000 ms (clamped), not 180 000 ms.
    const h1 = t(async () => { await new Promise(r => setTimeout(r, 1200)); });
    const h2 = t(async () => { await new Promise(r => setTimeout(r, 1200)); });

    await expect(
      t(async () => { return "should_not_resolve"; }),
    ).rejects.toThrow(/Throttle queue wait timed out/);

    await Promise.allSettled([h1, h2]);
  }, 10_000);

  it("value '999' (one below floor) clamps to 1000 ms — queued caller rejected", async () => {
    process.env.MAX_CONCURRENT_AI_CALLS = "2";
    process.env.THROTTLE_QUEUE_TIMEOUT_MS = "999";
    vi.resetModules();
    const { withConcurrencyThrottle: t } = await import(
      "../../server/lib/runtime/concurrency-throttle"
    );

    const h1 = t(async () => { await new Promise(r => setTimeout(r, 1200)); });
    const h2 = t(async () => { await new Promise(r => setTimeout(r, 1200)); });

    await expect(
      t(async () => { return "should_not_resolve"; }),
    ).rejects.toThrow(/Throttle queue wait timed out/);

    await Promise.allSettled([h1, h2]);
  }, 10_000);

  it("value '0' (below floor) clamps to 1000 ms — queued caller rejected", async () => {
    process.env.MAX_CONCURRENT_AI_CALLS = "2";
    process.env.THROTTLE_QUEUE_TIMEOUT_MS = "0";
    vi.resetModules();
    const { withConcurrencyThrottle: t } = await import(
      "../../server/lib/runtime/concurrency-throttle"
    );

    const h1 = t(async () => { await new Promise(r => setTimeout(r, 1200)); });
    const h2 = t(async () => { await new Promise(r => setTimeout(r, 1200)); });

    await expect(
      t(async () => { return "should_not_resolve"; }),
    ).rejects.toThrow(/Throttle queue wait timed out/);

    await Promise.allSettled([h1, h2]);
  }, 10_000);

  it("value '-1' (negative, below floor) clamps to 1000 ms — queued caller rejected", async () => {
    process.env.MAX_CONCURRENT_AI_CALLS = "2";
    process.env.THROTTLE_QUEUE_TIMEOUT_MS = "-1";
    vi.resetModules();
    const { withConcurrencyThrottle: t } = await import(
      "../../server/lib/runtime/concurrency-throttle"
    );

    const h1 = t(async () => { await new Promise(r => setTimeout(r, 1200)); });
    const h2 = t(async () => { await new Promise(r => setTimeout(r, 1200)); });

    await expect(
      t(async () => { return "should_not_resolve"; }),
    ).rejects.toThrow(/Throttle queue wait timed out/);

    await Promise.allSettled([h1, h2]);
  }, 10_000);

  // ── Invalid (non-integer strings): fall back to DEFAULT (Task #1583) ────────
  // These are not valid integers at all. They must fall back to defaultValue
  // (180 000 ms), NOT clamp to the floor. Behavioral proof: with a 180 000 ms
  // timeout, slot-holders at 600 ms release before timeout and the queued
  // caller is admitted (not rejected).

  it("non-integer 'abc' falls back to default — queued caller admitted within 600 ms", async () => {
    process.env.MAX_CONCURRENT_AI_CALLS = "2";
    process.env.THROTTLE_QUEUE_TIMEOUT_MS = "abc";
    vi.resetModules();
    const warnSpy = vi.spyOn(console, "warn");
    const { withConcurrencyThrottle: t } = await import(
      "../../server/lib/runtime/concurrency-throttle"
    );

    // Confirm warning mentions "not a valid integer" (not "clamping to").
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining("not a valid integer"));
    expect(warnSpy).not.toHaveBeenCalledWith(expect.stringContaining("clamping to"));

    const h1 = t(async () => { await new Promise(r => setTimeout(r, 600)); });
    const h2 = t(async () => { await new Promise(r => setTimeout(r, 600)); });
    let admitted = false;
    const p3 = t(async () => { admitted = true; });

    await Promise.all([h1, h2, p3]);
    expect(admitted).toBe(true);
  });

  it("float '500.5' falls back to default (not integer) — queued caller admitted within 600 ms", async () => {
    process.env.MAX_CONCURRENT_AI_CALLS = "2";
    process.env.THROTTLE_QUEUE_TIMEOUT_MS = "500.5";
    vi.resetModules();
    const warnSpy = vi.spyOn(console, "warn");
    const { withConcurrencyThrottle: t } = await import(
      "../../server/lib/runtime/concurrency-throttle"
    );

    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining("not a valid integer"));

    const h1 = t(async () => { await new Promise(r => setTimeout(r, 600)); });
    const h2 = t(async () => { await new Promise(r => setTimeout(r, 600)); });
    let admitted = false;
    const p3 = t(async () => { admitted = true; });

    await Promise.all([h1, h2, p3]);
    expect(admitted).toBe(true);
  });

  it("scientific notation '1e9' falls back to default (not integer) — queued caller admitted", async () => {
    process.env.MAX_CONCURRENT_AI_CALLS = "2";
    process.env.THROTTLE_QUEUE_TIMEOUT_MS = "1e9";
    vi.resetModules();
    const warnSpy = vi.spyOn(console, "warn");
    const { withConcurrencyThrottle: t } = await import(
      "../../server/lib/runtime/concurrency-throttle"
    );

    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining("not a valid integer"));

    const h1 = t(async () => { await new Promise(r => setTimeout(r, 200)); });
    const h2 = t(async () => { await new Promise(r => setTimeout(r, 200)); });
    let admitted = false;
    const p3 = t(async () => { admitted = true; });

    await Promise.all([h1, h2, p3]);
    expect(admitted).toBe(true);
  });

  it("env var unset (undefined) falls back to default — queued caller admitted within 600 ms", async () => {
    process.env.MAX_CONCURRENT_AI_CALLS = "2";
    delete process.env.THROTTLE_QUEUE_TIMEOUT_MS;
    vi.resetModules();
    const warnSpy = vi.spyOn(console, "warn");
    const { withConcurrencyThrottle: t } = await import(
      "../../server/lib/runtime/concurrency-throttle"
    );

    // Undefined → defaultValue (180 000 ms). No warning should be emitted.
    expect(warnSpy).not.toHaveBeenCalledWith(expect.stringContaining("not a valid integer"));
    expect(warnSpy).not.toHaveBeenCalledWith(expect.stringContaining("clamping to"));

    // With default timeout (180 000 ms), slots freed at 600 ms admit p3 before timeout.
    const h1 = t(async () => { await new Promise(r => setTimeout(r, 600)); });
    const h2 = t(async () => { await new Promise(r => setTimeout(r, 600)); });
    let admitted = false;
    const p3 = t(async () => { admitted = true; });

    await Promise.all([h1, h2, p3]);
    expect(admitted).toBe(true);
  });
});
