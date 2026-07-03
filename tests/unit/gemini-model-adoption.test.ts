// Task #2260 — Regression test for the Gemini model-adoption waterfall.
//
// Mirrors the OpenAI adoption pattern: when the primary configured Gemini
// model is unavailable (e.g. deprecated/removed), the health probe must fall
// through to the next candidate in the priority list and adopt it into
// PROVIDER_DEFAULT_MODELS.gemini so live call sites pick it up immediately.
//
// Strategy: stub globalThis.fetch so the primary model returns a 404
// ("model not found"-style failure) while a fallback candidate later in the
// priority list returns HTTP 200, then assert the probe result reflects the
// fallback model and that PROVIDER_DEFAULT_MODELS.gemini was mutated.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

function okGeminiResponse(): Response {
  return new Response(
    JSON.stringify({
      candidates: [{ content: { parts: [{ text: "pong" }] }, finishReason: "STOP" }],
      usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1 },
    }),
    { status: 200, headers: { "Content-Type": "application/json" } },
  );
}

function notFoundGeminiResponse(model: string): Response {
  return new Response(
    JSON.stringify({ error: { code: 404, message: `models/${model} is not found for API version v1beta`, status: "NOT_FOUND" } }),
    { status: 404, headers: { "Content-Type": "application/json" } },
  );
}

function authInvalidGeminiResponse(): Response {
  return new Response(
    JSON.stringify({ error: { code: 403, message: "API key not valid", status: "PERMISSION_DENIED" } }),
    { status: 403, headers: { "Content-Type": "application/json" } },
  );
}

describe("Gemini model-adoption waterfall", () => {
  const originalFetch = globalThis.fetch;
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.resetModules();
    process.env.Gemini_API = "AIzaSy_test-2260";
    // Ensure the primary model is deterministic across environments.
    process.env.GEMINI_DEFAULT_MODEL = "gemini-9.9-deprecated";
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    for (const k of ["Gemini_API", "GEMINI_DEFAULT_MODEL"]) {
      if (originalEnv[k] === undefined) delete process.env[k];
      else process.env[k] = originalEnv[k];
    }
    vi.restoreAllMocks();
  });

  it("falls through to the next candidate when the primary Gemini model is unavailable, and adopts it", async () => {
    const { runProviderHealthChecks } = await import("../../server/lib/provider-health");
    const { PROVIDER_DEFAULT_MODELS } = await import("../../server/lib/runtime/providers/index");

    // Sanity: PROVIDER_DEFAULT_MODELS.gemini reflects the env override.
    expect(PROVIDER_DEFAULT_MODELS.gemini).toBe("gemini-9.9-deprecated");

    globalThis.fetch = vi.fn(async (url: string | URL | Request) => {
      const urlStr = String(url);

      // OpenAI and Anthropic probes just need to not blow up the test run;
      // return generic non-ok so they don't affect Gemini's isolated result.
      if (urlStr.includes("openai.com") || urlStr.includes("anthropic.com")) {
        return new Response("Service Unavailable", { status: 503 });
      }

      if (urlStr.includes("generativelanguage.googleapis.com")) {
        if (urlStr.includes("gemini-9.9-deprecated")) {
          return notFoundGeminiResponse("gemini-9.9-deprecated");
        }
        if (urlStr.includes("gemini-2.5-flash-lite") || urlStr.includes("gemini-2.0-flash") || urlStr.includes("gemini-1.5-flash")) {
          // These should never be reached because gemini-2.5-flash (the first
          // static fallback after the deprecated primary) succeeds first.
          return notFoundGeminiResponse("unexpected-candidate-reached");
        }
        if (urlStr.includes("models/gemini-2.5-flash:generateContent")) {
          return okGeminiResponse();
        }
      }

      return new Response("Not Found", { status: 404 });
    }) as typeof fetch;

    const result = await runProviderHealthChecks();

    expect(result.gemini.reachable).toBe(true);
    expect(result.gemini.status).toBe("ok");
    expect(result.gemini.model).toBe("gemini-2.5-flash");

    // The adoption must patch the live default so all other call sites pick
    // up the working model immediately, matching the OpenAI/Anthropic pattern.
    expect(PROVIDER_DEFAULT_MODELS.gemini).toBe("gemini-2.5-flash");
  });

  it("stops the waterfall immediately on an auth failure without trying further candidates", async () => {
    const { runProviderHealthChecks } = await import("../../server/lib/provider-health");

    let geminiCallCount = 0;
    globalThis.fetch = vi.fn(async (url: string | URL | Request) => {
      const urlStr = String(url);
      if (urlStr.includes("openai.com") || urlStr.includes("anthropic.com")) {
        return new Response("Service Unavailable", { status: 503 });
      }
      if (urlStr.includes("generativelanguage.googleapis.com")) {
        geminiCallCount += 1;
        return authInvalidGeminiResponse();
      }
      return new Response("Not Found", { status: 404 });
    }) as typeof fetch;

    const result = await runProviderHealthChecks();

    expect(result.gemini.reachable).toBe(false);
    expect(result.gemini.status).toBe("auth_invalid");
    // Only the first (primary) candidate should have been probed.
    expect(geminiCallCount).toBe(1);
  });

  it("returns a non-ok status without throwing when every candidate in the priority list fails", async () => {
    const { runProviderHealthChecks } = await import("../../server/lib/provider-health");

    globalThis.fetch = vi.fn(async (url: string | URL | Request) => {
      const urlStr = String(url);
      if (urlStr.includes("openai.com") || urlStr.includes("anthropic.com")) {
        return new Response("Service Unavailable", { status: 503 });
      }
      if (urlStr.includes("generativelanguage.googleapis.com")) {
        return notFoundGeminiResponse("all-deprecated");
      }
      return new Response("Not Found", { status: 404 });
    }) as typeof fetch;

    const result = await runProviderHealthChecks();

    expect(result.gemini.reachable).toBe(false);
    expect(result.gemini.status).not.toBe("ok");
  });
});
