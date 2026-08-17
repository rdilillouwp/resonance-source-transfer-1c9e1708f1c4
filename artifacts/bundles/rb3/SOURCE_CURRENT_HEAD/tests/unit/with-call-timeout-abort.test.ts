/**
 * Task #2345 — withCallTimeout lazy-factory abort tests.
 *
 * Seven required behavioral properties (per task spec):
 *   T1 — adapter receives an AbortSignal
 *   T2 — signal.aborted === true when timeout fires
 *   T3 — provider promise settles before PhaseTimeoutError is emitted or retry starts
 *   T4 — timeout cancellation and upstream cancellation produce distinguishable types
 *   T5 — concurrency slot released exactly once
 *   T6 — no duplicate terminal-state transition (outer Promise settles exactly once)
 *   T7 — mock transport records cancellation via abort event (HTTP-abort path proven)
 *
 * All tests use fake timers + controlled promises.  No wall-clock timing.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { withCallTimeout, PhaseTimeoutError } from "../../server/lib/runtime/retry-manager";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Make a controlled promise: returns the promise plus external resolve/reject.
 */
function makeDeferred<T>(): {
  promise: Promise<T>;
  resolve: (v: T) => void;
  reject: (e: unknown) => void;
} {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

/**
 * A mock transport that registers an abort listener (like fetch() does) and
 * rejects only when the abort event fires.  Records whether the abort event
 * fired and what the signal state was at that moment.
 */
function makeMockTransport(): {
  execute: (signal: AbortSignal) => Promise<string>;
  abortEventFired: () => boolean;
  signalAbortedWhenEventFired: () => boolean | undefined;
} {
  let _abortEventFired = false;
  let _signalAbortedWhenEventFired: boolean | undefined;

  const execute = (signal: AbortSignal): Promise<string> => {
    const deferred = makeDeferred<string>();
    // Register abort listener — exactly as fetch() does internally.
    signal.addEventListener("abort", () => {
      _abortEventFired = true;
      _signalAbortedWhenEventFired = signal.aborted;
      deferred.reject(new DOMException("Aborted by transport abort event", "AbortError"));
    }, { once: true });
    return deferred.promise;
  };

  return {
    execute,
    abortEventFired: () => _abortEventFired,
    signalAbortedWhenEventFired: () => _signalAbortedWhenEventFired,
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("withCallTimeout — lazy factory with abort settlement guarantee", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  // ─── T1 ──────────────────────────────────────────────────────────────────
  it("T1 — execute factory receives an AbortSignal before any work starts", () => {
    let receivedSignal: AbortSignal | undefined;

    const execute = vi.fn((signal: AbortSignal) => {
      receivedSignal = signal;
      // Never resolves — we just want to inspect the signal.
      return new Promise<string>(() => {});
    });

    withCallTimeout(execute, 5_000, "phase_1");

    expect(execute).toHaveBeenCalledOnce();
    expect(receivedSignal).toBeInstanceOf(AbortSignal);
    // Signal must not already be aborted when the factory is called.
    expect(receivedSignal!.aborted).toBe(false);
  });

  // ─── T2 ──────────────────────────────────────────────────────────────────
  it("T2 — signal.aborted becomes true when the timeout fires", async () => {
    let capturedSignal: AbortSignal | undefined;

    const execute = (signal: AbortSignal): Promise<string> => {
      capturedSignal = signal;
      const d = makeDeferred<string>();
      signal.addEventListener("abort", () =>
        d.reject(new DOMException("Aborted", "AbortError")),
      { once: true });
      return d.promise;
    };

    const promise = withCallTimeout(execute, 5_000, "phase_1");
    expect(capturedSignal!.aborted).toBe(false);

    vi.advanceTimersByTime(5_000);

    await expect(promise).rejects.toBeInstanceOf(PhaseTimeoutError);
    expect(capturedSignal!.aborted).toBe(true);
  });

  // ─── T3 ──────────────────────────────────────────────────────────────────
  it("T3 — provider promise settles before PhaseTimeoutError propagates to the caller", async () => {
    const log: string[] = [];

    // This execute simulates a real HTTP client: it resolves/rejects only
    // after the abort event triggers an async continuation (Promise microtask),
    // NOT immediately on abort.  Under the OLD Promise.race() design the outer
    // promise would reject with PhaseTimeoutError before the provider promise
    // settled, letting the caller start a retry while the request was still
    // in flight.  Under the new design the outer promise is held open until
    // runningPromise settles.
    const execute = (signal: AbortSignal): Promise<string> => {
      const d = makeDeferred<string>();
      signal.addEventListener("abort", () => {
        // Async settlement — next microtask tick after the abort listener fires.
        Promise.resolve().then(() => {
          log.push("provider_settled");
          d.reject(new DOMException("Aborted", "AbortError"));
        });
      }, { once: true });
      return d.promise;
    };

    const promise = withCallTimeout(execute, 5_000, "phase_1");

    // Advance fake clock to fire the timeout timer.
    vi.advanceTimersByTime(5_000);

    // Awaiting the outer promise drains the microtask queue.  If settlement
    // ordering were wrong, 'provider_settled' would be absent.
    await expect(promise).rejects.toBeInstanceOf(PhaseTimeoutError);

    expect(log).toContain("provider_settled");
  });

  // ─── T4 ──────────────────────────────────────────────────────────────────
  it("T4 — timeout produces PhaseTimeoutError; upstream cancel preserves AbortError", async () => {
    // ── Upstream cancellation path ──
    const upstreamController = new AbortController();

    const upstreamPromise = new Promise<unknown>((resolveCapture) => {
      const execute = (signal: AbortSignal): Promise<string> => {
        const d = makeDeferred<string>();
        signal.addEventListener("abort", () =>
          d.reject(new DOMException("Cancelled by upstream", "AbortError")),
        { once: true });
        return d.promise;
      };
      withCallTimeout(execute, 10_000, "phase_1", upstreamController.signal)
        .catch(resolveCapture);
    });

    // Fire upstream cancel (not the timeout).
    upstreamController.abort();
    const upstreamError = await upstreamPromise;

    // ── Timeout path ──
    const timeoutPromise = new Promise<unknown>((resolveCapture) => {
      const execute = (signal: AbortSignal): Promise<string> => {
        const d = makeDeferred<string>();
        signal.addEventListener("abort", () =>
          d.reject(new DOMException("Aborted by timeout", "AbortError")),
        { once: true });
        return d.promise;
      };
      withCallTimeout(execute, 5_000, "phase_1").catch(resolveCapture);
    });

    vi.advanceTimersByTime(5_000);
    const timeoutError = await timeoutPromise;

    // Upstream cancel must NOT produce PhaseTimeoutError.
    expect(upstreamError).not.toBeInstanceOf(PhaseTimeoutError);
    // It should be an AbortError (or any non-timeout error) so the retry loop
    // can classify it via isRetryableProviderError / ctx.signal?.aborted.
    expect((upstreamError as DOMException).name).toBe("AbortError");

    // Phase timeout MUST produce PhaseTimeoutError.
    expect(timeoutError).toBeInstanceOf(PhaseTimeoutError);
    expect((timeoutError as PhaseTimeoutError).name).toBe("PhaseTimeoutError");
  });

  // ─── T5 ──────────────────────────────────────────────────────────────────
  it("T5 — concurrency slot released exactly once after abort", async () => {
    let activeSlots = 0;
    let releaseCount = 0;

    // Simulate a concurrency-throttle slot: acquired on entry, released in
    // finally — exactly as withConcurrencyThrottle does in providers/index.ts.
    const execute = async (signal: AbortSignal): Promise<string> => {
      activeSlots++;
      try {
        await new Promise<string>((_, reject) => {
          signal.addEventListener("abort", () =>
            reject(new DOMException("Aborted", "AbortError")),
          { once: true });
        });
        return "ok";
      } finally {
        activeSlots--;
        releaseCount++;
      }
    };

    const promise = withCallTimeout(execute, 5_000, "phase_1");
    // Slot must be held while the call is in flight.
    expect(activeSlots).toBe(1);

    vi.advanceTimersByTime(5_000);

    await expect(promise).rejects.toBeInstanceOf(PhaseTimeoutError);

    // Slot must be released exactly once, not twice (not zero).
    expect(releaseCount).toBe(1);
    expect(activeSlots).toBe(0);
  });

  // ─── T6 ──────────────────────────────────────────────────────────────────
  it("T6 — outer Promise settles exactly once even with concurrent abort paths", async () => {
    let settleCount = 0;

    const execute = (signal: AbortSignal): Promise<string> => {
      const d = makeDeferred<string>();
      signal.addEventListener("abort", () =>
        d.reject(new DOMException("Aborted", "AbortError")),
      { once: true });
      return d.promise;
    };

    const outerPromise = withCallTimeout(execute, 5_000, "phase_1");
    // Attach multiple handlers — if the outer promise settled twice they
    // would each fire twice.
    outerPromise.then(() => settleCount++, () => settleCount++);
    outerPromise.then(() => settleCount++, () => settleCount++);

    vi.advanceTimersByTime(5_000);

    // Drain microtask queue.
    await outerPromise.catch(() => {});
    await Promise.resolve();
    await Promise.resolve();

    // Each handler fires once → two handlers total → count must be 2.
    // (If the promise settled twice it would be 4.)
    expect(settleCount).toBe(2);
  });

  // ─── T7 ──────────────────────────────────────────────────────────────────
  it("T7 — mock transport records cancellation via abort event, not just Promise.race", async () => {
    const { execute, abortEventFired, signalAbortedWhenEventFired } =
      makeMockTransport();

    const promise = withCallTimeout(execute, 5_000, "phase_1");

    // Transport's abort listener must NOT have fired yet.
    expect(abortEventFired()).toBe(false);

    vi.advanceTimersByTime(5_000);

    await expect(promise).rejects.toBeInstanceOf(PhaseTimeoutError);

    // The transport's abort listener DID fire — proving the HTTP-abort path was
    // reached, not just that Promise.race() picked the timeout leg first.
    expect(abortEventFired()).toBe(true);
    // When the abort event fired, signal.aborted was already true.
    expect(signalAbortedWhenEventFired()).toBe(true);
  });

  // ─── Supplementary ───────────────────────────────────────────────────────

  it("T8 — PhaseTimeoutError carries provider AbortError as Error.cause", async () => {
    const providerAbortError = new DOMException("Aborted", "AbortError");

    const execute = (signal: AbortSignal): Promise<string> => {
      const d = makeDeferred<string>();
      signal.addEventListener("abort", () => d.reject(providerAbortError), { once: true });
      return d.promise;
    };

    const promise = withCallTimeout(execute, 5_000, "phase_1");
    vi.advanceTimersByTime(5_000);

    const error = await promise.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(PhaseTimeoutError);
    expect((error as PhaseTimeoutError).cause).toBe(providerAbortError);
  });

  it("T9 — pre-aborted upstream signal causes execute to receive an already-aborted signal", async () => {
    const upstreamController = new AbortController();
    upstreamController.abort(); // already cancelled before call starts

    let signalAbortedOnEntry = false;

    const execute = (signal: AbortSignal): Promise<string> => {
      signalAbortedOnEntry = signal.aborted;
      const d = makeDeferred<string>();
      // A real transport checks signal.aborted on entry and rejects immediately.
      if (signal.aborted) {
        d.reject(new DOMException("Already aborted", "AbortError"));
      }
      return d.promise;
    };

    const promise = withCallTimeout(execute, 5_000, "phase_1", upstreamController.signal);
    const error = await promise.catch((e: unknown) => e);

    // Not a phase timeout — the upstream cancel fired, not the timer.
    expect(error).not.toBeInstanceOf(PhaseTimeoutError);
    // The signal was already aborted when execute() was called.
    expect(signalAbortedOnEntry).toBe(true);
  });

  it("T10 — fast successful call resolves before timeout fires; no PhaseTimeoutError", async () => {
    const execute = (_signal: AbortSignal): Promise<string> =>
      Promise.resolve("result");

    const result = await withCallTimeout(execute, 5_000, "phase_1");
    expect(result).toBe("result");

    // Advance past the timeout window — no spurious rejection.
    vi.advanceTimersByTime(6_000);
    // (No assertion needed — if a spurious rejection fired it would unhandled-reject.)
  });

  it("T11 — PhaseTimeoutError has correct name and message format", () => {
    const err = new PhaseTimeoutError("phase_7", 30_000);
    expect(err.name).toBe("PhaseTimeoutError");
    expect(err.message).toMatch(/phase_7/);
    expect(err.message).toMatch(/30s/);
    expect(err instanceof Error).toBe(true);
  });

  it("T12 — PhaseTimeoutError accepts optional ErrorOptions (cause)", () => {
    const cause = new Error("underlying abort");
    const err = new PhaseTimeoutError("phase_7", 30_000, { cause });
    expect(err.cause).toBe(cause);
  });
});
