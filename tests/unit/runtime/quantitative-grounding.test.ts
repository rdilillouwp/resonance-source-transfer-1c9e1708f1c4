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
 */

import { describe, it, expect } from "vitest";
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
  it("T4: financial domain with savings produces ≥3 scenarios and ≥1 calculation", () => {
    const plan = classifyQuantitativeGrounding(
      "I have $180,000 in savings and want to take a 1-year career break. Is this feasible?",
    );
    expect(plan.level).toBe("structured_model");
    expect(plan.domain).toBe("financial");

    const artifact = runQuantitativeGroundingPhase({ prompt: plan.detectedFactNames.length > 0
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

  it("T5: level:none returns an empty artifact with no calculations or scenarios", () => {
    const plan = classifyQuantitativeGrounding("How do I improve my work-life balance?");
    expect(plan.level).toBe("none");

    const artifact = runQuantitativeGroundingPhase({
      prompt: "How do I improve my work-life balance?",
      plan,
    });

    expect(artifact.level).toBe("none");
    expect(artifact.facts).toHaveLength(0);
    expect(artifact.calculations).toHaveLength(0);
    expect(artifact.scenarios).toHaveLength(0);
    expect(artifact.assumptions).toHaveLength(0);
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
      missingInputs: ["monthly_living_expenses"],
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
