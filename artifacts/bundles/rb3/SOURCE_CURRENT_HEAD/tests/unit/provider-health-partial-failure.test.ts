// Task #1785 — Regression test for per-provider partial failure isolation.
//
// Asserts that when one provider probe rejects (simulating a timeout or
// unexpected throw), the other providers' health results are still returned
// correctly and no exception propagates to the caller.
//
// Strategy:
//   * vi.doMock the three private probe functions by intercepting their
//     underlying network calls via the exported runProviderHealthChecks.
//   * Because the probes are private, we spy at the module level using
//     vi.mock to replace the fetch/resolve dependencies so that exactly one
//     provider's probe rejects while the other two return clean "ok" results.
//   * We re-import the function after mocking so the mock is applied.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// We control probe behaviour by stubbing the module-level `fetch` that each
// probe uses and the `resolveServerApiKey` helper that gates the Anthropic /
// Gemini probes.  This avoids touching private functions directly.

// ── helpers ──────────────────────────────────────────────────────────────────

/** Build a minimal fetch Response for an HTTP 200 */
function okFetchResponse(): Response {
  return new Response(
    JSON.stringify({ choices: [{ message: { content: "pong" } }] }),
    { status: 200, headers: { "Content-Type": "application/json" } },
  );
}

/** Build a minimal fetch Response for an HTTP 500 */
function serverErrorResponse(): Response {
  return new Response("Internal Server Error", { status: 500 });
}

// ── tests ─────────────────────────────────────────────────────────────────────

describe("runProviderHealthChecks — partial failure isolation", () => {
  // Save originals for cleanup
  const originalFetch = globalThis.fetch;
  const originalEnv = { ...process.env };

  beforeEach(() => {
    // Provide fake API keys so probes don't short-circuit with "unconfigured"
    process.env.AI_INTEGRATIONS_OPENAI_API_KEY = "sk-test-openai-1785";
    process.env.Anthropic_API = "sk-ant-test-1785";
    process.env.Gemini_API = "AIzaSy_test-1785";
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    // Restore only the keys we set
    for (const k of ["AI_INTEGRATIONS_OPENAI_API_KEY", "Anthropic_API", "Gemini_API"]) {
      if (originalEnv[k] === undefined) {
        delete process.env[k];
      } else {
        process.env[k] = originalEnv[k];
      }
    }
    vi.restoreAllMocks();
  });

  it("resolves without throwing when Gemini probe rejects, and returns reachable=false for Gemini only", async () => {
    // Fresh import inside test to avoid module-level caching issues.
    // We use a dynamic import so mocks applied to globalThis.fetch are live.
    const { runProviderHealthChecks } = await import(
      "../../server/lib/provider-health"
    );

    let callIndex = 0;
    globalThis.fetch = vi.fn(async (url: string | URL | Request, _init?: RequestInit) => {
      const urlStr = String(url);

      // Anthropic /v1/models discovery → return empty list so it falls back to full priority
      if (urlStr.includes("anthropic.com/v1/models")) {
        return new Response(JSON.stringify({ data: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }

      // Anthropic /v1/messages → ok
      if (urlStr.includes("anthropic.com/v1/messages")) {
        return new Response(
          JSON.stringify({ content: [{ type: "text", text: "pong" }] }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }

      // OpenAI → ok
      if (urlStr.includes("openai.com")) {
        return okFetchResponse();
      }

      // Gemini → simulate a hard network rejection (the probe's inner fetch
      // call rejects, which the probe's own catch turns into a "provider_unavailable"
      // result; we additionally test via a deeper rejection below)
      if (urlStr.includes("generativelanguage.googleapis.com")) {
        throw new Error("timeout");
      }

      // Fallback for any unexpected URL
      return serverErrorResponse();
    }) as typeof fetch;

    // Should NOT throw even though Gemini fetch throws
    let result: Awaited<ReturnType<typeof runProviderHealthChecks>>;
    await expect(
      (async () => {
        result = await runProviderHealthChecks();
      })(),
    ).resolves.not.toThrow();

    // OpenAI and Anthropic must be reachable (ok)
    expect(result!.openai.reachable).toBe(true);
    expect(result!.openai.status).toBe("ok");

    expect(result!.anthropic.reachable).toBe(true);
    expect(result!.anthropic.status).toBe("ok");

    // Gemini must be degraded and not reachable
    expect(result!.gemini.reachable).toBe(false);
    expect(result!.gemini.status).not.toBe("ok");
    // The probe catches the throw internally → error contains the message
    expect(result!.gemini.error).toMatch(/timeout/i);
  });

  it("returns valid health data for all three providers when all succeed", async () => {
    const { runProviderHealthChecks } = await import(
      "../../server/lib/provider-health"
    );

    globalThis.fetch = vi.fn(async (url: string | URL | Request, _init?: RequestInit) => {
      const urlStr = String(url);
      if (urlStr.includes("anthropic.com/v1/models")) {
        return new Response(JSON.stringify({ data: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (urlStr.includes("anthropic.com")) {
        return new Response(
          JSON.stringify({ content: [{ type: "text", text: "pong" }] }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (urlStr.includes("openai.com")) {
        return okFetchResponse();
      }
      if (urlStr.includes("generativelanguage.googleapis.com")) {
        return new Response(
          JSON.stringify({ candidates: [{ content: { parts: [{ text: "pong" }] } }] }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return serverErrorResponse();
    }) as typeof fetch;

    const result = await runProviderHealthChecks();

    expect(result.openai.reachable).toBe(true);
    expect(result.anthropic.reachable).toBe(true);
    expect(result.gemini.reachable).toBe(true);
  });


  it("treats 403 model entitlement as model-level and continues to the next approved model", async () => {
    const { runProviderHealthChecks } = await import(
      "../../server/lib/provider-health"
    );

    const anthropicModels: string[] = [];
    const geminiModels: string[] = [];

    globalThis.fetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const urlStr = String(url);

      if (urlStr.includes("openai.com")) {
        return okFetchResponse();
      }

      if (urlStr.includes("anthropic.com/v1/messages")) {
        const body = JSON.parse(String(init?.body ?? "{}")) as { model?: string };
        anthropicModels.push(body.model ?? "");
        if (anthropicModels.length === 1) {
          return new Response(
            JSON.stringify({ error: { message: `API key does not have access to model ${body.model}` } }),
            { status: 403, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(
          JSON.stringify({ content: [{ type: "text", text: "pong" }] }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }

      if (urlStr.includes("generativelanguage.googleapis.com")) {
        const match = urlStr.match(/models\/([^:]+):generateContent/);
        geminiModels.push(match?.[1] ?? "");
        if (geminiModels.length === 1) {
          return new Response(
            JSON.stringify({ error: { message: `Caller does not have access to model ${match?.[1]}` } }),
            { status: 403, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(
          JSON.stringify({ candidates: [{ content: { parts: [{ text: "pong" }] } }] }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }

      return serverErrorResponse();
    }) as typeof fetch;

    const result = await runProviderHealthChecks();

    expect(result.anthropic.status).toBe("ok");
    expect(result.anthropic.reachable).toBe(true);
    expect(anthropicModels.length).toBeGreaterThanOrEqual(2);
    expect(anthropicModels[1]).not.toBe(anthropicModels[0]);

    expect(result.gemini.status).toBe("ok");
    expect(result.gemini.reachable).toBe(true);
    expect(geminiModels.length).toBeGreaterThanOrEqual(2);
    expect(geminiModels[1]).not.toBe(geminiModels[0]);
  });

  it("reachable=false entries carry a non-null error field describing the failure", async () => {
    const { runProviderHealthChecks } = await import(
      "../../server/lib/provider-health"
    );

    globalThis.fetch = vi.fn(async (url: string | URL | Request, _init?: RequestInit) => {
      const urlStr = String(url);

      if (urlStr.includes("anthropic.com/v1/models")) {
        return new Response(JSON.stringify({ data: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      // Anthropic ok
      if (urlStr.includes("anthropic.com")) {
        return new Response(
          JSON.stringify({ content: [{ type: "text", text: "pong" }] }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      // OpenAI ok
      if (urlStr.includes("openai.com")) {
        return okFetchResponse();
      }
      // Gemini → throw a labelled error
      if (urlStr.includes("generativelanguage.googleapis.com")) {
        throw new Error("connect ETIMEDOUT");
      }
      return serverErrorResponse();
    }) as typeof fetch;

    const result = await runProviderHealthChecks();

    expect(result.gemini.reachable).toBe(false);
    expect(typeof result.gemini.error).toBe("string");
    expect(result.gemini.error!.length).toBeGreaterThan(0);
    // error field must contain diagnostic information
    expect(result.gemini.error).toMatch(/ETIMEDOUT/i);
    // The canonical waterfall probe surfaces the cascade's last error in
    // failureReason regardless of whether the rejection was unhandled.
    // Accepting null (legacy) or the diagnostic string (new waterfall).
    expect(
      result.gemini.failureReason === null ||
      (typeof result.gemini.failureReason === "string" && result.gemini.failureReason.length > 0),
    ).toBe(true);
  });
});
