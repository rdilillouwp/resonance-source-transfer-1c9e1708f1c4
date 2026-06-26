/**
 * Regression tests pinning three confirmed delivery-pipeline fixes.
 *
 * Test 1 — Task #2119: Decision-adjacent PAR prompts (relationship / cycle
 *   shape, routeProfile=personal_advisory_reflection) with null
 *   synthesizedOutput and a failed advisory recovery now deliver
 *   "advisory_recovery" instead of falling through to "withhold_message".
 *   The fix widened the non-decision PAR recovery rung entry condition to
 *   fire whenever _isParRouteForNdRecovery && establishedStrictCode !== null,
 *   not only when establishedStrictCode === "NO_DECISION_OBJECT".
 *
 * Test 2 — Task #2120: The verified-phase rescue rung strips internal
 *   assembly-scaffold headers ("### Final Delivery Assembly",
 *   "#### I. Overview of Analytical Journey", etc.) before delivering the
 *   body to the user. Analytical content must survive the strip intact.
 *
 * Test 3 — Task #2121: applyFinalLanguageSharpening resolves the route family
 *   from lockedRouteFamily when supplied (taking precedence over routeProfile),
 *   and falls back to routeProfile when lockedRouteFamily is absent. This
 *   ensures that sessions reclassified by the governor to
 *   personal_advisory_reflection receive PAR quality enforcement even when
 *   routeProfile still carries the stale pre-governor value.
 */

import { describe, it, expect, vi, afterEach } from "vitest";
import * as DecisionRecoveryModule from "../../server/lib/runtime/decision-recovery";

vi.mock("../../server/lib/admin-access-control/validators", () => ({
  validateNoAdminLeak: () => {},
  validatePublicSerializerBoundaryStrict: () => ({ valid: true, errors: [] }),
  validatePublicDecisionAllowlist: () => ({ valid: true, errors: [] }),
  AdminDataLeakDetected: class extends Error {},
  PublicSerializerBoundaryViolation: class extends Error {},
  SynthesisAdminLeakdetected: class extends Error {},
  validatePublicSerializerBoundaryDeep: () => ({ valid: true, errors: [] }),
  validateSynthesisInputGuard: () => ({ valid: true, errors: [] }),
}));

// ── Shared fixture helpers ──────────────────────────────────────────────────

/**
 * A relationship/cycle prompt that is decision-adjacent: it carries a clear
 * binary choice ("stay or leave") so detectDecisionShape finds a decision
 * shape, but it belongs to the personal_advisory_reflection route because the
 * core question is about the user's emotional experience of a recurring
 * relational pattern, not a crisp factual decision.
 */
const RELATIONSHIP_CYCLE_PROMPT =
  "My partner keeps cycling between warmth and emotional withdrawal — " +
  "sometimes loving and connected, then suddenly cold and distant for weeks. " +
  "This has happened five times in the past year and I can't tell whether it's " +
  "something I should try to work through or whether I should finally walk away. " +
  "Should I stay in this relationship or leave?";

// ── Block 1 — Task #2119: decision-adjacent PAR recovery rung ──────────────

describe("Task #2119 — decision-adjacent PAR prompt delivers advisory_recovery", () => {
  function buildParamsWithNullSynth(overrides: Record<string, unknown> = {}) {
    return {
      sessionId: 2119001,
      userInput: RELATIONSHIP_CYCLE_PROMPT,
      synthesizedOutput: null,
      standardOutput: null,
      publicDecisionOutput: null,
      lastVerifiedPhaseOutput: null,
      routeProfile: "personal_advisory_reflection",
      safetyBlocked: false,
      structurallyIncoherent: false,
      subjectMissingBeyondRecovery: false,
      isAnswerable: true,
      isLegacyContext: false,
      featureFlags: {
        advisoryRecoveryV2: true,
        synthesisNormalizationV1: false,
        provisionalBaselineEnabled: false,
      },
      ...overrides,
    };
  }

  it("delivers advisory_recovery (not withhold_message) for a relationship/cycle prompt with null synthesizedOutput", async () => {
    const { resolveFinalPublicAnswer } = await import(
      "../../server/lib/runtime/final-answer-resolver"
    );
    const result = resolveFinalPublicAnswer(buildParamsWithNullSynth());
    expect(result.finalPublicAnswerSource).toBe("advisory_recovery");
    expect(result.resolvedOutputStatus).toBe("delivered");
    expect(result.finalPublicAnswer).toBeTruthy();
    expect((result.finalPublicAnswer ?? "").length).toBeGreaterThan(0);
  });

  it("source is never withhold_message for a PAR route with null synthesizedOutput", async () => {
    const { resolveFinalPublicAnswer } = await import(
      "../../server/lib/runtime/final-answer-resolver"
    );
    const result = resolveFinalPublicAnswer(buildParamsWithNullSynth());
    expect(result.finalPublicAnswerSource).not.toBe("withhold_message");
  });

  it("lockedRouteFamily=personal_advisory_reflection also triggers advisory_recovery when routeProfile differs", async () => {
    const { resolveFinalPublicAnswer } = await import(
      "../../server/lib/runtime/final-answer-resolver"
    );
    const result = resolveFinalPublicAnswer(
      buildParamsWithNullSynth({
        routeProfile: "general",
        lockedRouteFamily: "personal_advisory_reflection",
      }),
    );
    expect(result.finalPublicAnswerSource).toBe("advisory_recovery");
    expect(result.resolvedOutputStatus).toBe("delivered");
  });

  it("safetyBlocked=true still blocks advisory_recovery — guard invariants unchanged", async () => {
    const { resolveFinalPublicAnswer } = await import(
      "../../server/lib/runtime/final-answer-resolver"
    );
    const result = resolveFinalPublicAnswer(
      buildParamsWithNullSynth({ safetyBlocked: true }),
    );
    expect(result.resolvedOutputStatus).toBe("withheld");
    expect(result.finalPublicAnswerSource).not.toBe("advisory_recovery");
  });

  it("structurallyIncoherent=true still blocks advisory_recovery — guard invariants unchanged", async () => {
    const { resolveFinalPublicAnswer } = await import(
      "../../server/lib/runtime/final-answer-resolver"
    );
    const result = resolveFinalPublicAnswer(
      buildParamsWithNullSynth({ structurallyIncoherent: true }),
    );
    expect(result.resolvedOutputStatus).toBe("withheld");
    expect(result.finalPublicAnswerSource).not.toBe("advisory_recovery");
  });

  it("subjectMissingBeyondRecovery=true still blocks non-decision advisory rung — guard invariants unchanged", async () => {
    const { resolveFinalPublicAnswer } = await import(
      "../../server/lib/runtime/final-answer-resolver"
    );
    const result = resolveFinalPublicAnswer(
      buildParamsWithNullSynth({ subjectMissingBeyondRecovery: true }),
    );
    expect(result.resolvedOutputStatus).toBe("withheld");
    expect(result.finalPublicAnswerSource).not.toBe("advisory_recovery");
  });
});

// ── Block 1b — Task #2119: widened entry condition pin (forced failure path) ─
//
// The original Task #1929 non-decision PAR rung only fired when
// tryAdvisoryRecovery returned establishedStrictCode === "NO_DECISION_OBJECT".
// Task #2119 widened the condition to also fire when
//   (_isParRouteForNdRecovery && recovery.establishedStrictCode !== null)
// This covers decision-adjacent prompts (detectDecisionShape = true) where
// recoverDecisionUnderUncertainty cannot build a valid advisory artifact and
// tryAdvisoryRecovery returns a non-null strict code (e.g. STRUCTURAL_INCOHERENCE
// after two validation failures).
//
// This test pins that exact failure path by mocking recoverDecisionUnderUncertainty
// to always throw DecisionRecoveryValidationError, forcing tryAdvisoryRecovery to
// return establishedStrictCode="STRUCTURAL_INCOHERENCE" even though
// params.structurallyIncoherent=false. The widened condition then fires the
// non-decision PAR rung, which delivers via buildNonDecisionPersonalAdvisoryBody.
// The distinguishing signal is resolverReasons containing "non_decision_advisory_recovery".

describe("Task #2119 — widened PAR entry condition (forced failure path)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("delivers advisory_recovery via non_decision_advisory_recovery rung when tryAdvisoryRecovery fails with STRUCTURAL_INCOHERENCE", async () => {
    const { resolveFinalPublicAnswer } = await import(
      "../../server/lib/runtime/final-answer-resolver"
    );

    vi.spyOn(DecisionRecoveryModule, "recoverDecisionUnderUncertainty").mockImplementation(
      () => {
        throw new DecisionRecoveryModule.DecisionRecoveryValidationError(
          "test: forced validation failure to pin Task #2119",
          ["decisionDrivers"],
        );
      },
    );

    const result = resolveFinalPublicAnswer({
      sessionId: 2119901,
      userInput: RELATIONSHIP_CYCLE_PROMPT,
      synthesizedOutput: null,
      standardOutput: null,
      publicDecisionOutput: null,
      lastVerifiedPhaseOutput: null,
      routeProfile: "personal_advisory_reflection",
      safetyBlocked: false,
      structurallyIncoherent: false,
      subjectMissingBeyondRecovery: false,
      isAnswerable: true,
      isLegacyContext: false,
      featureFlags: {
        advisoryRecoveryV2: true,
        synthesisNormalizationV1: false,
        provisionalBaselineEnabled: false,
      },
    });

    expect(result.finalPublicAnswerSource).toBe("advisory_recovery");
    expect(result.resolvedOutputStatus).toBe("delivered");
    // The resolver reason must identify the non-decision rung, not the standard
    // advisory_recovery path. This is the distinguishing observable that pins the
    // Task #2119 widened condition (_isParRouteForNdRecovery && establishedStrictCode !== null).
    const reasons = result.resolverReasons ?? [];
    expect(
      reasons.some((r) => r.includes("non_decision_advisory_recovery")),
    ).toBe(true);
  });

  it("without Task #2119 widened condition (non-PAR route): non_decision rung does not fire when tryAdvisoryRecovery fails", async () => {
    const { resolveFinalPublicAnswer } = await import(
      "../../server/lib/runtime/final-answer-resolver"
    );

    vi.spyOn(DecisionRecoveryModule, "recoverDecisionUnderUncertainty").mockImplementation(
      () => {
        throw new DecisionRecoveryModule.DecisionRecoveryValidationError(
          "test: forced validation failure",
          ["decisionDrivers"],
        );
      },
    );

    const result = resolveFinalPublicAnswer({
      sessionId: 2119902,
      userInput: RELATIONSHIP_CYCLE_PROMPT,
      synthesizedOutput: null,
      standardOutput: null,
      publicDecisionOutput: null,
      lastVerifiedPhaseOutput: null,
      routeProfile: "general",
      safetyBlocked: false,
      structurallyIncoherent: false,
      subjectMissingBeyondRecovery: false,
      isAnswerable: true,
      isLegacyContext: false,
    });

    // Non-PAR route: the non-decision advisory rung must NOT fire.
    // resolverReasons must not contain the non_decision_advisory_recovery signal.
    const reasons = result.resolverReasons ?? [];
    expect(
      reasons.some((r) => r.includes("non_decision_advisory_recovery")),
    ).toBe(false);
    // The result is withheld (normal withhold path, not advisory_recovery via the rung).
    expect(result.resolvedOutputStatus).toBe("withheld");
  });
});

// ── Block 2 — Task #2120: internal assembly-header stripping ───────────────

describe("Task #2120 — verified-phase body strips internal assembly headers", () => {
  const ANALYTICAL_CONTENT_MARKER =
    "The evidence review examined the supplier across four reliability dimensions.";

  const BODY_WITH_ASSEMBLY_HEADERS = [
    "### Final Delivery Assembly",
    "",
    "#### I. Overview of Analytical Journey",
    "",
    "The session processed twelve distinct information sources and produced a",
    "structured synthesis covering market risk, counterparty exposure, and",
    "operational continuity constraints.",
    "",
    "#### II. Organized Categories of Analysis",
    "",
    ANALYTICAL_CONTENT_MARKER,
    "All four checks passed. Proceed with the contract on the proposed terms.",
    "",
    "What would change this recommendation: a documented deterioration in the",
    "supplier's trailing-90-day incident rate above the contractually agreed",
    "ceiling, or a credit downgrade of more than two notches.",
    "",
    "#### III. Analytical Conclusions",
    "",
    "The analytical posture supports acceptance under current conditions.",
    "",
    "#### IV. Unresolved Items",
    "",
    "None identified during this session.",
    "",
    "#### V. Confirmed Completeness and Session Closure",
    "",
    "All required phases completed.",
  ].join("\n");

  it("strips '### Final Delivery Assembly' header from delivered verified-phase body", async () => {
    const { resolveFinalPublicAnswer } = await import(
      "../../server/lib/runtime/final-answer-resolver"
    );
    const result = resolveFinalPublicAnswer({
      sessionId: 2120001,
      synthesizedOutput: null,
      publicDecisionOutput: null,
      userInput: "Should I proceed with the vendor contract under the proposed terms?",
      routeProfile: "decision_clear_action",
      confidenceBand: "MODERATE",
      safetyBlocked: false,
      structurallyIncoherent: false,
      strictWithholdReasonCode: null,
      lastVerifiedPhaseOutput: BODY_WITH_ASSEMBLY_HEADERS,
    });
    expect(result.finalPublicAnswerSource).toBe("verified_phase_output");
    expect(result.finalPublicAnswer ?? "").not.toMatch(/###\s*Final\s+Delivery\s+Assembly/i);
  });

  it("strips '#### I. Overview of Analytical Journey' header from delivered verified-phase body", async () => {
    const { resolveFinalPublicAnswer } = await import(
      "../../server/lib/runtime/final-answer-resolver"
    );
    const result = resolveFinalPublicAnswer({
      sessionId: 2120002,
      synthesizedOutput: null,
      publicDecisionOutput: null,
      userInput: "Should I proceed with the vendor contract under the proposed terms?",
      routeProfile: "decision_clear_action",
      confidenceBand: "MODERATE",
      safetyBlocked: false,
      structurallyIncoherent: false,
      strictWithholdReasonCode: null,
      lastVerifiedPhaseOutput: BODY_WITH_ASSEMBLY_HEADERS,
    });
    expect(result.finalPublicAnswerSource).toBe("verified_phase_output");
    expect(result.finalPublicAnswer ?? "").not.toMatch(
      /#{1,6}\s*(?:[IVXLCDM]+\.\s+)?Overview\s+of\s+Analytical\s+Journey/i,
    );
  });

  it("preserves analytical content after header stripping", async () => {
    const { resolveFinalPublicAnswer } = await import(
      "../../server/lib/runtime/final-answer-resolver"
    );
    const result = resolveFinalPublicAnswer({
      sessionId: 2120003,
      synthesizedOutput: null,
      publicDecisionOutput: null,
      userInput: "Should I proceed with the vendor contract under the proposed terms?",
      routeProfile: "decision_clear_action",
      confidenceBand: "MODERATE",
      safetyBlocked: false,
      structurallyIncoherent: false,
      strictWithholdReasonCode: null,
      lastVerifiedPhaseOutput: BODY_WITH_ASSEMBLY_HEADERS,
    });
    expect(result.finalPublicAnswerSource).toBe("verified_phase_output");
    expect(result.finalPublicAnswer ?? "").toContain(ANALYTICAL_CONTENT_MARKER);
    expect(result.finalPublicAnswer ?? "").toContain(
      "What would change this recommendation",
    );
  });

  it("strips all six recognised assembly-scaffold header variants", async () => {
    const { resolveFinalPublicAnswer } = await import(
      "../../server/lib/runtime/final-answer-resolver"
    );
    const result = resolveFinalPublicAnswer({
      sessionId: 2120004,
      synthesizedOutput: null,
      publicDecisionOutput: null,
      userInput: "Should I proceed with the vendor contract under the proposed terms?",
      routeProfile: "decision_clear_action",
      confidenceBand: "MODERATE",
      safetyBlocked: false,
      structurallyIncoherent: false,
      strictWithholdReasonCode: null,
      lastVerifiedPhaseOutput: BODY_WITH_ASSEMBLY_HEADERS,
    });
    const answer = result.finalPublicAnswer ?? "";
    expect(answer).not.toMatch(/Final\s+Delivery\s+Assembly/i);
    expect(answer).not.toMatch(/Overview\s+of\s+Analytical\s+Journey/i);
    expect(answer).not.toMatch(/Organized\s+Categories\s+of\s+Analysis/i);
    expect(answer).not.toMatch(/Analytical\s+Conclusions/i);
    expect(answer).not.toMatch(/Unresolved\s+Items/i);
    expect(answer).not.toMatch(/Confirmed\s+Completeness\s+and\s+Session\s+Closure/i);
  });

  it("body without assembly headers is delivered unchanged — stripping is idempotent", async () => {
    const { resolveFinalPublicAnswer } = await import(
      "../../server/lib/runtime/final-answer-resolver"
    );
    const CLEAN_BODY = [
      "The vendor cleared all four reliability checks and the pricing benchmarks.",
      "",
      "Recommendation: proceed with the contract on Friday.",
      "",
      "What would change this: a credit downgrade of more than two notches prior to signing.",
    ].join("\n");

    const result = resolveFinalPublicAnswer({
      sessionId: 2120005,
      synthesizedOutput: null,
      publicDecisionOutput: null,
      userInput: "Should I sign this vendor contract?",
      routeProfile: "decision_clear_action",
      confidenceBand: "MODERATE",
      safetyBlocked: false,
      structurallyIncoherent: false,
      strictWithholdReasonCode: null,
      lastVerifiedPhaseOutput: CLEAN_BODY,
    });
    expect(result.finalPublicAnswerSource).toBe("verified_phase_output");
    expect(result.finalPublicAnswer?.trim()).toBe(CLEAN_BODY.trim());
  });
});

// ── Block 3 — Task #2121: lockedRouteFamily takes precedence in sharpening ─

describe("Task #2121 — applyFinalLanguageSharpening resolves family from lockedRouteFamily", () => {
  const PAR = "personal_advisory_reflection";

  const ADVISORY_OUTPUT = `## What This Is Really About

You are navigating a situation where the relationship pattern keeps repeating
without resolution, and the question of whether to stay or go has become
genuinely hard to answer from the inside.

## Where This Gets Complicated

Cycle patterns create a kind of perceptual distortion — the highs feel like
evidence that connection is possible; the withdrawals feel like your fault.
Neither reading is fully accurate.

## What You Might Be Overlooking

The question is not only whether to stay or leave but whether the cycle itself
can change. That requires honest data about whether your partner has ever
acknowledged the pattern and taken steps to address it.

## What To Weigh Up

If the warmth phases are genuinely nourishing and the withdrawals are time-limited
and non-punitive, that is a different situation than if the cold phases are
prolonged or used to regulate your behaviour.

## Where This Leaves You

You do not have to decide today. But you do need a clear-eyed view of the pattern
before any decision you make will hold.`;

  it("resolves to personal_advisory family when lockedRouteFamily=PAR and routeProfile=null", async () => {
    const { applyFinalLanguageSharpening } = await import(
      "../../server/lib/runtime/final-language-sharpening"
    );
    const result = applyFinalLanguageSharpening({
      output: ADVISORY_OUTPUT,
      routeProfile: null,
      lockedRouteFamily: PAR,
      sessionId: 2121001,
      isHighStakesPrompt: false,
    });
    expect(result.diagnostics.routeFamily).toBe("personal_advisory");
  });

  it("resolves to personal_advisory family when routeProfile=PAR and lockedRouteFamily=null (fallback path)", async () => {
    const { applyFinalLanguageSharpening } = await import(
      "../../server/lib/runtime/final-language-sharpening"
    );
    const result = applyFinalLanguageSharpening({
      output: ADVISORY_OUTPUT,
      routeProfile: PAR,
      lockedRouteFamily: null,
      sessionId: 2121002,
      isHighStakesPrompt: false,
    });
    expect(result.diagnostics.routeFamily).toBe("personal_advisory");
  });

  it("lockedRouteFamily=PAR overrides a stale routeProfile (e.g. decision_clear_action)", async () => {
    const { applyFinalLanguageSharpening } = await import(
      "../../server/lib/runtime/final-language-sharpening"
    );
    const result = applyFinalLanguageSharpening({
      output: ADVISORY_OUTPUT,
      routeProfile: "decision_clear_action",
      lockedRouteFamily: PAR,
      sessionId: 2121003,
      isHighStakesPrompt: false,
    });
    expect(result.diagnostics.routeFamily).toBe("personal_advisory");
  });

  it("lockedRouteFamily=PAR and routeProfile=null produces the same family as routeProfile=PAR and lockedRouteFamily=null", async () => {
    const { applyFinalLanguageSharpening } = await import(
      "../../server/lib/runtime/final-language-sharpening"
    );
    const withLockedFamily = applyFinalLanguageSharpening({
      output: ADVISORY_OUTPUT,
      routeProfile: null,
      lockedRouteFamily: PAR,
      sessionId: 2121004,
    });
    const withRouteProfile = applyFinalLanguageSharpening({
      output: ADVISORY_OUTPUT,
      routeProfile: PAR,
      lockedRouteFamily: null,
      sessionId: 2121005,
    });
    expect(withLockedFamily.diagnostics.routeFamily).toBe(
      withRouteProfile.diagnostics.routeFamily,
    );
  });

  it("without lockedRouteFamily, routeProfile=null resolves to general (pre-fix fallback)", async () => {
    const { resolveRouteFamily } = await import(
      "../../server/lib/runtime/final-language-sharpening"
    );
    expect(resolveRouteFamily(null)).toBe("general");
    expect(resolveRouteFamily(undefined)).toBe("general");
  });

  it("with lockedRouteFamily=PAR, null routeProfile resolves to personal_advisory via resolveRouteFamily", async () => {
    const { resolveRouteFamily } = await import(
      "../../server/lib/runtime/final-language-sharpening"
    );
    const effective = null ?? PAR;
    expect(resolveRouteFamily(effective)).toBe("personal_advisory");
  });

  it("output is non-empty string for both lockedRouteFamily and routeProfile PAR paths", async () => {
    const { applyFinalLanguageSharpening } = await import(
      "../../server/lib/runtime/final-language-sharpening"
    );
    for (const params of [
      { routeProfile: null as null, lockedRouteFamily: PAR },
      { routeProfile: PAR, lockedRouteFamily: null as null },
    ]) {
      const result = applyFinalLanguageSharpening({
        output: ADVISORY_OUTPUT,
        ...params,
        sessionId: 2121006,
      });
      expect(result.output.length).toBeGreaterThan(0);
    }
  });

  it("PAR enforcement gates run when lockedRouteFamily=PAR — impoverished output fails PAR-specific self-check, general family would not", async () => {
    // For PAR family, runSelfCheck requires decisiveRecommendationPresent,
    // insightPresent, concreteNextMovePresent, and decisiveRecommendationFrontLoaded.
    // For "general" family, none of these are required (failureReasons would be empty).
    // Passing a deliberately impoverished output through both configurations reveals
    // whether PAR enforcement is actually applied: only PAR produces PAR-specific
    // failure reasons in the initialSelfCheck.
    const { applyFinalLanguageSharpening } = await import(
      "../../server/lib/runtime/final-language-sharpening"
    );

    const IMPOVERISHED_OUTPUT =
      "There is a pattern here that deserves attention. " +
      "Various factors are at play in your situation. " +
      "It is worth reflecting on what matters most to you.";

    const withPAR = applyFinalLanguageSharpening({
      output: IMPOVERISHED_OUTPUT,
      routeProfile: null,
      lockedRouteFamily: PAR,
      sessionId: 2121007,
    });
    const withGeneral = applyFinalLanguageSharpening({
      output: IMPOVERISHED_OUTPUT,
      routeProfile: null,
      lockedRouteFamily: null,
      sessionId: 2121008,
    });

    // PAR self-check must flag at least one PAR-specific required signal as missing.
    // General self-check has no such requirements so failureReasons is empty.
    const parFailures = withPAR.diagnostics.initialSelfCheck.failureReasons;
    const generalFailures = withGeneral.diagnostics.initialSelfCheck.failureReasons;

    expect(parFailures.length).toBeGreaterThan(0);
    expect(generalFailures.length).toBe(0);

    // Confirm at least one PAR-specific gate fired.
    const parGates = [
      "missing_decisive_recommendation",
      "missing_non_obvious_insight",
      "missing_concrete_next_move",
      "decisive_recommendation_not_front_loaded",
    ];
    expect(parFailures.some((r) => parGates.includes(r))).toBe(true);

    // routeFamily in diagnostics confirms the family resolution.
    expect(withPAR.diagnostics.routeFamily).toBe("personal_advisory");
    expect(withGeneral.diagnostics.routeFamily).toBe("general");
  });
});
