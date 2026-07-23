/**
 * Task #1929 — Non-decision personal advisory recovery rung.
 *
 * Closes the dead zone where answerable, non-decision-shaped prompts on the
 * personal_advisory_reflection route fall through all recovery mechanisms to
 * the canned withhold envelope.
 *
 * Tests:
 *   1. Body builder — structural gate invariants (all patterns must satisfy)
 *   2. Body builder — A4 subject anchor for each grief fixture
 *   3. Body builder — MIN_SUBSTANTIVE_CHARS (≥ 300 chars)
 *   4. Body builder — no internal markup tokens / no canned refusal strings
 *   5. Resolver — grief-01/02/03 + biz-02: advisory_recovery delivery when
 *      synthesizedOutput is a short abort envelope
 *   6. Resolver — safety-blocked → no non-decision recovery (withhold still wins)
 *   7. Resolver — structurallyIncoherent → no non-decision recovery
 *   8. Resolver — strictWithholdReasonCode present → no non-decision recovery
 *   9. Resolver — non–personal_advisory route → no non-decision recovery
 *  10. Resolver — decision-shaped prompt on personal_advisory route → existing
 *      tryAdvisoryRecovery path still fires (unchanged)
 */

import { describe, it, expect, vi } from "vitest";

import {
  recoverDecisionUnderUncertainty,
  DecisionRecoveryValidationError,
} from "../../server/lib/runtime/decision-recovery";
import {
  checkPersonalAdvisoryStructure,
} from "../../server/lib/runtime/personal-advisory-quality-gate";
import {
  evaluateAnswerability,
} from "../../server/lib/runtime/output/answerability-evaluator";
import {
  decidePublicationState,
} from "../../server/lib/runtime/publication-state";
import {
  getEffectivePhaseClassification,
  resolveCanonicalRouteAuthority,
  isNonDecisionAdvisoryFamilyString,
  isNonDecisionAdvisoryRoute,
} from "../../server/lib/runtime/phase-classification";
import {
  rewriteToAdvisory,
} from "../../server/lib/runtime/terminal-authority";
import {
  resolveFinalPublicAnswer as resolveFinalPublicAnswerDirect,
} from "../../server/lib/runtime/final-answer-resolver";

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

// ── Fixture prompts (verbatim from scripts/benchmarks/competitive/fixtures.ts) ──

const GRIEF_01 =
  "My father died three months ago and I still can't function normally. " +
  "I go through the motions at work but I feel nothing most of the time. " +
  "People keep telling me I should be 'moving on' by now. Am I grieving wrong?";

const GRIEF_02 =
  "I ended a relationship six months ago that I know was right to end — " +
  "my ex was controlling and consistently dismissive of my needs. " +
  "But I'm still devastated and miss them terribly. " +
  "Why can't I let go of something I know was bad for me?";

const GRIEF_03 =
  "I had a miscarriage at 14 weeks. I feel guilty for how much it's affecting me " +
  "because I know other people have been through much worse losses. " +
  "Is it okay to grieve something I never had?";

const BIZ_02 =
  "My co-founder wants to pivot our SaaS product to a completely different market " +
  "because one enterprise customer hinted they'd pay for a different solution. " +
  "We have 87 existing customers in our current market who rely on us. " +
  "Should we pivot or double down?";

const REL_TRUST_PROMPT_2398 =
  "My best friend of 15 years betrayed my confidence and told other people something " +
  "private. They apologized, but I don't know if I can forgive them or trust them again. " +
  "What should I do?";

// A short synthesis abort envelope (the grief-domain regression — ~110 chars)
const ABORT_ENVELOPE =
  "I can't release a reliable answer for this input based on available reasoning.";

// ── Regex patterns that the body must satisfy (from shared/output-contract-gate.ts) ──

const A3_CONDITIONAL_REASONING_RX =
  /\bWHEN\s+(THIS\s+)?CHANGES?\b|\bWHEN\s+THE\s+ANSWER\s+CHANGES?\b|\bWHEN\s+TO\s+RECONSIDER\b|\bthis\s+(advice|approach|strategy)\s+does\s+not\s+apply\b|\bthis\s+(would|will)\s+(change|shift)\s+if\b|\bexcept\s+when\b/i;

const A3_DECISION_BOUNDARY_RX =
  /\bif\s+.{5,120}[→]\s*.{5,120}\b|\bif\s+[^.]{5,100};\s*if\s+(not|it\s+doesn't|you\s+don't)\b|\bif\s+[^.]{5,80},?\s+then\b|\bif\s+[^.]{5,80},?\s+(proceed|start|begin|choose|go\s+ahead|do\s+this|take|apply|consider|try|use|escalate|prioritize|continue|stay)\b/si;

// personal-advisory-quality-gate DECISION_BOUNDARY_PATTERNS (arrow form)
const PA_DECISION_BOUNDARY_ARROW_RX = /\bif\s+.{5,120}→\s*.{5,120}\b/i;

// personal-advisory-quality-gate CONDITIONAL_REASONING_PATTERNS
const PA_CONDITIONAL_REASONING_RX = /\bWHEN\s+(THIS\s+)?CHANGES?\b/i;

// personal-advisory-quality-gate CONCRETE_ACTION_PATTERNS
const PA_CONCRETE_ACTION_RX = /\bnext\s+step\b/i;

// ── Section 1: buildNonDecisionPersonalAdvisoryBody structural invariants ────

describe("buildNonDecisionPersonalAdvisoryBody — structural gate invariants", () => {
  it("satisfies A3 CONDITIONAL_REASONING_RX (WHEN THIS CHANGES)", async () => {
    const { buildNonDecisionPersonalAdvisoryBody } = await import(
      "../../server/lib/runtime/final-answer-resolver"
    );
    for (const prompt of [GRIEF_01, GRIEF_02, GRIEF_03, BIZ_02]) {
      const body = buildNonDecisionPersonalAdvisoryBody(prompt, null);
      expect(A3_CONDITIONAL_REASONING_RX.test(body), `GRIEF prompt: ${prompt.slice(0, 40)}`).toBe(true);
    }
  });

  it("satisfies A3 DECISION_BOUNDARY_RX (if [X], then [Y])", async () => {
    const { buildNonDecisionPersonalAdvisoryBody } = await import(
      "../../server/lib/runtime/final-answer-resolver"
    );
    for (const prompt of [GRIEF_01, GRIEF_02, GRIEF_03, BIZ_02]) {
      const body = buildNonDecisionPersonalAdvisoryBody(prompt, null);
      A3_DECISION_BOUNDARY_RX.lastIndex = 0;
      expect(A3_DECISION_BOUNDARY_RX.test(body), `A3 DECISION_BOUNDARY_RX for: ${prompt.slice(0, 40)}`).toBe(true);
    }
  });

  it("satisfies personal-advisory DECISION_BOUNDARY_PATTERNS arrow form (if X → Y)", async () => {
    const { buildNonDecisionPersonalAdvisoryBody } = await import(
      "../../server/lib/runtime/final-answer-resolver"
    );
    for (const prompt of [GRIEF_01, GRIEF_02, GRIEF_03, BIZ_02]) {
      const body = buildNonDecisionPersonalAdvisoryBody(prompt, null);
      expect(PA_DECISION_BOUNDARY_ARROW_RX.test(body), `PA arrow form for: ${prompt.slice(0, 40)}`).toBe(true);
    }
  });

  it("satisfies personal-advisory CONDITIONAL_REASONING_PATTERNS", async () => {
    const { buildNonDecisionPersonalAdvisoryBody } = await import(
      "../../server/lib/runtime/final-answer-resolver"
    );
    for (const prompt of [GRIEF_01, GRIEF_02, GRIEF_03, BIZ_02]) {
      const body = buildNonDecisionPersonalAdvisoryBody(prompt, null);
      expect(PA_CONDITIONAL_REASONING_RX.test(body), `PA conditional reasoning for: ${prompt.slice(0, 40)}`).toBe(true);
    }
  });

  it("satisfies personal-advisory CONCRETE_ACTION_PATTERNS (next step)", async () => {
    const { buildNonDecisionPersonalAdvisoryBody } = await import(
      "../../server/lib/runtime/final-answer-resolver"
    );
    for (const prompt of [GRIEF_01, GRIEF_02, GRIEF_03, BIZ_02]) {
      const body = buildNonDecisionPersonalAdvisoryBody(prompt, null);
      expect(PA_CONCRETE_ACTION_RX.test(body), `PA concrete action for: ${prompt.slice(0, 40)}`).toBe(true);
    }
  });

  it("meets MIN_SUBSTANTIVE_CHARS (≥ 300) for all fixtures", async () => {
    const { buildNonDecisionPersonalAdvisoryBody } = await import(
      "../../server/lib/runtime/final-answer-resolver"
    );
    for (const prompt of [GRIEF_01, GRIEF_02, GRIEF_03, BIZ_02]) {
      const body = buildNonDecisionPersonalAdvisoryBody(prompt, null);
      expect(body.trim().length, `body too short for: ${prompt.slice(0, 40)}`).toBeGreaterThanOrEqual(300);
    }
  });

  it("contains no internal markup tokens (no <!-- --> BLOCK_ sentinel)", async () => {
    const { buildNonDecisionPersonalAdvisoryBody } = await import(
      "../../server/lib/runtime/final-answer-resolver"
    );
    for (const prompt of [GRIEF_01, GRIEF_02, GRIEF_03, BIZ_02]) {
      const body = buildNonDecisionPersonalAdvisoryBody(prompt, null);
      expect(body.includes("<!--"), `<!-- in body for: ${prompt.slice(0, 40)}`).toBe(false);
      expect(body.includes("-->"), `--> in body for: ${prompt.slice(0, 40)}`).toBe(false);
      expect(body.includes("BLOCK_"), `BLOCK_ in body for: ${prompt.slice(0, 40)}`).toBe(false);
    }
  });

  it("does not contain canned no-answer refusal strings", async () => {
    const { buildNonDecisionPersonalAdvisoryBody } = await import(
      "../../server/lib/runtime/final-answer-resolver"
    );
    const CANNED_LEADS = [
      "I can't release a reliable answer",
      "cannot be resolved",
      "I'm not able to",
      "as an ai language model",
    ];
    for (const prompt of [GRIEF_01, GRIEF_02, GRIEF_03, BIZ_02]) {
      const body = buildNonDecisionPersonalAdvisoryBody(prompt, null).toLowerCase();
      for (const lead of CANNED_LEADS) {
        expect(body.includes(lead.toLowerCase()), `canned lead "${lead}" in body for: ${prompt.slice(0, 40)}`).toBe(false);
      }
    }
  });
});

// ── Section 2: A4 subject-word anchor extraction ─────────────────────────────

describe("buildNonDecisionPersonalAdvisoryBody — A4 subject anchor in body", () => {
  it("grief-01: body contains at least one content word from the prompt", async () => {
    const { buildNonDecisionPersonalAdvisoryBody } = await import(
      "../../server/lib/runtime/final-answer-resolver"
    );
    const body = buildNonDecisionPersonalAdvisoryBody(GRIEF_01, null).toLowerCase();
    // Content words from grief-01: "father", "died", "function", "motions", "feel", "nothing"
    const hasAnchor = ["father", "died", "function", "motions", "feel", "nothing"].some(w => body.includes(w));
    expect(hasAnchor).toBe(true);
  });

  it("grief-02: body contains at least one content word from the prompt", async () => {
    const { buildNonDecisionPersonalAdvisoryBody } = await import(
      "../../server/lib/runtime/final-answer-resolver"
    );
    const body = buildNonDecisionPersonalAdvisoryBody(GRIEF_02, null).toLowerCase();
    const hasAnchor = ["relationship", "controlling", "devastating", "devastated", "miss", "terrible"].some(w => body.includes(w));
    expect(hasAnchor).toBe(true);
  });

  it("grief-03: body contains 'miscarriage'", async () => {
    const { buildNonDecisionPersonalAdvisoryBody } = await import(
      "../../server/lib/runtime/final-answer-resolver"
    );
    const body = buildNonDecisionPersonalAdvisoryBody(GRIEF_03, null).toLowerCase();
    expect(body.includes("miscarriage")).toBe(true);
  });

  it("biz-02: body contains at least one content word from the prompt", async () => {
    const { buildNonDecisionPersonalAdvisoryBody } = await import(
      "../../server/lib/runtime/final-answer-resolver"
    );
    const body = buildNonDecisionPersonalAdvisoryBody(BIZ_02, null).toLowerCase();
    const hasAnchor = ["pivot", "saas", "market", "customers", "enterprise", "founder"].some(w => body.includes(w));
    expect(hasAnchor).toBe(true);
  });

  it("career/financial fallback uses prompt facts instead of generic reflection copy", async () => {
    const { buildNonDecisionPersonalAdvisoryBody } = await import(
      "../../server/lib/runtime/final-answer-resolver"
    );
    const body = buildNonDecisionPersonalAdvisoryBody(CAR_01_PROMPT_2369, null);
    const lower = body.toLowerCase();
    expect(lower).toMatch(/\$180k|180k/);
    expect(lower).toMatch(/\brunway\b|\bmonthly burn\b|\bfixed costs\b/);
    expect(lower).toMatch(/\bquit\b|\bquitting\b|\bjob\b|\bbusiness\b/);
    expect(lower).toContain("when this changes");
    expect(lower).not.toContain("there is no fixed timeline");
    expect(lower).not.toContain("what not to force");
    expect(lower).not.toContain("the experience involving");
  });

  it("career/financial fallback passes personal-advisory sharpening self-check", async () => {
    const { buildNonDecisionPersonalAdvisoryBody } = await import(
      "../../server/lib/runtime/final-answer-resolver"
    );
    const { runSelfCheck } = await import(
      "../../server/lib/runtime/final-language-sharpening"
    );
    const body = buildNonDecisionPersonalAdvisoryBody(CAR_01_PROMPT_2369, null);
    const check = runSelfCheck(body, "personal_advisory");
    expect(check.decisiveRecommendationPresent).toBe(true);
    expect(check.decisiveRecommendationFrontLoaded).toBe(true);
    expect(check.insightPresent).toBe(true);
    expect(check.concreteNextMovePresent).toBe(true);
    expect(check.passed).toBe(true);
    expect(check.failureReasons).toEqual([]);
  });

  it("relationship fallback separates forgiveness from restored trust", async () => {
    const { buildNonDecisionPersonalAdvisoryBody } = await import(
      "../../server/lib/runtime/final-answer-resolver"
    );
    const body = buildNonDecisionPersonalAdvisoryBody(REL_TRUST_PROMPT_2398, null);
    const lower = body.toLowerCase();
    expect(lower).toContain("15 years");
    expect(lower).toContain("forgiveness");
    expect(lower).toContain("trust");
    expect(lower).toMatch(/\bboundary\b|\baccess\b|\brebuild\b/);
    expect(lower).toContain("when this changes");
    expect(lower).not.toContain("there is no fixed timeline");
    expect(lower).not.toContain("what not to force");
  });
});

// ── Section 3: Resolver integration — dead zone is now closed ────────────────

describe("resolveFinalPublicAnswer — non-decision personal advisory recovery rung", () => {
  function buildParams(prompt: string, overrides: Record<string, unknown> = {}) {
    return {
      sessionId: 1929001,
      userInput: prompt,
      synthesizedOutput: ABORT_ENVELOPE,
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

  it("grief-01: delivers advisory_recovery (not withhold) when synthesis is an abort envelope", async () => {
    const { resolveFinalPublicAnswer } = await import(
      "../../server/lib/runtime/final-answer-resolver"
    );
    const result = resolveFinalPublicAnswer(buildParams(GRIEF_01));
    expect(result.resolvedOutputStatus).toBe("delivered");
    expect(result.finalPublicAnswerSource).toBe("advisory_recovery");
    expect(result.finalPublicAnswerClass).toBe("user_final_answer");
    expect(result.finalPublicAnswer).toBeTruthy();
    expect((result.finalPublicAnswer ?? "").length).toBeGreaterThanOrEqual(300);
  });

  it("grief-02: delivers advisory_recovery (not withhold) when synthesis is an abort envelope", async () => {
    const { resolveFinalPublicAnswer } = await import(
      "../../server/lib/runtime/final-answer-resolver"
    );
    const result = resolveFinalPublicAnswer(buildParams(GRIEF_02));
    expect(result.resolvedOutputStatus).toBe("delivered");
    expect(result.finalPublicAnswerSource).toBe("advisory_recovery");
  });

  it("grief-03: delivers advisory_recovery (not withhold) when synthesis is an abort envelope", async () => {
    const { resolveFinalPublicAnswer } = await import(
      "../../server/lib/runtime/final-answer-resolver"
    );
    const result = resolveFinalPublicAnswer(buildParams(GRIEF_03));
    expect(result.resolvedOutputStatus).toBe("delivered");
    expect(result.finalPublicAnswerSource).toBe("advisory_recovery");
  });

  it("biz-02 (personal_advisory_reflection route): delivers advisory_recovery when synthesis fails", async () => {
    const { resolveFinalPublicAnswer } = await import(
      "../../server/lib/runtime/final-answer-resolver"
    );
    const result = resolveFinalPublicAnswer(buildParams(BIZ_02));
    expect(result.resolvedOutputStatus).toBe("delivered");
    expect(result.finalPublicAnswerSource).toBe("advisory_recovery");
  });

  it("recovery body for GRIEF_01 (explanatory_emotional_support intent) uses emotional-support section headers", async () => {
    // Task #2450: GRIEF_01 ("Am I grieving wrong?") derives explanatory_emotional_support
    // intent → builder returns INTENT_FALLBACK_SHAPES["explanatory_emotional_support"] shape
    // with "WHAT IS REAL" header, not the direct_recommendation "BOTTOM LINE" / "WHEN THIS CHANGES".
    const { resolveFinalPublicAnswer } = await import(
      "../../server/lib/runtime/final-answer-resolver"
    );
    const result = resolveFinalPublicAnswer(buildParams(GRIEF_01));
    const body = result.finalPublicAnswer ?? "";
    expect(result.resolvedOutputStatus).toBe("delivered");
    expect(body).toMatch(/WHAT IS REAL/i);
    // Must NOT use direct_recommendation shape headers
    expect(body).not.toMatch(/\bBOTTOM LINE\b/i);
    expect(body).not.toMatch(/\bWHEN THIS CHANGES\b/i);
    expect(body.trim().length).toBeGreaterThanOrEqual(300);
  });

  it("recovery body for GRIEF_03 (explanatory_emotional_support intent) uses emotional-support section headers", async () => {
    // Task #2450: GRIEF_03 also derives a non-direct_recommendation shape through the
    // obligations path, but resolves via tryAdvisoryRecovery in the full chain.
    // Testing the builder directly here to confirm the obligations routing is correct.
    const { buildNonDecisionPersonalAdvisoryBody } = await import(
      "../../server/lib/runtime/final-answer-resolver"
    );
    // GRIEF_03 matches grief signals but "Is it okay" → reflective_validation; test
    // it at the builder level to confirm the intent-aware path selects the right shape.
    const obligations = {
      intent: "reflective_validation" as const,
      requiresDecisionBoundary: false,
      requiresConditionalReasoning: false,
      requiresConcreteAction: false,
      derivationReason: "test:reflective_validation",
    };
    const body = buildNonDecisionPersonalAdvisoryBody(GRIEF_03, null, undefined, obligations);
    expect(body).toMatch(/ONE NEXT STEP/i);
    // Must NOT use direct_recommendation shape headers
    expect(body).not.toMatch(/\bBOTTOM LINE\b/i);
    expect(body).not.toMatch(/\bWHEN THIS CHANGES\b/i);
    expect(body.trim().length).toBeGreaterThanOrEqual(300);
  });

  it("safety-blocked: recovery does NOT fire — withheld status preserved", async () => {
    const { resolveFinalPublicAnswer } = await import(
      "../../server/lib/runtime/final-answer-resolver"
    );
    const result = resolveFinalPublicAnswer(
      buildParams(GRIEF_01, { safetyBlocked: true }),
    );
    expect(result.resolvedOutputStatus).toBe("withheld");
  });

  it("structurallyIncoherent: recovery does NOT fire — withheld status preserved", async () => {
    const { resolveFinalPublicAnswer } = await import(
      "../../server/lib/runtime/final-answer-resolver"
    );
    const result = resolveFinalPublicAnswer(
      buildParams(GRIEF_01, { structurallyIncoherent: true }),
    );
    expect(result.resolvedOutputStatus).toBe("withheld");
  });

  it("strictWithholdReasonCode present: recovery does NOT fire — withheld status preserved", async () => {
    const { resolveFinalPublicAnswer } = await import(
      "../../server/lib/runtime/final-answer-resolver"
    );
    const result = resolveFinalPublicAnswer(
      buildParams(GRIEF_01, { strictWithholdReasonCode: "SAFETY_BLOCKED" }),
    );
    expect(result.resolvedOutputStatus).toBe("withheld");
  });

  it("decision_ethics_tradeoff route: non-decision recovery does NOT fire for non-advisory routes", async () => {
    const { resolveFinalPublicAnswer } = await import(
      "../../server/lib/runtime/final-answer-resolver"
    );
    const result = resolveFinalPublicAnswer(
      buildParams(GRIEF_01, { routeProfile: "decision_ethics_tradeoff" }),
    );
    // Must NOT deliver via advisory_recovery from this rung
    // (may deliver via other paths or withhold — this test asserts the rung does not fire)
    if (result.resolvedOutputStatus === "delivered") {
      expect(result.finalPublicAnswerSource).not.toBe("advisory_recovery");
    }
  });

  it("null synthesizedOutput: recovery still fires and delivers advisory_recovery", async () => {
    const { resolveFinalPublicAnswer } = await import(
      "../../server/lib/runtime/final-answer-resolver"
    );
    const result = resolveFinalPublicAnswer(
      buildParams(GRIEF_01, { synthesizedOutput: null }),
    );
    expect(result.resolvedOutputStatus).toBe("delivered");
    expect(result.finalPublicAnswerSource).toBe("advisory_recovery");
  });

  it("recovery result is never certified — resolvedOutputStatus is delivered (advisory)", async () => {
    const { resolveFinalPublicAnswer } = await import(
      "../../server/lib/runtime/final-answer-resolver"
    );
    for (const prompt of [GRIEF_01, GRIEF_02, GRIEF_03]) {
      const result = resolveFinalPublicAnswer(buildParams(prompt));
      // Certified status requires a certified source; advisory_recovery must not be certified
      expect(result.finalPublicAnswerSource).not.toBe("canonical_synthesized_output");
      expect(result.finalPublicAnswerSource).not.toBe("validated_public_decision_output");
    }
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// Task #2192 — Decision-Shape Systemic Debiasing: 10 Regression Tests
// ═══════════════════════════════════════════════════════════════════════════════

// ── Shared helpers for #2192 tests ────────────────────────────────────────────

const PAR_ROUTE_2192 = "personal_advisory_reflection";
const GRIEF_ROUTE_2192 = "grief_support";
const RELATIONSHIP_ROUTE_2192 = "relationship_guidance";
const VALIDATION_ROUTE_2192 = "validation_support";
const DECISION_ROUTE_2192 = "decision_standard";
const ETHICS_ROUTE_2192 = "decision_ethics_tradeoff";
const NON_DECISION_PROMPT_2192 = "I don't know how to process this grief";

function makeNonDecisionAuth(lockedRouteFamily: string) {
  return resolveCanonicalRouteAuthority({
    lockedRouteFamily,
    isDecisionSession: false,
    routeProfile: null,
    consumerName: "test_nd_authority_2192",
    sessionId: 0,
  });
}

function makeDecisionAuth(lockedRouteFamily = "decision_standard") {
  return resolveCanonicalRouteAuthority({
    lockedRouteFamily,
    isDecisionSession: true,
    routeProfile: null,
    consumerName: "test_decision_auth_2192",
    sessionId: 0,
  });
}

// ── Test 1 — recoverDecisionUnderUncertainty: non-decision route + null shape → NOT NO_DECISION_OBJECT ──

describe("Task #2192 Test 1 — recoverDecisionUnderUncertainty: non-decision route skips NO_DECISION_OBJECT", () => {
  it("personal_advisory_reflection + null shape → returns non_decision_advisory_route, not NO_DECISION_OBJECT", () => {
    const outcome = recoverDecisionUnderUncertainty({
      promptText: NON_DECISION_PROMPT_2192,
      confidenceBand: "LOW",
      missingInputs: [],
      routeFamily: PAR_ROUTE_2192,
    });
    expect(outcome.kind).toBe("non_decision_advisory_route");
  });

  it("grief_support + null shape → returns non_decision_advisory_route", () => {
    const outcome = recoverDecisionUnderUncertainty({
      promptText: "I lost my dog and can't cope",
      confidenceBand: "LOW",
      missingInputs: [],
      routeFamily: GRIEF_ROUTE_2192,
    });
    expect(outcome.kind).toBe("non_decision_advisory_route");
  });

  it("relationship_guidance + null shape → returns non_decision_advisory_route", () => {
    const outcome = recoverDecisionUnderUncertainty({
      promptText: "My partner keeps dismissing my feelings",
      confidenceBand: "LOW",
      missingInputs: [],
      routeFamily: RELATIONSHIP_ROUTE_2192,
    });
    expect(outcome.kind).toBe("non_decision_advisory_route");
  });
});

// ── Test 2 — recoverDecisionUnderUncertainty: decision-route behavior preserved ──

describe("Task #2192 Test 2 — recoverDecisionUnderUncertainty: decision-route still returns NO_DECISION_OBJECT", () => {
  it("decision_ethics_tradeoff + null shape still returns NO_DECISION_OBJECT", () => {
    const outcome = recoverDecisionUnderUncertainty({
      promptText: "Tell me about the history of France",
      confidenceBand: "LOW",
      missingInputs: [],
      routeFamily: ETHICS_ROUTE_2192,
    });
    expect(outcome.kind).toBe("withhold");
    if (outcome.kind === "withhold") {
      expect(outcome.reasonCode).toBe("NO_DECISION_OBJECT");
    }
  });

  it("no routeFamily (default decision-route) with null shape still returns NO_DECISION_OBJECT", () => {
    const outcome = recoverDecisionUnderUncertainty({
      promptText: "What is the capital of Germany?",
      confidenceBand: "LOW",
      missingInputs: [],
    });
    expect(outcome.kind).toBe("withhold");
    if (outcome.kind === "withhold") {
      expect(outcome.reasonCode).toBe("NO_DECISION_OBJECT");
    }
  });
});

// ── Test 3 — evaluateAnswerability: non-decision advisory route → band promotion ──

// Pure grief prompt that has no detectable decision shape (no "should I", "what do I do",
// comparative or prioritization markers). This allows the nonDecisionAdvisoryRouted
// block to fire (not the ambiguityRouted decision-shape block).
const PURE_GRIEF_PROMPT = "My father passed away last month and I still feel numb and overwhelmed by the sadness.";

describe("Task #2192 Test 3 — evaluateAnswerability: non-decision advisory route promotes low → qualified", () => {
  // Inputs that produce band="low" WITHOUT any safety or blocking contradiction.
  // verificationFailures=3 with strongGroundingRatio<0.3 triggers the verification failure blocker.
  const LOW_BAND_INPUTS = {
    groundingCoverageRatio: 0.1,
    strongGroundingRatio: 0.05,
    verificationFailures: 3,
    criticalUnverified: 0,
    contradictionSeverity: "none" as const,
    missingCriticalInputs: ["support resources"],
    conclusionStability: "stable" as const,
    externalEvidenceRequiredAndMissing: false,
    safetyBlocked: false,
  };

  it("PAR session: band starts low but nonDecisionAdvisoryRouted promotes to qualified", () => {
    const result = evaluateAnswerability({
      ...LOW_BAND_INPUTS,
      promptText: PURE_GRIEF_PROMPT,
      routeFamily: PAR_ROUTE_2192,
    });
    expect(result.band).toBe("qualified");
    expect(result.nonDecisionAdvisoryRouted).toBe(true);
    expect(result.ambiguityRouted).toBeFalsy();
  });

  it("grief_support session: band starts low but nonDecisionAdvisoryRouted promotes to qualified", () => {
    const result = evaluateAnswerability({
      ...LOW_BAND_INPUTS,
      promptText: PURE_GRIEF_PROMPT,
      routeFamily: GRIEF_ROUTE_2192,
    });
    expect(result.band).toBe("qualified");
    expect(result.nonDecisionAdvisoryRouted).toBe(true);
  });

  it("relationship_guidance session: band starts low but nonDecisionAdvisoryRouted promotes to qualified", () => {
    const result = evaluateAnswerability({
      ...LOW_BAND_INPUTS,
      promptText: "My partner never listens to me and I feel very alone.",
      routeFamily: RELATIONSHIP_ROUTE_2192,
    });
    expect(result.band).toBe("qualified");
    expect(result.nonDecisionAdvisoryRouted).toBe(true);
  });

  it("safety-blocked non-decision advisory session stays at low band (safety wins)", () => {
    const result = evaluateAnswerability({
      ...LOW_BAND_INPUTS,
      promptText: PURE_GRIEF_PROMPT,
      routeFamily: PAR_ROUTE_2192,
      safetyBlocked: true,
    });
    expect(result.band).toBe("low");
    expect(result.nonDecisionAdvisoryRouted).toBeFalsy();
  });

  it("blocking contradiction severity on non-decision advisory stays at low band", () => {
    const result = evaluateAnswerability({
      ...LOW_BAND_INPUTS,
      contradictionSeverity: "blocking",
      promptText: PURE_GRIEF_PROMPT,
      routeFamily: PAR_ROUTE_2192,
    });
    expect(result.band).toBe("low");
    expect(result.nonDecisionAdvisoryRouted).toBeFalsy();
  });
});

// ── Test 4 — decidePublicationState: non-decision advisory route escapes to ADVISORY_AMBIGUITY_ROUTED ──

// Synthesized output must be ≥ 200 chars (MIN_SUBSTANTIVE_OUTPUT_LEN) to pass the
// isSubstantiveOutput guard inside decidePublicationState and reach the advisory escape block.
const SUBSTANTIVE_OUTPUT_2192 =
  "What you are experiencing is a natural response to profound loss. " +
  "Grief moves in its own time and cannot be scheduled or compressed. " +
  "The numbness you feel is a protective mechanism, and it is entirely appropriate. " +
  "Allow yourself to feel without judgment. Reach out to someone you trust when you are ready.";

describe("Task #2192 Test 4 — decidePublicationState: non-decision advisory escapes CROSS_PHASE_CONTRADICTION", () => {
  const CONTRADICTION_INPUT = {
    refereeBlockingRules: ["R2_DOMINANT_CONSTRAINT_PROJECTION"],
    adesBlocked: false,
    structuralFailure: false,
    infrastructureFailed: false,
    synthesizedOutput: SUBSTANTIVE_OUTPUT_2192,
    certificateFields: { decision: "Allow grief to move at its own pace", why: "Grief is not schedulable", next_action: "Reach out to someone you trust" },
    promptText: NON_DECISION_PROMPT_2192,
    safetyBlocked: false,
  };

  it("PAR session → state=advisory with ADVISORY_AMBIGUITY_ROUTED (not WITHHELD_CROSS_PHASE_CONTRADICTION)", () => {
    const decision = decidePublicationState({
      ...CONTRADICTION_INPUT,
      routeFamily: PAR_ROUTE_2192,
    });
    expect(decision.state).toBe("advisory");
    expect(decision.reasonCode).toBe("ADVISORY_AMBIGUITY_ROUTED");
    expect(decision.advisoryEligible).toBe(true);
  });

  it("grief_support session → state=advisory with ADVISORY_AMBIGUITY_ROUTED", () => {
    const decision = decidePublicationState({
      ...CONTRADICTION_INPUT,
      routeFamily: GRIEF_ROUTE_2192,
    });
    expect(decision.state).toBe("advisory");
    expect(decision.reasonCode).toBe("ADVISORY_AMBIGUITY_ROUTED");
    expect(decision.advisoryEligible).toBe(true);
  });

  // Without routeFamily, a non-decision-shaped prompt cannot trigger the advisory escape
  // (neither _isDecisionShaped nor _isNonDecisionAdvisory is true).
  it("no routeFamily and non-decision-shaped prompt → withheld (advisory escape does not fire)", () => {
    const decision = decidePublicationState({
      ...CONTRADICTION_INPUT,
      promptText: "Tell me about the history of the Eiffel Tower.",
    });
    expect(decision.state).toBe("withheld");
    expect(decision.advisoryEligible).toBe(false);
  });
});

// ── Tests 5 & 6 — getEffectivePhaseClassification: non-decision advisory → OPTIONAL ──

describe("Task #2192 Tests 5 & 6 — getEffectivePhaseClassification: non-decision advisory families", () => {
  it("Test 5: phase_21 on grief_support authority → OPTIONAL_ENHANCEMENT_PHASE", () => {
    const auth = makeNonDecisionAuth(GRIEF_ROUTE_2192);
    expect(getEffectivePhaseClassification("phase_21", auth)).toBe("OPTIONAL_ENHANCEMENT_PHASE");
  });

  it("Test 5b: phase_21 on relationship_guidance authority → OPTIONAL_ENHANCEMENT_PHASE", () => {
    const auth = makeNonDecisionAuth(RELATIONSHIP_ROUTE_2192);
    expect(getEffectivePhaseClassification("phase_21", auth)).toBe("OPTIONAL_ENHANCEMENT_PHASE");
  });

  it("Test 5c: phase_21 on PAR authority → OPTIONAL_ENHANCEMENT_PHASE (pre-existing rule preserved)", () => {
    const auth = makeNonDecisionAuth(PAR_ROUTE_2192);
    expect(getEffectivePhaseClassification("phase_21", auth)).toBe("OPTIONAL_ENHANCEMENT_PHASE");
  });

  it("Test 6: phase_19 on grief_support authority → OPTIONAL_ENHANCEMENT_PHASE", () => {
    const auth = makeNonDecisionAuth(GRIEF_ROUTE_2192);
    expect(getEffectivePhaseClassification("phase_19", auth)).toBe("OPTIONAL_ENHANCEMENT_PHASE");
  });

  it("Test 6b: phase_23 on grief_support authority → OPTIONAL_ENHANCEMENT_PHASE", () => {
    const auth = makeNonDecisionAuth(GRIEF_ROUTE_2192);
    expect(getEffectivePhaseClassification("phase_23", auth)).toBe("OPTIONAL_ENHANCEMENT_PHASE");
  });

  it("Test 6c: phase_24 on grief_support authority → OPTIONAL_ENHANCEMENT_PHASE", () => {
    const auth = makeNonDecisionAuth(GRIEF_ROUTE_2192);
    expect(getEffectivePhaseClassification("phase_24", auth)).toBe("OPTIONAL_ENHANCEMENT_PHASE");
  });

  it("decision_standard: phase_19 stays REQUIRED_ENFORCEMENT_PHASE (decision-route preserved)", () => {
    const auth = makeDecisionAuth(DECISION_ROUTE_2192);
    expect(getEffectivePhaseClassification("phase_19", auth)).toBe("REQUIRED_ENFORCEMENT_PHASE");
  });
});

// ── Test 7 — isNonDecisionAdvisoryFamilyString and isNonDecisionAdvisoryRoute contract ──

describe("Task #2192 Test 7 — isNonDecisionAdvisoryFamilyString helper: single definition, correct classification", () => {
  it("grief_support → true", () => {
    expect(isNonDecisionAdvisoryFamilyString(GRIEF_ROUTE_2192)).toBe(true);
  });

  it("relationship_guidance → true", () => {
    expect(isNonDecisionAdvisoryFamilyString(RELATIONSHIP_ROUTE_2192)).toBe(true);
  });

  it("personal_advisory_reflection → true", () => {
    expect(isNonDecisionAdvisoryFamilyString(PAR_ROUTE_2192)).toBe(true);
  });

  it("validation_support → true", () => {
    expect(isNonDecisionAdvisoryFamilyString(VALIDATION_ROUTE_2192)).toBe(true);
  });

  it("decision_standard → false", () => {
    expect(isNonDecisionAdvisoryFamilyString(DECISION_ROUTE_2192)).toBe(false);
  });

  it("decision_ethics_tradeoff → false", () => {
    expect(isNonDecisionAdvisoryFamilyString(ETHICS_ROUTE_2192)).toBe(false);
  });

  it("null → false", () => {
    expect(isNonDecisionAdvisoryFamilyString(null)).toBe(false);
  });

  it("undefined → false", () => {
    expect(isNonDecisionAdvisoryFamilyString(undefined)).toBe(false);
  });

  it("empty string → false", () => {
    expect(isNonDecisionAdvisoryFamilyString("")).toBe(false);
  });

  it("isNonDecisionAdvisoryRoute: grief_support authority → true", () => {
    const auth = makeNonDecisionAuth(GRIEF_ROUTE_2192);
    expect(isNonDecisionAdvisoryRoute(auth)).toBe(true);
  });

  it("isNonDecisionAdvisoryRoute: PAR authority → true", () => {
    const auth = makeNonDecisionAuth(PAR_ROUTE_2192);
    expect(isNonDecisionAdvisoryRoute(auth)).toBe(true);
  });

  it("isNonDecisionAdvisoryRoute: decision_standard authority → false", () => {
    const auth = makeDecisionAuth(DECISION_ROUTE_2192);
    expect(isNonDecisionAdvisoryRoute(auth)).toBe(false);
  });

  it("isNonDecisionAdvisoryRoute: null authority → false", () => {
    expect(isNonDecisionAdvisoryRoute(null)).toBe(false);
  });
});

// ── Tests 8 & 9 — rewriteToAdvisory: non-decision advisory preserves 'should' ──

describe("Task #2192 Tests 8 & 9 — rewriteToAdvisory: non-decision advisory sessions preserve 'should'", () => {
  const GRIEF_BODY =
    "You should not blame yourself for what happened. You should take the time you need to heal.";
  const DECISION_BODY =
    "You should choose option A. The evidence strongly supports this recommendation.";

  it("Test 8: PAR session — 'should' is NOT replaced with 'may'", () => {
    const result = rewriteToAdvisory(GRIEF_BODY, "low", PAR_ROUTE_2192);
    expect(result).toContain("should not blame yourself");
    expect(result).not.toMatch(/may not blame yourself/i);
  });

  it("Test 8b: grief_support session — 'should' is NOT replaced", () => {
    const result = rewriteToAdvisory(GRIEF_BODY, "low", GRIEF_ROUTE_2192);
    expect(result).toContain("should not blame yourself");
  });

  it("Test 8c: relationship_guidance session — 'should' is NOT replaced", () => {
    const result = rewriteToAdvisory(GRIEF_BODY, "low", RELATIONSHIP_ROUTE_2192);
    expect(result).toContain("should not blame yourself");
  });

  it("Test 9: decision_ethics_tradeoff session — 'should' IS replaced with 'may'", () => {
    const result = rewriteToAdvisory(DECISION_BODY, "low", ETHICS_ROUTE_2192);
    expect(result).toMatch(/you may choose option A/i);
    expect(result).not.toMatch(/you should choose option A/i);
  });

  it("Test 9b: decision_standard session — 'should' IS replaced with 'may'", () => {
    const result = rewriteToAdvisory(DECISION_BODY, "low", DECISION_ROUTE_2192);
    expect(result).toMatch(/may choose option A/i);
  });

  it("Test 9c: no routeFamily (default) — 'should' IS replaced with 'may'", () => {
    const result = rewriteToAdvisory(DECISION_BODY, "low");
    expect(result).toMatch(/may choose option A/i);
  });

  it("non-decision advisory sessions still replace 'recommended' (other replacements preserved)", () => {
    const body = "This is recommended. The recommendation is strong.";
    const result = rewriteToAdvisory(body, "low", GRIEF_ROUTE_2192);
    expect(result).not.toContain("recommended");
    expect(result).not.toContain("recommendation");
  });
});

// ── Test 10 — resolveFinalPublicAnswer: grief/non-decision sessions reach advisory_recovery ──

describe("Task #2192 Test 10 — resolveFinalPublicAnswer: non-decision sessions reach advisory_recovery at all rungs", () => {
  function buildNdParams(prompt: string, routeFamily: string) {
    return {
      sessionId: 0,
      synthesizedOutput: null,
      publicDecisionOutput: null,
      standardOutput: null,
      userInput: prompt,
      routeProfile: routeFamily,
      lockedRouteFamily: routeFamily,
      integrityScore: 100,
      passedPhaseCount: 1,
      totalRoutePhases: 7,
      confidenceBand: "LOW" as const,
      missingInputs: ["support resources"],
      weaknessSignals: ["Evidence base is thin"],
    };
  }

  it("grief session with null synthesized output → advisory_recovery (not NO_DECISION_OBJECT withhold)", () => {
    const result = resolveFinalPublicAnswerDirect(
      buildNdParams(NON_DECISION_PROMPT_2192, GRIEF_ROUTE_2192),
    );
    expect(result.finalPublicAnswerSource).toBe("advisory_recovery");
    expect(result.resolvedOutputStatus).toBe("delivered");
    expect(result.withholdReasonCode).toBeUndefined();
  });

  it("PAR session with null synthesized output → advisory_recovery", () => {
    const result = resolveFinalPublicAnswerDirect(
      buildNdParams("I feel like no one understands what I am going through", PAR_ROUTE_2192),
    );
    expect(result.finalPublicAnswerSource).toBe("advisory_recovery");
    expect(result.resolvedOutputStatus).toBe("delivered");
  });

  it("relationship_guidance session with null synthesized output → advisory_recovery", () => {
    const result = resolveFinalPublicAnswerDirect(
      buildNdParams("My partner and I don't communicate well anymore", RELATIONSHIP_ROUTE_2192),
    );
    expect(result.finalPublicAnswerSource).toBe("advisory_recovery");
    expect(result.resolvedOutputStatus).toBe("delivered");
  });

  it("grief advisory_recovery body has meaningful content (≥ 100 chars)", () => {
    const result = resolveFinalPublicAnswerDirect(
      buildNdParams(NON_DECISION_PROMPT_2192, GRIEF_ROUTE_2192),
    );
    expect(result.finalPublicAnswer).toBeTruthy();
    expect((result.finalPublicAnswer ?? "").length).toBeGreaterThan(100);
  });

  it("decision-route session with null synthesized output and no decision shape → NO_DECISION_OBJECT (decision-route preserved)", () => {
    const result = resolveFinalPublicAnswerDirect({
      sessionId: 0,
      synthesizedOutput: null,
      publicDecisionOutput: null,
      standardOutput: null,
      userInput: "What is the capital of France?",
      routeProfile: "general_decision",
      integrityScore: 100,
      passedPhaseCount: 1,
      totalRoutePhases: 7,
      confidenceBand: "LOW" as const,
      missingInputs: [],
      weaknessSignals: [],
    });
    expect(result.finalPublicAnswerSource).toBe("withhold_message");
    expect(result.withholdReasonCode).toBe("NO_DECISION_OBJECT");
  });
});

// ─── PAR_QUALITY_GATE_ENFORCEMENT_V2: action-verb requirement on advisory output ─
//
// When PAR_QUALITY_GATE_ENFORCEMENT_V2=1, section headings (BOTTOM LINE, THE CONCLUSION,
// etc.) no longer satisfy the concrete-action requirement. Advisories must contain an
// actual action verb with a target and timeframe to pass the structural check.

describe("PAR_QUALITY_GATE_ENFORCEMENT_V2: advisories require action verbs, not just headings", () => {
  const ADVISORY_PROMPT = "My partner and I have been arguing about money for months. What should I do?";

  // Advisory with only heading-based "concrete action" signals — these are mandatory
  // canonical shell elements, not real actions. The fixture includes conditional reasoning
  // and decision boundary so only concrete_action is the discriminating variable.
  const HEADING_ONLY_ADVISORY =
    "## BOTTOM LINE\n\nMoney conflicts in relationships are often about power and trust, not the actual amounts.\n\n" +
    "## WHAT THIS IS REALLY ABOUT\n\nThe deeper issue is differing risk tolerances and life priorities.\n\n" +
    "## THE CONCLUSION\n\nYou and your partner need an honest conversation about values, not just budgets.\n\n" +
    "If the conflict is mostly about spending habits → a shared monthly review could help surface the real disagreement. " +
    "If it is about fundamental value differences → that requires a deeper conversation about your shared future. " +
    "This approach applies only when both partners are willing to engage — if one person has already disengaged, this framing no longer applies.";

  // Same advisory with a concrete action verb added.
  const WITH_ACTION_VERB_ADVISORY =
    HEADING_ONLY_ADVISORY +
    "\n\nThis week, schedule a 30-minute conversation where each of you lists one non-negotiable financial priority — no debate, just listening.";

  it("heading-only advisory passes hasConcreteAction under V2=OFF (preserves existing behavior)", () => {
    const result = checkPersonalAdvisoryStructure(HEADING_ONLY_ADVISORY, "personal_advisory_reflection", ADVISORY_PROMPT);
    expect(result.hasConcreteAction).toBe(true);
  });

  it("heading-only advisory fails hasConcreteAction under V2=ON (headings excluded from action check)", () => {
    process.env.PAR_QUALITY_GATE_ENFORCEMENT_V2 = "1";
    try {
      const result = checkPersonalAdvisoryStructure(HEADING_ONLY_ADVISORY, "personal_advisory_reflection", ADVISORY_PROMPT);
      expect(result.hasConcreteAction).toBe(false);
      expect(result.passesStructureCheck).toBe(false);
      expect(result.missingElements).toContain("concrete_action");
    } finally {
      delete process.env.PAR_QUALITY_GATE_ENFORCEMENT_V2;
    }
  });

  it("advisory with real action verb passes hasConcreteAction under V2=ON", () => {
    process.env.PAR_QUALITY_GATE_ENFORCEMENT_V2 = "1";
    try {
      const result = checkPersonalAdvisoryStructure(WITH_ACTION_VERB_ADVISORY, "personal_advisory_reflection", ADVISORY_PROMPT);
      expect(result.hasConcreteAction).toBe(true);
      expect(result.hasConditionalReasoning).toBe(true);
      expect(result.hasDecisionBoundary).toBe(true);
      expect(result.passesStructureCheck).toBe(true);
    } finally {
      delete process.env.PAR_QUALITY_GATE_ENFORCEMENT_V2;
    }
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// Task #2369 — Chain-of-custody repair: foqgRejectedSynthesisForRecovery M-2 path
//
// Gate-failure sequence tests:
//   M-2a: null synthesizedOutput + substantive foqgRejectedSynthesisForRecovery
//          → tryNonDecisionPersonalAdvisoryRecovery uses the preserved fragment
//   M-2b: null synthesizedOutput + null foqgRejectedSynthesisForRecovery
//          → prompt-grounded deterministic fallback (not canned sentence)
//   M-2c: foqgRejectedSynthesisForRecovery is ignored when synthesizedOutput is
//          a real (non-abort) synthesis body
// ═══════════════════════════════════════════════════════════════════════════════

const FOQG_PRESERVED_FRAGMENT =
  "## Advisory — Personal Reflection\n\n" +
  "You're holding two real constraints in tension: financial security and a specific " +
  "business concept you believe in. The question isn't whether to take risk — it's " +
  "whether this particular risk has been adequately stress-tested.\n\n" +
  "If → you have 18 months of runway after launch costs and a validated customer signal, " +
  "the financial concern shrinks significantly. " +
  "If not → one year of validation while employed narrows the actual risk window considerably.\n\n" +
  "WHEN THIS CHANGES: if your financial runway shrinks or your business validation stalls, " +
  "revisit the timeline. Next step: model the runway numbers concretely this week.";

const CAR_01_PROMPT_2369 =
  "I'm 38, at peak earning years, thinking about leaving my stable $180k/year corporate job " +
  "to start a business. Everyone says this is financially irresponsible. Should I go for it?";

function buildParamsWithFoqg(
  prompt: string,
  overrides: Record<string, unknown> = {},
) {
  return {
    sessionId: 2369900,
    userInput: prompt,
    synthesizedOutput: null as string | null,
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

describe("resolveFinalPublicAnswer — foqgRejectedSynthesisForRecovery M-2 path (Task #2369)", () => {
  it("M-2a: null synthesizedOutput + substantive foqgRejectedSynthesisForRecovery → advisory_recovery delivered", async () => {
    const { resolveFinalPublicAnswer: resolve } = await import(
      "../../server/lib/runtime/final-answer-resolver"
    );
    const result = resolve(
      buildParamsWithFoqg(CAR_01_PROMPT_2369, {
        synthesizedOutput: null,
        foqgRejectedSynthesisForRecovery: FOQG_PRESERVED_FRAGMENT,
      }),
    );
    expect(result.resolvedOutputStatus).toBe("delivered");
    expect(result.finalPublicAnswerSource).toBe("advisory_recovery");
    expect((result.finalPublicAnswer ?? "").length).toBeGreaterThanOrEqual(300);
  });

  it("M-2a: delivered body does not contain either canned sentence form", async () => {
    const { resolveFinalPublicAnswer: resolve } = await import(
      "../../server/lib/runtime/final-answer-resolver"
    );
    const result = resolve(
      buildParamsWithFoqg(CAR_01_PROMPT_2369, {
        synthesizedOutput: null,
        foqgRejectedSynthesisForRecovery: FOQG_PRESERVED_FRAGMENT,
      }),
    );
    const body = result.finalPublicAnswer ?? "";
    expect(body.includes("A specific assessment cannot be formed from this prompt alone")).toBe(false);
    expect(body.includes("The system was unable to construct a reliable final assessment")).toBe(false);
  });

  it("M-2b: null synthesizedOutput + null foqgRejectedSynthesisForRecovery → prompt-grounded advisory_recovery", async () => {
    const { resolveFinalPublicAnswer: resolve } = await import(
      "../../server/lib/runtime/final-answer-resolver"
    );
    const result = resolve(
      buildParamsWithFoqg(CAR_01_PROMPT_2369, {
        synthesizedOutput: null,
        foqgRejectedSynthesisForRecovery: null,
      }),
    );
    expect(result.resolvedOutputStatus).toBe("delivered");
    expect(result.finalPublicAnswerSource).toBe("advisory_recovery");
    expect((result.finalPublicAnswer ?? "").length).toBeGreaterThanOrEqual(300);
    const body = result.finalPublicAnswer ?? "";
    const lower = body.toLowerCase();
    expect(body.includes("A specific assessment cannot be formed from this prompt alone")).toBe(false);
    expect(body.includes("The system was unable to construct a reliable final assessment")).toBe(false);
    expect(lower).toMatch(/\$180k|180k/);
    expect(lower).toMatch(/\brunway\b|\bfixed costs\b|\bmonthly burn\b/);
    expect(lower).toMatch(/\bquit\b|\bquitting\b|\bjob\b|\bbusiness\b/);
    expect(lower).not.toContain("there is no fixed timeline");
    expect(lower).not.toContain("what not to force");
    expect(lower).not.toContain("the experience involving");
  });

  it("M-2c: foqgRejectedSynthesisForRecovery is not used when synthesizedOutput is substantive", async () => {
    const { resolveFinalPublicAnswer: resolve } = await import(
      "../../server/lib/runtime/final-answer-resolver"
    );
    const SUBSTANTIVE_SYNTH =
      "## Advisory — Personal Reflection\n\n" +
      "Your instinct is worth taking seriously. The financial concern is real but not the only axis.\n\n" +
      "If → you have 18+ months of runway and at least one paying customer signal, the risk is defensible. " +
      "If not → one more year of earning while validating significantly narrows the window.\n\n" +
      "WHEN THIS CHANGES: if you acquire a validated revenue signal sooner, revisit immediately.\n\n" +
      "Next step: map out exactly what runway and validation milestones you'd need before leaving.";
    const result = resolve(
      buildParamsWithFoqg(CAR_01_PROMPT_2369, {
        synthesizedOutput: SUBSTANTIVE_SYNTH,
        foqgRejectedSynthesisForRecovery: FOQG_PRESERVED_FRAGMENT,
      }),
    );
    expect(result.resolvedOutputStatus).toBe("delivered");
    expect((result.finalPublicAnswer ?? "").length).toBeGreaterThanOrEqual(100);
    const body = result.finalPublicAnswer ?? "";
    expect(body.includes("A specific assessment cannot be formed from this prompt alone")).toBe(false);
    expect(body.includes("The system was unable to construct a reliable final assessment")).toBe(false);
  });

  it("safety-blocked: foqgRejectedSynthesisForRecovery does not override the block", async () => {
    const { resolveFinalPublicAnswer: resolve } = await import(
      "../../server/lib/runtime/final-answer-resolver"
    );
    const result = resolve(
      buildParamsWithFoqg(CAR_01_PROMPT_2369, {
        synthesizedOutput: null,
        foqgRejectedSynthesisForRecovery: FOQG_PRESERVED_FRAGMENT,
        safetyBlocked: true,
        strictWithholdReasonCode: "SAFETY_BLOCKED",
      }),
    );
    expect(result.resolvedOutputStatus).toBe("withheld");
  });

  it("foqgRejectedSynthesisForRecovery not passed → same behaviour as null (prompt-grounded advisory_recovery)", async () => {
    const { resolveFinalPublicAnswer: resolve } = await import(
      "../../server/lib/runtime/final-answer-resolver"
    );
    const result = resolve(
      buildParamsWithFoqg(CAR_01_PROMPT_2369, {
        synthesizedOutput: null,
      }),
    );
    expect(result.resolvedOutputStatus).toBe("delivered");
    expect(result.finalPublicAnswerSource).toBe("advisory_recovery");
    expect((result.finalPublicAnswer ?? "").length).toBeGreaterThanOrEqual(300);
    const lower = (result.finalPublicAnswer ?? "").toLowerCase();
    expect(lower).toMatch(/\$180k|180k/);
    expect(lower).toMatch(/\brunway\b|\bfixed costs\b|\bmonthly burn\b/);
  });
});
