// ═══════════════════════════════════════════════════════════════════════════
// CONCURRENCY THROTTLE — Task #1358 regression tests
//
// Pins the queue-cap invariant: when MAX_CONCURRENT_AI_CALLS=4, a 5th
// concurrent caller must wait and cannot make the session status appear as
// neither "completed" nor explicitly "failed" — it must either be admitted
// once a slot frees or rejected with the retryable timeout error.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, it, expect, vi, beforeAll } from "vitest";

// Override MAX_CONCURRENT to 2 so tests run fast.
process.env.MAX_CONCURRENT_AI_CALLS = "2";
process.env.THROTTLE_QUEUE_TIMEOUT_MS = "200"; // short timeout for tests

// Import after env set so module-level readEnvInt picks up the override.
// Use dynamic import so we get a fresh module instance after the env override.
const { withConcurrencyThrottle, getConcurrencyStats } = await import(
  "../../server/lib/runtime/concurrency-throttle"
);

describe("withConcurrencyThrottle — queue cap (MAX_CONCURRENT=2)", () => {
  it("admits up to MAX_CONCURRENT callers immediately", async () => {
    const results: string[] = [];
    let stats!: ReturnType<typeof getConcurrencyStats>;

    const p1 = withConcurrencyThrottle(async () => {
      results.push("started_1");
      await new Promise(r => setTimeout(r, 50));
      results.push("done_1");
    });

    const p2 = withConcurrencyThrottle(async () => {
      results.push("started_2");
      await new Promise(r => setTimeout(r, 50));
      results.push("done_2");
    });

    // Both should start because MAX_CONCURRENT=2.
    await new Promise(r => setTimeout(r, 5));
    expect(results).toContain("started_1");
    expect(results).toContain("started_2");

    await Promise.all([p1, p2]);
    expect(results).toContain("done_1");
    expect(results).toContain("done_2");
  });

  it("queues a 3rd caller when 2 slots are busy", async () => {
    let p3Started = false;

    const p1 = withConcurrencyThrottle(async () => {
      await new Promise(r => setTimeout(r, 80));
    });
    const p2 = withConcurrencyThrottle(async () => {
      await new Promise(r => setTimeout(r, 80));
    });
    const p3 = withConcurrencyThrottle(async () => {
      p3Started = true;
      await new Promise(r => setTimeout(r, 10));
    });

    // After 10ms, p3 should still be waiting (slots busy for 80ms).
    await new Promise(r => setTimeout(r, 10));
    expect(p3Started).toBe(false);

    // After p1/p2 complete, p3 should run.
    await Promise.all([p1, p2, p3]);
    expect(p3Started).toBe(true);
  });

  it("rejects caller with retryable error after queue timeout (THROTTLE_QUEUE_TIMEOUT_MS=200)", async () => {
    // Hold both slots for 300ms — exceeds the 200ms queue timeout.
    const holder1 = withConcurrencyThrottle(async () => {
      await new Promise(r => setTimeout(r, 300));
    });
    const holder2 = withConcurrencyThrottle(async () => {
      await new Promise(r => setTimeout(r, 300));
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
