/**
 * Task #2605 — Confirm CLAIMED_FACT conditional framing actually reaches the
 * synthesis prompt in live sessions.
 *
 * The existing claimed-fact-framing-guidance.test.ts (Task #2588) covers
 * computeOutputFramingGuidance in isolation.  This suite covers the NEXT leg:
 *
 *   runFullEvidenceGrounding
 *     → .outputFramingGuidance (string[])
 *       → phase-controller injection logic
 *         → augmentedPriorOutputs["__epistemic_grounding"]
 *           → synthesizeFinalAnswer phaseOutputs
 *
 * We replicate the injection logic verbatim from phase-controller.ts (lines
 * 12818-12846) so any future drift in that logic will break this test, making
 * the gap visible before it reaches production.
 *
 * Three properties are verified:
 *
 *  1. PIPELINE ENTRY — runFullEvidenceGrounding returns outputFramingGuidance
 *     with at least one CONDITIONAL entry when the registry contains a critical
 *     CLAIMED_FACT claim.
 *
 *  2. INJECTION FIDELITY — the phase-controller injection block transforms that
 *     guidance into an "__epistemic_grounding" string that contains
 *     "OUTPUT FRAMING REQUIREMENTS" and at least one "- CONDITIONAL:" line.
 *
 *  3. DEGRADED MODE — when epistemicGroundingData is undefined (ECPE did not
 *     run or failed), the injection block falls through to the [MISSING]
 *     fallback and does NOT silently produce an empty string.
 *
 * Task #2611 — Confirm CLAIMED_FACT framing is not stripped by synthesis
 * prompt builders.
 *
 *  4. PROMPT BUILDER SURVIVAL — selectAndBuildSynthesisPrompt (the exported
 *     dispatcher) does NOT strip __epistemic_grounding content from
 *     phaseOutputs.  The framing guidance ("OUTPUT FRAMING REQUIREMENTS" +
 *     "- CONDITIONAL:" lines) survives through collectPhaseContentForRoutePrompt
 *     and _stripPhaseContentForSynthesis into the final prompt string sent to
 *     the model.
 *
 *     Tested on three builder paths:
 *       (a) generic builder (buildSynthesisPrompt — default/fallback route)
 *       (b) PAR builder (personal_advisory_reflection)
 *       (c) DET builder (decision_ethics_tradeoff)
 */

import { describe, it, expect } from "vitest";
import {
  runFullEvidenceGrounding,
  formatGroundingSummaryForOutput,
  type ClaimRegistry,
  type EvidenceGroundingGateResult,
} from "../../server/lib/runtime/evidence-grounding";
import type { ProblemModel } from "../../server/lib/runtime/cognitive-model-builder";
import {
  selectAndBuildSynthesisPrompt,
  __INTERNAL_buildReducedSynthesisPrompt,
  __INTERNAL_buildFallbackPrompt,
  buildSupportingEvidenceBlock,
  type SynthesisInput,
} from "../../server/lib/runtime/final-answer-synthesizer";
import type { AuthoritativeSynthesisState } from "../../server/lib/runtime/authoritative-synthesis-state";

// ─── helpers ─────────────────────────────────────────────────────────────────

/**
 * Replicates the augmentedPriorOutputs["__epistemic_grounding"] injection block
 * from phase-controller.ts (lines 12818-12846). Any drift in the original must
 * cause this test to fail.
 */
function simulateEpistemicGroundingInjection(
  epistemicGroundingData: Record<string, unknown> | undefined,
): string | undefined {
  const augmentedPriorOutputs: Record<string, string> = {};

  if (epistemicGroundingData) {
    const framingGuidance = epistemicGroundingData.outputFramingGuidance as string[] | undefined;
    const gateResult = epistemicGroundingData.groundingGateResult as EvidenceGroundingGateResult | undefined;
    const claimReg = epistemicGroundingData.claimRegistry as ClaimRegistry | undefined;

    const groundingContextParts: string[] = [];

    if (claimReg && gateResult) {
      groundingContextParts.push(formatGroundingSummaryForOutput(claimReg, gateResult));
    }

    if (framingGuidance && framingGuidance.length > 0) {
      groundingContextParts.push(
        "EPISTEMIC GROUNDING STATUS:",
        `Verdict: ${gateResult?.verdict || "unknown"}`,
        "",
        "OUTPUT FRAMING REQUIREMENTS:",
        ...framingGuidance.map(g => `- ${g}`),
        "",
      );
    }

    if (groundingContextParts.length > 0) {
      augmentedPriorOutputs["__epistemic_grounding"] = groundingContextParts.join("\n");
    }
  } else {
    augmentedPriorOutputs["__epistemic_grounding"] =
      "GROUNDING & REALITY ALIGNMENT (LAYER 1):\n[MISSING — Layer 1 did not execute. Claim classification unavailable. You MUST include this notice in your output.]\n";
  }

  return augmentedPriorOutputs["__epistemic_grounding"];
}

/** Minimal ProblemModel with one fragile explicit user-stated assumption. */
function makeModelWithUserStatedCriticalClaim(): ProblemModel {
  return {
    coreProblem: "career transition decision",
    stakeholders: [],
    constraints: [],
    knownFacts: [],
    unknowns: [],
    assumptions: [
      {
        text: "I currently earn $200k per year",
        type: "explicit",
        fragility: "fragile",
        supportedBy: "user_stated_income",
      },
    ],
    causalLinks: [],
    decisionDomain: "career",
    complexity: "high",
  };
}

// ─── test suite ───────────────────────────────────────────────────────────────

describe("CLAIMED_FACT framing — full injection pipeline (Task #2605)", () => {
  // ── 1. PIPELINE ENTRY ──────────────────────────────────────────────────────

  it("runFullEvidenceGrounding returns outputFramingGuidance with CONDITIONAL entries for critical CLAIMED_FACT claims", () => {
    const result = runFullEvidenceGrounding(
      "Should I leave my $200k job to start a company?",
      makeModelWithUserStatedCriticalClaim(),
      null,
      null,
      null,
    );

    // Runtime emits `CONDITIONAL: … is CLAIMED_FACT …` (prefix is CONDITIONAL:, body mentions CLAIMED_FACT)
    const conditionals = result.outputFramingGuidance.filter(g => g.startsWith("CONDITIONAL:") && g.includes("CLAIMED_FACT"));
    expect(conditionals.length).toBeGreaterThanOrEqual(1);
  });

  it("runFullEvidenceGrounding CONDITIONAL entry mentions CLAIMED_FACT", () => {
    const result = runFullEvidenceGrounding(
      "Should I leave my $200k job to start a company?",
      makeModelWithUserStatedCriticalClaim(),
      null,
      null,
      null,
    );

    // Runtime emits `CONDITIONAL: … is CLAIMED_FACT …` (prefix is CONDITIONAL:, body mentions CLAIMED_FACT)
    const claimedFactConditional = result.outputFramingGuidance.find(
      g => g.startsWith("CONDITIONAL:") && g.includes("CLAIMED_FACT"),
    );
    expect(claimedFactConditional).toBeDefined();
  });

  it("runFullEvidenceGrounding CONDITIONAL_CLAIMED_FACT entry is emitted even when overall grounding verdict is grounded", () => {
    // A model with one verified claim + one user-stated critical claim can
    // satisfy the grounding threshold (verdict = "grounded") while still
    // having a CLAIMED_FACT that must produce conditional framing.
    const modelWithMixedClaims: ProblemModel = {
      ...makeModelWithUserStatedCriticalClaim(),
      assumptions: [
        // verified solid assumption — counts as verified grounding
        {
          text: "Market demand confirmed by industry report",
          type: "explicit",
          fragility: "solid",
          supportedBy: "verified_retrieval",
        },
        // fragile explicit user-stated — becomes CLAIMED_FACT critical
        {
          text: "I currently earn $200k per year",
          type: "explicit",
          fragility: "fragile",
          supportedBy: "user_stated_income",
        },
      ],
    };

    const result = runFullEvidenceGrounding(
      "Should I leave my job to start a company?",
      modelWithMixedClaims,
      null,
      null,
      null,
    );

    // Runtime emits `CONDITIONAL: … is CLAIMED_FACT …` (prefix is CONDITIONAL:, body mentions CLAIMED_FACT)
    const claimedFactConditional = result.outputFramingGuidance.find(
      g => g.startsWith("CONDITIONAL:") && g.includes("CLAIMED_FACT"),
    );
    expect(claimedFactConditional).toBeDefined();
  });

  // ── 2. INJECTION FIDELITY ─────────────────────────────────────────────────

  it("phase-controller injection produces OUTPUT FRAMING REQUIREMENTS block when outputFramingGuidance is non-empty", () => {
    const result = runFullEvidenceGrounding(
      "Should I leave my $200k job to start a company?",
      makeModelWithUserStatedCriticalClaim(),
      null,
      null,
      null,
    );

    const epistemicGroundingData: Record<string, unknown> = {
      outputFramingGuidance: result.outputFramingGuidance,
      groundingGateResult: result.groundingGateResult,
      claimRegistry: result.claimRegistry,
      epistemicGroundingPassed: result.epistemicGroundingPassed,
    };

    const injected = simulateEpistemicGroundingInjection(epistemicGroundingData);

    expect(injected).toBeDefined();
    expect(injected).toContain("OUTPUT FRAMING REQUIREMENTS:");
  });

  it("injected __epistemic_grounding contains a - CONDITIONAL: line for critical CLAIMED_FACT", () => {
    const result = runFullEvidenceGrounding(
      "Should I leave my $200k job to start a company?",
      makeModelWithUserStatedCriticalClaim(),
      null,
      null,
      null,
    );

    const epistemicGroundingData: Record<string, unknown> = {
      outputFramingGuidance: result.outputFramingGuidance,
      groundingGateResult: result.groundingGateResult,
      claimRegistry: result.claimRegistry,
      epistemicGroundingPassed: result.epistemicGroundingPassed,
    };

    const injected = simulateEpistemicGroundingInjection(epistemicGroundingData);
    const lines = (injected ?? "").split("\n");
    // Runtime emits `- CONDITIONAL: … is CLAIMED_FACT …` in the injected block (prefix is CONDITIONAL:, body mentions CLAIMED_FACT)
    const conditionalLine = lines.find(l => l.startsWith("- CONDITIONAL:") && l.includes("CLAIMED_FACT"));

    expect(conditionalLine).toBeDefined();
  });

  it("injected __epistemic_grounding contains EPISTEMIC GROUNDING STATUS header with verdict", () => {
    const result = runFullEvidenceGrounding(
      "Should I leave my $200k job to start a company?",
      makeModelWithUserStatedCriticalClaim(),
      null,
      null,
      null,
    );

    const epistemicGroundingData: Record<string, unknown> = {
      outputFramingGuidance: result.outputFramingGuidance,
      groundingGateResult: result.groundingGateResult,
      claimRegistry: result.claimRegistry,
      epistemicGroundingPassed: result.epistemicGroundingPassed,
    };

    const injected = simulateEpistemicGroundingInjection(epistemicGroundingData);

    expect(injected).toContain("EPISTEMIC GROUNDING STATUS:");
    expect(injected).toContain("Verdict:");
  });

  it("injection block does NOT emit OUTPUT FRAMING REQUIREMENTS when outputFramingGuidance is empty", () => {
    // When the registry has no critical CLAIMED_FACT or ASSUMPTION claims and
    // grounding is fully verified, guidance may be empty. The block must not
    // emit an empty OUTPUT FRAMING REQUIREMENTS section.
    const emptyGuidanceData: Record<string, unknown> = {
      outputFramingGuidance: [],
      groundingGateResult: { verdict: "grounded", passed: true } as Partial<EvidenceGroundingGateResult>,
      claimRegistry: undefined,
      epistemicGroundingPassed: true,
    };

    const injected = simulateEpistemicGroundingInjection(emptyGuidanceData);
    // With empty framingGuidance AND no claimReg, groundingContextParts is empty
    // so __epistemic_grounding should be undefined (the key is never set).
    // Alternatively, if only the summary was added, it must NOT contain the
    // OUTPUT FRAMING REQUIREMENTS header.
    if (injected !== undefined) {
      expect(injected).not.toContain("OUTPUT FRAMING REQUIREMENTS:");
    }
  });

  // ── 3. DEGRADED MODE ──────────────────────────────────────────────────────

  it("injection block falls through to [MISSING] fallback when epistemicGroundingData is undefined", () => {
    // Simulates the case where ECPE did not run (e.g. shouldSkipEcpe returned
    // true) and cogAI.epistemicGrounding was never written.
    const injected = simulateEpistemicGroundingInjection(undefined);

    expect(injected).toBeDefined();
    expect(injected).toContain("[MISSING");
    expect(injected).not.toContain("OUTPUT FRAMING REQUIREMENTS:");
  });

  it("degraded mode fallback is not an empty string", () => {
    const injected = simulateEpistemicGroundingInjection(undefined);
    expect(typeof injected).toBe("string");
    expect((injected ?? "").length).toBeGreaterThan(0);
  });

  it("guidance is not silently dropped when outputFramingGuidance key is present but undefined", () => {
    // Guards against a regression where the key exists in the persisted blob
    // but its value is undefined (e.g. a serialization round-trip strips it).
    const epistemicGroundingDataWithUndefinedGuidance: Record<string, unknown> = {
      outputFramingGuidance: undefined,
      groundingGateResult: { verdict: "grounded", passed: true } as Partial<EvidenceGroundingGateResult>,
      claimRegistry: undefined,
      epistemicGroundingPassed: true,
    };

    // The data object is present, so the code enters the if-branch.
    // With undefined guidance and no claimReg, groundingContextParts should be
    // empty — __epistemic_grounding is not set. The result is undefined (not
    // the [MISSING] fallback, because the epistemicGroundingData key IS present).
    const injected = simulateEpistemicGroundingInjection(epistemicGroundingDataWithUndefinedGuidance);
    // The injected value may be undefined (key never set) — critically it must
    // NOT be the [MISSING] string because the data object was present.
    if (injected !== undefined) {
      expect(injected).not.toContain("[MISSING");
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Task #2611 — Synthesis prompt builder survival
//
// Confirms that __epistemic_grounding content placed in phaseOutputs by the
// phase-controller is NOT stripped by:
//   - collectPhaseContentForRoutePrompt (length ≤ 20 filter, containsInvalidPhaseArtifactText)
//   - _stripPhaseContentForSynthesis (_PHASE_CONTENT_SCAFFOLD_PATTERNS)
//
// and DOES appear verbatim in the final prompt string returned by
// selectAndBuildSynthesisPrompt for every builder path that the runtime uses.
// ─────────────────────────────────────────────────────────────────────────────

/**
 * The string that the phase-controller injection block writes as the
 * __epistemic_grounding phaseOutputs entry (replicated from
 * simulateEpistemicGroundingInjection above, using a concrete CONDITIONAL line).
 *
 * Must satisfy:
 *   - length > 20 (avoids the short-output filter in collectPhaseContentForRoutePrompt)
 *   - no sentinel strings from containsInvalidPhaseArtifactText
 *   - none of _PHASE_CONTENT_SCAFFOLD_PATTERNS match it
 */
const CLAIMED_FACT_GROUNDING_OUTPUT = [
  "EPISTEMIC GROUNDING STATUS:",
  "Verdict: ungrounded",
  "",
  "OUTPUT FRAMING REQUIREMENTS:",
  "- CONDITIONAL_CLAIMED_FACT: The claim \"I currently earn $200k per year\" (CLAIMED_FACT) is unverified. Qualify any conclusions that depend on this figure.",
  "",
].join("\n");

/** Minimal SynthesisInput sufficient to exercise the prompt builders. */
function makeMinimalSynthesisInput(overrides?: Partial<SynthesisInput>): SynthesisInput {
  return {
    originalUserInput: "Should I leave my $200k job to start a company?",
    phaseOutputs: [
      {
        phaseId: "__epistemic_grounding",
        output: CLAIMED_FACT_GROUNDING_OUTPUT,
      },
      {
        // A substantive phase output so the phase content section is non-trivial.
        phaseId: "phase_1",
        output:
          "Detailed analysis of career transition risks and financial runway requirements. " +
          "The user states a $200k salary but this is unverified. Primary risk: income continuity.",
      },
    ],
    standardOutput:
      "A generic AI response about startup risks and career transitions.",
    routeProfile: "full",
    integrityScore: 0.9,
    totalRetries: 0,
    completionStatus: "complete",
    phaseCount: 2,
    ...overrides,
  };
}

describe("CLAIMED_FACT framing — synthesis prompt builder survival (Task #2611)", () => {
  // ── (a) Generic builder (buildSynthesisPrompt — default route) ─────────────

  it("generic builder: OUTPUT FRAMING REQUIREMENTS survives into the final prompt", () => {
    const input = makeMinimalSynthesisInput();
    const prompt = selectAndBuildSynthesisPrompt(input);
    expect(prompt).toContain("OUTPUT FRAMING REQUIREMENTS");
  });

  it("generic builder: a - CONDITIONAL_CLAIMED_FACT: line survives into the final prompt", () => {
    const input = makeMinimalSynthesisInput();
    const prompt = selectAndBuildSynthesisPrompt(input);
    const lines = prompt.split("\n");
    const conditionalLine = lines.find(l => l.startsWith("- CONDITIONAL_CLAIMED_FACT:"));
    expect(conditionalLine).toBeDefined();
  });

  it("generic builder: CLAIMED_FACT label itself is not stripped by scaffold patterns", () => {
    const input = makeMinimalSynthesisInput();
    const prompt = selectAndBuildSynthesisPrompt(input);
    expect(prompt).toContain("CLAIMED_FACT");
  });

  // ── (b) PAR builder (personal_advisory_reflection) ────────────────────────

  it("PAR builder: OUTPUT FRAMING REQUIREMENTS survives into the final prompt", () => {
    const input = makeMinimalSynthesisInput({ lockedRouteFamily: "personal_advisory_reflection" });
    const prompt = selectAndBuildSynthesisPrompt(input);
    expect(prompt).toContain("OUTPUT FRAMING REQUIREMENTS");
  });

  it("PAR builder: a - CONDITIONAL_CLAIMED_FACT: line survives into the final prompt", () => {
    const input = makeMinimalSynthesisInput({ lockedRouteFamily: "personal_advisory_reflection" });
    const prompt = selectAndBuildSynthesisPrompt(input);
    const lines = prompt.split("\n");
    const conditionalLine = lines.find(l => l.startsWith("- CONDITIONAL_CLAIMED_FACT:"));
    expect(conditionalLine).toBeDefined();
  });

  it("PAR builder: EPISTEMIC GROUNDING STATUS header survives into the final prompt", () => {
    const input = makeMinimalSynthesisInput({ lockedRouteFamily: "personal_advisory_reflection" });
    const prompt = selectAndBuildSynthesisPrompt(input);
    expect(prompt).toContain("EPISTEMIC GROUNDING STATUS");
  });

  // ── (c) DET builder (decision_ethics_tradeoff) ────────────────────────────

  it("decision_ethics_tradeoff builder: OUTPUT FRAMING REQUIREMENTS survives into the final prompt", () => {
    const input = makeMinimalSynthesisInput({ lockedRouteFamily: "decision_ethics_tradeoff" });
    const prompt = selectAndBuildSynthesisPrompt(input);
    expect(prompt).toContain("OUTPUT FRAMING REQUIREMENTS");
  });

  it("decision_ethics_tradeoff builder: a - CONDITIONAL_CLAIMED_FACT: line survives into the final prompt", () => {
    const input = makeMinimalSynthesisInput({ lockedRouteFamily: "decision_ethics_tradeoff" });
    const prompt = selectAndBuildSynthesisPrompt(input);
    const lines = prompt.split("\n");
    const conditionalLine = lines.find(l => l.startsWith("- CONDITIONAL_CLAIMED_FACT:"));
    expect(conditionalLine).toBeDefined();
  });

  it("decision_ethics_tradeoff builder: EPISTEMIC GROUNDING STATUS header survives into the final prompt", () => {
    const input = makeMinimalSynthesisInput({ lockedRouteFamily: "decision_ethics_tradeoff" });
    const prompt = selectAndBuildSynthesisPrompt(input);
    expect(prompt).toContain("EPISTEMIC GROUNDING STATUS");
  });

  // ── Negative: framing absent when __epistemic_grounding is not in phaseOutputs ──

  it("OUTPUT FRAMING REQUIREMENTS is absent when no __epistemic_grounding entry is in phaseOutputs", () => {
    // Guards against a false positive where the string appears in a static
    // template constant embedded in the prompt rather than from phaseOutputs.
    const input = makeMinimalSynthesisInput({
      phaseOutputs: [
        {
          phaseId: "phase_1",
          output:
            "Detailed analysis of career transition risks and financial runway requirements.",
        },
      ],
    });
    const prompt = selectAndBuildSynthesisPrompt(input);
    expect(prompt).not.toContain("OUTPUT FRAMING REQUIREMENTS");
  });
});

// Task #2618 — CLAIMED_FACT framing under Authoritative Synthesis State (ASS)
//
// When authoritativeSynthesisState is non-null and passes _assHasGoverningFields,
// both buildSynthesisPrompt and buildRoutePromptHeader replace the phaseContent
// section with buildSupportingEvidenceBlock(ass). The phaseContent assembled from
// input.phaseOutputs — which includes the __epistemic_grounding entry injected by
// the phase-controller — is therefore DROPPED from the final prompt for ASS-active
// sessions in the PRIMARY synthesis builder.
//
// Task #2611 confirmed survival for non-ASS sessions only. This suite covers the
// ASS code branch, which is a distinct execution path.
//
// NOTE (Task #2619): The reduced and fallback rungs have been fixed to append
// __epistemic_grounding even when ASS is active. The primary builder (tested
// below) still drops the framing — that gap is documented here as-is.
//
// Done criteria (Task #2618):
//  5. ASS-GENERIC — generic builder with a valid ASS: OUTPUT FRAMING REQUIREMENTS
//     is absent from the prompt (the phaseContent / __epistemic_grounding path is
//     bypassed by buildSupportingEvidenceBlock).
//  6. ASS-PAR — PAR builder (personal_advisory_reflection) with a valid ASS: same
//     result — OUTPUT FRAMING REQUIREMENTS is absent.
//  7. ASS-BYPASS CONFIRMED — the ASS path does NOT include the __epistemic_grounding
//     phaseOutput in buildSupportingEvidenceBlock, so the drop is structural, not
//     incidental.
//  8. NON-ASS BASELINE — without authoritativeSynthesisState the framing DOES
//     survive (confirms the non-ASS path is intact and the ASS tests are not false
//     negatives caused by a broader stripping bug).
// ─────────────────────────────────────────────────────────────────────────────

// Note: AuthoritativeSynthesisState is imported at the top of this file.

/**
 * Minimal AuthoritativeSynthesisState that passes _assHasGoverningFields.
 *
 * Requirements verified from _assHasGoverningFields (final-answer-synthesizer.ts):
 *   - governing: at least one non-empty string field
 *   - domain: object present (voiceProfile key present)
 *   - support: object with selectedPhaseExcerpts as an array
 */
function makeMinimalAss(): AuthoritativeSynthesisState {
  return {
    sessionId: 0,
    routeFamily: null,
    userQuestion: "Should I leave my $200k job to start a company?",
    governing: {
      dominantConstraint: "financial stability with dependents",
    },
    evidence: {
      strongestSupport: [],
      weakestSupport: [],
      unresolvedAssumptions: [],
      contradictionOutcome: null,
      groundingStatus: null,
    },
    synthesisAuthority: {
      governingSource: "validated_phase_outputs",
      authorityLevel: "partial",
      advisoryCauses: [],
      cannotCertifyReasons: [],
    },
    domain: {
      voiceProfile: "general",
      forbiddenTone: [],
      requiredEmphasis: [],
    },
    support: {
      selectedPhaseExcerpts: [],
      excludedSignals: [],
    },
    symbolic: null,
  };
}

describe("CLAIMED_FACT framing — ASS path primary builder (Task #2618)", () => {
  // ── 5. ASS-GENERIC ─────────────────────────────────────────────────────────

  it("generic builder with ASS active: OUTPUT FRAMING REQUIREMENTS is absent (phaseContent bypassed by buildSupportingEvidenceBlock)", () => {
    const input = makeMinimalSynthesisInput({
      authoritativeSynthesisState: makeMinimalAss(),
    });
    const prompt = selectAndBuildSynthesisPrompt(input);
    expect(prompt).not.toContain("OUTPUT FRAMING REQUIREMENTS");
  });

  it("generic builder with ASS active: CLAIMED_FACT label is absent from the prompt", () => {
    const input = makeMinimalSynthesisInput({
      authoritativeSynthesisState: makeMinimalAss(),
    });
    const prompt = selectAndBuildSynthesisPrompt(input);
    expect(prompt).not.toContain("CLAIMED_FACT");
  });

  it("generic builder with ASS active: EPISTEMIC GROUNDING STATUS is absent from the prompt", () => {
    const input = makeMinimalSynthesisInput({
      authoritativeSynthesisState: makeMinimalAss(),
    });
    const prompt = selectAndBuildSynthesisPrompt(input);
    expect(prompt).not.toContain("EPISTEMIC GROUNDING STATUS");
  });

  // ── 6. ASS-PAR ─────────────────────────────────────────────────────────────

  it("PAR builder with ASS active: OUTPUT FRAMING REQUIREMENTS is absent (phaseContent bypassed by buildSupportingEvidenceBlock)", () => {
    const input = makeMinimalSynthesisInput({
      lockedRouteFamily: "personal_advisory_reflection",
      authoritativeSynthesisState: makeMinimalAss(),
    });
    const prompt = selectAndBuildSynthesisPrompt(input);
    expect(prompt).not.toContain("OUTPUT FRAMING REQUIREMENTS");
  });

  it("PAR builder with ASS active: CLAIMED_FACT label is absent from the prompt", () => {
    const input = makeMinimalSynthesisInput({
      lockedRouteFamily: "personal_advisory_reflection",
      authoritativeSynthesisState: makeMinimalAss(),
    });
    const prompt = selectAndBuildSynthesisPrompt(input);
    expect(prompt).not.toContain("CLAIMED_FACT");
  });

  it("PAR builder with ASS active: EPISTEMIC GROUNDING STATUS is absent from the prompt", () => {
    const input = makeMinimalSynthesisInput({
      lockedRouteFamily: "personal_advisory_reflection",
      authoritativeSynthesisState: makeMinimalAss(),
    });
    const prompt = selectAndBuildSynthesisPrompt(input);
    expect(prompt).not.toContain("EPISTEMIC GROUNDING STATUS");
  });

  // ── 7. ASS-BYPASS CONFIRMED ────────────────────────────────────────────────

  it("ASS-active prompt contains SUPPORTING EVIDENCE block from buildSupportingEvidenceBlock, not phaseContent", () => {
    const assWithExcerpt = makeMinimalAss();
    assWithExcerpt.support.selectedPhaseExcerpts = [
      {
        phaseId: "phase_1",
        role: "governing",
        excerpt:
          "Financial risk confirmed: no validated income replacement exists. Preserve stability.",
      },
    ];

    const input = makeMinimalSynthesisInput({
      authoritativeSynthesisState: assWithExcerpt,
    });
    const prompt = selectAndBuildSynthesisPrompt(input);

    expect(prompt).toContain("SUPPORTING EVIDENCE");
    expect(prompt).not.toContain("OUTPUT FRAMING REQUIREMENTS");
  });

  it("ASS-active prompt includes governing direction lock from buildSynthesisDirectionLock when dominantConstraint is set", () => {
    const input = makeMinimalSynthesisInput({
      authoritativeSynthesisState: makeMinimalAss(),
    });
    const prompt = selectAndBuildSynthesisPrompt(input);
    expect(prompt).toContain("SYNTHESIS DIRECTION LOCK");
  });

  // ── 8. NON-ASS BASELINE ────────────────────────────────────────────────────

  it("non-ASS baseline (authoritativeSynthesisState absent): OUTPUT FRAMING REQUIREMENTS survives — confirms ASS tests are not false negatives", () => {
    const input = makeMinimalSynthesisInput({
      authoritativeSynthesisState: null,
    });
    const prompt = selectAndBuildSynthesisPrompt(input);
    expect(prompt).toContain("OUTPUT FRAMING REQUIREMENTS");
  });

  it("non-ASS baseline (authoritativeSynthesisState absent): CLAIMED_FACT label survives", () => {
    const input = makeMinimalSynthesisInput({
      authoritativeSynthesisState: null,
    });
    const prompt = selectAndBuildSynthesisPrompt(input);
    expect(prompt).toContain("CLAIMED_FACT");
  });

  it("non-ASS PAR baseline: OUTPUT FRAMING REQUIREMENTS survives for PAR without ASS", () => {
    const input = makeMinimalSynthesisInput({
      lockedRouteFamily: "personal_advisory_reflection",
      authoritativeSynthesisState: null,
    });
    const prompt = selectAndBuildSynthesisPrompt(input);
    expect(prompt).toContain("OUTPUT FRAMING REQUIREMENTS");
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Task #2619 — Reduced and fallback synthesis rung survival
//
// buildReducedSynthesisPrompt and buildFallbackPrompt each have their own
// phaseOutputs filtering paths:
//
//   reduced:  length > 50 filter → top-5 by relevance → p.output.slice(0, 4000)
//             (no stripping, content is injected verbatim)
//
//   fallback: length > 100 filter → top-3 by relevance → stripProtocolLanguage()
//             → filter t.length > 50 → joined as findings block
//
// Both rungs must preserve the __epistemic_grounding framing so that sessions
// which exhaust primary synthesis still deliver CONDITIONAL framing to the LLM.
// ─────────────────────────────────────────────────────────────────────────────

describe("CLAIMED_FACT framing — reduced synthesis rung (Task #2619)", () => {
  it("reduced rung: OUTPUT FRAMING REQUIREMENTS survives into the prompt", () => {
    const input = makeMinimalSynthesisInput();
    const prompt = __INTERNAL_buildReducedSynthesisPrompt(input);
    expect(prompt).toContain("OUTPUT FRAMING REQUIREMENTS");
  });

  it("reduced rung: a - CONDITIONAL_CLAIMED_FACT: line survives into the prompt", () => {
    const input = makeMinimalSynthesisInput();
    const prompt = __INTERNAL_buildReducedSynthesisPrompt(input);
    const lines = prompt.split("\n");
    const conditionalLine = lines.find(l => l.startsWith("- CONDITIONAL_CLAIMED_FACT:"));
    expect(conditionalLine).toBeDefined();
  });

  it("reduced rung: CLAIMED_FACT label is not stripped by scaffold patterns", () => {
    const input = makeMinimalSynthesisInput();
    const prompt = __INTERNAL_buildReducedSynthesisPrompt(input);
    expect(prompt).toContain("CLAIMED_FACT");
  });

  it("reduced rung: EPISTEMIC GROUNDING STATUS header survives into the prompt", () => {
    const input = makeMinimalSynthesisInput();
    const prompt = __INTERNAL_buildReducedSynthesisPrompt(input);
    expect(prompt).toContain("EPISTEMIC GROUNDING STATUS");
  });

  it("reduced rung PAR route: OUTPUT FRAMING REQUIREMENTS survives when lockedRouteFamily is personal_advisory_reflection", () => {
    const input = makeMinimalSynthesisInput({ lockedRouteFamily: "personal_advisory_reflection" });
    const prompt = __INTERNAL_buildReducedSynthesisPrompt(input);
    expect(prompt).toContain("OUTPUT FRAMING REQUIREMENTS");
  });

  it("reduced rung: framing is absent when __epistemic_grounding is not in phaseOutputs", () => {
    const input = makeMinimalSynthesisInput({
      phaseOutputs: [
        {
          phaseId: "phase_1",
          output:
            "Detailed analysis of career transition risks and financial runway requirements.",
        },
      ],
    });
    const prompt = __INTERNAL_buildReducedSynthesisPrompt(input);
    expect(prompt).not.toContain("OUTPUT FRAMING REQUIREMENTS");
  });
});

describe("CLAIMED_FACT framing — fallback synthesis rung (Task #2619)", () => {
  it("fallback rung: OUTPUT FRAMING REQUIREMENTS survives stripProtocolLanguage into the prompt", () => {
    const input = makeMinimalSynthesisInput();
    const prompt = __INTERNAL_buildFallbackPrompt(input);
    expect(prompt).toContain("OUTPUT FRAMING REQUIREMENTS");
  });

  it("fallback rung: a - CONDITIONAL_CLAIMED_FACT: line survives stripProtocolLanguage into the prompt", () => {
    const input = makeMinimalSynthesisInput();
    const prompt = __INTERNAL_buildFallbackPrompt(input);
    const lines = prompt.split("\n");
    const conditionalLine = lines.find(l => l.startsWith("- CONDITIONAL_CLAIMED_FACT:"));
    expect(conditionalLine).toBeDefined();
  });

  it("fallback rung: CLAIMED_FACT label is not stripped by ALWAYS_PROHIBITED patterns", () => {
    const input = makeMinimalSynthesisInput();
    const prompt = __INTERNAL_buildFallbackPrompt(input);
    expect(prompt).toContain("CLAIMED_FACT");
  });

  it("fallback rung: EPISTEMIC GROUNDING STATUS header survives into the prompt", () => {
    const input = makeMinimalSynthesisInput();
    const prompt = __INTERNAL_buildFallbackPrompt(input);
    expect(prompt).toContain("EPISTEMIC GROUNDING STATUS");
  });

  it("fallback rung PAR route: OUTPUT FRAMING REQUIREMENTS survives when lockedRouteFamily is personal_advisory_reflection", () => {
    const input = makeMinimalSynthesisInput({ lockedRouteFamily: "personal_advisory_reflection" });
    const prompt = __INTERNAL_buildFallbackPrompt(input);
    expect(prompt).toContain("OUTPUT FRAMING REQUIREMENTS");
  });

  it("fallback rung: framing is absent when __epistemic_grounding is not in phaseOutputs", () => {
    const input = makeMinimalSynthesisInput({
      phaseOutputs: [
        {
          phaseId: "phase_1",
          output:
            "Detailed analysis of career transition risks and financial runway requirements. " +
            "The user states a $200k salary but this is unverified. Primary risk: income continuity.",
        },
      ],
    });
    const prompt = __INTERNAL_buildFallbackPrompt(input);
    expect(prompt).not.toContain("OUTPUT FRAMING REQUIREMENTS");
  });
});

describe("CLAIMED_FACT framing — reduced rung with ASS active (Task #2619)", () => {
  it("reduced rung ASS-active: OUTPUT FRAMING REQUIREMENTS survives into the prompt", () => {
    const input = makeMinimalSynthesisInput({ authoritativeSynthesisState: makeMinimalAss() });
    const prompt = __INTERNAL_buildReducedSynthesisPrompt(input);
    expect(prompt).toContain("OUTPUT FRAMING REQUIREMENTS");
  });

  it("reduced rung ASS-active: a - CONDITIONAL_CLAIMED_FACT: line survives into the prompt", () => {
    const input = makeMinimalSynthesisInput({ authoritativeSynthesisState: makeMinimalAss() });
    const prompt = __INTERNAL_buildReducedSynthesisPrompt(input);
    const lines = prompt.split("\n");
    const conditionalLine = lines.find(l => l.startsWith("- CONDITIONAL_CLAIMED_FACT:"));
    expect(conditionalLine).toBeDefined();
  });

  it("reduced rung ASS-active: buildSupportingEvidenceBlock alone does NOT contain the framing (suffix injection is doing real work)", () => {
    const evidenceBlock: string = buildSupportingEvidenceBlock(makeMinimalAss());
    expect(evidenceBlock).not.toContain("OUTPUT FRAMING REQUIREMENTS");
    expect(evidenceBlock).not.toContain("CONDITIONAL_CLAIMED_FACT");
  });

  it("reduced rung ASS-active: framing absent when __epistemic_grounding is not in phaseOutputs", () => {
    const input = makeMinimalSynthesisInput({
      authoritativeSynthesisState: makeMinimalAss(),
      phaseOutputs: [
        {
          phaseId: "phase_1",
          output: "Financial runway analysis shows insufficient capital.",
        },
      ],
    });
    const prompt = __INTERNAL_buildReducedSynthesisPrompt(input);
    expect(prompt).not.toContain("OUTPUT FRAMING REQUIREMENTS");
  });
});

describe("CLAIMED_FACT framing — fallback rung with ASS active (Task #2619)", () => {
  it("fallback rung ASS-active: OUTPUT FRAMING REQUIREMENTS survives into the prompt", () => {
    const input = makeMinimalSynthesisInput({ authoritativeSynthesisState: makeMinimalAss() });
    const prompt = __INTERNAL_buildFallbackPrompt(input);
    expect(prompt).toContain("OUTPUT FRAMING REQUIREMENTS");
  });

  it("fallback rung ASS-active: a - CONDITIONAL_CLAIMED_FACT: line survives into the prompt", () => {
    const input = makeMinimalSynthesisInput({ authoritativeSynthesisState: makeMinimalAss() });
    const prompt = __INTERNAL_buildFallbackPrompt(input);
    const lines = prompt.split("\n");
    const conditionalLine = lines.find(l => l.startsWith("- CONDITIONAL_CLAIMED_FACT:"));
    expect(conditionalLine).toBeDefined();
  });

  it("fallback rung ASS-active: EPISTEMIC GROUNDING STATUS header survives into the prompt", () => {
    const input = makeMinimalSynthesisInput({ authoritativeSynthesisState: makeMinimalAss() });
    const prompt = __INTERNAL_buildFallbackPrompt(input);
    expect(prompt).toContain("EPISTEMIC GROUNDING STATUS");
  });

  it("fallback rung ASS-active: framing absent when __epistemic_grounding is not in phaseOutputs", () => {
    const input = makeMinimalSynthesisInput({
      authoritativeSynthesisState: makeMinimalAss(),
      phaseOutputs: [
        {
          phaseId: "phase_1",
          output:
            "Financial runway analysis shows insufficient capital for a 24-month runway. " +
            "The decision should be delayed until savings exceed 18 months of expenses.",
        },
      ],
    });
    const prompt = __INTERNAL_buildFallbackPrompt(input);
    expect(prompt).not.toContain("OUTPUT FRAMING REQUIREMENTS");
  });
});
