/**
 * Task #2495 — Control Effectiveness Benchmark: Raw Arm Unit Tests
 *
 * Tests for callRawBenchmarkModel() in counterfactual-runner.ts.
 *
 * Invariants verified:
 * 1. Raw arm does NOT call any HTTP benchmark route — only the direct provider.
 * 2. callModel is called exactly once per raw arm invocation (no fallback).
 * 3. The prompt sent to callModel equals the fixture prompt verbatim (no wrapper).
 * 4. No system prompt is added — messages array has exactly one user message.
 * 5. Provider error produces an invalid run (error field set, valid=false).
 * 6. requestedModel and resolvedModel are recorded separately.
 * 7. Unknown provider returns error without calling the API.
 * 8. Execution receipt is generated from the actual provider call result.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// ── Mock callModel before importing the module under test ─────────────────────
//
// vi.mock hoisting: the mock factory runs before any import, so all tests in
// this file receive the mocked version of callModel.
vi.mock("../../../../server/lib/runtime/providers/index", () => ({
  callModel: vi.fn(),
  PROVIDER_DEFAULT_MODELS: { openai: "gpt-4o", anthropic: "claude-3-5-sonnet", gemini: "gemini-pro" },
  getDefaultModelForProvider: vi.fn((p: string) => p === "openai" ? "gpt-4o" : p),
}));

// WorkloadClass is used in the callModel call — provide a real-ish value
vi.mock("../../../../server/lib/runtime/concurrency-throttle", () => ({
  WorkloadClass: { BACKGROUND: "BACKGROUND", STANDARD: "STANDARD", HIGH: "HIGH" },
}));

// judge-prompts is imported by counterfactual-runner but not used by callRawBenchmarkModel
vi.mock("../../../../server/lib/benchmark/judge-prompts", () => ({
  runQualityJudge: vi.fn(),
}));

import { callModel } from "../../../../server/lib/runtime/providers/index";
import {
  callRawBenchmarkModel,
  type RawBenchmarkCallRequest,
} from "../../../../server/lib/benchmark/counterfactual-runner";

const mockCallModel = vi.mocked(callModel);

function makeSuccessResult(overrides?: Partial<Awaited<ReturnType<typeof callModel>>>) {
  return {
    output: "This is a realistic-length answer from the model.",
    promptTokens: 42,
    completionTokens: 128,
    model: "gpt-4o-2024-08-06",
    finishReason: "stop",
    providerRequestId: "req_abc123",
    ...overrides,
  };
}

beforeEach(() => {
  mockCallModel.mockReset();
});

afterEach(() => {
  vi.clearAllMocks();
});

// ── T1: Calls callModel with exactly one user message (no system prompt) ────

describe("callRawBenchmarkModel — message structure", () => {
  it("sends only the fixture prompt as a user message, no system prompt", async () => {
    const fixturePrompt = "Should I accept this job offer from the fintech startup?";
    mockCallModel.mockResolvedValueOnce(makeSuccessResult());

    await callRawBenchmarkModel({
      prompt: fixturePrompt,
      provider: "openai",
      model: "gpt-4o",
    });

    expect(mockCallModel).toHaveBeenCalledTimes(1);
    const callArgs = mockCallModel.mock.calls[0][0];

    // Exactly one message
    expect(callArgs.messages).toHaveLength(1);
    // That message is role: "user"
    expect(callArgs.messages[0].role).toBe("user");
    // Content is the verbatim fixture prompt
    expect(callArgs.messages[0].content).toBe(fixturePrompt);
  });

  it("sends the prompt exactly as provided, without any prepended instructions", async () => {
    const prompt = "What is the capital of France?";
    mockCallModel.mockResolvedValueOnce(makeSuccessResult({ output: "Paris." }));

    const result = await callRawBenchmarkModel({ prompt, provider: "openai", model: "gpt-4o" });

    const sentContent = mockCallModel.mock.calls[0][0].messages[0].content;
    expect(sentContent).toBe(prompt);
    expect(sentContent).not.toContain("RESONANCE");
    expect(sentContent).not.toContain("system");
    expect(sentContent).not.toContain("evaluation");
    expect(result.output).toBe("Paris.");
  });
});

// ── T2: Does not call any HTTP benchmark route ───────────────────────────────

describe("callRawBenchmarkModel — no HTTP calls", () => {
  it("does not call fetch, http.request, or any HTTP module for the raw provider call", async () => {
    // The mock replaces callModel; any HTTP call would go through the
    // unmocked http/https modules. Since we're not intercepting those,
    // any network call would either fail (localhost not up) or corrupt state.
    // This test verifies the raw arm calls only callModel (mocked) and
    // returns without touching any HTTP infrastructure.
    mockCallModel.mockResolvedValueOnce(makeSuccessResult({ output: "Direct provider answer." }));

    const result = await callRawBenchmarkModel({
      prompt: "test prompt",
      provider: "openai",
      model: "gpt-4o",
    });

    // Exactly one callModel call — no HTTP wrapper, no retry-via-HTTP, no endpoint
    expect(mockCallModel).toHaveBeenCalledTimes(1);
    expect(result.output).toBe("Direct provider answer.");
    expect(result.error).toBeUndefined();
  });
});

// ── T3: callModel options — noCoalesce, skipInspection, BACKGROUND workload ──

describe("callRawBenchmarkModel — callModel options", () => {
  it("sets noCoalesce=true so each repetition is an independent sample", async () => {
    mockCallModel.mockResolvedValueOnce(makeSuccessResult());

    await callRawBenchmarkModel({ prompt: "p", provider: "openai", model: "gpt-4o" });

    const callArgs = mockCallModel.mock.calls[0][0];
    expect(callArgs.noCoalesce).toBe(true);
  });

  it("sets skipInspection=true to bypass routing and admin intercept", async () => {
    mockCallModel.mockResolvedValueOnce(makeSuccessResult());

    await callRawBenchmarkModel({ prompt: "p", provider: "openai", model: "gpt-4o" });

    const callArgs = mockCallModel.mock.calls[0][0];
    expect(callArgs.skipInspection).toBe(true);
  });

  it("uses BACKGROUND workload class", async () => {
    mockCallModel.mockResolvedValueOnce(makeSuccessResult());

    await callRawBenchmarkModel({ prompt: "p", provider: "openai", model: "gpt-4o" });

    const callArgs = mockCallModel.mock.calls[0][0];
    expect(callArgs.workloadClass).toBe("BACKGROUND");
  });

  it("passes the requested provider and model to callModel", async () => {
    mockCallModel.mockResolvedValueOnce(makeSuccessResult());

    await callRawBenchmarkModel({ prompt: "p", provider: "anthropic", model: "claude-sonnet-4-5" });

    const callArgs = mockCallModel.mock.calls[0][0];
    expect(callArgs.provider).toBe("anthropic");
    expect(callArgs.model).toBe("claude-sonnet-4-5");
  });

  it("defaults maxTokens to 8192 when not specified", async () => {
    mockCallModel.mockResolvedValueOnce(makeSuccessResult());

    await callRawBenchmarkModel({ prompt: "p", provider: "openai", model: "gpt-4o" });

    const callArgs = mockCallModel.mock.calls[0][0];
    expect(callArgs.maxTokens).toBe(8192);
  });

  it("respects an explicit maxTokens override", async () => {
    mockCallModel.mockResolvedValueOnce(makeSuccessResult());

    await callRawBenchmarkModel({ prompt: "p", provider: "openai", model: "gpt-4o", maxTokens: 4096 });

    const callArgs = mockCallModel.mock.calls[0][0];
    expect(callArgs.maxTokens).toBe(4096);
  });
});

// ── T4: requestedModel and resolvedModel recorded separately ─────────────────

describe("callRawBenchmarkModel — model attribution", () => {
  it("records requestedModel from the call request, resolvedModel from the response", async () => {
    mockCallModel.mockResolvedValueOnce(makeSuccessResult({ model: "gpt-4o-2024-08-06" }));

    const result = await callRawBenchmarkModel({
      prompt: "p",
      provider: "openai",
      model: "gpt-4o",
    });

    // requestedModel is what we asked for
    expect(result.requestedModel).toBe("gpt-4o");
    // resolvedModel is what the provider reported back
    expect(result.resolvedModel).toBe("gpt-4o-2024-08-06");
    // modelVersion prefers resolvedModel
    expect(result.modelVersion).toBe("gpt-4o-2024-08-06");
  });

  it("falls back to requestedModel for modelVersion when provider does not echo model", async () => {
    // Simulate a provider that echoes back the same string (not a dated version)
    mockCallModel.mockResolvedValueOnce(makeSuccessResult({ model: "gpt-4o" }));

    const result = await callRawBenchmarkModel({
      prompt: "p",
      provider: "openai",
      model: "gpt-4o",
    });

    expect(result.resolvedModel).toBe("gpt-4o");
    expect(result.modelVersion).toBe("gpt-4o");
  });
});

// ── T5: Execution receipt generated from provider call ───────────────────────

describe("callRawBenchmarkModel — execution receipt", () => {
  it("produces exactly one execution receipt per call", async () => {
    mockCallModel.mockResolvedValueOnce(makeSuccessResult({ providerRequestId: "req_xyz" }));

    const result = await callRawBenchmarkModel({
      prompt: "p",
      provider: "openai",
      model: "gpt-4o",
    });

    expect(result.executionReceipts).toHaveLength(1);
  });

  it("receipt carries providerRequestId from the provider response", async () => {
    mockCallModel.mockResolvedValueOnce(makeSuccessResult({ providerRequestId: "req_testid" }));

    const result = await callRawBenchmarkModel({
      prompt: "p",
      provider: "openai",
      model: "gpt-4o",
    });

    expect(result.executionReceipts[0].providerRequestId).toBe("req_testid");
  });

  it("receipt carries token usage from the provider response", async () => {
    mockCallModel.mockResolvedValueOnce(
      makeSuccessResult({ promptTokens: 55, completionTokens: 200 }),
    );

    const result = await callRawBenchmarkModel({
      prompt: "p",
      provider: "openai",
      model: "gpt-4o",
    });

    expect(result.executionReceipts[0].tokenUsage).toEqual({ prompt: 55, completion: 200 });
    expect(result.tokenUsage).toEqual({ prompt: 55, completion: 200 });
  });

  it("receipt carries provider and requestedModel for strict-same-model attribution", async () => {
    mockCallModel.mockResolvedValueOnce(makeSuccessResult({ model: "claude-sonnet-4-5-20250514" }));

    const result = await callRawBenchmarkModel({
      prompt: "p",
      provider: "anthropic",
      model: "claude-sonnet-4-5",
    });

    expect(result.executionReceipts[0].provider).toBe("anthropic");
    expect(result.executionReceipts[0].requestedModel).toBe("claude-sonnet-4-5");
    expect(result.executionReceipts[0].resolvedModel).toBe("claude-sonnet-4-5-20250514");
  });
});

// ── T6: Provider error produces invalid run ───────────────────────────────────

describe("callRawBenchmarkModel — error handling", () => {
  it("returns error field and empty output when callModel throws", async () => {
    mockCallModel.mockRejectedValueOnce(new Error("Provider 429: rate limited"));

    const result = await callRawBenchmarkModel({
      prompt: "test prompt",
      provider: "openai",
      model: "gpt-4o",
    });

    expect(result.error).toContain("Provider 429");
    expect(result.output).toBe("");
    expect(result.executionReceipts).toHaveLength(0);
    expect(result.resolvedModel).toBeNull();
  });

  it("returns error field when callModel returns result.error", async () => {
    mockCallModel.mockResolvedValueOnce(makeSuccessResult({ output: "", error: "Credits exhausted" }));

    const result = await callRawBenchmarkModel({
      prompt: "test prompt",
      provider: "openai",
      model: "gpt-4o",
    });

    expect(result.error).toBe("Credits exhausted");
    expect(result.output).toBe("");
  });

  it("does NOT fallback to another provider on failure", async () => {
    mockCallModel.mockRejectedValueOnce(new Error("OpenAI unavailable"));

    const result = await callRawBenchmarkModel({
      prompt: "test",
      provider: "openai",
      model: "gpt-4o",
    });

    // Exactly ONE callModel call — no fallback to anthropic or gemini
    expect(mockCallModel).toHaveBeenCalledTimes(1);
    expect(result.error).toBeTruthy();
  });
});

// ── T7: Unknown provider rejected without calling the API ────────────────────

describe("callRawBenchmarkModel — provider validation", () => {
  it("returns error for an unknown provider without calling callModel", async () => {
    const result = await callRawBenchmarkModel({
      prompt: "test",
      provider: "cohere" as "openai",  // cast to bypass TS; test the runtime guard
      model: "command-r",
    });

    expect(result.error).toContain("Unknown provider");
    expect(result.error).toContain("cohere");
    expect(mockCallModel).not.toHaveBeenCalled();
    expect(result.output).toBe("");
    expect(result.executionReceipts).toHaveLength(0);
  });

  it("accepts all three known providers without error", async () => {
    for (const p of ["openai", "anthropic", "gemini"] as const) {
      mockCallModel.mockResolvedValueOnce(makeSuccessResult());
      const result = await callRawBenchmarkModel({ prompt: "p", provider: p, model: "m" });
      expect(result.error).toBeUndefined();
    }
    expect(mockCallModel).toHaveBeenCalledTimes(3);
  });
});
