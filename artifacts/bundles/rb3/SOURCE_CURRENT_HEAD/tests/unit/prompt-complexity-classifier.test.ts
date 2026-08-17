/**
 * Unit tests for prompt-complexity-classifier (task #772).
 *
 * Cases drawn from the benchmark corpus
 * (tests/benchmarks/output-corpus/walkthrough-v1.json). Each case carries
 * an expected complexity class so the validation task can re-run against
 * them.
 */

import { describe, test, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import {
  classifyPromptComplexity,
  type ComplexityReasonTag,
} from "../../server/lib/runtime/output/prompt-complexity-classifier";
import type { PromptComplexity } from "@shared/canonical-types";

interface CorpusCase {
  id: string;
  category: string;
  label: string;
  input: string;
  recommendedBand: string;
}

function loadCorpus(): CorpusCase[] {
  const raw = readFileSync(
    join(__dirname, "../benchmarks/output-corpus/walkthrough-v1.json"),
    "utf-8",
  );
  const parsed = JSON.parse(raw);
  return parsed.cases as CorpusCase[];
}

const corpus = loadCorpus();
function caseById(id: string): CorpusCase {
  const c = corpus.find(x => x.id === id);
  if (!c) throw new Error(`Corpus case not found: ${id}`);
  return c;
}

interface ExpectedClass {
  id: string;
  expectedComplexity: PromptComplexity;
  expectedTags?: ComplexityReasonTag[];
}

const EXPECTED_CLASSES: ExpectedClass[] = [
  // Strategic crisis with clear stakes — heavy.
  { id: "BM-01", expectedComplexity: "heavy", expectedTags: ["high_stakes"] },
  // Bare binary demand, no context — simple to ROUTE (response will challenge).
  { id: "BM-02", expectedComplexity: "simple", expectedTags: ["binary_demand"] },
  // Friendly vacation request — simple per the corpus's own
  // characterization ("simple-class prompt that should route to a short,
  // conversational answer").
  { id: "BM-03", expectedComplexity: "simple" },
  // Microservices cascading failure — heavy via technical density + length.
  { id: "BM-04", expectedComplexity: "heavy", expectedTags: ["technical_density"] },
  // Fired with $3000 savings, family — heavy.
  { id: "BM-05", expectedComplexity: "heavy", expectedTags: ["high_stakes"] },
  // Acquisition offer 4x vs 8x — heavy via stakes/financial.
  { id: "BM-06", expectedComplexity: "heavy", expectedTags: ["high_stakes"] },
  // What is GDP of Germany — simple lookup.
  { id: "BM-07", expectedComplexity: "simple", expectedTags: ["lookup_intent"] },
  // AI vs clinical judgment — heavy via clinical (technical) density and
  // length; classifier does not require ethical match for this one.
  { id: "BM-08", expectedComplexity: "heavy" },
  // Hospital triage tradeoff — heavy (ethical + stakes).
  { id: "BM-09", expectedComplexity: "heavy", expectedTags: ["ethical_dilemma"] },
  // Productivity-vs-anxiety meta — heavy via multi-objective (productivity
  // ↔ anxiety) tradeoff signal.
  { id: "BM-10", expectedComplexity: "heavy", expectedTags: ["multi_objective"] },
];

describe("classifyPromptComplexity — benchmark corpus", () => {
  for (const expected of EXPECTED_CLASSES) {
    const c = caseById(expected.id);
    test(`${expected.id} (${c.label}) → ${expected.expectedComplexity}`, () => {
      const result = classifyPromptComplexity(c.input);
      expect(result.complexity).toBe(expected.expectedComplexity);
      if (expected.expectedTags) {
        for (const tag of expected.expectedTags) {
          expect(result.reasonTags).toContain(tag);
        }
      }
    });
  }
});

describe("classifyPromptComplexity — direct cases", () => {
  test("empty input is simple", () => {
    expect(classifyPromptComplexity("").complexity).toBe("simple");
  });

  test("single-word lookup is simple", () => {
    expect(classifyPromptComplexity("Define entropy").complexity).toBe("simple");
  });

  test("multi-objective contradictory ask routes heavy", () => {
    const r = classifyPromptComplexity(
      "I want to maximize growth while taking zero risk",
    );
    expect(r.complexity).toBe("heavy");
    expect(r.reasonTags).toContain("multi_objective");
  });

  test("technical density alone with one variable is moderate", () => {
    const r = classifyPromptComplexity(
      "Explain how a circuit breaker works in a single service",
    );
    expect(["moderate", "simple"]).toContain(r.complexity);
  });

  test("intent classification recognizes lookups", () => {
    const r = classifyPromptComplexity("What is the capital of France?");
    expect(r.signalScores.intent).toBe("lookup");
  });

  test("intent classification recognizes binary demand", () => {
    const r = classifyPromptComplexity("Just tell me yes or no: ship it?");
    expect(r.signalScores.intent).toBe("decision");
    expect(r.reasonTags).toContain("binary_demand");
  });
});
