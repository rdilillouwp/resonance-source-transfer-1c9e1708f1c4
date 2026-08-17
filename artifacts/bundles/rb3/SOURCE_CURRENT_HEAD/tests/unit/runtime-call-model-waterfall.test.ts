import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { openAIMock, anthropicMock, geminiMock } = vi.hoisted(() => ({
  openAIMock: vi.fn(),
  anthropicMock: vi.fn(),
  geminiMock: vi.fn(),
}));

vi.mock("../../server/lib/runtime/providers/openai", () => ({
  callOpenAI: (...args: unknown[]) => openAIMock(...args),
}));
vi.mock("../../server/lib/runtime/providers/anthropic", () => ({
  callAnthropic: (...args: unknown[]) => anthropicMock(...args),
}));
vi.mock("../../server/lib/runtime/providers/gemini", () => ({
  callGemini: (...args: unknown[]) => geminiMock(...args),
}));

const ORIGINAL_ENV = { ...process.env };

function result(model: string, output = "ok") {
  return {
    output,
    promptTokens: 1,
    completionTokens: output ? 1 : 0,
    model,
    finishReason: "stop",
    providerRequestId: `test:${model}`,
  };
}

function modelNotFound(model: string): Error & { status: number } {
  return Object.assign(new Error(`model_not_found: ${model}`), { status: 404 });
}

function restoreEnv(): void {
  for (const key of [
    "OPENAI_DEFAULT_MODEL",
    "OPENAI_FLAGSHIP_FALLBACK_MODEL",
    "OPENAI_MINI_MODEL",
    "OPENAI_4O_MODEL",
    "OPENAI_4O_MINI_MODEL",
    "OPENAI_MODEL_PRIORITY",
    "GEMINI_DEFAULT_MODEL",
    "GEMINI_STANDARD_FALLBACK_MODEL",
    "GEMINI_MODEL_PRIORITY",
    "ANTHROPIC_DEFAULT_MODEL",
    "ANTHROPIC_STANDARD_FALLBACK_MODEL",
    "ANTHROPIC_BUDGET_FAILOVER_MODEL",
    "ANTHROPIC_MODEL_PRIORITY",
    "FAILOVER_PROVIDER_PRIORITY",
    "GEMINI_API_KEY",
    "Gemini_API",
    "ANTHROPIC_API_KEY",
    "Anthropic_API",
    "OPENAI_API_KEY",
    "AI_INTEGRATIONS_OPENAI_API_KEY",
    "PROVIDER_FAILOVER_COST_GUARD_ENABLED",
    "RUNTIME_ALLOW_UNLISTED_MODEL_HINTS",
  ]) {
    if (ORIGINAL_ENV[key] === undefined) delete process.env[key];
    else process.env[key] = ORIGINAL_ENV[key];
  }
}

async function loadProviders() {
  // Constants and cascade priorities are evaluated at import time; reset so
  // each test's deterministic model names are authoritative.
  vi.resetModules();
  return import("../../server/lib/runtime/providers/index");
}

describe("callModel canonical runtime waterfall", () => {
  beforeEach(() => {
    restoreEnv();
    openAIMock.mockReset();
    anthropicMock.mockReset();
    geminiMock.mockReset();

    process.env.OPENAI_DEFAULT_MODEL = "openai-max";
    process.env.OPENAI_FLAGSHIP_FALLBACK_MODEL = "openai-max";
    process.env.OPENAI_MINI_MODEL = "openai-mini";
    process.env.OPENAI_4O_MODEL = "openai-legacy";
    process.env.OPENAI_4O_MINI_MODEL = "openai-legacy-mini";
    process.env.GEMINI_DEFAULT_MODEL = "gemini-max";
    process.env.GEMINI_STANDARD_FALLBACK_MODEL = "gemini-max";
    process.env.GEMINI_MODEL_PRIORITY = "gemini-lower";
    process.env.ANTHROPIC_DEFAULT_MODEL = "anthropic-max";
    process.env.ANTHROPIC_STANDARD_FALLBACK_MODEL = "anthropic-max";
    process.env.ANTHROPIC_BUDGET_FAILOVER_MODEL = "anthropic-lower";
    process.env.FAILOVER_PROVIDER_PRIORITY = "openai,gemini,anthropic";
    process.env.OPENAI_API_KEY = "openai-test-key";
    process.env.GEMINI_API_KEY = "gemini-test-key";
    process.env.ANTHROPIC_API_KEY = "anthropic-test-key";
  });

  afterEach(() => {
    restoreEnv();
    vi.resetModules();
    vi.clearAllMocks();
  });

  it("ignores a cheap call-site model as primary and starts with the strongest approved model", async () => {
    openAIMock.mockImplementation(async (_messages: unknown, model: string) => result(model));
    const { callModel } = await loadProviders();

    const response = await callModel({
      provider: "openai",
      model: "openai-mini",
      role: "route_classifier",
      messages: [{ role: "user", content: "classify" }],
      maxTokens: 30,
      noCoalesce: true,
      skipInspection: true,
    });

    expect(openAIMock).toHaveBeenCalledTimes(1);
    expect(openAIMock.mock.calls[0][1]).toBe("openai-max");
    expect(response.model).toBe("openai-max");
    expect(response.provider).toBe("openai");
  });

  it("falls through empty output and model-unavailable failures to the next approved model", async () => {
    openAIMock.mockImplementation(async (_messages: unknown, model: string) => {
      if (model === "openai-max") return result(model, "");
      if (model === "openai-mini") throw modelNotFound(model);
      if (model === "openai-legacy") return result(model, "usable");
      throw new Error(`unexpected model ${model}`);
    });
    const { callModel } = await loadProviders();

    const response = await callModel({
      provider: "openai",
      role: "quality_gate",
      messages: [{ role: "user", content: "short output" }],
      maxTokens: 30,
      noCoalesce: true,
      skipInspection: true,
    });

    expect(openAIMock.mock.calls.map(call => call[1])).toEqual([
      "openai-max",
      "openai-mini",
      "openai-legacy",
    ]);
    expect(response.output).toBe("usable");
    expect(response.modelCascade?.attempts.map(a => [a.model, a.outcome])).toEqual([
      ["openai-max", "empty_output"],
      ["openai-mini", "error"],
      ["openai-legacy", "success"],
    ]);
  });

  it("exhausts a provider's models before moving to the next provider's strongest model", async () => {
    openAIMock.mockImplementation(async (_messages: unknown, model: string) => {
      throw modelNotFound(model);
    });
    geminiMock.mockImplementation(async (_messages: unknown, _apiKey: string, model: string) => result(model, "gemini answer"));
    const { callModel } = await loadProviders();

    const response = await callModel({
      provider: "openai",
      role: "final_synthesis",
      messages: [{ role: "user", content: "synthesize" }],
      maxTokens: 1000,
      noCoalesce: true,
      skipInspection: true,
    });

    expect(openAIMock.mock.calls.map(call => call[1])).toEqual([
      "openai-max",
      "openai-mini",
      "openai-legacy",
      "openai-legacy-mini",
    ]);
    expect(geminiMock).toHaveBeenCalledTimes(1);
    expect(geminiMock.mock.calls[0][2]).toBe("gemini-max");
    expect(anthropicMock).not.toHaveBeenCalled();
    expect(response.provider).toBe("gemini");
    expect(response.model).toBe("gemini-max");
  });

  it("continues to the strongest Anthropic model when OpenAI and Gemini are exhausted", async () => {
    openAIMock.mockImplementation(async (_messages: unknown, model: string) => { throw modelNotFound(model); });
    geminiMock.mockImplementation(async (_messages: unknown, _apiKey: string, model: string) => { throw modelNotFound(model); });
    anthropicMock.mockImplementation(async (_messages: unknown, _apiKey: string, model: string) => result(model, "anthropic answer"));
    const { callModel } = await loadProviders();

    const response = await callModel({
      provider: "openai",
      role: "final_synthesis",
      messages: [{ role: "user", content: "synthesize" }],
      maxTokens: 1000,
      noCoalesce: true,
      skipInspection: true,
    });

    expect(anthropicMock).toHaveBeenCalledTimes(1);
    expect(anthropicMock.mock.calls[0][2]).toBe("anthropic-max");
    expect(response.provider).toBe("anthropic");
    expect(response.model).toBe("anthropic-max");
  });

  it("skips a model temporarily quarantined by health state instead of paying for a known-bad call", async () => {
    const providers = await loadProviders();
    const health = await import("../../server/lib/runtime/providers/runtime-model-cascade");
    health.clearRuntimeModelHealth();
    health.applyProbeModelResult("openai", "openai-max", false, "empty_output", "probe produced no visible output");
    openAIMock.mockImplementation(async (_messages: unknown, model: string) => result(model, "ok"));

    const response = await providers.callModel({
      provider: "openai",
      role: "route_classifier",
      messages: [{ role: "user", content: "classify" }],
      maxTokens: 30,
      noCoalesce: true,
      skipInspection: true,
    });

    expect(openAIMock).toHaveBeenCalledTimes(1);
    expect(openAIMock.mock.calls[0][1]).toBe("openai-mini");
    expect(response.modelCascade?.attempts[0].outcome).toBe("skipped_unhealthy");
    health.clearRuntimeModelHealth();
  });

  it("keeps benchmark/instrumentation exact-model calls exact and disables runtime fallback", async () => {
    openAIMock.mockImplementation(async (_messages: unknown, model: string) => result(model, "exact"));
    const { callModel } = await loadProviders();

    const response = await callModel({
      provider: "openai",
      model: "openai-mini",
      modelSelectionMode: "exact",
      providerFallback: false,
      role: "benchmark_control",
      messages: [{ role: "user", content: "control" }],
      maxTokens: 30,
      noCoalesce: true,
      skipInspection: true,
    });

    expect(openAIMock).toHaveBeenCalledTimes(1);
    expect(openAIMock.mock.calls[0][1]).toBe("openai-mini");
    expect(geminiMock).not.toHaveBeenCalled();
    expect(anthropicMock).not.toHaveBeenCalled();
    expect(response.modelCascade).toBeUndefined();
  });

  it("does not let exact-model calls escalate or fall through when the requested model fails", async () => {
    openAIMock.mockImplementation(async (_messages: unknown, model: string) => {
      throw modelNotFound(model);
    });
    const { callModel } = await loadProviders();

    await expect(callModel({
      provider: "openai",
      model: "openai-mini",
      modelSelectionMode: "exact",
      providerFallback: false,
      role: "benchmark_control",
      governorTier: "HIGH",
      reasoningEscalationOptIn: true,
      messages: [{ role: "user", content: "control" }],
      maxTokens: 30,
      noCoalesce: true,
      skipInspection: true,
    })).rejects.toThrow(/model_not_found/);

    expect(openAIMock).toHaveBeenCalledTimes(1);
    expect(openAIMock.mock.calls[0][1]).toBe("openai-mini");
    expect(geminiMock).not.toHaveBeenCalled();
    expect(anthropicMock).not.toHaveBeenCalled();
  });

  it("stops immediately on a caller-invalid request instead of replaying it across the waterfall", async () => {
    openAIMock.mockRejectedValue(Object.assign(new Error("invalid request schema"), { status: 400 }));
    const { callModel } = await loadProviders();

    await expect(callModel({
      provider: "openai",
      role: "final_synthesis",
      messages: [{ role: "user", content: "bad schema" }],
      maxTokens: 100,
      noCoalesce: true,
      skipInspection: true,
    })).rejects.toThrow(/invalid request schema/);

    expect(openAIMock).toHaveBeenCalledTimes(1);
    expect(geminiMock).not.toHaveBeenCalled();
    expect(anthropicMock).not.toHaveBeenCalled();
  });

  it("treats a 403 model-entitlement error as model-unavailable and tries the next model in the same provider", async () => {
    openAIMock.mockImplementation(async (_messages: unknown, model: string) => {
      if (model === "openai-max") {
        throw Object.assign(new Error("You do not have access to model openai-max"), { status: 403 });
      }
      return result(model, "fallback model answer");
    });
    const { callModel } = await loadProviders();

    const response = await callModel({
      provider: "openai",
      role: "route_classifier",
      messages: [{ role: "user", content: "classify" }],
      maxTokens: 30,
      noCoalesce: true,
      skipInspection: true,
    });

    expect(openAIMock.mock.calls.map(call => call[1])).toEqual([
      "openai-max",
      "openai-mini",
    ]);
    expect(geminiMock).not.toHaveBeenCalled();
    expect(response.provider).toBe("openai");
    expect(response.model).toBe("openai-mini");
  });

  it("advances directly to the next provider after provider-wide authentication failure", async () => {
    openAIMock.mockRejectedValue(Object.assign(new Error("invalid api key"), { status: 401 }));
    geminiMock.mockImplementation(async (_messages: unknown, _apiKey: string, model: string) => result(model, "gemini answer"));
    const { callModel } = await loadProviders();

    const response = await callModel({
      provider: "openai",
      role: "final_synthesis",
      messages: [{ role: "user", content: "synthesize" }],
      maxTokens: 1000,
      noCoalesce: true,
      skipInspection: true,
    });

    expect(openAIMock).toHaveBeenCalledTimes(1);
    expect(geminiMock).toHaveBeenCalledTimes(1);
    expect(response.provider).toBe("gemini");
    expect(response.modelCascade?.attempts.map(a => [a.provider, a.model, a.outcome])).toEqual([
      ["openai", "openai-max", "error"],
      ["gemini", "gemini-max", "success"],
    ]);
  });

  it("returns the actual winning provider/model and complete ordered fallback trace", async () => {
    openAIMock.mockImplementation(async (_messages: unknown, model: string) => {
      if (model === "openai-max") return result(model, "");
      throw modelNotFound(model);
    });
    geminiMock.mockImplementation(async (_messages: unknown, _apiKey: string, model: string) => result(model, "gemini answer"));
    const { callModel } = await loadProviders();

    const response = await callModel({
      provider: "openai",
      role: "route_classifier",
      messages: [{ role: "user", content: "classify" }],
      maxTokens: 30,
      noCoalesce: true,
      skipInspection: true,
    });

    expect(response.provider).toBe("gemini");
    expect(response.model).toBe("gemini-max");
    expect(response.providerRequestId).toBe("test:gemini-max");
    expect(response.modelCascade?.role).toBe("route_classifier");
    expect(response.modelCascade?.attempts.at(-1)).toMatchObject({
      provider: "gemini",
      model: "gemini-max",
      outcome: "success",
    });
  });

  it("keeps availability-first provider failover enabled unless an operator explicitly enables cost guards", async () => {
    delete process.env.PROVIDER_FAILOVER_COST_GUARD_ENABLED;
    const providers = await loadProviders();
    for (let i = 0; i < 100; i++) providers.incrementDailyAnthropicFailover();
    expect(providers.isAnthropicDailyCircuitOpen()).toBe(false);
    expect(providers.getAnthropicFailoverStats().costGuardEnabled).toBe(false);
  });


  it("rejects runtime calls without a stable semantic role before dispatch", async () => {
    const { callModel } = await loadProviders();

    await expect(callModel({
      provider: "openai",
      messages: [{ role: "user", content: "missing role" }],
      noCoalesce: true,
      skipInspection: true,
    })).rejects.toThrow(/stable semantic role/);

    expect(openAIMock).not.toHaveBeenCalled();
  });

  it("rejects incomplete exact-model instrumentation contracts before dispatch", async () => {
    const { callModel } = await loadProviders();

    await expect(callModel({
      provider: "openai",
      modelSelectionMode: "exact",
      providerFallback: false,
      role: "benchmark_control",
      messages: [{ role: "user", content: "missing exact model" }],
      noCoalesce: true,
      skipInspection: true,
    })).rejects.toThrow(/must name the exact model/);

    await expect(callModel({
      provider: "openai",
      model: "openai-max",
      modelSelectionMode: "exact",
      role: "benchmark_control",
      messages: [{ role: "user", content: "missing fallback lock" }],
      noCoalesce: true,
      skipInspection: true,
    })).rejects.toThrow(/providerFallback=false/);

    expect(openAIMock).not.toHaveBeenCalled();
  });

  it("rejects a runtime attempt to disable cross-provider fallback", async () => {
    const { callModel } = await loadProviders();

    await expect(callModel({
      provider: "openai",
      providerFallback: false,
      role: "route_classifier",
      messages: [{ role: "user", content: "classify" }],
      noCoalesce: true,
      skipInspection: true,
    })).rejects.toThrow(/may not disable provider fallback/);

    expect(openAIMock).not.toHaveBeenCalled();
  });

  it("tries the next same-provider model after a model-scoped rate limit", async () => {
    openAIMock.mockImplementation(async (_messages: unknown, model: string) => {
      if (model === "openai-max") {
        throw Object.assign(new Error("rate limit for model openai-max"), { status: 429 });
      }
      return result(model, "same-provider fallback");
    });
    const { callModel } = await loadProviders();

    const response = await callModel({
      provider: "openai",
      role: "route_classifier",
      messages: [{ role: "user", content: "classify" }],
      noCoalesce: true,
      skipInspection: true,
    });

    expect(openAIMock.mock.calls.map(call => call[1])).toEqual([
      "openai-max",
      "openai-mini",
    ]);
    expect(geminiMock).not.toHaveBeenCalled();
    expect(response.model).toBe("openai-mini");
  });

  it("jumps to the next provider's strongest model after a provider transport failure", async () => {
    openAIMock.mockRejectedValue(Object.assign(new Error("upstream unavailable"), { status: 503 }));
    geminiMock.mockImplementation(async (_messages: unknown, _apiKey: string, model: string) => result(model, "gemini recovery"));
    const { callModel } = await loadProviders();

    const response = await callModel({
      provider: "openai",
      role: "final_synthesis",
      messages: [{ role: "user", content: "synthesize" }],
      noCoalesce: true,
      skipInspection: true,
    });

    expect(openAIMock).toHaveBeenCalledTimes(1);
    expect(geminiMock).toHaveBeenCalledTimes(1);
    expect(geminiMock.mock.calls[0][2]).toBe("gemini-max");
    expect(response.provider).toBe("gemini");
  });

  it("starts at the strongest Anthropic model and exhausts Anthropic before later providers", async () => {
    process.env.FAILOVER_PROVIDER_PRIORITY = "anthropic,openai,gemini";
    anthropicMock.mockImplementation(async (_messages: unknown, _apiKey: string, model: string) => {
      if (model === "anthropic-max") throw modelNotFound(model);
      return result(model, "anthropic lower");
    });
    const { callModel } = await loadProviders();

    const response = await callModel({
      provider: "anthropic",
      role: "final_synthesis",
      messages: [{ role: "user", content: "synthesize" }],
      noCoalesce: true,
      skipInspection: true,
    });

    expect(anthropicMock.mock.calls.map(call => call[2])).toEqual([
      "anthropic-max",
      "anthropic-lower",
    ]);
    expect(openAIMock).not.toHaveBeenCalled();
    expect(response.provider).toBe("anthropic");
    expect(response.model).toBe("anthropic-lower");
  });

  it("advances to the next model when one model attempt times out without aborting the whole cascade", async () => {
    openAIMock.mockImplementation(async (_messages: unknown, model: string, _maxTokens: unknown, signal: AbortSignal) => {
      if (model !== "openai-max") return result(model, "timeout recovery");
      return await new Promise((_resolve, reject) => {
        const rejectAbort = () => reject(Object.assign(new Error("aborted"), { name: "AbortError" }));
        if (signal.aborted) rejectAbort();
        else signal.addEventListener("abort", rejectAbort, { once: true });
      });
    });
    const { callModel } = await loadProviders();

    const response = await callModel({
      provider: "openai",
      role: "route_classifier",
      messages: [{ role: "user", content: "classify" }],
      modelAttemptTimeoutMs: 10,
      noCoalesce: true,
      skipInspection: true,
    });

    expect(openAIMock.mock.calls.map(call => call[1])).toEqual([
      "openai-max",
      "openai-mini",
    ]);
    expect(response.model).toBe("openai-mini");
    expect(response.modelCascade?.attempts[0]).toMatchObject({
      model: "openai-max",
      failureKind: "transient",
      outcome: "error",
    });
  });

  it("isolates OpenAI BYOK auth failures from shared provider health", async () => {
    openAIMock.mockImplementation(async (_messages: unknown, model: string, _maxTokens: unknown, _signal: unknown, byokKey: string | undefined) => {
      expect(byokKey).toBe("user-openai-key");
      throw Object.assign(new Error(`invalid BYOK for ${model}`), { status: 401 });
    });
    geminiMock.mockImplementation(async (_messages: unknown, _apiKey: string, model: string) => result(model, "shared gemini recovery"));
    const providers = await loadProviders();
    const health = await import("../../server/lib/runtime/providers/runtime-model-cascade");
    health.clearRuntimeModelHealth();

    const response = await providers.callModel({
      provider: "openai",
      openAiUserApiKey: "user-openai-key",
      role: "final_synthesis",
      messages: [{ role: "user", content: "synthesize" }],
      noCoalesce: true,
      skipInspection: true,
    });

    expect(response.provider).toBe("gemini");
    expect(health.getRuntimeProviderSkipReason("openai")).toBeNull();
    expect(response.modelCascade?.attempts[0].healthScope).toMatch(/^byok:openai:/);
    health.clearRuntimeModelHealth();
  });

  it("does not let a successful BYOK call clear an operator credential quarantine", async () => {
    openAIMock.mockImplementation(async (_messages: unknown, model: string, _maxTokens: unknown, _signal: unknown, byokKey: string | undefined) => {
      expect(byokKey).toBe("user-openai-key");
      return result(model, "byok works");
    });
    const providers = await loadProviders();
    const health = await import("../../server/lib/runtime/providers/runtime-model-cascade");
    health.clearRuntimeModelHealth();
    health.markRuntimeProviderFailure("openai", "auth_failure", "operator key invalid");

    const response = await providers.callModel({
      provider: "openai",
      openAiUserApiKey: "user-openai-key",
      role: "route_classifier",
      messages: [{ role: "user", content: "classify" }],
      noCoalesce: true,
      skipInspection: true,
    });

    expect(response.provider).toBe("openai");
    expect(response.modelCascade?.attempts[0].healthScope).toMatch(/^byok:openai:/);
    expect(health.getRuntimeProviderSkipReason("openai")?.kind).toBe("auth_failure");
    health.clearRuntimeModelHealth();
  });

  it("uses the request-scoped Anthropic credential before the operator credential", async () => {
    anthropicMock.mockImplementation(async (_messages: unknown, apiKey: string, model: string) => {
      expect(apiKey).toBe("user-anthropic-key");
      return result(model, "user billed");
    });
    const { callModel } = await loadProviders();

    const response = await callModel({
      provider: "anthropic",
      userApiKey: "user-anthropic-key",
      role: "final_synthesis",
      messages: [{ role: "user", content: "synthesize" }],
      noCoalesce: true,
      skipInspection: true,
    });

    expect(response.provider).toBe("anthropic");
    expect(response.modelCascade?.attempts[0].healthScope).toMatch(/^byok:anthropic:/);
  });

});
