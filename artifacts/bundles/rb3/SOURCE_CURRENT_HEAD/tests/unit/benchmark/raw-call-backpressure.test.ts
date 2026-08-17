/**
 * Raw-call adaptive backpressure — unit tests.
 *
 * Verifies that withRawCallBackpressure:
 *   - Passes through successful calls without delay.
 *   - Detects 429 errors and increments the consecutive counter.
 *   - Triggers a back-off delay after RAW_BACKPRESSURE_THRESHOLD consecutive 429s.
 *   - Delays the NEXT call (not the failing call itself) during back-off.
 *   - Resets the counter to zero after any successful call.
 *   - Resets the counter when the 60-second window expires.
 *   - Does not trigger back-off for non-429 errors.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  createRawRateState,
  withRawCallBackpressure,
  RAW_BACKPRESSURE_WINDOW_MS,
  RAW_BACKPRESSURE_THRESHOLD,
  RAW_BACKPRESSURE_DELAY_MS,
  type RawRateState,
} from "../../../scripts/benchmarks/competitive/benchmark-guards";

// Deterministic clock so we never actually sleep in tests.
function makeTestClock(startMs = 1_000_000) {
  let now = startMs;
  return {
    nowFn: () => now,
    advance: (ms: number) => { now += ms; },
    set: (ms: number) => { now = ms; },
  };
}

// Sleeps that record their argument without actually waiting.
function makeMockSleep() {
  const calls: number[] = [];
  return {
    sleepFn: (ms: number) => { calls.push(ms); return Promise.resolve(); },
    calls,
  };
}

describe("withRawCallBackpressure", () => {
  let state: RawRateState;
  let clock: ReturnType<typeof makeTestClock>;
  let sleep: ReturnType<typeof makeMockSleep>;

  beforeEach(() => {
    clock = makeTestClock();
    sleep = makeMockSleep();
    state = createRawRateState(clock.nowFn());
  });

  // ─── Passthrough ────────────────────────────────────────────────────────

  it("calls fn and returns its result on success", async () => {
    const result = await withRawCallBackpressure(
      state,
      async () => "hello",
      { nowFn: clock.nowFn, sleepFn: sleep.sleepFn },
    );
    expect(result).toBe("hello");
  });

  it("does not sleep on the first call when no back-off is active", async () => {
    await withRawCallBackpressure(state, async () => 42, { nowFn: clock.nowFn, sleepFn: sleep.sleepFn });
    expect(sleep.calls).toHaveLength(0);
  });

  // ─── 429 detection and counter ──────────────────────────────────────────

  it("increments consecutive429s on a 429 error", async () => {
    await expect(withRawCallBackpressure(
      state,
      async () => { throw new Error("429 Too Many Requests"); },
      { nowFn: clock.nowFn, sleepFn: sleep.sleepFn },
    )).rejects.toThrow("429");
    expect(state.consecutive429s).toBe(1);
  });

  it("detects 'too many requests' (case-insensitive) as a 429", async () => {
    await expect(withRawCallBackpressure(
      state,
      async () => { throw new Error("Too Many Requests from OpenAI"); },
      { nowFn: clock.nowFn, sleepFn: sleep.sleepFn },
    )).rejects.toThrow();
    expect(state.consecutive429s).toBe(1);
  });

  it("detects 'rate_limited' as a 429", async () => {
    await expect(withRawCallBackpressure(
      state,
      async () => { throw new Error("Provider call rate_limited"); },
      { nowFn: clock.nowFn, sleepFn: sleep.sleepFn },
    )).rejects.toThrow();
    expect(state.consecutive429s).toBe(1);
  });

  it("does NOT treat a generic error as a 429", async () => {
    await expect(withRawCallBackpressure(
      state,
      async () => { throw new Error("ETIMEDOUT: connection timeout"); },
      { nowFn: clock.nowFn, sleepFn: sleep.sleepFn },
    )).rejects.toThrow("ETIMEDOUT");
    expect(state.consecutive429s).toBe(0);
  });

  // ─── Threshold → back-off ───────────────────────────────────────────────

  it("sets backoffUntilMs after RAW_BACKPRESSURE_THRESHOLD consecutive 429s", async () => {
    const err429 = () => withRawCallBackpressure(
      state,
      async () => { throw new Error("429"); },
      { nowFn: clock.nowFn, sleepFn: sleep.sleepFn },
    ).catch(() => {});

    for (let i = 0; i < RAW_BACKPRESSURE_THRESHOLD - 1; i++) {
      await err429();
      expect(state.backoffUntilMs).toBe(0); // not yet at threshold
    }
    await err429(); // hits threshold
    expect(state.backoffUntilMs).toBeGreaterThan(clock.nowFn());
    // Should be approximately now + RAW_BACKPRESSURE_DELAY_MS
    expect(state.backoffUntilMs).toBeGreaterThanOrEqual(clock.nowFn() + RAW_BACKPRESSURE_DELAY_MS - 50);
  });

  it("delays the NEXT call (not the failing one) during active back-off", async () => {
    // Force backoff state directly
    state.backoffUntilMs = clock.nowFn() + 15_000;

    const onBackoff = vi.fn();
    await withRawCallBackpressure(
      state,
      async () => "ok",
      { nowFn: clock.nowFn, sleepFn: sleep.sleepFn, onBackoff },
    );

    expect(onBackoff).toHaveBeenCalledWith(15_000);
    expect(sleep.calls).toEqual([15_000]);
  });

  it("calls onBackoff callback with the correct remaining wait time", async () => {
    const remaining = 8_500;
    state.backoffUntilMs = clock.nowFn() + remaining;

    let reported = 0;
    await withRawCallBackpressure(
      state,
      async () => "ok",
      { nowFn: clock.nowFn, sleepFn: sleep.sleepFn, onBackoff: (ms) => { reported = ms; } },
    );
    expect(reported).toBe(remaining);
  });

  // ─── Counter reset ───────────────────────────────────────────────────────

  it("resets consecutive429s to zero after a successful call", async () => {
    state.consecutive429s = 2; // simulate two prior 429s

    await withRawCallBackpressure(
      state,
      async () => "success",
      { nowFn: clock.nowFn, sleepFn: sleep.sleepFn },
    );
    expect(state.consecutive429s).toBe(0);
  });

  it("resets consecutive429s when the counting window expires", async () => {
    // Two 429s near the start of the window
    state.consecutive429s = 2;
    state.windowStartMs = clock.nowFn();

    // Advance past the 60-second window
    clock.advance(RAW_BACKPRESSURE_WINDOW_MS + 1_000);

    // A new 429 after the window expires should reset the counter to 1, not 3
    await expect(withRawCallBackpressure(
      state,
      async () => { throw new Error("429"); },
      { nowFn: clock.nowFn, sleepFn: sleep.sleepFn },
    )).rejects.toThrow();
    expect(state.consecutive429s).toBe(1); // reset to 1, not 3
    expect(state.windowStartMs).toBe(clock.nowFn());
  });

  // ─── Full backpressure scenario ──────────────────────────────────────────

  it("complete scenario: 3 429s → back-off → success → counter resets", async () => {
    const opts = { nowFn: clock.nowFn, sleepFn: sleep.sleepFn };
    const fail429 = () => withRawCallBackpressure(state, async () => { throw new Error("429"); }, opts).catch(() => {});

    // Three 429s trigger back-off
    await fail429(); await fail429(); await fail429();
    expect(state.consecutive429s).toBe(RAW_BACKPRESSURE_THRESHOLD);
    expect(state.backoffUntilMs).toBeGreaterThan(clock.nowFn());

    // Next successful call waits out the back-off and resets counter
    const result = await withRawCallBackpressure(state, async () => "done", opts);
    expect(result).toBe("done");
    expect(sleep.calls).toHaveLength(1); // back-off sleep fired
    expect(state.consecutive429s).toBe(0);
  });
});
