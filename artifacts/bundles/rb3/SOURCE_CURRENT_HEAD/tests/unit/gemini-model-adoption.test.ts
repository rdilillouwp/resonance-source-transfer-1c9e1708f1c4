// Regression tests for Gemini strongest-first health probing.
//
// Historical behavior mutated PROVIDER_DEFAULT_MODELS.gemini when a probe
// found a working fallback. That permanently demoted the configured strongest
// model and caused the runtime to drift away from its intended waterfall.
// The canonical contract now keeps priority immutable and records temporary
// per-model health instead. A recovered model automatically re-enters after a
// successful probe without a deploy or config rewrite.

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

describe("Gemini strongest-first model health waterfall", () => {
  const originalFetch = globalThis.fetch;
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.resetModules();
    process.env.Gemini_API = "AIzaSy_test-2260";
    process.env.GEMINI_DEFAULT_MODEL = "gemini-9.9-deprecated";
    process.env.GEMINI_STANDARD_FALLBACK_MODEL = "gemini-2.5-flash";
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    for (const k of ["Gemini_API", "GEMINI_DEFAULT_MODEL", "GEMINI_STANDARD_FALLBACK_MODEL"]) {
      if (originalEnv[k] === undefined) delete process.env[k];
      else process.env[k] = originalEnv[k];
    }
    vi.restoreAllMocks();
    vi.resetModules();
  });

  it("falls through when the configured strongest model is unavailable without mutating the canonical default", async () => {
    const { runProviderHealthChecks } = await import("../../server/lib/provider-health");
    const { PROVIDER_DEFAULT_MODELS } = await import("../../server/lib/runtime/providers/index");
    const {
      getRuntimeModelSkipReason,
      getProviderModelPriority,
    } = await import("../../server/lib/runtime/providers/runtime-model-cascade");

    expect(PROVIDER_DEFAULT_MODELS.gemini).toBe("gemini-9.9-deprecated");
    expect(getProviderModelPriority("gemini")[0]).toBe("gemini-9.9-deprecated");

    globalThis.fetch = vi.fn(async (url: string | URL | Request) => {
      const urlStr = String(url);
      if (urlStr.includes("openai.com") || urlStr.includes("anthropic.com")) {
        return new Response("Service Unavailable", { status: 503 });
      }
      if (urlStr.includes("generativelanguage.googleapis.com")) {
        if (urlStr.includes("gemini-9.9-deprecated")) return notFoundGeminiResponse("gemini-9.9-deprecated");
        if (urlStr.includes("models/gemini-2.5-flash:generateContent")) return okGeminiResponse();
        return notFoundGeminiResponse("unexpected-candidate-reached");
      }
      return new Response("Not Found", { status: 404 });
    }) as typeof fetch;

    const result = await runProviderHealthChecks();

    expect(result.gemini.reachable).toBe(true);
    expect(result.gemini.status).toBe("ok");
    expect(result.gemini.model).toBe("gemini-2.5-flash");

    // Priority remains stable; health state makes runtime skip only the broken
    // candidate until a later probe proves it recovered.
    expect(PROVIDER_DEFAULT_MODELS.gemini).toBe("gemini-9.9-deprecated");
    expect(getProviderModelPriority("gemini")[0]).toBe("gemini-9.9-deprecated");
    expect(getRuntimeModelSkipReason("gemini", "gemini-9.9-deprecated", "any_runtime_role")?.kind)
      .toBe("model_unavailable");
  });

  it("stops the waterfall immediately on auth failure without trying lower models", async () => {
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
    expect(geminiCallCount).toBe(1);
  });

  it("returns a non-ok status without throwing when every approved candidate fails", async () => {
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
