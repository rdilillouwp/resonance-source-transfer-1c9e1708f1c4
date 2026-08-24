import { afterEach, describe, expect, it, vi } from "vitest";
import { createProviderAttemptSignal } from "../../server/lib/runtime/providers/provider-attempt-signal";

describe("provider progress watchdog", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("aborts a candidate that never emits its first visible provider event", () => {
    vi.useFakeTimers();
    const attempt = createProviderAttemptSignal(undefined, 60_000, {
      firstEventTimeoutMs: 10,
      streamIdleTimeoutMs: 20,
    });

    vi.advanceTimersByTime(10);

    expect(attempt.signal?.aborted).toBe(true);
    expect(attempt.timedOut()).toBe(true);
    expect(attempt.timeoutMs()).toBe(10);
    attempt.dispose();
  });

  it("resets the watchdog after progress, then aborts on stream idle", () => {
    vi.useFakeTimers();
    const attempt = createProviderAttemptSignal(undefined, 60_000, {
      firstEventTimeoutMs: 10,
      streamIdleTimeoutMs: 20,
    });

    vi.advanceTimersByTime(9);
    attempt.onProgress?.("visible token");
    vi.advanceTimersByTime(19);
    expect(attempt.signal?.aborted).toBe(false);

    vi.advanceTimersByTime(1);
    expect(attempt.signal?.aborted).toBe(true);
    expect(attempt.timedOut()).toBe(true);
    expect(attempt.timeoutMs()).toBe(20);
    attempt.dispose();
  });

  it("preserves caller cancellation as distinct from a candidate timeout", () => {
    const parent = new AbortController();
    const attempt = createProviderAttemptSignal(parent.signal, 60_000, {
      firstEventTimeoutMs: 10,
      streamIdleTimeoutMs: 20,
    });
    const reason = new Error("session cancelled");

    parent.abort(reason);

    expect(attempt.signal?.aborted).toBe(true);
    expect(attempt.signal?.reason).toBe(reason);
    expect(attempt.timedOut()).toBe(false);
    attempt.dispose();
  });
});