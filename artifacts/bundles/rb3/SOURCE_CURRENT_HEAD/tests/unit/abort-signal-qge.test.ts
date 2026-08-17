/**
 * Task #2913 / #2562 — abort propagation through the canonical callModel
 * waterfall used by quantitative grounding.
 */

import { describe, test, expect, vi, beforeEach, afterEach } from "vitest";

const callModelMock = vi.fn();
vi.mock("../../server/lib/runtime/providers", () => ({
  callModel: (...args: unknown[]) => callModelMock(...args),
}));

import {
  runQuantitativeGroundingPhase,
  classifyQuantitativeGrounding,
} from "../../server/lib/runtime/quantitative-grounding-engine";
import { _resetForTests } from "../../server/lib/runtime/concurrency-throttle";

const FINANCIAL_PROMPT =
  "I have $80,000 in savings and my monthly expenses are $4,000. " +
  "Should I take a 12-month career break? Will my savings last?";

function abortError(): Error {
  return Object.assign(new Error("The operation was aborted"), { name: "AbortError" });
}

function validLlmResult(output: string) {
  return {
    output,
    promptTokens: 10,
    completionTokens: 50,
    model: "gpt-5",
    provider: "openai",
    finishReason: "stop",
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  _resetForTests();
  callModelMock.mockImplementation(async (options: { signal?: AbortSignal }) => {
    if (options.signal?.aborted) throw abortError();
    throw new Error("unit-test-no-llm");
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  _resetForTests();
});

describe("runQuantitativeGroundingPhase — canonical model waterfall signal", () => {
  test("returns deterministic fallback artifact when externalSignal is pre-aborted", async () => {
    const plan = classifyQuantitativeGrounding(FINANCIAL_PROMPT);
    expect(plan.level).toBe("structured_model");
    const controller = new AbortController();
    controller.abort();

    const result = await runQuantitativeGroundingPhase({
      prompt: FINANCIAL_PROMPT,
      plan,
      externalSignal: controller.signal,
    });

    expect(result.level).toBe("structured_model");
    expect(result.domain).toBe("financial");
    expect(result.facts.length).toBeGreaterThan(0);
    expect(callModelMock).toHaveBeenCalledOnce();
    expect(callModelMock.mock.calls[0][0]).toMatchObject({
      provider: "openai",
      role: "quantitative_grounding_structured_model",
      signal: controller.signal,
    });
    expect(callModelMock.mock.calls[0][0]).not.toHaveProperty("model");
  });

  test("fallback artifact contains the savings fact extracted from the prompt", async () => {
    const plan = classifyQuantitativeGrounding(FINANCIAL_PROMPT);
    const controller = new AbortController();
    controller.abort();
    const result = await runQuantitativeGroundingPhase({
      prompt: FINANCIAL_PROMPT,
      plan,
      externalSignal: controller.signal,
    });
    const savingsFact = result.facts.find(f =>
      f.name.includes("savings") || f.name.includes("dollar_amount") || f.name.includes("budget"),
    );
    expect(savingsFact).toBeDefined();
    expect(savingsFact!.value).toBe(80_000);
  });

  test("does not publish an LLM payload after a pre-abort", async () => {
    const sentinel = "SENTINEL_LLM_LIMITATION_SHOULD_NOT_APPEAR";
    callModelMock.mockImplementationOnce(async (options: { signal?: AbortSignal }) => {
      if (options.signal?.aborted) throw abortError();
      return validLlmResult(JSON.stringify({ limitations: [sentinel] }));
    });
    const plan = classifyQuantitativeGrounding(FINANCIAL_PROMPT);
    const controller = new AbortController();
    controller.abort();
    const result = await runQuantitativeGroundingPhase({
      prompt: FINANCIAL_PROMPT,
      plan,
      externalSignal: controller.signal,
    });
    expect((result.limitations ?? []).join(" ")).not.toContain(sentinel);
  });

  test("mid-flight abort returns deterministic fallback", async () => {
    let rejectCall!: (reason: unknown) => void;
    callModelMock.mockImplementationOnce((options: { signal?: AbortSignal }) =>
      new Promise((_resolve, reject) => {
        rejectCall = reject;
        options.signal?.addEventListener("abort", () => reject(abortError()), { once: true });
      }),
    );
    const plan = classifyQuantitativeGrounding(FINANCIAL_PROMPT);
    const controller = new AbortController();
    const resultPromise = runQuantitativeGroundingPhase({
      prompt: FINANCIAL_PROMPT,
      plan,
      externalSignal: controller.signal,
    });
    await vi.waitFor(() => expect(callModelMock).toHaveBeenCalledOnce(), { timeout: 10_000 });
    controller.abort();
    rejectCall(abortError());
    const result = await resultPromise;
    expect(result.level).toBe("structured_model");
    expect(result.domain).toBe("financial");
    expect(result.facts.length).toBeGreaterThan(0);
  });

  test("non-aborted signal allows canonical LLM enrichment", async () => {
    const llmPayload = JSON.stringify({
      facts: [{ name: "savings_amount", value: 80_000, unit: "USD", source: "user" }],
      assumptions: [
        { name: "monthly_spend", value: 4000, unit: "USD/month", reason: "from prompt", sensitivity: "high" },
      ],
      calculations: [
        { label: "runway_months", formula: "savings / monthly_spend", inputs: { savings: 80000, monthly_spend: 4000 }, result: 20, unit: "months" },
      ],
      scenarios: [
        { name: "lean", assumptions: ["monthly_spend: $3,000"], outputs: { runway_months: 26 } },
        { name: "expected", assumptions: ["monthly_spend: $4,000"], outputs: { runway_months: 20 } },
        { name: "high_spend", assumptions: ["monthly_spend: $6,000"], outputs: { runway_months: 13 } },
      ],
      thresholds: [], missingInputs: [], limitations: [],
      inputCompleteness: "sufficient_for_direct_calculation",
    });
    callModelMock.mockResolvedValueOnce(validLlmResult(llmPayload));
    const plan = classifyQuantitativeGrounding(FINANCIAL_PROMPT);
    const controller = new AbortController();
    const result = await runQuantitativeGroundingPhase({
      prompt: FINANCIAL_PROMPT,
      plan,
      externalSignal: controller.signal,
    });
    expect(callModelMock).toHaveBeenCalledOnce();
    expect(result.inputCompleteness).toBe("sufficient_for_direct_calculation");
    expect(result.calculations.find(c => c.label === "runway_months")?.result).toBe(20);
  });

  test("plan.level=none returns without calling a provider", async () => {
    const controller = new AbortController();
    controller.abort();
    const result = await runQuantitativeGroundingPhase({
      prompt: "What should I have for breakfast?",
      plan: { level: "none", domain: "general" },
      externalSignal: controller.signal,
    });
    expect(callModelMock).not.toHaveBeenCalled();
    expect(result.level).toBe("none");
  });
});
