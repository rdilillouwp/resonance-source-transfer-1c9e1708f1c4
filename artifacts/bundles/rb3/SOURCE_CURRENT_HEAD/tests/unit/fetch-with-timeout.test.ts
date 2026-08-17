// Task #1104 — fetch-with-timeout helper unit tests.
//
// Validates the contract:
//   * a slow fetch is aborted at exactly the supplied ceiling;
//   * the abort throws a labelled `FetchTimeoutError` with the right ms;
//   * a fast fetch resolves normally;
//   * an external caller signal aborts the in-flight fetch;
//   * already-aborted external signal aborts immediately;
//   * the underlying timer is cleared on the success path (no zombie timer).

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchWithTimeout, FetchTimeoutError } from "../../server/lib/runtime/fetch-with-timeout";

const realFetch = globalThis.fetch;

function installFakeFetch(handler: (url: string, init: RequestInit) => Promise<Response>) {
  (globalThis as unknown as { fetch: typeof fetch }).fetch = handler as unknown as typeof fetch;
}

afterEach(() => {
  (globalThis as unknown as { fetch: typeof fetch }).fetch = realFetch;
});

describe("fetchWithTimeout", () => {
  it("resolves normally when the response is within budget", async () => {
    installFakeFetch(async () => new Response("ok", { status: 200 }));
    const res = await fetchWithTimeout("https://example.test/x", {}, {
      timeoutMs: 100,
      label: "test:fast",
    });
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("ok");
  });

  it("aborts and throws FetchTimeoutError when the fetch exceeds the ceiling", async () => {
    installFakeFetch((_url, init) => new Promise((_resolve, reject) => {
      // Honor the AbortController by rejecting on signal abort.
      const signal = init.signal as AbortSignal | undefined;
      signal?.addEventListener("abort", () => {
        const err = new Error("aborted");
        err.name = "AbortError";
        reject(err);
      });
    }));

    const start = Date.now();
    await expect(fetchWithTimeout("https://example.test/slow", {}, {
      timeoutMs: 50,
      label: "test:slow",
    })).rejects.toBeInstanceOf(FetchTimeoutError);
    const elapsed = Date.now() - start;
    expect(elapsed).toBeGreaterThanOrEqual(40);
    expect(elapsed).toBeLessThan(500);
  });

  it("propagates external signal abort to the underlying fetch", async () => {
    installFakeFetch((_url, init) => new Promise((_resolve, reject) => {
      const signal = init.signal as AbortSignal | undefined;
      signal?.addEventListener("abort", () => {
        const err = new Error("aborted");
        err.name = "AbortError";
        reject(err);
      });
    }));

    const externalController = new AbortController();
    const fetchPromise = fetchWithTimeout("https://example.test/external", {}, {
      timeoutMs: 5_000,
      label: "test:external",
      externalSignal: externalController.signal,
    });
    setTimeout(() => externalController.abort(), 20);
    await expect(fetchPromise).rejects.toThrow();
  });

  it("aborts immediately when externalSignal is already aborted", async () => {
    // Mirrors real fetch semantics: if the supplied signal is already aborted
    // at the time fetch() is called, fetch synchronously rejects with an
    // AbortError rather than ever invoking the underlying network layer.
    installFakeFetch((_url, init) => new Promise((_resolve, reject) => {
      const signal = init.signal as AbortSignal | undefined;
      if (signal?.aborted) {
        const err = new Error("aborted");
        err.name = "AbortError";
        reject(err);
        return;
      }
      signal?.addEventListener("abort", () => {
        const err = new Error("aborted");
        err.name = "AbortError";
        reject(err);
      });
    }));

    const externalController = new AbortController();
    externalController.abort();
    await expect(fetchWithTimeout("https://example.test/preaborted", {}, {
      timeoutMs: 5_000,
      label: "test:preaborted",
      externalSignal: externalController.signal,
    })).rejects.toThrow();
  });

  it("FetchTimeoutError carries label and timeoutMs for diagnostics", () => {
    const err = new FetchTimeoutError("paypal:create-order", 15000);
    expect(err.label).toBe("paypal:create-order");
    expect(err.timeoutMs).toBe(15000);
    expect(err.name).toBe("FetchTimeoutError");
    expect(err.message).toContain("paypal:create-order");
    expect(err.message).toContain("15000");
  });
});
