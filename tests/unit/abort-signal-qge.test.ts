/**
 * Task #2562 — Abort-signal regression tests for runQuantitativeGroundingPhase.
 *
 * Verifies that passing a pre-aborted externalSignal causes
 * runQuantitativeGroundingPhase to return the deterministic fallback artifact
 * rather than an LLM-enriched result.  This prevents a future refactor from
 * silently disconnecting the signal from the _runStructuredModelLLM call chain.
 *
 * Mechanism being tested (quantitative-grounding-engine.ts):
 *   1. runQuantitativeGroundingPhase forwards externalSignal to _runStructuredModelLLM.
 *   2. _runStructuredModelLLM acquires a provider slot, then calls withConcurrencyThrottle
 *      with signal=externalSignal.
 *   3. When the signal is pre-aborted, withConcurrencyThrottle throws QueueAbortError
 *      before callOpenAI is ever reached (provider-first ordering).
 *   4. The try/catch in runQuantitativeGroundingPhase catches the error and
 *      returns deterministicArtifact (the domain-adapter result).
 *
 * NOTE (Task #2690 ext provider-first fix):
 *   With provider-first scheduling, a pre-aborted signal is caught at the
 *   withConcurrencyThrottle level before callOpenAI is called.  Pre-aborted tests
 *   verify only the externally observable result (the fallback artifact), not the
 *   internal call path.  Mid-flight and non-aborted tests continue to verify that
 *   a live signal allows the LLM call to proceed normally.
 *
 * _resetForTests() is called in beforeEach/afterEach to ensure clean concurrency
 * state between tests (no slot leaks from timed-out or pre-aborted predecessors).
 */

import { describe, test, expect, vi, beforeEach, afterEach } from "vitest";
import {
  runQuantitativeGroundingPhase,
  extractFactsFromPrompt,
  classifyQuantitativeGrounding,
} from "../../server/lib/runtime/quantitative-grounding-engine";
import { _resetForTests } from "../../server/lib/runtime/concurrency-throttle";

// ── Module-level mock (hoisted) ────────────────────────────────────────────────

vi.mock("../../server/lib/runtime/providers/openai", () => ({
  callOpenAI: vi.fn(),
}));

vi.mock("../../server/lib/runtime/providers/model-defaults", () => ({
  OPENAI_MINI_MODEL: "gpt-4o-mini",
  OPENAI_DEFAULT_MODEL: "gpt-4o",
}));

// ── Helpers ────────────────────────────────────────────────────────────────────

/** A financial prompt that classifies as structured_model level. */
const FINANCIAL_PROMPT =
  "I have $80,000 in savings and my monthly expenses are $4,000. " +
  "Should I take a 12-month career break? Will my savings last?";

beforeEach(() => {
  vi.clearAllMocks();
  _resetForTests(); // clean concurrency state before every test
});

afterEach(() => {
  vi.restoreAllMocks();
  _resetForTests(); // release any slots left by a failed or aborted test
});

// ── Tests ──────────────────────────────────────────────────────────────────────

describe("runQuantitativeGroundingPhase — pre-aborted externalSignal", () => {
  test("returns deterministic fallback artifact when externalSignal is pre-aborted", async () => {
    const plan = classifyQuantitativeGrounding(FINANCIAL_PROMPT);
    expect(plan.level).toBe("structured_model"); // guard: confirm LLM path is taken

    const abortController = new AbortController();
    abortController.abort(); // pre-abort

    const result = await runQuantitativeGroundingPhase({
      prompt: FINANCIAL_PROMPT,
      plan,
      externalSignal: abortController.signal,
    });

    // NOTE: With provider-first scheduling, a pre-aborted signal causes QueueAbortError
    // at withConcurrencyThrottle before callOpenAI is called.  The try/catch in
    // runQuantitativeGroundingPhase returns the deterministic fallback artifact.
    expect(result).toBeDefined();
    expect(result.level).toBe("structured_model");
    expect(result.domain).toBe("financial");
    expect(Array.isArray(result.facts)).toBe(true);
    expect(Array.isArray(result.calculations)).toBe(true);
  });

  test("fallback artifact contains facts extracted from the prompt (not empty)", async () => {
    const plan = classifyQuantitativeGrounding(FINANCIAL_PROMPT);
    const abortController = new AbortController();
    abortController.abort();

    const result = await runQuantitativeGroundingPhase({
      prompt: FINANCIAL_PROMPT,
      plan,
      externalSignal: abortController.signal,
    });

    // The deterministic path must have extracted the $80,000 fact
    const savingsFact = result.facts.find(
      f =>
        f.name.includes("savings") ||
        f.name.includes("dollar_amount") ||
        f.name.includes("budget"),
    );
    expect(
      savingsFact,
      "Fallback artifact must include the savings fact extracted from the prompt",
    ).toBeDefined();
    expect(savingsFact!.value).toBe(80_000);
  });

  test("fallback artifact does not contain an LLM-injected sentinel value", async () => {
    const openaiMod = await import(
      "../../server/lib/runtime/providers/openai"
    );

    const LLM_SENTINEL_LIMITATION = "SENTINEL_LLM_LIMITATION_SHOULD_NOT_APPEAR";
    // If LLM were somehow called and succeeded, it would return this sentinel.
    // Setting the mock to resolve with it proves the deterministic path is taken.
    vi.spyOn(openaiMod, "callOpenAI").mockResolvedValue({
      output: JSON.stringify({
        facts: [],
        assumptions: [],
        calculations: [],
        scenarios: [],
        thresholds: [],
        missingInputs: [],
        limitations: [LLM_SENTINEL_LIMITATION],
        inputCompleteness: "insufficient_for_quantitative_claim",
      }),
      promptTokens: 10,
      completionTokens: 50,
      model: "gpt-4o-mini",
      finishReason: "stop",
    } as never);

    const plan = classifyQuantitativeGrounding(FINANCIAL_PROMPT);
    const abortController = new AbortController();
    abortController.abort();

    const result = await runQuantitativeGroundingPhase({
      prompt: FINANCIAL_PROMPT,
      plan,
      externalSignal: abortController.signal,
    });

    const limitationsText = (result.limitations ?? []).join(" ");
    expect(limitationsText).not.toContain(LLM_SENTINEL_LIMITATION);
  });

  test("mid-flight abort: returns deterministic fallback when signal fires while callOpenAI is pending", async () => {
    // This test exercises the path where:
    //   1. A live signal is passed to _runStructuredModelLLM
    //   2. callOpenAI is reached and starts executing
    //   3. The external signal fires mid-flight — callOpenAI rejects with AbortError
    //   4. runQuantitativeGroundingPhase catches the error and returns deterministicArtifact
    //
    // Because _runStructuredModelLLM uses a dynamic import, callOpenAI is NOT reached
    // synchronously.  We use vi.waitFor to confirm the call happened before aborting.
    const openaiMod = await import(
      "../../server/lib/runtime/providers/openai"
    );

    let rejectCall!: (reason: unknown) => void;

    const spy = vi.spyOn(openaiMod, "callOpenAI").mockImplementationOnce(
      ((_messages: unknown, _model: unknown, _maxTokens: unknown, _signal: unknown) => {
        return new Promise<never>((_, reject) => { rejectCall = reject; });
      }) as never,
    );

    const plan = classifyQuantitativeGrounding(FINANCIAL_PROMPT);
    expect(plan.level).toBe("structured_model"); // guard

    const abortController = new AbortController();

    // Start the function with a live signal
    const resultPromise = runQuantitativeGroundingPhase({
      prompt: FINANCIAL_PROMPT,
      plan,
      externalSignal: abortController.signal,
    });

    // Wait until callOpenAI has actually been invoked (dynamic import + provider slot + throttle)
    await vi.waitFor(() => expect(spy).toHaveBeenCalledOnce(), { timeout: 10_000 });

    // Fire the external signal mid-flight — causes the spy's Promise to be rejected below
    abortController.abort();

    // Simulate provider honouring the abort
    const abortError = Object.assign(
      new Error("The operation was aborted"),
      { name: "AbortError" },
    );
    rejectCall(abortError);

    // Function must resolve to the deterministic fallback, not hang or throw
    const result = await resultPromise;
    expect(result).toBeDefined();
    expect(result.level).toBe("structured_model");
    expect(result.domain).toBe("financial");
    expect(Array.isArray(result.facts)).toBe(true);
  });

  test("non-aborted signal allows LLM enrichment to succeed", async () => {
    const openaiMod = await import(
      "../../server/lib/runtime/providers/openai"
    );

    const enrichedFact = { name: "savings_amount", value: 80_000, unit: "USD", source: "user" };
    const llmPayload = JSON.stringify({
      facts: [enrichedFact],
      assumptions: [
        { name: "monthly_spend", value: 4000, unit: "USD/month", reason: "from prompt", sensitivity: "high" },
        { name: "re_entry_reserve", value: 8000, unit: "USD", reason: "10% buffer", sensitivity: "medium" },
        { name: "insurance_monthly", value: 500, unit: "USD/month", reason: "estimate", sensitivity: "high" },
      ],
      calculations: [
        { label: "runway_months", formula: "savings / monthly_spend", inputs: { savings: 80000, monthly_spend: 4000 }, result: 20, unit: "months" },
      ],
      scenarios: [
        { name: "lean", assumptions: ["monthly_spend: $3,000"], outputs: { runway_months: 26 } },
        { name: "expected", assumptions: ["monthly_spend: $4,000"], outputs: { runway_months: 20 } },
        { name: "high_spend", assumptions: ["monthly_spend: $6,000"], outputs: { runway_months: 13 } },
      ],
      thresholds: [],
      missingInputs: [],
      limitations: [],
      inputCompleteness: "sufficient_for_direct_calculation",
    });

    const spy = vi.spyOn(openaiMod, "callOpenAI").mockResolvedValueOnce({
      output: llmPayload,
      promptTokens: 200,
      completionTokens: 300,
      model: "gpt-4o-mini",
      finishReason: "stop",
    } as never);

    const plan = classifyQuantitativeGrounding(FINANCIAL_PROMPT);
    // Live (non-aborted) controller
    const abortController = new AbortController();

    const result = await runQuantitativeGroundingPhase({
      prompt: FINANCIAL_PROMPT,
      plan,
      externalSignal: abortController.signal,
    });

    // LLM was called
    expect(spy).toHaveBeenCalledOnce();

    // Result is the LLM-enriched artifact, not just the deterministic base
    expect(result.inputCompleteness).toBe("sufficient_for_direct_calculation");
    const runwayCalc = result.calculations.find(c => c.label === "runway_months");
    expect(runwayCalc).toBeDefined();
    expect(runwayCalc!.result).toBe(20);
  });

  test("plan.level=none returns immediately without calling the LLM", async () => {
    const openaiMod = await import(
      "../../server/lib/runtime/providers/openai"
    );
    const spy = vi.spyOn(openaiMod, "callOpenAI");

    const abortController = new AbortController();
    abortController.abort();

    const result = await runQuantitativeGroundingPhase({
      prompt: "What should I have for breakfast?",
      plan: { level: "none", domain: "general" },
      externalSignal: abortController.signal,
    });

    expect(spy).not.toHaveBeenCalled();
    expect(result.level).toBe("none");
  });
});
