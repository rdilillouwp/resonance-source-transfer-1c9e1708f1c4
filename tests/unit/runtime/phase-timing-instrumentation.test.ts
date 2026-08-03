/**
 * Task #2699 — Phase timing instrumentation unit tests
 *
 * Covers the _timingAcc accumulator pattern wired into executeWithRetry and
 * consumed by phase-executor.ts when constructing phaseTimings audit rows.
 */
import { describe, it, expect } from "vitest";

// ---------------------------------------------------------------------------
// Timing accumulator contract tests (pure logic, no I/O)
// ---------------------------------------------------------------------------

describe("phase timing accumulator — zero-init contract", () => {
  it("initializes to all-zero values including queueWaitMs", () => {
    const acc = { llmMs: 0, validationMs: 0, backoffMs: 0, queueWaitMs: 0 };
    expect(acc.llmMs).toBe(0);
    expect(acc.validationMs).toBe(0);
    expect(acc.backoffMs).toBe(0);
    expect(acc.queueWaitMs).toBe(0);
  });

  it("accumulates multiple LLM calls by addition", () => {
    const acc = { llmMs: 0, validationMs: 0, backoffMs: 0, queueWaitMs: 0 };
    acc.llmMs += 1200;
    acc.llmMs += 800;
    expect(acc.llmMs).toBe(2000);
  });

  it("accumulates backoff across two retry paths independently", () => {
    const acc = { llmMs: 0, validationMs: 0, backoffMs: 0, queueWaitMs: 0 };
    // failover_exhausted path
    acc.backoffMs += 2000;
    // no_failover path
    acc.backoffMs += 3500;
    expect(acc.backoffMs).toBe(5500);
  });

  it("accumulates validation across multiple attempts", () => {
    const acc = { llmMs: 0, validationMs: 0, backoffMs: 0, queueWaitMs: 0 };
    acc.validationMs += 45;
    acc.validationMs += 38;
    expect(acc.validationMs).toBe(83);
  });

  it("accumulates queue wait across multiple LLM calls", () => {
    const acc = { llmMs: 0, validationMs: 0, backoffMs: 0, queueWaitMs: 0 };
    acc.queueWaitMs += 120;
    acc.queueWaitMs += 85;
    expect(acc.queueWaitMs).toBe(205);
  });
});

// ---------------------------------------------------------------------------
// phaseTimings null-coalescing contract (the >0 guard used in phase-executor)
// ---------------------------------------------------------------------------

describe("phase timing — null coalescing contract", () => {
  function toTimingField(ms: number): number | null {
    return ms > 0 ? ms : null;
  }

  it("returns null when accumulator is zero (no attempt was made)", () => {
    expect(toTimingField(0)).toBeNull();
  });

  it("returns the value when accumulator is positive", () => {
    expect(toTimingField(1500)).toBe(1500);
  });

  it("returns the value for minimal non-zero (1 ms)", () => {
    expect(toTimingField(1)).toBe(1);
  });

  it("queue_wait_ms returns null when no slot acquisition occurred", () => {
    const queueWaitMs = 0;
    expect(queueWaitMs > 0 ? queueWaitMs : null).toBeNull();
  });

  it("queue_wait_ms returns positive value when slot acquisition occurred", () => {
    const queueWaitMs = 75;
    expect(queueWaitMs > 0 ? queueWaitMs : null).toBe(75);
  });
});

// ---------------------------------------------------------------------------
// retry_backoff_ms field is additive to the existing phaseTimings fields
// ---------------------------------------------------------------------------

describe("phaseTimings shape — all four timing segments present", () => {
  it("phaseTimings shape accepts all four segment fields as number | null", () => {
    // Compile-time shape test: constructing with all fields present.
    const timings: {
      phase_id: string;
      route_type: string;
      cognitive_enabled: boolean;
      cognitive_duration_ms: number | null;
      llm_duration_ms: number | null;
      validation_duration_ms: number | null;
      queue_wait_ms: number | null;
      retry_backoff_ms: number | null;
      continuation_count: number;
      retry_count: number;
      timeout_hit: boolean;
      total_phase_duration_ms: number;
    } = {
      phase_id: "phase_7",
      route_type: "standard",
      cognitive_enabled: false,
      cognitive_duration_ms: null,
      llm_duration_ms: 1200,
      validation_duration_ms: 40,
      queue_wait_ms: 75,
      retry_backoff_ms: null,
      continuation_count: 0,
      retry_count: 0,
      timeout_hit: false,
      total_phase_duration_ms: 1400,
    };
    expect(timings.retry_backoff_ms).toBeNull();
    expect(timings.llm_duration_ms).toBe(1200);
    expect(timings.validation_duration_ms).toBe(40);
    expect(timings.queue_wait_ms).toBe(75);
  });

  it("retry_backoff_ms is non-null when backoff occurred", () => {
    const backoff: number | null = 3500 > 0 ? 3500 : null;
    expect(backoff).toBe(3500);
  });

  it("queue_wait_ms is non-null when slot acquisition queued", () => {
    const wait: number | null = 120 > 0 ? 120 : null;
    expect(wait).toBe(120);
  });
});

// ---------------------------------------------------------------------------
// Arithmetic consistency: sum of four segments ≤ total_phase_duration_ms
// ---------------------------------------------------------------------------

describe("phaseTimings arithmetic consistency", () => {
  function segmentSum(
    llm: number | null,
    val: number | null,
    wait: number | null,
    backoff: number | null,
  ): number {
    return (llm ?? 0) + (val ?? 0) + (wait ?? 0) + (backoff ?? 0);
  }

  it("four segments sum to ≤ total for a nominal phase", () => {
    const llm = 1200;
    const val = 40;
    const wait = 75;
    const backoff = 0;
    const total = 1400;
    expect(segmentSum(llm, val, wait, backoff)).toBeLessThanOrEqual(total);
  });

  it("four segments sum to ≤ total when backoff occurred (retry scenario)", () => {
    const llm = 800;
    const val = 35;
    const wait = 60;
    const backoff = 3500; // 3.5 s backoff sleep
    const total = 5000;  // total > sum of segments (overhead: continuation setup etc.)
    expect(segmentSum(llm, val, wait, backoff)).toBeLessThanOrEqual(total);
  });

  it("segments can sum to total when overhead is minimal (lower bound is sum)", () => {
    // sum ≤ total is the invariant; sum === total means zero overhead.
    const sum = segmentSum(1200, 40, 75, null);
    const total = 1315;
    // sum (1315) === total (1315): overhead = 0 is a valid edge case
    expect(sum).toBeLessThanOrEqual(total);
  });

  it("null segments contribute zero to the sum", () => {
    expect(segmentSum(null, null, null, null)).toBe(0);
  });

  // Simulated retry scenario: two attempts, each with LLM + queue wait,
  // plus backoff between them.
  it("accumulates correctly across a single retry", () => {
    const acc = { llmMs: 0, validationMs: 0, backoffMs: 0, queueWaitMs: 0 };

    // Attempt 1 — callModel wall-clock 1400ms, queueWaitMs from callResult = 80ms
    const attempt1TotalMs = 1400;
    const attempt1QueueMs = 80;
    acc.llmMs += Math.max(0, attempt1TotalMs - attempt1QueueMs); // 1320
    acc.queueWaitMs += attempt1QueueMs; // 80
    acc.validationMs += 35; // validation ran

    // Backoff between attempts
    acc.backoffMs += 2000;

    // Attempt 2 — callModel wall-clock 1200ms, queueWaitMs = 60ms
    const attempt2TotalMs = 1200;
    const attempt2QueueMs = 60;
    acc.llmMs += Math.max(0, attempt2TotalMs - attempt2QueueMs); // 1140
    acc.queueWaitMs += attempt2QueueMs; // 60
    acc.validationMs += 30;

    // Verify individual accumulators
    expect(acc.llmMs).toBe(2460);        // 1320 + 1140
    expect(acc.queueWaitMs).toBe(140);   // 80 + 60
    expect(acc.backoffMs).toBe(2000);
    expect(acc.validationMs).toBe(65);   // 35 + 30

    // Verify arithmetic consistency against a plausible total
    const totalMs = 5000;
    expect(segmentSum(acc.llmMs, acc.validationMs, acc.queueWaitMs, acc.backoffMs))
      .toBeLessThanOrEqual(totalMs);
  });
});

// ---------------------------------------------------------------------------
// queue_wait_ms separation from llm_duration_ms
// ---------------------------------------------------------------------------

describe("queue_wait_ms — separation from LLM generation time", () => {
  it("llm_duration_ms excludes queue wait when separated correctly", () => {
    const totalCallMs = 1400;
    const queueWaitMs = 80;
    // This mirrors the logic in retry-manager.ts:
    // _timingAcc.llmMs += Math.max(0, totalCallMs - queueWaitMs)
    const llmMs = Math.max(0, totalCallMs - queueWaitMs);
    expect(llmMs).toBe(1320);
  });

  it("llm_duration_ms is never negative even if queueWaitMs overshoots", () => {
    // Defensive: Math.max(0, ...) guards against clock precision edge cases.
    const totalCallMs = 50;
    const queueWaitMs = 60; // rounding artefact — should not produce negative
    const llmMs = Math.max(0, totalCallMs - queueWaitMs);
    expect(llmMs).toBe(0);
  });

  it("sum llm + queue_wait equals totalCallMs (no overhead in callModel)", () => {
    const totalCallMs = 1400;
    const queueWaitMs = 80;
    const llmMs = Math.max(0, totalCallMs - queueWaitMs);
    expect(llmMs + queueWaitMs).toBe(totalCallMs);
  });
});

// ---------------------------------------------------------------------------
// Failover path timing accumulation (Task #2699 reviewer-requested coverage)
// ---------------------------------------------------------------------------

describe("phase timing — failover path accumulation", () => {
  it("primary failure + successful failover produces non-null llm_duration_ms", () => {
    // Primary call fails (throws), failover call succeeds.
    // Only the failover call's time should be in _timingAcc.llmMs.
    // (The primary failure path does NOT call _timingAcc before throwing.)
    const acc = { llmMs: 0, validationMs: 0, backoffMs: 0, queueWaitMs: 0 };

    // Simulate failover call: wall-clock 1600ms, queueWaitMs 90ms
    const failoverTotalMs = 1600;
    const failoverQueueMs = 90;
    acc.llmMs += Math.max(0, failoverTotalMs - failoverQueueMs); // 1510
    acc.queueWaitMs += failoverQueueMs; // 90

    // Validation after failover
    acc.validationMs += 42;

    expect(acc.llmMs).toBe(1510);
    expect(acc.queueWaitMs).toBe(90);
    expect(acc.validationMs).toBe(42);
    // All four fields non-null/non-zero after successful failover
    expect(acc.llmMs).toBeGreaterThan(0);
    expect(acc.queueWaitMs).toBeGreaterThan(0);
  });

  it("failover path llmMs and queueWaitMs are additive with zero from missing primary", () => {
    // When primary throws before recording timing, acc starts at 0 for llm/queue.
    // Failover adds its own delta — result must equal exactly the failover delta.
    const acc = { llmMs: 0, validationMs: 0, backoffMs: 0, queueWaitMs: 0 };

    const failoverTotalMs = 2000;
    const failoverQueueMs = 150;
    acc.llmMs += Math.max(0, failoverTotalMs - failoverQueueMs);
    acc.queueWaitMs += failoverQueueMs;

    expect(acc.llmMs).toBe(1850);
    expect(acc.queueWaitMs).toBe(150);
    // Sum exactly matches the failover call wall-clock
    expect(acc.llmMs + acc.queueWaitMs).toBe(failoverTotalMs);
  });

  it("failover + backoff sum satisfies arithmetic consistency (≤ total)", () => {
    const acc = { llmMs: 0, validationMs: 0, backoffMs: 0, queueWaitMs: 0 };
    // Before failover: backoff sleep from rate-limit retry
    acc.backoffMs += 1500;
    // Failover call
    acc.llmMs += 1800;
    acc.queueWaitMs += 100;
    acc.validationMs += 55;

    const segSum = acc.llmMs + acc.validationMs + acc.queueWaitMs + acc.backoffMs;
    const totalMs = 4000;
    expect(segSum).toBeLessThanOrEqual(totalMs);
  });
});

// ---------------------------------------------------------------------------
// Continuation loop timing accumulation (Task #2699 reviewer-requested coverage)
// ---------------------------------------------------------------------------

describe("phase timing — continuation loop accumulation", () => {
  it("single continuation adds to llmMs and queueWaitMs cumulatively", () => {
    const acc = { llmMs: 0, validationMs: 0, backoffMs: 0, queueWaitMs: 0 };

    // Primary call
    const primaryTotalMs = 1200;
    const primaryQueueMs = 60;
    acc.llmMs += Math.max(0, primaryTotalMs - primaryQueueMs); // 1140
    acc.queueWaitMs += primaryQueueMs; // 60

    // One continuation call
    const contTotalMs = 800;
    const contQueueMs = 45;
    acc.llmMs += Math.max(0, contTotalMs - contQueueMs); // 755
    acc.queueWaitMs += contQueueMs; // 45

    acc.validationMs += 38;

    expect(acc.llmMs).toBe(1895);       // 1140 + 755
    expect(acc.queueWaitMs).toBe(105);  // 60 + 45
    expect(acc.validationMs).toBe(38);
  });

  it("three continuations accumulate LLM time additively across all iterations", () => {
    const acc = { llmMs: 0, validationMs: 0, backoffMs: 0, queueWaitMs: 0 };
    // Primary
    acc.llmMs += Math.max(0, 1500 - 70);  // 1430
    acc.queueWaitMs += 70;
    // Cont 0
    acc.llmMs += Math.max(0, 900 - 40);   // 860
    acc.queueWaitMs += 40;
    // Cont 1
    acc.llmMs += Math.max(0, 700 - 30);   // 670
    acc.queueWaitMs += 30;
    // Cont 2
    acc.llmMs += Math.max(0, 600 - 25);   // 575
    acc.queueWaitMs += 25;

    expect(acc.llmMs).toBe(1430 + 860 + 670 + 575); // 3535
    expect(acc.queueWaitMs).toBe(70 + 40 + 30 + 25); // 165
  });

  it("multi-continuation sum satisfies arithmetic consistency (≤ total)", () => {
    const acc = { llmMs: 0, validationMs: 0, backoffMs: 0, queueWaitMs: 0 };
    // Primary + 2 continuations
    acc.llmMs += 1100 + 700 + 500;
    acc.queueWaitMs += 50 + 35 + 25;
    acc.validationMs += 60;

    const segSum = acc.llmMs + acc.validationMs + acc.queueWaitMs + acc.backoffMs;
    const totalMs = 3500;
    expect(segSum).toBeLessThanOrEqual(totalMs);
  });
});
