import { describe, expect, it } from "vitest";
import {
  OPENAI_REASONING_MIN_COMPLETION_TOKENS,
  normalizeOpenAIParams,
} from "../../server/lib/runtime/providers/param-normalizer";

describe("OpenAI reasoning-family completion budget normalization", () => {
  it("raises tiny GPT-5 helper budgets and requests minimal reasoning so visible output is preserved", () => {
    const normalized = normalizeOpenAIParams("gpt-5-mini", { maxTokens: 30 });
    expect(normalized.maxTokens).toBeGreaterThanOrEqual(OPENAI_REASONING_MIN_COMPLETION_TOKENS);
    expect(normalized.reasoningEffort).toBe("minimal");
  });

  it("applies the same floor to the strongest GPT-5 runtime model", () => {
    const normalized = normalizeOpenAIParams("gpt-5", { maxTokens: 20 });
    expect(normalized.maxTokens).toBeGreaterThanOrEqual(OPENAI_REASONING_MIN_COMPLETION_TOKENS);
  });

  it("preserves larger caller budgets and leaves reasoning effort at the provider default", () => {
    const normalized = normalizeOpenAIParams("gpt-5", { maxTokens: 4096 });
    expect(normalized.maxTokens).toBe(4096);
    expect(normalized.reasoningEffort).toBeUndefined();
  });

  it("preserves an explicit caller reasoning effort", () => {
    const normalized = normalizeOpenAIParams("gpt-5", { maxTokens: 30, reasoningEffort: "low" });
    expect(normalized.reasoningEffort).toBe("low");
  });

  it("does not inflate or add reasoning parameters to non-reasoning legacy models", () => {
    const mini = normalizeOpenAIParams("gpt-4o-mini", { maxTokens: 30 });
    const full = normalizeOpenAIParams("gpt-4o", { maxTokens: 20 });
    expect(mini).toEqual({ maxTokens: 30 });
    expect(full).toEqual({ maxTokens: 20 });
  });
});
