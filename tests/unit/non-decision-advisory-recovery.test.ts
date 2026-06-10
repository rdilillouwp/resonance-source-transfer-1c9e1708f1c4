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

  it("recovery body passes A3 CONDITIONAL_REASONING_RX at delivery", async () => {
    const { resolveFinalPublicAnswer } = await import(
      "../../server/lib/runtime/final-answer-resolver"
    );
    const result = resolveFinalPublicAnswer(buildParams(GRIEF_01));
    const body = result.finalPublicAnswer ?? "";
    expect(A3_CONDITIONAL_REASONING_RX.test(body)).toBe(true);
  });

  it("recovery body passes A3 DECISION_BOUNDARY_RX at delivery", async () => {
    const { resolveFinalPublicAnswer } = await import(
      "../../server/lib/runtime/final-answer-resolver"
    );
    const result = resolveFinalPublicAnswer(buildParams(GRIEF_01));
    const body = result.finalPublicAnswer ?? "";
    A3_DECISION_BOUNDARY_RX.lastIndex = 0;
    expect(A3_DECISION_BOUNDARY_RX.test(body)).toBe(true);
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
