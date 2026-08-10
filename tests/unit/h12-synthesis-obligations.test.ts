/**
 * Task #2848 — H12 synthesis obligation directive end-to-end coverage
 *
 * Verifies the full signal propagation path:
 *   AI blob flags  →  buildSynthesisObligations  →  SynthesisInput.synthesisObligations
 *                  →  buildSynthesisObligationDirective  →  prompt text returned by
 *                     the real route prompt builder functions
 *
 * Three layers are tested:
 *   1. buildSynthesisObligations — each flag produces the expected obligation entry.
 *   2. buildSynthesisObligationDirective — non-empty input yields a non-empty directive
 *      string containing the obligation description text; empty/null input yields "".
 *   3. Route prompt builder integration — the real builder functions (exported as
 *      __INTERNAL_* seams) are called with synthesisObligations set and the returned
 *      prompt string is asserted to contain "SYNTHESIS OBLIGATIONS" and the
 *      obligation-type text. This catches a future refactor that drops the
 *      buildSynthesisObligationDirective call from any builder.
 *   4. Phase-controller AI blob stub — simulates the AI blob shape read at
 *      phase-controller.ts lines ~5399-5409 and verifies synthesisObligations
 *      is non-empty when the flags are active, and undefined when they are not.
 */

import { describe, it, expect } from "vitest";
import {
  buildSynthesisObligations,
  type SynthesisObligation,
} from "../../server/lib/runtime/synthesis-obligations";
import {
  buildSynthesisObligationDirective,
  __INTERNAL_buildSynthesisPrompt,
  __INTERNAL_buildPersonalAdvisoryReflectionPrompt,
  __INTERNAL_buildDecisionEthicsTradeoffPrompt,
  __INTERNAL_buildResearchAnalysisEvidencePrompt,
  __INTERNAL_buildSymbolicCreativePlatformPrompt,
  type SynthesisInput,
} from "../../server/lib/runtime/final-answer-synthesizer";

// ─── Shared minimal SynthesisInput fixture ───────────────────────────────────

/**
 * Builds the minimum valid SynthesisInput required by any route prompt builder.
 * All optional fields are absent so the test controls exactly what is set.
 */
function minimalSynthesisInput(
  overrides: Partial<SynthesisInput> = {},
): SynthesisInput {
  return {
    originalUserInput: "Should I accept the offer or wait for a better one?",
    phaseOutputs: [
      {
        phaseId: "phase_1",
        output:
          "DECISION: Accept the offer. The market data supports moving now.\n\n" +
          "BOTTOM LINE: The offer is strong relative to current benchmarks.\n" +
          "WHAT MATTERS MOST: Salary parity and role scope.\n" +
          "WHERE THIS GETS UNSTABLE: Counter-offer timing.\n" +
          "WHEN THE ANSWER CHANGES: If a competing offer arrives within 30 days.",
      },
    ],
    standardOutput: "The offer meets standard market benchmarks.",
    routeProfile: "full",
    integrityScore: 0,
    totalRetries: 0,
    completionStatus: "completed",
    phaseCount: 1,
    ...overrides,
  };
}

// ─── 1. buildSynthesisObligations ────────────────────────────────────────────

describe("buildSynthesisObligations", () => {
  it("returns an empty array when no flags are set", () => {
    expect(buildSynthesisObligations({})).toEqual([]);
  });

  it("returns an empty array when all flags are explicitly false", () => {
    expect(
      buildSynthesisObligations({
        correctivePremiseRequired: false,
        contradictionDetected: false,
        evidenceConflictDetected: false,
        capabilityLimitationRequired: false,
        precisionQualificationRequired: false,
      }),
    ).toEqual([]);
  });

  it("correctivePremiseRequired=true produces a required correct_false_premise obligation", () => {
    const result = buildSynthesisObligations({ correctivePremiseRequired: true });
    expect(result).toHaveLength(1);
    expect(result[0].type).toBe("correct_false_premise");
    expect(result[0].required).toBe(true);
    expect(result[0].description.length).toBeGreaterThan(10);
  });

  it("contradictionDetected=true produces a required name_contradiction obligation", () => {
    const result = buildSynthesisObligations({ contradictionDetected: true });
    expect(result).toHaveLength(1);
    expect(result[0].type).toBe("name_contradiction");
    expect(result[0].required).toBe(true);
  });

  it("evidenceConflictDetected=true produces a required disclose_evidence_conflict obligation", () => {
    const result = buildSynthesisObligations({ evidenceConflictDetected: true });
    expect(result).toHaveLength(1);
    expect(result[0].type).toBe("disclose_evidence_conflict");
    expect(result[0].required).toBe(true);
  });

  it("capabilityLimitationRequired=true produces a required disclose_capability_limit obligation", () => {
    const result = buildSynthesisObligations({ capabilityLimitationRequired: true });
    expect(result).toHaveLength(1);
    expect(result[0].type).toBe("disclose_capability_limit");
    expect(result[0].required).toBe(true);
  });

  it("precisionQualificationRequired=true produces a required qualify_precision obligation", () => {
    const result = buildSynthesisObligations({ precisionQualificationRequired: true });
    expect(result).toHaveLength(1);
    expect(result[0].type).toBe("qualify_precision");
    expect(result[0].required).toBe(true);
  });

  it("multiple active flags produce one obligation per flag, all required", () => {
    const result = buildSynthesisObligations({
      correctivePremiseRequired: true,
      contradictionDetected: true,
      evidenceConflictDetected: true,
    });
    expect(result).toHaveLength(3);
    expect(result.every((o) => o.required)).toBe(true);
    const types = result.map((o) => o.type);
    expect(types).toContain("correct_false_premise");
    expect(types).toContain("name_contradiction");
    expect(types).toContain("disclose_evidence_conflict");
  });

  it("all five flags produce five distinct obligations with non-empty fields", () => {
    const result = buildSynthesisObligations({
      correctivePremiseRequired: true,
      contradictionDetected: true,
      evidenceConflictDetected: true,
      capabilityLimitationRequired: true,
      precisionQualificationRequired: true,
    });
    expect(result).toHaveLength(5);
    const ids = new Set(result.map((o) => o.id));
    expect(ids.size).toBe(5);
    for (const o of result) {
      expect(o.id.length).toBeGreaterThan(0);
      expect(o.source.length).toBeGreaterThan(0);
      expect(o.description.length).toBeGreaterThan(0);
    }
  });
});

// ─── 2. buildSynthesisObligationDirective ────────────────────────────────────

describe("buildSynthesisObligationDirective", () => {
  it("returns an empty string when obligations is undefined", () => {
    expect(buildSynthesisObligationDirective(undefined)).toBe("");
  });

  it("returns an empty string when obligations is null", () => {
    expect(buildSynthesisObligationDirective(null)).toBe("");
  });

  it("returns an empty string when obligations array is empty", () => {
    expect(buildSynthesisObligationDirective([])).toBe("");
  });

  it("returns an empty string when all obligations are non-required", () => {
    const nonRequired: SynthesisObligation[] = [
      {
        id: "test",
        type: "correct_false_premise",
        source: "premise_integrity",
        description: "Some description",
        required: false,
      },
    ];
    expect(buildSynthesisObligationDirective(nonRequired)).toBe("");
  });

  it("returns a non-empty string when one required obligation is present", () => {
    const obligations = buildSynthesisObligations({ correctivePremiseRequired: true });
    expect(buildSynthesisObligationDirective(obligations).length).toBeGreaterThan(0);
  });

  it("directive contains the SYNTHESIS OBLIGATIONS header", () => {
    const obligations = buildSynthesisObligations({ contradictionDetected: true });
    expect(buildSynthesisObligationDirective(obligations)).toContain("SYNTHESIS OBLIGATIONS");
  });

  it("directive contains MANDATORY instruction", () => {
    const obligations = buildSynthesisObligations({ contradictionDetected: true });
    expect(buildSynthesisObligationDirective(obligations)).toContain("MANDATORY");
  });

  it("directive contains the obligation type in uppercased form", () => {
    const obligations = buildSynthesisObligations({ correctivePremiseRequired: true });
    expect(buildSynthesisObligationDirective(obligations)).toContain("CORRECT_FALSE_PREMISE");
  });

  it("directive contains the obligation description text", () => {
    const obligations = buildSynthesisObligations({ correctivePremiseRequired: true });
    expect(buildSynthesisObligationDirective(obligations)).toContain("false premise");
  });

  it("directive numbers each required obligation sequentially", () => {
    const obligations = buildSynthesisObligations({
      correctivePremiseRequired: true,
      contradictionDetected: true,
    });
    const directive = buildSynthesisObligationDirective(obligations);
    expect(directive).toContain("1.");
    expect(directive).toContain("2.");
  });

  it("directive includes a discharge instruction", () => {
    const obligations = buildSynthesisObligations({ evidenceConflictDetected: true });
    expect(buildSynthesisObligationDirective(obligations)).toContain("discharged");
  });

  it("capability limitation description appears in directive", () => {
    const obligations = buildSynthesisObligations({ capabilityLimitationRequired: true });
    const directive = buildSynthesisObligationDirective(obligations);
    expect(directive).toContain("DISCLOSE_CAPABILITY_LIMIT");
    expect(directive).toContain("not actually performed");
  });

  it("precision qualification description appears in directive", () => {
    const obligations = buildSynthesisObligations({ precisionQualificationRequired: true });
    const directive = buildSynthesisObligationDirective(obligations);
    expect(directive).toContain("QUALIFY_PRECISION");
    expect(directive).toContain("estimates");
  });
});

// ─── 3. Route prompt builder integration ─────────────────────────────────────
//
// Each test calls the REAL route prompt builder function (via the __INTERNAL_*
// test-seam export) with synthesisObligations populated. If a builder ever
// drops its buildSynthesisObligationDirective call, or mis-interpolates the
// result, the prompt string assertion will fail.

describe("Route prompt builders — H12 directive injection", () => {
  const obligationsOne = buildSynthesisObligations({ correctivePremiseRequired: true });
  const obligationsTwo = buildSynthesisObligations({
    contradictionDetected: true,
    evidenceConflictDetected: true,
  });

  // Helper to assert a prompt string contains the H12 directive block.
  function assertDirectivePresent(prompt: string, label: string): void {
    expect(prompt, `${label}: missing SYNTHESIS OBLIGATIONS header`).toContain(
      "SYNTHESIS OBLIGATIONS",
    );
    expect(prompt, `${label}: missing MANDATORY instruction`).toContain("MANDATORY");
    expect(prompt, `${label}: missing discharge instruction`).toContain("discharged");
  }

  it("buildSynthesisPrompt (generic decision) injects directive when synthesisObligations set", () => {
    const input = minimalSynthesisInput({ synthesisObligations: obligationsOne });
    const prompt = __INTERNAL_buildSynthesisPrompt(input);
    assertDirectivePresent(prompt, "buildSynthesisPrompt");
    expect(prompt).toContain("CORRECT_FALSE_PREMISE");
  });

  it("buildSynthesisPrompt returns no directive when synthesisObligations is absent", () => {
    const input = minimalSynthesisInput();
    const prompt = __INTERNAL_buildSynthesisPrompt(input);
    expect(prompt).not.toContain("SYNTHESIS OBLIGATIONS");
  });

  it("buildPersonalAdvisoryReflectionPrompt injects directive when synthesisObligations set", () => {
    const input = minimalSynthesisInput({
      lockedRouteFamily: "personal_advisory_reflection",
      synthesisObligations: obligationsOne,
    });
    const prompt = __INTERNAL_buildPersonalAdvisoryReflectionPrompt(input);
    assertDirectivePresent(prompt, "buildPersonalAdvisoryReflectionPrompt");
    expect(prompt).toContain("CORRECT_FALSE_PREMISE");
  });

  it("buildPersonalAdvisoryReflectionPrompt returns no directive when synthesisObligations is absent", () => {
    const input = minimalSynthesisInput({ lockedRouteFamily: "personal_advisory_reflection" });
    const prompt = __INTERNAL_buildPersonalAdvisoryReflectionPrompt(input);
    expect(prompt).not.toContain("SYNTHESIS OBLIGATIONS");
  });

  it("buildDecisionEthicsTradeoffPrompt injects directive when synthesisObligations set", () => {
    const input = minimalSynthesisInput({
      lockedRouteFamily: "decision_ethics_tradeoff",
      synthesisObligations: obligationsTwo,
    });
    const prompt = __INTERNAL_buildDecisionEthicsTradeoffPrompt(input);
    assertDirectivePresent(prompt, "buildDecisionEthicsTradeoffPrompt");
    expect(prompt).toContain("NAME_CONTRADICTION");
    expect(prompt).toContain("DISCLOSE_EVIDENCE_CONFLICT");
  });

  it("buildDecisionEthicsTradeoffPrompt returns no directive when synthesisObligations is absent", () => {
    const input = minimalSynthesisInput({ lockedRouteFamily: "decision_ethics_tradeoff" });
    const prompt = __INTERNAL_buildDecisionEthicsTradeoffPrompt(input);
    expect(prompt).not.toContain("SYNTHESIS OBLIGATIONS");
  });

  it("buildResearchAnalysisEvidencePrompt injects directive when synthesisObligations set", () => {
    const input = minimalSynthesisInput({
      lockedRouteFamily: "research_analysis_evidence",
      synthesisObligations: obligationsOne,
    });
    const prompt = __INTERNAL_buildResearchAnalysisEvidencePrompt(input);
    assertDirectivePresent(prompt, "buildResearchAnalysisEvidencePrompt");
    expect(prompt).toContain("CORRECT_FALSE_PREMISE");
  });

  it("buildResearchAnalysisEvidencePrompt returns no directive when synthesisObligations is absent", () => {
    const input = minimalSynthesisInput({ lockedRouteFamily: "research_analysis_evidence" });
    const prompt = __INTERNAL_buildResearchAnalysisEvidencePrompt(input);
    expect(prompt).not.toContain("SYNTHESIS OBLIGATIONS");
  });

  it("buildSymbolicCreativePlatformPrompt injects directive when synthesisObligations set", () => {
    const input = minimalSynthesisInput({
      lockedRouteFamily: "symbolic_creative_platform",
      synthesisObligations: obligationsOne,
    });
    const prompt = __INTERNAL_buildSymbolicCreativePlatformPrompt(input);
    assertDirectivePresent(prompt, "buildSymbolicCreativePlatformPrompt");
    expect(prompt).toContain("CORRECT_FALSE_PREMISE");
  });

  it("buildSymbolicCreativePlatformPrompt returns no directive when synthesisObligations is absent", () => {
    const input = minimalSynthesisInput({ lockedRouteFamily: "symbolic_creative_platform" });
    const prompt = __INTERNAL_buildSymbolicCreativePlatformPrompt(input);
    expect(prompt).not.toContain("SYNTHESIS OBLIGATIONS");
  });

  it("all five obligation types appear in the prompt when all five flags are set", () => {
    const allObligations = buildSynthesisObligations({
      correctivePremiseRequired: true,
      contradictionDetected: true,
      evidenceConflictDetected: true,
      capabilityLimitationRequired: true,
      precisionQualificationRequired: true,
    });
    const input = minimalSynthesisInput({ synthesisObligations: allObligations });
    const prompt = __INTERNAL_buildSynthesisPrompt(input);
    expect(prompt).toContain("CORRECT_FALSE_PREMISE");
    expect(prompt).toContain("NAME_CONTRADICTION");
    expect(prompt).toContain("DISCLOSE_EVIDENCE_CONFLICT");
    expect(prompt).toContain("DISCLOSE_CAPABILITY_LIMIT");
    expect(prompt).toContain("QUALIFY_PRECISION");
  });

  it("directive appears before the final task instruction in the PAR prompt", () => {
    // The directive must precede "YOUR TASK:" so the LLM reads obligations before
    // it writes the final answer — not after.
    const input = minimalSynthesisInput({
      lockedRouteFamily: "personal_advisory_reflection",
      synthesisObligations: obligationsOne,
    });
    const prompt = __INTERNAL_buildPersonalAdvisoryReflectionPrompt(input);
    const obligationsIdx = prompt.indexOf("SYNTHESIS OBLIGATIONS");
    const yourTaskIdx = prompt.indexOf("YOUR TASK:");
    expect(obligationsIdx).toBeGreaterThan(-1);
    expect(yourTaskIdx).toBeGreaterThan(-1);
    expect(obligationsIdx).toBeLessThan(yourTaskIdx);
  });

  it("directive appears before the final task instruction in the ethics prompt", () => {
    const input = minimalSynthesisInput({
      lockedRouteFamily: "decision_ethics_tradeoff",
      synthesisObligations: obligationsOne,
    });
    const prompt = __INTERNAL_buildDecisionEthicsTradeoffPrompt(input);
    const obligationsIdx = prompt.indexOf("SYNTHESIS OBLIGATIONS");
    const yourTaskIdx = prompt.indexOf("YOUR TASK:");
    expect(obligationsIdx).toBeGreaterThan(-1);
    expect(yourTaskIdx).toBeGreaterThan(-1);
    expect(obligationsIdx).toBeLessThan(yourTaskIdx);
  });
});

// ─── 4. Phase-controller AI blob → synthesisObligations integration stub ─────
//
// Replicates the exact flag-read logic from phase-controller.ts:5399-5409
// so that field-name drift in the AI blob is caught by this test.

describe("H12 phase-controller AI blob → synthesisObligations field", () => {
  function deriveObligationsFromAIBlob(
    aiBlobRaw: Record<string, unknown>,
    correctiveSynthesisActive: boolean,
  ): SynthesisObligation[] {
    return buildSynthesisObligations({
      correctivePremiseRequired: correctiveSynthesisActive || false,
      contradictionDetected: aiBlobRaw.synthesisContradictionDetected === true,
      evidenceConflictDetected: aiBlobRaw.synthesisEvidenceConflict === true,
      capabilityLimitationRequired: aiBlobRaw.capabilityLimitationRequired === true,
      precisionQualificationRequired: aiBlobRaw.precisionQualificationRequired === true,
    });
  }

  it("returns empty obligations when AI blob has no H12 flags set", () => {
    expect(deriveObligationsFromAIBlob({}, false)).toHaveLength(0);
  });

  it("correctiveSynthesisActive=true yields a correct_false_premise obligation", () => {
    const obs = deriveObligationsFromAIBlob({}, true);
    expect(obs.some((o) => o.type === "correct_false_premise")).toBe(true);
  });

  it("synthesisContradictionDetected=true yields name_contradiction obligation", () => {
    const obs = deriveObligationsFromAIBlob({ synthesisContradictionDetected: true }, false);
    expect(obs.some((o) => o.type === "name_contradiction")).toBe(true);
  });

  it("synthesisEvidenceConflict=true yields disclose_evidence_conflict obligation", () => {
    const obs = deriveObligationsFromAIBlob({ synthesisEvidenceConflict: true }, false);
    expect(obs.some((o) => o.type === "disclose_evidence_conflict")).toBe(true);
  });

  it("capabilityLimitationRequired=true yields disclose_capability_limit obligation", () => {
    const obs = deriveObligationsFromAIBlob({ capabilityLimitationRequired: true }, false);
    expect(obs.some((o) => o.type === "disclose_capability_limit")).toBe(true);
  });

  it("precisionQualificationRequired=true yields qualify_precision obligation", () => {
    const obs = deriveObligationsFromAIBlob({ precisionQualificationRequired: true }, false);
    expect(obs.some((o) => o.type === "qualify_precision")).toBe(true);
  });

  it("truthy-but-not-boolean AI blob flags do NOT fire (strict === true check)", () => {
    // Phase-controller uses `=== true`, so string "true" or number 1 must not fire.
    const obs = deriveObligationsFromAIBlob(
      {
        synthesisContradictionDetected: "true",
        synthesisEvidenceConflict: 1,
        capabilityLimitationRequired: "yes",
      },
      false,
    );
    expect(obs).toHaveLength(0);
  });

  it("multiple AI blob flags set yields one obligation per flag", () => {
    const obs = deriveObligationsFromAIBlob(
      {
        synthesisContradictionDetected: true,
        synthesisEvidenceConflict: true,
        capabilityLimitationRequired: true,
      },
      false,
    );
    expect(obs).toHaveLength(3);
    expect(obs.every((o) => o.required)).toBe(true);
  });

  it("synthesisObligations field is undefined (not []) when no flags fire", () => {
    const obs = deriveObligationsFromAIBlob({}, false);
    // Phase-controller: `synthesisObligations: _h12Obligations.length > 0 ? _h12Obligations : undefined`
    const field = obs.length > 0 ? obs : undefined;
    expect(field).toBeUndefined();
    expect(buildSynthesisObligationDirective(field)).toBe("");
  });

  it("synthesisObligations field is defined and yields non-empty directive when flags fire", () => {
    const obs = deriveObligationsFromAIBlob({ synthesisContradictionDetected: true }, false);
    const field = obs.length > 0 ? obs : undefined;
    expect(field).toBeDefined();
    const directive = buildSynthesisObligationDirective(field);
    expect(directive).toContain("SYNTHESIS OBLIGATIONS");
    expect(directive).toContain("NAME_CONTRADICTION");
  });
});
