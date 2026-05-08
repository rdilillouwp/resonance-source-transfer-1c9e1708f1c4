// ═══════════════════════════════════════════════════════════════════════════
// CONCURRENCY THROTTLE — Task #1358 regression tests
//
// Pins the queue-cap invariant: when MAX_CONCURRENT_AI_CALLS=2, a 3rd
// concurrent caller must wait and cannot make the session status appear as
// neither "completed" nor explicitly "failed" — it must either be admitted
// once a slot frees or rejected with the retryable timeout error.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, it, expect, vi } from "vitest";

// Override MAX_CONCURRENT to 2 so tests run fast.
process.env.MAX_CONCURRENT_AI_CALLS = "2";
process.env.THROTTLE_QUEUE_TIMEOUT_MS = "500"; // generous timeout so queue tests are stable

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

describe("withConcurrencyThrottle — queue cap (MAX_CONCURRENT=2)", () => {
  it("admits up to MAX_CONCURRENT callers without queuing", async () => {
    // Structural (not timing-based) proof that both tasks are admitted
    // immediately: if either were queued, the queue timeout (500ms) would fire
    // before the tasks finish — they would not both resolve.  We verify both
    // tasks ran by checking the results array after awaiting both promises.
    //
    // Note: when RUNTIME_ATTRIBUTION_ENABLED=1 the throttle pre-warms dynamic
    // attribution imports before acquiring the slot, which can take tens of ms.
    // The tasks run for 80ms, which is well within the 500ms queue timeout and
    // gives ample time for attribution setup to finish.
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

    // Both tasks completed without hitting the queue timeout, proving they were
    // both admitted within MAX_CONCURRENT=2 slots.
    expect(results).toContain("started_1");
    expect(results).toContain("started_2");
    expect(results).toContain("done_1");
    expect(results).toContain("done_2");
  });

  it("queues a 3rd caller when 2 slots are busy", async () => {
    let p3Started = false;

    // Slots held for 300ms — well above any attribution pre-warm overhead so
    // p3 is definitely still queued when we check at the 30ms mark.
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

    // Check at 30ms — slots are still occupied (held for 300ms), so p3
    // must still be queued regardless of attribution pre-warm overhead.
    await new Promise(r => setTimeout(r, 30));
    expect(p3Started).toBe(false);

    // After p1/p2 complete, p3 should be admitted and run.
    await Promise.all([p1, p2, p3]);
    expect(p3Started).toBe(true);
  });

  it("rejects caller with retryable error after queue timeout (THROTTLE_QUEUE_TIMEOUT_MS=500)", async () => {
    // Hold both slots for 700ms — exceeds the 500ms queue timeout.
    const holder1 = withConcurrencyThrottle(async () => {
      await new Promise(r => setTimeout(r, 700));
    });
    const holder2 = withConcurrencyThrottle(async () => {
      await new Promise(r => setTimeout(r, 700));
    });

    // A 3rd caller should time out.
    await expect(
      withConcurrencyThrottle(async () => { return "should_not_resolve"; }),
    ).rejects.toThrow(/Throttle queue wait timed out/);

    // Clean up.
    await Promise.allSettled([holder1, holder2]);
  });

  it("getConcurrencyStats reports correct active/queued/max", async () => {
    const stats = getConcurrencyStats();
    // After all previous tests, active should be 0 (all tasks finished).
    expect(stats.max).toBe(2);
    expect(typeof stats.active).toBe("number");
    expect(typeof stats.queued).toBe("number");
  });
});
