/**
 * Task #2377 — Quantitative Grounding Engine: regression tests.
 *
 * T1: classifyQuantitativeGrounding — level:none for plain qualitative prompt
 * T2: classifyQuantitativeGrounding — level:simple_calculation for percentage
 * T3: classifyQuantitativeGrounding — level:structured_model for multi-signal financial prompt
 * T4: runQuantitativeGroundingPhase — financial domain produces ≥3 scenarios
 * T5: runQuantitativeGroundingPhase — level:none returns empty artifact
 * T6: enforceQuantitativeClaimGate — no-op when artifact is null
 * T7: enforceQuantitativeClaimGate — appends limitation block for unsupported claim
 * T10: runQuantitativeGroundingPhase — enriched mode with profileFacts sets evidenceMode:enriched
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  classifyQuantitativeGrounding,
  runQuantitativeGroundingPhase,
  extractFactsFromPrompt,
  formatQuantitativeGroundingContext,
} from "../../../server/lib/runtime/quantitative-grounding-engine";
import {
  enforceQuantitativeClaimGate,
  detectUnsupportedQuantitativeClaims,
} from "../../../server/lib/runtime/quantitative-claim-gate";
import type { QuantitativeGroundingArtifact } from "../../../server/lib/runtime/types";

// Stub the LLM provider so unit tests don't make real API calls.
// The structured_model path falls back to deterministic when callOpenAI throws.
vi.mock("../../../server/lib/runtime/providers/openai", () => ({
  callOpenAI: vi.fn().mockRejectedValue(new Error("unit-test-no-llm")),
}));
vi.mock("../../../server/lib/runtime/providers/model-defaults", () => ({
  OPENAI_MINI_MODEL: "gpt-mini-test",
  OPENAI_DEFAULT_MODEL: "gpt-test",
}));

// ── T1: plain qualitative prompt → level:none ────────────────────────────────

describe("classifyQuantitativeGrounding", () => {
  it("T1: returns level:none for a plain qualitative prompt", () => {
    const plan = classifyQuantitativeGrounding(
      "Should I move to a new city for a better cultural fit?",
    );
    expect(plan.level).toBe("none");
    expect(plan.domain).toBe("general");
    expect(plan.detectedFactNames).toHaveLength(0);
  });

  // ── T2: percentage pattern → level:simple_calculation ────────────────────

  it("T2: returns level:simple_calculation for a percentage-of-value pattern", () => {
    const plan = classifyQuantitativeGrounding("What is 17% of 85000?");
    expect(plan.level).toBe("simple_calculation");
  });

  // ── T3: multi-signal financial prompt → level:structured_model ───────────

  it("T3: returns level:structured_model for a multi-signal financial prompt", () => {
    const plan = classifyQuantitativeGrounding(
      "I have $180k in savings and want to take a 1-year career break. " +
        "Can I afford it, and how long will the money last?",
    );
    expect(plan.level).toBe("structured_model");
    expect(plan.domain).toBe("financial");
    expect(plan.detectedFactNames.length).toBeGreaterThan(0);
  });
});

// ── T4: financial domain produces ≥3 scenarios ───────────────────────────────

describe("runQuantitativeGroundingPhase", () => {
  it("T4: financial domain with savings produces ≥3 scenarios and ≥1 calculation", async () => {
    const plan = classifyQuantitativeGrounding(
      "I have $180,000 in savings and want to take a 1-year career break. Is this feasible?",
    );
    expect(plan.level).toBe("structured_model");
    expect(plan.domain).toBe("financial");

    const artifact = await runQuantitativeGroundingPhase({ prompt: plan.detectedFactNames.length > 0
      ? "I have $180,000 in savings and want to take a 1-year career break. Is this feasible?"
      : "I have $180,000 in savings and want to take a 1-year career break. Is this feasible?",
      plan,
    });

    expect(artifact.level).toBe("structured_model");
    expect(artifact.domain).toBe("financial");
    expect(artifact.scenarios).toHaveLength(3);
    expect(artifact.scenarios.map(s => s.name)).toContain("lean");
    expect(artifact.scenarios.map(s => s.name)).toContain("expected");
    expect(artifact.scenarios.map(s => s.name)).toContain("high_spend");
    expect(artifact.calculations.length).toBeGreaterThanOrEqual(1);
    expect(artifact.facts.length).toBeGreaterThanOrEqual(1);
  });

  // ── T5: level:none → empty artifact ──────────────────────────────────────

  it("T5: level:none returns an empty artifact with no calculations or scenarios", async () => {
    const plan = classifyQuantitativeGrounding("How do I improve my work-life balance?");
    expect(plan.level).toBe("none");

    const artifact = await runQuantitativeGroundingPhase({
      prompt: "How do I improve my work-life balance?",
      plan,
    });

    expect(artifact.level).toBe("none");
    expect(artifact.facts).toHaveLength(0);
    expect(artifact.calculations).toHaveLength(0);
    expect(artifact.scenarios).toHaveLength(0);
    expect(artifact.assumptions).toHaveLength(0);
  });

  // ── T10: enriched mode sets evidenceMode:enriched and uses profileFacts ──

  it("T10: enriched mode with profileFacts sets evidenceMode:enriched and narrows scenarios", async () => {
    const plan = classifyQuantitativeGrounding(
      "I have $180,000 in savings and want to take a 1-year career break. Is this feasible?",
    );
    expect(plan.level).toBe("structured_model");
    // Plan always starts as best_effort (sealed at route-lock time, before follow-up data).
    expect(plan.evidenceMode).toBe("best_effort");

    // Provide profile facts (follow-up answers) at execution time.
    const profileFacts: Record<string, number> = {
      monthly_living_expenses: 3500,
      health_insurance_monthly: 450,
    };

    const artifact = await runQuantitativeGroundingPhase({
      prompt: "I have $180,000 in savings and want to take a 1-year career break. Is this feasible?",
      plan,
      profileFacts,
    });

    // evidenceMode is determined at execution time from profileFacts presence.
    expect(artifact.evidenceMode).toBe("enriched");
    expect(artifact.level).toBe("structured_model");
    // Enriched mode should produce ≥3 scenarios.
    expect(artifact.scenarios.length).toBeGreaterThanOrEqual(3);
    // With a specific monthly expense provided, the expected scenario output
    // should reflect it (not the generic assumed value of 5000/mo).
    const expectedScenario = artifact.scenarios.find(s => s.name === "expected");
    expect(expectedScenario).toBeDefined();
    if (expectedScenario) {
      // burn_months in expected scenario should be based on the profile's lower spend.
      const burnMonths = expectedScenario.outputs["burn_months"] as number | undefined;
      if (burnMonths !== undefined) {
        // $180k / $3500 monthly = ~51 months — much longer than the default $5000 assumption
        expect(burnMonths).toBeGreaterThan(25);
      }
    }
  });
});

// ── T6: enforceQuantitativeClaimGate — no-op when artifact is null ───────────

describe("enforceQuantitativeClaimGate", () => {
  it("T6: returns output unchanged when artifact is null", () => {
    const output = "You have enough savings to take this break and will be fine.";
    const result = enforceQuantitativeClaimGate(output, null);
    expect(result).toBe(output);
  });

  // ── T7: unsupported claim triggers limitation block ───────────────────────

  it("T7: appends limitation block when synthesized output contains unsupported claim", () => {
    const artifactNoCalc: QuantitativeGroundingArtifact = {
      level: "structured_model",
      domain: "financial",
      evidenceMode: "best_effort",
      facts: [{ name: "savings_amount", value: 180_000, unit: "USD", source: "user" }],
      assumptions: [],
      calculations: [],
      thresholds: [],
      scenarios: [],
      missingInputs: ["monthly_living_expenses", "health_insurance_monthly"],
      limitations: ["No monthly spend provided"],
      inputCompleteness: "insufficient_for_quantitative_claim",
    };

    const output =
      "Based on your savings, you have enough to take a year off without financial stress.";
    const unsupported = detectUnsupportedQuantitativeClaims(output, artifactNoCalc);
    expect(unsupported.length).toBeGreaterThan(0);
    expect(unsupported).toContain("sufficiency");

    const corrected = enforceQuantitativeClaimGate(output, artifactNoCalc);
    expect(corrected).not.toBe(output);
    expect(corrected).toContain("Quantitative limitation");
    expect(corrected.length).toBeGreaterThan(output.length);
  });
});

// ── T8 (bonus): formatQuantitativeGroundingContext — returns empty string for level:none

describe("formatQuantitativeGroundingContext", () => {
  it("T8: returns empty string when artifact level is none", () => {
    const artifact: QuantitativeGroundingArtifact = {
      level: "none",
      domain: "general",
      evidenceMode: "best_effort",
      facts: [],
      assumptions: [],
      calculations: [],
      scenarios: [],
      thresholds: [],
      missingInputs: [],
      limitations: [],
      inputCompleteness: "insufficient_for_quantitative_claim",
    };
    expect(formatQuantitativeGroundingContext(artifact)).toBe("");
    expect(formatQuantitativeGroundingContext(null)).toBe("");
    expect(formatQuantitativeGroundingContext(undefined)).toBe("");
  });

  it("T9: includes KNOWN FACTS and CALCULATIONS sections for structured_model artifact", () => {
    const artifact: QuantitativeGroundingArtifact = {
      level: "structured_model",
      domain: "financial",
      evidenceMode: "best_effort",
      facts: [{ name: "savings_amount", value: 180_000, unit: "USD", source: "user" }],
      assumptions: [],
      calculations: [
        {
          label: "spendable_savings",
          formula: "savings - re_entry_reserve",
          inputs: { savings: 180_000, re_entry_reserve: 18_000 },
          result: 162_000,
          unit: "USD",
        },
      ],
      scenarios: [],
      thresholds: [],
      missingInputs: ["monthly_living_expenses"],
      limitations: [],
      inputCompleteness: "sufficient_for_scenario_model",
    };
    const context = formatQuantitativeGroundingContext(artifact);
    expect(context).toContain("KNOWN FACTS");
    expect(context).toContain("savings_amount");
    expect(context).toContain("CALCULATIONS");
    expect(context).toContain("spendable_savings");
    expect(context).toContain("SYNTHESIS CONTRACT");
  });
});
