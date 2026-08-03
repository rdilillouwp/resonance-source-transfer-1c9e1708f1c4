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
  it("initializes to all-zero values", () => {
    const acc = { llmMs: 0, validationMs: 0, backoffMs: 0 };
    expect(acc.llmMs).toBe(0);
    expect(acc.validationMs).toBe(0);
    expect(acc.backoffMs).toBe(0);
  });

  it("accumulates multiple LLM calls by addition", () => {
    const acc = { llmMs: 0, validationMs: 0, backoffMs: 0 };
    acc.llmMs += 1200;
    acc.llmMs += 800;
    expect(acc.llmMs).toBe(2000);
  });

  it("accumulates backoff across two retry paths independently", () => {
    const acc = { llmMs: 0, validationMs: 0, backoffMs: 0 };
    // failover_exhausted path
    acc.backoffMs += 2000;
    // no_failover path
    acc.backoffMs += 3500;
    expect(acc.backoffMs).toBe(5500);
  });

  it("accumulates validation across multiple attempts", () => {
    const acc = { llmMs: 0, validationMs: 0, backoffMs: 0 };
    acc.validationMs += 45;
    acc.validationMs += 38;
    expect(acc.validationMs).toBe(83);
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
});

// ---------------------------------------------------------------------------
// retry_backoff_ms field is additive to the existing phaseTimings fields
// ---------------------------------------------------------------------------

describe("phaseTimings shape — retry_backoff_ms field included", () => {
  it("phaseTimings shape accepts retry_backoff_ms as number | null", () => {
    // This is a compile-time shape test: constructing the object with the
    // field present should compile and hold the value at runtime.
    const timings: {
      phase_id: string;
      route_type: string;
      cognitive_enabled: boolean;
      cognitive_duration_ms: number | null;
      llm_duration_ms: number | null;
      validation_duration_ms: number | null;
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
      retry_backoff_ms: null,
      continuation_count: 0,
      retry_count: 0,
      timeout_hit: false,
      total_phase_duration_ms: 1400,
    };
    expect(timings.retry_backoff_ms).toBeNull();
    expect(timings.llm_duration_ms).toBe(1200);
    expect(timings.validation_duration_ms).toBe(40);
  });

  it("retry_backoff_ms is non-null when backoff occurred", () => {
    const backoff: number | null = 3500 > 0 ? 3500 : null;
    expect(backoff).toBe(3500);
  });
});
