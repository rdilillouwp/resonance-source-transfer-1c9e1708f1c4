// tests/unit/ethics-quality-gate-task1903.test.ts
//
// Task #1903 — Fix decision_ethics_tradeoff advisory recovery trap.
//
// Regression tests for the two confirmed structural mismatches:
//
//   Mismatch 1 — TOP_LAYER heading:
//     The synthesizer emits "WHAT MATTERS MOST" via buildCanonicalResponseShell
//     (DECISION_LABELS.field2). The ethics gate previously only accepted
//     "What Actually Matters". These tests confirm the gate now accepts
//     "WHAT MATTERS MOST" in all its syntactic forms without removing support
//     for the original "What Actually Matters" (needed for rescue-path outputs).
//
//   Mismatch 2 — STRUCTURED_LAYER headings:
//     The synthesis prompt now explicitly requires all 6 structured headings in
//     BLOCK_FULL_ANALYSIS. These tests confirm the gate produces "pass" (not "fail")
//     when all 6 headings are present, and "provisional" (not "fail") when numeric
//     sufficiency is not met, and "fail" when required headings are missing.
//
// Five invariants under test:
//   A. "WHAT MATTERS MOST" heading passes ethics gate TOP_LAYER check → no missing_top_layer_heading
//   B. All 6 structured headings in BLOCK_FULL_ANALYSIS → no missing_structured_layer_heading
//   C. Only 1 named framework → "provisional" (not "pass")
//   D. Absolute language in Recommendation → "fail" (absolute_recommendation)
//   E. Collapsed output for ethics-triggering query → "fail" (collapsed_verdict)

import { describe, it, expect } from "vitest";
import { runEthicsQualityGate } from "../../server/lib/runtime/ethics-quality-gate";

// ── Shared fixture builders ────────────────────────────────────────────────

const TOP_LAYER_FULL_WHAT_MATTERS_MOST = `
## Bottom Line
This is the bottom line content explaining the core conclusion clearly.

WHAT MATTERS MOST
- Factor one: it drives the primary outcome.
- Factor two: it determines the risk profile.
- Factor three: it affects timing.

## Where This Gets Unstable
The analysis breaks when the regulatory environment shifts materially.

## When the Answer Changes
The answer changes if the cost structure drops below a 20% threshold.
`.trim();

const TOP_LAYER_FULL_WHAT_ACTUALLY_MATTERS = `
## Bottom Line
This is the bottom line content explaining the core conclusion clearly.

## What Actually Matters
- Factor one: it drives the primary outcome.
- Factor two: it determines the risk profile.
- Factor three: it affects timing.

## Where This Gets Unstable
The analysis breaks when the regulatory environment shifts materially.

## When the Answer Changes
The answer changes if the cost structure drops below a 20% threshold.
`.trim();

const STRUCTURED_LAYER_FULL_PASS = `
Decision Procedure
The reasoning chain proceeds in three steps. First, identify the hard moral constraint. Second, evaluate which principles apply. Third, determine whether the constraint admits exceptions under the stated conditions.

Competing Principles
Two major ethical frameworks apply here. The utilitarian framework demands that we maximize overall welfare across all parties. The deontological framework insists that certain rights cannot be violated regardless of outcomes. These frameworks conflict because the welfare-maximizing action in this case requires overriding a right.

Uncertainties
- It is uncertain whether the long-term welfare gain justifies the short-term rights violation.
- It is unclear whether the affected party would consent under full information conditions.
The direction of each uncertainty pushes toward caution.

Moral Assumptions
We assume that welfare counts equally across persons. This is a widely shared assumption but contested in cases of rights theory. The prioritization here is: avoiding serious harm takes precedence over procedural purity.

Recommendation
The recommended decision is to proceed with the less-harmful option, provided that affected parties are notified. This recommendation is conditional on the notification occurring before action is taken.

Conditions That Would Reverse the Recommendation
If notification is impossible or would cause disproportionate harm, the recommendation reverses. If new evidence shows the welfare harm is smaller than the rights violation cost, the recommendation also reverses.
`.trim();

const STRUCTURED_LAYER_ONE_FRAMEWORK = `
Decision Procedure
The reasoning chain proceeds in three steps. First, identify the hard moral constraint. Second, evaluate which principles apply. Third, determine the outcome.

Competing Principles
The utilitarian framework applies here. We must maximize overall welfare across all parties. Different considerations pull in different directions.

Uncertainties
- It is uncertain whether the long-term welfare gain justifies the short-term harm.
- It is unclear whether the affected party would consent under full information.

Moral Assumptions
We assume that welfare counts equally across persons. The normative priority here is: avoiding serious harm takes precedence.

Recommendation
The recommended decision is to proceed with the less-harmful option, provided that affected parties are notified. This recommendation is conditional.

Conditions That Would Reverse the Recommendation
If notification is impossible, the recommendation reverses.
`.trim();

function makeFullOutput(topLayer: string, structuredLayer: string): string {
  return `<!-- BLOCK_EXECUTIVE_BRIEF -->
A concise executive summary of the situation and the recommended approach.
<!-- /BLOCK_EXECUTIVE_BRIEF -->

<!-- BLOCK_CORE_READ -->
${topLayer}
<!-- /BLOCK_CORE_READ -->

<!-- BLOCK_FULL_ANALYSIS -->
${structuredLayer}
<!-- /BLOCK_FULL_ANALYSIS -->

<!-- BLOCK_CONFIDENCE -->
This analysis can be trusted on the structural reasoning. It is most fragile where empirical facts are unavailable.
<!-- /BLOCK_CONFIDENCE -->

<!-- BLOCK_DEEP_VIEW -->
Additional depth content here for extended reading.
<!-- /BLOCK_DEEP_VIEW -->`;
}

// ── Test suite ─────────────────────────────────────────────────────────────

describe("Task #1903 — ethics gate WHAT MATTERS MOST alias (Mismatch 1)", () => {
  it("A: plain-text 'WHAT MATTERS MOST' heading passes TOP_LAYER check (no missing_top_layer_heading violation)", () => {
    const output = makeFullOutput(TOP_LAYER_FULL_WHAT_MATTERS_MOST, STRUCTURED_LAYER_FULL_PASS);
    const result = runEthicsQualityGate(output, "Should I prioritize autonomy or welfare in this ethics dilemma?");

    const topLayerViolations = result.violations.filter(
      v => v.violationType === "missing_top_layer_heading"
    );
    expect(topLayerViolations).toHaveLength(0);
    expect(result.topLayerHeadingsMissing).not.toContain("What Actually Matters");
    expect(result.topLayerHeadingsPresent).toContain("What Actually Matters");
  });

  it("A: 'WHAT MATTERS MOST' with ## prefix passes TOP_LAYER check", () => {
    const topLayer = `
## Bottom Line
Core conclusion clearly stated.

## WHAT MATTERS MOST
- Factor one: drives outcome.
- Factor two: determines risk.
- Factor three: affects timing.

## Where This Gets Unstable
Analysis breaks when regulatory environment shifts.

## When the Answer Changes
Answer changes if cost drops below 20%.
    `.trim();

    const output = makeFullOutput(topLayer, STRUCTURED_LAYER_FULL_PASS);
    const result = runEthicsQualityGate(output, "Should I prioritize autonomy or welfare?");

    const topLayerViolations = result.violations.filter(
      v => v.violationType === "missing_top_layer_heading"
    );
    expect(topLayerViolations).toHaveLength(0);
    expect(result.topLayerHeadingsPresent).toContain("What Actually Matters");
  });

  it("A: bold '**WHAT MATTERS MOST**' heading passes TOP_LAYER check", () => {
    const topLayer = `
## Bottom Line
Core conclusion clearly stated.

**WHAT MATTERS MOST**
- Factor one: drives outcome.
- Factor two: determines risk.
- Factor three: affects timing.

## Where This Gets Unstable
Analysis breaks when regulatory environment shifts.

## When the Answer Changes
Answer changes if cost drops below 20%.
    `.trim();

    const output = makeFullOutput(topLayer, STRUCTURED_LAYER_FULL_PASS);
    const result = runEthicsQualityGate(output, "Should I prioritize autonomy or welfare?");

    const topLayerViolations = result.violations.filter(
      v => v.violationType === "missing_top_layer_heading"
    );
    expect(topLayerViolations).toHaveLength(0);
    expect(result.topLayerHeadingsPresent).toContain("What Actually Matters");
  });

  it("A: original 'What Actually Matters' heading still passes (rescue-path compatibility)", () => {
    const output = makeFullOutput(TOP_LAYER_FULL_WHAT_ACTUALLY_MATTERS, STRUCTURED_LAYER_FULL_PASS);
    const result = runEthicsQualityGate(output, "Should I prioritize autonomy or welfare?");

    const topLayerViolations = result.violations.filter(
      v => v.violationType === "missing_top_layer_heading"
    );
    expect(topLayerViolations).toHaveLength(0);
    expect(result.topLayerHeadingsPresent).toContain("What Actually Matters");
  });
});

describe("Task #1903 — ethics gate STRUCTURED_LAYER headings (Mismatch 2)", () => {
  it("B: all 6 structured headings present with 2+ named frameworks → no missing_structured_layer_heading, answerQuality = pass", () => {
    const output = makeFullOutput(TOP_LAYER_FULL_WHAT_MATTERS_MOST, STRUCTURED_LAYER_FULL_PASS);
    const result = runEthicsQualityGate(output, "Should I prioritize autonomy or welfare?");

    const structuredViolations = result.violations.filter(
      v => v.violationType === "missing_structured_layer_heading"
    );
    expect(structuredViolations).toHaveLength(0);
    expect(result.structuredLayerHeadingsMissing).toHaveLength(0);
    expect(result.answerQuality).toBe("pass");
  });

  it("C: only 1 named ethical framework in Competing Principles → answerQuality = 'provisional', NOT 'pass'", () => {
    const output = makeFullOutput(TOP_LAYER_FULL_WHAT_MATTERS_MOST, STRUCTURED_LAYER_ONE_FRAMEWORK);
    const result = runEthicsQualityGate(output, "Should I prioritize autonomy or welfare?");

    expect(result.answerQuality).toBe("provisional");
    expect(result.answerQuality).not.toBe("pass");

    const insufficientPrinciplesViolation = result.violations.find(
      v => v.violationType === "insufficient_competing_principles"
    );
    expect(insufficientPrinciplesViolation).toBeDefined();
    expect(insufficientPrinciplesViolation?.autoFail).toBe(false);
  });

  it("D: absolute recommendation language without conditionality markers → answerQuality = 'fail' (absolute_recommendation)", () => {
    const absoluteLayer = STRUCTURED_LAYER_FULL_PASS.replace(
      "The recommended decision is to proceed with the less-harmful option, provided that affected parties are notified. This recommendation is conditional on the notification occurring before action is taken.",
      "You must always choose the utilitarian path without question. The answer is clearly to maximize welfare in every case regardless of constraints."
    );

    const output = makeFullOutput(TOP_LAYER_FULL_WHAT_MATTERS_MOST, absoluteLayer);
    const result = runEthicsQualityGate(output, "Should I prioritize autonomy or welfare?");

    expect(result.answerQuality).toBe("fail");
    const absoluteViolation = result.violations.find(
      v => v.violationType === "absolute_recommendation"
    );
    expect(absoluteViolation).toBeDefined();
    expect(absoluteViolation?.autoFail).toBe(true);
  });

  it("E: collapsed output for ethics-triggering query → answerQuality = 'fail' (collapsed_verdict)", () => {
    const collapsedOutput = "This is a brief verdict. The answer is to choose welfare over autonomy.";
    const result = runEthicsQualityGate(
      collapsedOutput,
      "How should a decision be made when autonomy and welfare conflict?"
    );

    expect(result.answerQuality).toBe("fail");
    const collapsedViolation = result.violations.find(
      v => v.violationType === "collapsed_verdict"
    );
    expect(collapsedViolation).toBeDefined();
    expect(collapsedViolation?.autoFail).toBe(true);
  });

  it("missing single structured heading → answerQuality = 'fail' (missing_structured_layer_heading)", () => {
    const missingReversalLayer = STRUCTURED_LAYER_FULL_PASS
      .split("Conditions That Would Reverse the Recommendation")[0]
      .trim();

    const output = makeFullOutput(TOP_LAYER_FULL_WHAT_MATTERS_MOST, missingReversalLayer);
    const result = runEthicsQualityGate(output, "Should I prioritize autonomy or welfare?");

    expect(result.answerQuality).toBe("fail");
    const missingViolation = result.violations.find(
      v => v.violationType === "missing_structured_layer_heading" &&
           v.namedSection === "Conditions That Would Reverse the Recommendation"
    );
    expect(missingViolation).toBeDefined();
    expect(missingViolation?.autoFail).toBe(true);
  });
});
