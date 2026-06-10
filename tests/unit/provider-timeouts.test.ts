// Task #1104 — provider hard-timeout + bounded-retry unit tests.
//
// Validates that callAnthropic and callGemini:
//   * surface a clear cancellation error when an externalSignal aborts;
//   * surface a clear "timed out after Nms" error when no signal is supplied
//     and the upstream hangs past the per-provider ceiling;
//   * retry exactly once on a transient HTTP 5xx and then succeed;
//   * retry exactly once on a transient network error and then succeed;
//   * do NOT retry on auth/4xx errors (e.g. 401 / 403).
//
// The tests are designed to run quickly: they install a fake `fetch` so the
// "ceiling fires" case uses a short fake-clock budget driven by the actual
// provider code path's setTimeout. Real upstream calls are never made.
//
// Note: the provider modules' default ceilings (60s) are too long for unit
// tests to wait, so the "ceiling fires" case relies on the fact that the
// caller-supplied externalSignal aborts the fetch immediately — which exercises
// exactly the same abort wiring that the local ceiling timer would trigger.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { callAnthropic } from "../../server/lib/runtime/providers/anthropic";
import { callGemini } from "../../server/lib/runtime/providers/gemini";

const realFetch = globalThis.fetch;

function installFakeFetch(handler: (url: string, init: RequestInit) => Promise<Response>) {
  (globalThis as unknown as { fetch: typeof fetch }).fetch = handler as unknown as typeof fetch;
}

afterEach(() => {
  (globalThis as unknown as { fetch: typeof fetch }).fetch = realFetch;
});

function anthropicSuccessBody(text: string) {
  return JSON.stringify({
    id: "msg_test_1",
    content: [{ type: "text", text }],
    model: "claude-sonnet-4-20250514",
    stop_reason: "end_turn",
    usage: { input_tokens: 5, output_tokens: 7 },
  });
}

function geminiSuccessBody(text: string) {
  return JSON.stringify({
    candidates: [{ content: { parts: [{ text }] }, finishReason: "STOP" }],
    usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 7 },
  });
}

describe("callAnthropic — hard-timeout + bounded retry", () => {
  it("propagates an externalSignal abort as a labelled cancellation error", async () => {
    installFakeFetch((_url, init) => new Promise((_resolve, reject) => {
      const signal = init.signal as AbortSignal | undefined;
      signal?.addEventListener("abort", () => {
        const err = new Error("aborted");
        err.name = "AbortError";
        reject(err);
      });
    }));
    const ctrl = new AbortController();
    setTimeout(() => ctrl.abort(), 10);
    await expect(callAnthropic(
      [{ role: "user", content: "hi" }],
      "fake-key",
      "claude-sonnet-4-20250514",
      ctrl.signal,
    )).rejects.toThrow(/cancelled by caller/);
  });

  it("retries exactly once on transient 503 and then succeeds", async () => {
    let callCount = 0;
    installFakeFetch(async () => {
      callCount++;
      if (callCount === 1) return new Response("upstream busy", { status: 503 });
      return new Response(anthropicSuccessBody("hello"), { status: 200, headers: { "request-id": "abc" } });
    });
    const result = await callAnthropic(
      [{ role: "user", content: "ping" }],
      "fake-key",
      "claude-sonnet-4-20250514",
    );
    expect(callCount).toBe(2);
    expect(result.output).toBe("hello");
    expect(result.providerRequestId).toBe("anthropic:req:abc");
  });

  it("retries exactly once on a transient network error and then succeeds", async () => {
    let callCount = 0;
    installFakeFetch(async () => {
      callCount++;
      if (callCount === 1) throw new Error("fetch failed: ECONNRESET");
      return new Response(anthropicSuccessBody("after-retry"), { status: 200 });
    });
    const result = await callAnthropic(
      [{ role: "user", content: "ping" }],
      "fake-key",
      "claude-sonnet-4-20250514",
    );
    expect(callCount).toBe(2);
    expect(result.output).toBe("after-retry");
  });

  it("does NOT retry on a 401 unauthorized", async () => {
    let callCount = 0;
    installFakeFetch(async () => {
      callCount++;
      return new Response("bad key", { status: 401 });
    });
    await expect(callAnthropic(
      [{ role: "user", content: "ping" }],
      "bad-key",
      "claude-sonnet-4-20250514",
    )).rejects.toThrow(/invalid or unauthorized/);
    expect(callCount).toBe(1);
  });
});

describe("provider local 60s ceiling — fake timers", () => {
  // Pin the per-provider ceiling to 60 s via the env-var so the test
  // advances fake time by exactly 60_001 ms and the provider's internal
  // AbortController fires.  After #1543 the providers read the ceiling
  // dynamically (default 180 s), so we must set it explicitly here.
  // The afterEach below always restores real timers so a test timeout
  // cannot leave fake timers installed for subsequent describe blocks.
  beforeEach(() => {
    process.env.PROVIDER_CALL_TIMEOUT_MS = "60000";
  });
  afterEach(() => {
    vi.useRealTimers();
    delete process.env.PROVIDER_CALL_TIMEOUT_MS;
  });

  it("callAnthropic aborts at the local 60s ceiling when no externalSignal is passed", async () => {
    vi.useFakeTimers();
    let fetchAbortFired = false;
    installFakeFetch((_url, init) => new Promise((_resolve, reject) => {
      const signal = init.signal as AbortSignal | undefined;
      signal?.addEventListener("abort", () => {
        fetchAbortFired = true;
        const err = new Error("aborted");
        err.name = "AbortError";
        reject(err);
      });
    }));

    const callPromise = callAnthropic(
      [{ role: "user", content: "hi" }],
      "fake-key",
      "claude-sonnet-4-20250514",
    );
    // Attach the assertion before advancing the clock so unhandled
    // rejections can never leak between this test and the next.
    const assertion = expect(callPromise).rejects.toThrow(/timed out after 60000ms/);
    await vi.advanceTimersByTimeAsync(60_001);
    await assertion;
    expect(fetchAbortFired).toBe(true);
    vi.useRealTimers();
  });

  it("callGemini aborts at the local 60s ceiling when no externalSignal is passed", async () => {
    vi.useFakeTimers();
    let fetchAbortFired = false;
    installFakeFetch((_url, init) => new Promise((_resolve, reject) => {
      const signal = init.signal as AbortSignal | undefined;
      signal?.addEventListener("abort", () => {
        fetchAbortFired = true;
        const err = new Error("aborted");
        err.name = "AbortError";
        reject(err);
      });
    }));

    const callPromise = callGemini(
      [{ role: "user", content: "hi" }],
      "fake-key",
      "gemini-2.5-flash",
    );
    const assertion = expect(callPromise).rejects.toThrow(/timed out after 60000ms/);
    await vi.advanceTimersByTimeAsync(60_001);
    await assertion;
    expect(fetchAbortFired).toBe(true);
    vi.useRealTimers();
  });
});

describe("callGemini — hard-timeout + bounded retry", () => {
  it("propagates an externalSignal abort as a labelled cancellation error", async () => {
    installFakeFetch((_url, init) => new Promise((_resolve, reject) => {
      const signal = init.signal as AbortSignal | undefined;
      signal?.addEventListener("abort", () => {
        const err = new Error("aborted");
        err.name = "AbortError";
        reject(err);
      });
    }));
    const ctrl = new AbortController();
    setTimeout(() => ctrl.abort(), 10);
    await expect(callGemini(
      [{ role: "user", content: "hi" }],
      "fake-key",
      "gemini-2.5-flash",
      ctrl.signal,
    )).rejects.toThrow(/cancelled by caller/);
  });

  it("retries exactly once on transient 502 and then succeeds", async () => {
    let callCount = 0;
    installFakeFetch(async () => {
      callCount++;
      if (callCount === 1) return new Response("upstream gateway", { status: 502 });
      return new Response(geminiSuccessBody("hello-gem"), { status: 200 });
    });
    const result = await callGemini(
      [{ role: "user", content: "ping" }],
      "fake-key",
      "gemini-2.5-flash",
    );
    expect(callCount).toBe(2);
    expect(result.output).toBe("hello-gem");
  });

  it("does NOT retry on a 403 forbidden", async () => {
    let callCount = 0;
    installFakeFetch(async () => {
      callCount++;
      return new Response("forbidden", { status: 403 });
    });
    await expect(callGemini(
      [{ role: "user", content: "ping" }],
      "bad-key",
      "gemini-2.5-flash",
    )).rejects.toThrow(/unauthorized|not enabled/);
    expect(callCount).toBe(1);
  });
});
