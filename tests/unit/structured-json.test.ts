import { describe, expect, it, vi, beforeEach } from "vitest";

vi.mock("../../server/lib/runtime/providers", () => ({
  callModel: vi.fn(),
}));

import { callModel } from "../../server/lib/runtime/providers";
import {
  extractFirstStructuredJsonValue,
  parseStructuredJson,
} from "../../server/lib/runtime/structured-json";
import {
  compareConstraintsDeterministically,
  runStructuredPairwiseComparison,
} from "../../server/lib/runtime/constraint-selection-engine";

describe("structured-json", () => {
  it("extracts a prose-wrapped object", () => {
    const extracted = extractFirstStructuredJsonValue('Result follows: {"ok":true} trailing');
    expect(extracted).toMatchObject({ json: '{"ok":true}', unbalanced: false });
  });

  it("extracts a fenced array", () => {
    const result = parseStructuredJson<unknown[]>('```json\n[{"x":1}]\n```', {
      validator: (value): value is unknown[] => Array.isArray(value),
    });
    expect(result.status).toBe("valid");
    expect(result.data).toEqual([{ x: 1 }]);
    expect(result.extractionMethod).toBe("fenced_json");
  });

  it("does not terminate early on braces inside strings", () => {
    const result = parseStructuredJson<{ text: string }>('{"text":"literal } and [ text"}');
    expect(result.status).toBe("valid");
    expect(result.data?.text).toContain("literal }");
  });

  it("classifies unbalanced JSON as truncated rather than throwing", () => {
    const result = parseStructuredJson('{"winner":"A"');
    expect(result.status).toBe("truncated");
  });

  it("treats finishReason=length as authoritative even for empty output", () => {
    const result = parseStructuredJson("", { finishReason: "length" });
    expect(result.status).toBe("truncated");
  });

  it("enforces the structured-output size cap", () => {
    const result = parseStructuredJson(`{"x":"${"a".repeat(100)}"}`, { maxChars: 20 });
    expect(result.status).toBe("too_large");
  });
});

describe("constraint pairwise structured-output recovery", () => {
  beforeEach(() => {
    vi.mocked(callModel).mockReset();
  });

  it("uses deterministic sequential criteria when model JSON is truncated", async () => {
    vi.mocked(callModel).mockResolvedValue({
      output: '{"winner":"A",',
      model: "gpt-5-mini",
      finishReason: "length",
      promptTokens: 10,
      completionTokens: 300,
    });

    const result = await runStructuredPairwiseComparison(
      "Permanent loss of housing through foreclosure",
      "A networking opportunity that might increase status",
    );

    expect(result.winner).toBe("A");
    expect(result.winningCriterion).toBe("non_recoverability");
    expect(result.decisiveCriterionIndex).toBe(1);
    expect(callModel).toHaveBeenCalledTimes(2);
  });


  it("uses the bounded compact repair when the second response is valid", async () => {
    vi.mocked(callModel)
      .mockResolvedValueOnce({
        output: '{"winner":"A",',
        model: "gpt-5-mini",
        finishReason: "length",
        promptTokens: 10,
        completionTokens: 300,
      })
      .mockResolvedValueOnce({
        output: JSON.stringify({
          winner: "B",
          winningCriterion: "time_sensitivity",
          decisiveCriterionIndex: 2,
          reason: "B has the only immediate deadline",
        }),
        model: "gpt-5-mini",
        finishReason: "stop",
        promptTokens: 8,
        completionTokens: 35,
      });

    const result = await runStructuredPairwiseComparison(
      "A reversible administrative inconvenience",
      "A filing deadline that expires tomorrow",
    );

    expect(result).toEqual({
      winner: "B",
      winningCriterion: "time_sensitivity",
      decisiveCriterionIndex: 2,
      reason: "B has the only immediate deadline",
    });
    expect(callModel).toHaveBeenCalledTimes(2);
  });

  it("rejects a criterion-index mismatch and falls back deterministically", async () => {
    vi.mocked(callModel).mockResolvedValue({
      output: JSON.stringify({
        winner: "B",
        winningCriterion: "time_sensitivity",
        decisiveCriterionIndex: 5,
        reason: "invalid sequence",
      }),
      model: "gpt-5-mini",
      finishReason: "stop",
      promptTokens: 10,
      completionTokens: 40,
    });

    const result = await runStructuredPairwiseComparison(
      "Deadline tomorrow with a closing regulatory window",
      "A possible long-term financial upside",
    );

    expect(result.winner).toBe("A");
    expect(result.winningCriterion).toBe("time_sensitivity");
    expect(result.decisiveCriterionIndex).toBe(2);
  });

  it("recognizes full-word irreversible, foreclosure, closing-window, and bankruptcy signals", () => {
    const irreversible = compareConstraintsDeterministically(
      "The choice is irreversible and ends in foreclosure.",
      "The choice is inconvenient but reversible.",
    );
    expect(irreversible.winner).toBe("A");
    expect(irreversible.winningCriterion).toBe("non_recoverability");

    const closingWindow = compareConstraintsDeterministically(
      "The regulatory window is closing within 2 days.",
      "The application can be submitted later.",
    );
    expect(closingWindow.winner).toBe("A");
    expect(closingWindow.winningCriterion).toBe("time_sensitivity");

    const bankruptcy = compareConstraintsDeterministically(
      "The downside is bankruptcy and mortgage default.",
      "The downside is a minor administrative delay.",
    );
    expect(bankruptcy.winner).toBe("A");
    expect(bankruptcy.winningCriterion).toBe("financial_impact");
  });

  it("is stable when all criterion signals tie", () => {
    const first = compareConstraintsDeterministically("alpha", "beta");
    const second = compareConstraintsDeterministically("alpha", "beta");
    expect(first).toEqual(second);
    expect(first.winner).toBe("A");
    expect(first.winningCriterion).toBe("tie_break");
    expect(first.decisiveCriterionIndex).toBe(6);
  });
});
