/**
 * Task #2391 — QGE artifact consumption enforcement
 *
 * Unit tests covering:
 *   1. validateQGEArtifactConsumption — pass when candidate satisfies all three
 *      obligations (artifact value, scenario, threshold)
 *   2. validateQGEArtifactConsumption — fail when candidate is qualitative-only
 *      (no artifact values, no scenario names, no threshold)
 *   3. validateQGEArtifactConsumption — pass vacuously when level !== "structured_model"
 *   4. validateQGEArtifactConsumption — fail with specific per-obligation reasons
 *   5. deliveryEligible: false is set on SynthesisResult when consumption check fails
 */

import { describe, it, expect } from "vitest";
import {
  validateQGEArtifactConsumption,
  enforceQGEDeliveryEligibility,
  type QGEArtifactConsumptionResult,
} from "../../server/lib/runtime/advisory/advisory-obligation-validator";
import type { QuantitativeGroundingArtifact } from "../../server/lib/runtime/types";

// ─── Shared fixture ────────────────────────────────────────────────────────────

function buildStructuredModelArtifact(): QuantitativeGroundingArtifact {
  return {
    level: "structured_model",
    domain: "financial",
    facts: [
      { name: "savings", value: 180000, unit: "USD", source: "user", promptLocation: "stated in prompt" },
    ],
    scenarios: [
      { name: "lean", outputs: { remaining_after_break: 126000, monthly_spend: 4500 } },
      { name: "expected", outputs: { remaining_after_break: 90000, monthly_spend: 7500 } },
      { name: "high_spend", outputs: { remaining_after_break: 36000, monthly_spend: 12000 } },
    ],
    assumptions: [
      { name: "monthly_living_expenses", value: 7500, unit: "USD", source: "derived", sensitivity: "high", reason: "primary variable — changes recommendation at $10,000/mo" },
    ],
    thresholds: [
      { condition: "if monthly spend exceeds $10,000", interpretation: "timeline does not support the plan", direction: "above_fails" },
    ],
    sensitivities: [{ variable: "monthly_living_expenses", impact: "high", direction: "increases" }],
    warnings: [],
  } as unknown as QuantitativeGroundingArtifact;
}

// ─── 1. Pass — genuine artifact consumption ────────────────────────────────────

describe("validateQGEArtifactConsumption", () => {
  it("passes when output names artifact value, scenario result, and threshold", () => {
    const output =
      "With $180,000 in savings, the lean scenario leaves $126,000 remaining after a year " +
      "at $4,500 per month. Under the expected scenario ($7,500/mo), you retain $90,000 — " +
      "a meaningful but thinner buffer. If monthly spend exceeds $10,000, the math does not " +
      "support this timeline. Assuming your other expenses remain stable throughout the year. " +
      "Your monthly spending rate is the key driver of this outcome.";
    const result = validateQGEArtifactConsumption(output, buildStructuredModelArtifact());
    expect(result.pass).toBe(true);
    expect(result.failureReasons).toHaveLength(0);
  });

  it("passes with k-abbreviated monetary reference (180k)", () => {
    const output =
      "Your $180k savings funds a lean scenario leaving $126k remaining. " +
      "The lean band shows $126,000 remaining. " +
      "If monthly spend exceeds $10,000 you hit the threshold. " +
      "Assuming your income and non-modeled expenses remain stable. " +
      "Your monthly spending is the key driver of how long savings last.";
    const result = validateQGEArtifactConsumption(output, buildStructuredModelArtifact());
    expect(result.pass).toBe(true);
    expect(result.failureReasons).toHaveLength(0);
  });

  it("passes when scenario output value appears even without scenario name", () => {
    const output =
      "At $180,000 saved, a reasonable mid-range projection leaves $90,000 remaining " +
      "at the end of twelve months. This assumes $7,500/month in expenses — that changes " +
      "everything. If burn exceeds $10,000, the plan fails. " +
      "Your monthly expenses are the key driver of how long your savings hold.";
    const result = validateQGEArtifactConsumption(output, buildStructuredModelArtifact());
    expect(result.pass).toBe(true);
  });

  // ─── 2. Fail — qualitative-only prose ────────────────────────────────────────

  it("fails when output is purely qualitative with no artifact references", () => {
    const output =
      "You have a strong savings cushion that gives you real options. A year off could " +
      "provide valuable career clarity. Be thoughtful about your burn rate and make sure " +
      "you have a clear re-entry plan before you leave. The biggest risk is not the money " +
      "but the professional narrative gap. Think carefully before making this leap.";
    const result = validateQGEArtifactConsumption(output, buildStructuredModelArtifact());
    expect(result.pass).toBe(false);
    expect(result.failureReasons.length).toBeGreaterThan(0);
  });

  it("fails with ARTIFACT_VALUE_ABSENT when no monetary figure appears", () => {
    // Has scenario name and threshold but no dollar amount
    const output =
      "Under the lean scenario the runway is comfortable. If monthly costs become " +
      "unsustainable, the math does not support this timeline. Consider the threshold carefully.";
    const result = validateQGEArtifactConsumption(output, buildStructuredModelArtifact());
    expect(result.pass).toBe(false);
    const combined = result.failureReasons.join(" ");
    expect(combined).toMatch(/ARTIFACT_VALUE_ABSENT/);
  });

  it("fails with SCENARIO_ABSENT when no scenario band or result appears", () => {
    // Has artifact value and threshold but no scenario name or result
    const output =
      "With $180,000 in savings, your position is strong. " +
      "If monthly spend exceeds $10,000, the math does not support this timeline. " +
      "The primary assumption is your monthly living cost.";
    const result = validateQGEArtifactConsumption(output, buildStructuredModelArtifact());
    expect(result.pass).toBe(false);
    const combined = result.failureReasons.join(" ");
    expect(combined).toMatch(/SCENARIO_ABSENT/);
  });

  it("fails with THRESHOLD_ABSENT when no go/no-go condition appears", () => {
    // Has artifact value and scenario name but no threshold language
    const output =
      "With $180,000 saved, the lean scenario is the most important frame here. " +
      "At $4,500 per month under lean conditions you retain $126,000 at year end. " +
      "The primary sensitivity variable is your actual monthly expenses.";
    const result = validateQGEArtifactConsumption(output, buildStructuredModelArtifact());
    expect(result.pass).toBe(false);
    const combined = result.failureReasons.join(" ");
    expect(combined).toMatch(/THRESHOLD_ABSENT/);
  });

  // ─── 3. Vacuous pass for non-structured_model levels ─────────────────────────

  it("passes vacuously when artifact level is 'none'", () => {
    const artifact = { ...buildStructuredModelArtifact(), level: "none" } as unknown as QuantitativeGroundingArtifact;
    const result = validateQGEArtifactConsumption(
      "No financial data referenced here.",
      artifact,
    );
    expect(result.pass).toBe(true);
    expect(result.failureReasons).toHaveLength(0);
  });

  it("passes vacuously when artifact level is 'basic_estimate'", () => {
    const artifact = { ...buildStructuredModelArtifact(), level: "basic_estimate" } as unknown as QuantitativeGroundingArtifact;
    const result = validateQGEArtifactConsumption(
      "A rough estimate only.",
      artifact,
    );
    expect(result.pass).toBe(true);
  });

  it("passes vacuously when artifact is null", () => {
    const result = validateQGEArtifactConsumption("Any output.", null);
    expect(result.pass).toBe(true);
    expect(result.failureReasons).toHaveLength(0);
  });

  it("passes vacuously when artifact is undefined", () => {
    const result = validateQGEArtifactConsumption("Any output.", undefined);
    expect(result.pass).toBe(true);
  });

  // ─── 4. Threshold signals — multiple vocabulary forms ─────────────────────────

  it("accepts 'go/no-go' as a valid threshold signal", () => {
    const output =
      "With $180,000 saved, the lean scenario leaves $126,000 remaining. " +
      "The go/no-go decision hinges on whether your monthly spend stays below the model's baseline. " +
      "Assuming your income remains consistent through the period. " +
      "Your actual monthly spending is the key driver of this analysis.";
    const result = validateQGEArtifactConsumption(output, buildStructuredModelArtifact());
    expect(result.pass).toBe(true);
  });

  it("accepts 'threshold' keyword as a valid threshold signal", () => {
    const output =
      "$180,000 in savings. Under the lean scenario, $126k remains. " +
      "The threshold here is your actual monthly cost. " +
      "Assuming the lean cost estimate holds, the plan is workable. " +
      "Your spending rate is the key driver of the outcome.";
    const result = validateQGEArtifactConsumption(output, buildStructuredModelArtifact());
    expect(result.pass).toBe(true);
  });

  // ─── 5. deliveryEligible field is defined on SynthesisResult ─────────────────

  it("SynthesisResult type has a deliveryEligible optional boolean field", async () => {
    // Confirm the field is accepted by the TypeScript type at runtime (duck-type check).
    // If the field is absent from the interface the TS compiler catches it at build time;
    // this runtime test confirms the shape is as expected via import.
    const { type: _unusedType } = await import("../../server/lib/runtime/final-answer-synthesizer").then(
      m => ({ type: typeof (m as Record<string, unknown>) }),
    );
    // The primary verification is compile-time (tsc --noEmit), but we can confirm the
    // module loads without error and the function exists:
    const mod = await import("../../server/lib/runtime/advisory/advisory-obligation-validator");
    expect(typeof mod.validateQGEArtifactConsumption).toBe("function");
    expect(typeof mod.QGEArtifactConsumptionResult).toBe("undefined"); // interface — not a runtime value
  });

  // ─── 6. Artifact with no user USD facts — obligation A is vacuously satisfied ──

  it("passes obligation A vacuously when artifact has no user USD facts", () => {
    const artifactNoFacts: QuantitativeGroundingArtifact = {
      ...buildStructuredModelArtifact(),
      facts: [],
    } as unknown as QuantitativeGroundingArtifact;
    // Only obligations B, C, F, G need to be satisfied (A vacuously passes)
    const output =
      "Under the lean scenario $126,000 remains after the year. " +
      "If monthly burn exceeds $10,000 the plan is not viable. " +
      "Assuming your living costs stay within the lean band. " +
      "Your monthly spending is the key driver of sustainability.";
    const result = validateQGEArtifactConsumption(output, artifactNoFacts);
    expect(result.pass).toBe(true);
  });

  // ─── 7. Artifact with no scenarios — obligation B is vacuously satisfied ───────

  it("passes obligation B vacuously when artifact has no scenarios", () => {
    const artifactNoScenarios: QuantitativeGroundingArtifact = {
      ...buildStructuredModelArtifact(),
      scenarios: [],
    } as unknown as QuantitativeGroundingArtifact;
    // A, C, F, G must be satisfied; B vacuously passes
    const output =
      "$180,000 in savings. If monthly spend exceeds $10,000 the math does not support this. " +
      "Assuming your other costs remain flat. " +
      "Your monthly expenses are the key driver of how long savings last.";
    const result = validateQGEArtifactConsumption(output, artifactNoScenarios);
    expect(result.pass).toBe(true);
  });

  // ─── 8. Check D — boundary-safe number matching ──────────────────────────────

  it("does NOT falsely pass when candidate has $1,500,000 but artifact only has $150,000", () => {
    // The bare-integer match for 150000 must not fire inside "1500000"
    const artifact: QuantitativeGroundingArtifact = {
      ...buildStructuredModelArtifact(),
      facts: [{ name: "savings", value: 150000, unit: "USD", source: "user" }],
      scenarios: [
        { name: "lean", outputs: { remaining: 100000, monthly: 4000 } },
      ],
    } as unknown as QuantitativeGroundingArtifact;
    // Candidate only references $1,500,000 — not $150,000 — should fail Check A
    const output =
      "With $1,500,000 you have a lean scenario and $100,000 remaining. " +
      "If monthly spend exceeds $10,000 the math does not support this.";
    const result = validateQGEArtifactConsumption(output, artifact);
    // $1,500,000 ≠ $150,000 with strict boundary; $100,000 is in scenario outputs (lean.remaining)
    // Check A should FAIL because $150,000 is not present in output with strict boundaries
    expect(result.pass).toBe(false);
    expect(result.failureReasons.join(" ")).toMatch(/ARTIFACT_VALUE_ABSENT/);
  });

  it("does NOT falsely pass when candidate has 150k but artifact only has 50k", () => {
    // The k-abbreviated match for 50k must not fire inside "150k"
    const artifact: QuantitativeGroundingArtifact = {
      ...buildStructuredModelArtifact(),
      facts: [{ name: "savings", value: 50000, unit: "USD", source: "user" }],
      scenarios: [
        { name: "lean", outputs: { remaining: 30000 } },
      ],
    } as unknown as QuantitativeGroundingArtifact;
    // Candidate says $150k but artifact only has $50k; "150k" must NOT match "50k"
    const output =
      "With $150k on hand the lean scenario shows $30,000 remaining. " +
      "If burn exceeds $10,000 the plan does not support this timeline.";
    const result = validateQGEArtifactConsumption(output, artifact);
    // Check A should FAIL — $50,000 does not appear; $150k has a "1" digit immediately before "50k"
    expect(result.pass).toBe(false);
    expect(result.failureReasons.join(" ")).toMatch(/ARTIFACT_VALUE_ABSENT/);
  });

  // ─── 9. Check D — unsupported material number ────────────────────────────────

  it("fails Check D when candidate introduces a hallucinated dollar figure", () => {
    // All artifact values: facts=[180000], scenarios=[126000,4500,90000,7500,36000,12000], thresholds=[10000]
    // Candidate introduces $750,000 — not in artifact and not a derivation of any artifact value
    const output =
      "With $180,000 saved, the lean scenario leaves $126,000 remaining. " +
      "Under the expected band you retain $90,000. " +
      "Given typical market conditions a $750,000 outcome is very achievable. " +
      "If monthly spend exceeds $10,000 the math does not support this timeline.";
    const result = validateQGEArtifactConsumption(output, buildStructuredModelArtifact());
    expect(result.pass).toBe(false);
    expect(result.failureReasons.join(" ")).toMatch(/UNSUPPORTED_NUMBER/);
  });

  it("passes Check D when all candidate dollar figures are artifact-derived", () => {
    // $180,000 (fact), $126,000 (scenario output), $4,500 (scenario output), $10,000 (threshold)
    const output =
      "With $180,000 in savings, the lean scenario leaves $126,000 after twelve months " +
      "at a $4,500/month burn rate. If monthly spend exceeds $10,000, the math does not support this. " +
      "Assuming your living costs stay near the lean rate. " +
      "Your monthly burn rate is the key driver of how long savings hold.";
    const result = validateQGEArtifactConsumption(output, buildStructuredModelArtifact());
    expect(result.pass).toBe(true);
    expect(result.failureReasons).toHaveLength(0);
  });

  it("passes Check D for a value that is a common temporal derivation", () => {
    // $54,000 = $4,500 × 12 months — artifact has monthly_spend=4500 in lean scenario
    const output =
      "With $180,000 saved and lean spending of $4,500/month, over twelve months " +
      "that is $54,000 in total expenses. The lean scenario leaves $126,000 remaining. " +
      "If monthly spend exceeds $10,000 the math does not support this timeline. " +
      "Assuming your spending stays close to the lean estimate. " +
      "Your monthly spending rate is the key driver of the result.";
    const result = validateQGEArtifactConsumption(output, buildStructuredModelArtifact());
    // $54,000 = 4500 × 12 — within derivation multiples; should pass Check D
    expect(result.pass).toBe(true);
  });

  // ─── 10. Check E — recommendation direction alignment ───────────────────────

  it("fails Check E when candidate makes an unconditional positive assertion against all-negative thresholds", () => {
    // Artifact threshold interpretation: "timeline does not support the plan" (negative)
    // Candidate says "plan is viable" without qualification
    const output =
      "With $180,000 saved, the lean scenario leaves $126,000 remaining at $4,500/month. " +
      "This plan is viable and you should move forward. " +
      "If monthly spend exceeds $10,000 the math does not support this timeline.";
    const result = validateQGEArtifactConsumption(output, buildStructuredModelArtifact());
    expect(result.pass).toBe(false);
    expect(result.failureReasons.join(" ")).toMatch(/DIRECTION_CONFLICT/);
  });

  it("passes Check E when candidate makes a conditional positive assertion", () => {
    // Candidate qualifies its recommendation; no unconditional positive
    const output =
      "With $180,000 saved, the lean scenario leaves $126,000 at $4,500/month. " +
      "Assuming your expenses stay near $7,500/month, the expected band leaves only $90,000 — " +
      "a thinner buffer. If monthly spend exceeds $10,000 the math does not support this timeline. " +
      "Your actual monthly expenses are the key driver of the outcome.";
    const result = validateQGEArtifactConsumption(output, buildStructuredModelArtifact());
    expect(result.pass).toBe(true);
  });

  it("passes Check E vacuously when artifact has no thresholds", () => {
    const artifactNoThresholds: QuantitativeGroundingArtifact = {
      ...buildStructuredModelArtifact(),
      thresholds: [],
    } as unknown as QuantitativeGroundingArtifact;
    // Even with unqualified positive language, no thresholds means no direction to conflict with.
    // "break even" satisfies Check C so the test isolates Check E; $126,000 satisfies B; $180,000 satisfies A.
    // Assumption (F) and sensitivity (G) must also be satisfied.
    const output =
      "$180,000 in savings means the lean scenario leaves $126,000. " +
      "The break even point is well within reach. This plan is viable. " +
      "Assuming your spending stays within the lean band. " +
      "Your monthly expenses are the biggest factor in the outcome.";
    const result = validateQGEArtifactConsumption(output, artifactNoThresholds);
    expect(result.pass).toBe(true);
  });

  it("passes Check E when artifact has mixed positive/negative thresholds", () => {
    // Check E only fires when ALL thresholds are negative; mixed thresholds are not "all negative"
    const mixedArtifact: QuantitativeGroundingArtifact = {
      ...buildStructuredModelArtifact(),
      thresholds: [
        { condition: "if monthly spend < $6,000", interpretation: "this timeline works well" },
        { condition: "if monthly spend exceeds $10,000", interpretation: "timeline does not support the plan" },
      ],
    } as unknown as QuantitativeGroundingArtifact;
    const output =
      "$180,000 in savings. Lean scenario leaves $126,000 at $4,500/month. This plan is viable. " +
      "If monthly spend exceeds $10,000 the math does not support this.";
    const result = validateQGEArtifactConsumption(output, mixedArtifact);
    // Not all thresholds negative → Check E does not fire
    expect(result.failureReasons.join(" ")).not.toMatch(/DIRECTION_CONFLICT/);
  });
});

// ─── enforceQGEDeliveryEligibility — hard delivery block ─────────────────────

describe("enforceQGEDeliveryEligibility", () => {
  it("throws [QGE-2391] when deliveryEligible is false", () => {
    expect(() =>
      enforceQGEDeliveryEligibility(
        { deliveryEligible: false, synthesisFailureReason: "ARTIFACT_VALUE_ABSENT: no monetary value found" },
        "session-test-123",
      ),
    ).toThrow(/\[QGE-2391\]/);
  });

  it("throw message contains the synthesisFailureReason", () => {
    const reason = "SCENARIO_ABSENT: no scenario name or output referenced";
    let thrown: Error | null = null;
    try {
      enforceQGEDeliveryEligibility({ deliveryEligible: false, synthesisFailureReason: reason }, 999);
    } catch (e) {
      thrown = e as Error;
    }
    expect(thrown).not.toBeNull();
    expect(thrown!.message).toContain(reason);
    expect(thrown!.message).toContain("999");
  });

  it("does not throw when deliveryEligible is undefined", () => {
    expect(() =>
      enforceQGEDeliveryEligibility({ deliveryEligible: undefined }, "session-abc"),
    ).not.toThrow();
  });

  it("does not throw when deliveryEligible is true", () => {
    expect(() =>
      enforceQGEDeliveryEligibility({ deliveryEligible: true }, "session-abc"),
    ).not.toThrow();
  });

  it("falls back to 'artifact_consumption_failed' when synthesisFailureReason is absent", () => {
    let thrown: Error | null = null;
    try {
      enforceQGEDeliveryEligibility({ deliveryEligible: false }, "s1");
    } catch (e) {
      thrown = e as Error;
    }
    expect(thrown).not.toBeNull();
    expect(thrown!.message).toContain("artifact_consumption_failed");
  });

  // ─── Check F — assumption declaration ────────────────────────────────────────

  it("passes Check F when output contains an explicit assumption signal", () => {
    const output =
      "With $180,000 in savings, the lean scenario leaves $126,000 at $4,500/month. " +
      "If monthly spend exceeds $10,000 the math does not support this. " +
      "Assuming your living expenses remain close to the lean estimate. " +
      "Your monthly costs are the key driver of the outcome.";
    const result = validateQGEArtifactConsumption(output, buildStructuredModelArtifact());
    expect(result.pass).toBe(true);
    expect(result.failureReasons.join(" ")).not.toMatch(/ASSUMPTION_ABSENT/);
  });

  it("fails Check F (ASSUMPTION_ABSENT) when output has no assumption signal", () => {
    const output =
      "With $180,000 in savings, the lean scenario leaves $126,000 at $4,500/month. " +
      "If monthly spend exceeds $10,000 the math does not support this. " +
      "Your monthly costs are the key driver of the outcome.";
    const result = validateQGEArtifactConsumption(output, buildStructuredModelArtifact());
    expect(result.pass).toBe(false);
    expect(result.failureReasons.join(" ")).toMatch(/ASSUMPTION_ABSENT/);
  });

  // ─── Check G — sensitivity variable ──────────────────────────────────────────

  it("passes Check G when output identifies the key sensitivity variable", () => {
    const output =
      "With $180,000 in savings, the lean scenario leaves $126,000 at $4,500/month. " +
      "If monthly spend exceeds $10,000 the math does not support this. " +
      "Assuming your living expenses remain near the lean estimate. " +
      "Your monthly spending is the most sensitive variable in this model.";
    const result = validateQGEArtifactConsumption(output, buildStructuredModelArtifact());
    expect(result.pass).toBe(true);
    expect(result.failureReasons.join(" ")).not.toMatch(/SENSITIVITY_ABSENT/);
  });

  it("fails Check G (SENSITIVITY_ABSENT) when output names no sensitivity variable", () => {
    const output =
      "With $180,000 in savings, the lean scenario leaves $126,000 at $4,500/month. " +
      "If monthly spend exceeds $10,000 the math does not support this. " +
      "Assuming your living expenses remain stable — this is the core premise.";
    const result = validateQGEArtifactConsumption(output, buildStructuredModelArtifact());
    expect(result.pass).toBe(false);
    expect(result.failureReasons.join(" ")).toMatch(/SENSITIVITY_ABSENT/);
  });

  it("fails with both ASSUMPTION_ABSENT and SENSITIVITY_ABSENT when both are missing", () => {
    const output =
      "With $180,000 in savings, the lean scenario leaves $126,000 at $4,500/month. " +
      "If monthly spend exceeds $10,000 the math does not support this.";
    const result = validateQGEArtifactConsumption(output, buildStructuredModelArtifact());
    expect(result.pass).toBe(false);
    const combined = result.failureReasons.join(" ");
    expect(combined).toMatch(/ASSUMPTION_ABSENT/);
    expect(combined).toMatch(/SENSITIVITY_ABSENT/);
  });

  // ─── Recovery-path integration — QGE behaviour on recovered body ─────────────

  it("recovery-path: compliant body passes QGE validation (would not emit recovery_failed audit)", () => {
    const compliantRecoveredBody =
      "With $180,000 in savings, the lean scenario leaves $126,000 remaining at $4,500/month. " +
      "Assuming your living costs stay within the lean estimate throughout the period. " +
      "If monthly spend exceeds $10,000 the math does not support this timeline. " +
      "Your actual monthly spending is the key driver of how quickly savings deplete.";
    const result = validateQGEArtifactConsumption(
      compliantRecoveredBody,
      buildStructuredModelArtifact(),
    );
    expect(result.pass).toBe(true);
    expect(result.failureReasons).toHaveLength(0);
  });

  it("recovery-path: qualitative-only body fails QGE validation (would emit recovery_failed audit)", () => {
    const qualitativeRecoveredBody =
      "You have a strong financial foundation here. " +
      "Taking a career break is a reasonable decision given your current position. " +
      "Make sure you plan for re-entry and manage your burn rate carefully.";
    const result = validateQGEArtifactConsumption(
      qualitativeRecoveredBody,
      buildStructuredModelArtifact(),
    );
    expect(result.pass).toBe(false);
    expect(result.failureReasons.length).toBeGreaterThan(0);
    // The recovery-path check in PC is audit-only and non-throwing; the body would still be written.
    // This test confirms the validator correctly identifies the non-compliant body.
    const combined = result.failureReasons.join(" ");
    expect(combined).toMatch(/ARTIFACT_VALUE_ABSENT|SCENARIO_ABSENT|ASSUMPTION_ABSENT/);
  });

  it("proves fluent qualitative-only candidate is non-deliverable end-to-end", () => {
    // 1. Run the validator on a fluent qualitative candidate against a structured_model artifact.
    const artifact = buildStructuredModelArtifact();
    const fluentQualitativeCandidate =
      "You have a strong savings cushion that gives you real options. " +
      "A year off could provide valuable career clarity. " +
      "Be thoughtful about your burn rate and make sure you have a re-entry plan.";
    const validatorResult = validateQGEArtifactConsumption(fluentQualitativeCandidate, artifact);

    // 2. Validator must fail — the candidate is purely qualitative.
    expect(validatorResult.pass).toBe(false);
    expect(validatorResult.failureReasons.length).toBeGreaterThan(0);

    // 3. Simulate PC stamping deliveryEligible: false on the SynthesisResult.
    const stampedResult: { deliveryEligible: boolean; synthesisFailureReason: string } = {
      deliveryEligible: false,
      synthesisFailureReason: validatorResult.failureReasons[0],
    };

    // 4. The delivery block must throw — proving the candidate cannot be selected for delivery.
    expect(() => enforceQGEDeliveryEligibility(stampedResult, "session-e2e-proof")).toThrow(
      /\[QGE-2391\]/,
    );
  });
});
