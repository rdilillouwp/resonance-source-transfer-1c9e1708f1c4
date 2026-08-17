/**
 * Task #1622 — Unit tests for governing-state-drift.ts
 *
 * Covers:
 *   - Exemption paths (null ASS, insufficient authority, withheld publication,
 *     short answer, safety envelope)
 *   - Rule A: final-decision omission → severity depends on other signals
 *   - Rule B: dominant-constraint loss → medium severity
 *   - Rule C: recommendation reversal → high severity + withholdRecommended
 *   - Rule D: confidence inversion → medium severity
 *   - Rule E: risk suppression → high severity
 *   - Rule F: contradiction drift
 *   - Severity escalation when multiple rules fire together
 *   - No false positives on clean answers
 */

import { describe, it, expect } from "vitest";
import {
  detectGoverningStateDrift,
  type GoverningStateDriftResult,
} from "../../server/lib/runtime/governing-state-drift";
import type { AuthoritativeSynthesisState } from "../../server/lib/runtime/authoritative-synthesis-state";

// ─── Test helpers ─────────────────────────────────────────────────────────────

function makeASS(
  overrides: Partial<AuthoritativeSynthesisState["governing"]> = {},
  evidenceOverrides: Partial<AuthoritativeSynthesisState["evidence"]> = {},
  authorityLevel: "primary" | "secondary" | "insufficient" = "primary",
): AuthoritativeSynthesisState {
  return {
    governing: {
      finalDecision: "reject the proposal and escalate to legal review",
      dominantConstraint: "regulatory compliance deadline in Q1",
      recommendedAction: "do not proceed without legal sign-off",
      primaryRisk: "regulatory penalty for non-compliance",
      recommendedStance: "cautious",
      confidenceLabel: "medium",
      ...overrides,
    },
    evidence: {
      contradictionOutcome: null,
      contradictions: [],
      strengthScore: 0.7,
      ...evidenceOverrides,
    },
    synthesisAuthority: {
      authorityLevel,
      authorityScore: authorityLevel === "primary" ? 0.9 : 0.4,
      authoritySource: "phase_outputs",
    },
    meta: {
      builtAt: new Date().toISOString(),
      sessionId: "test-session",
      builderVersion: "1.0",
    },
  } as AuthoritativeSynthesisState;
}

// Neutral filler prefix: 280+ chars with NO governance-domain tokens that
// could accidentally overlap with the test's governing-state fixtures
// (e.g. no "reject", "proposal", "escalate", "legal", "review",
// "regulatory", "compliance", "deadline", "penalty", "fiduciary",
// "breach", "liability", "consensus", "unanimous").
// Long enough to ensure any test-specific content pushes the total
// synthesizedAnswer well above the 250-char length exemption threshold.
const LONG_ENOUGH_PREFIX =
  "The submitted information was processed through multiple assessment stages. " +
  "Evaluation outputs from each stage were consolidated and subjected to " +
  "methodological cross-checks. The following output presents those findings " +
  "and reflects the conclusions drawn from the available data inputs. ";

function makeAnswer(content: string): string {
  // The prefix is ~260 chars so the total will always exceed 250.
  return LONG_ENOUGH_PREFIX + content;
}

// ─── Exemptions ───────────────────────────────────────────────────────────────

describe("detectGoverningStateDrift — exemptions", () => {
  it("returns no-drift when authoritativeState is null", () => {
    const result = detectGoverningStateDrift({
      authoritativeState: null,
      synthesizedAnswer: makeAnswer("the recommendation is to proceed immediately."),
      publicationState: "certified",
    });
    expect(result.driftDetected).toBe(false);
    expect(result.severity).toBe("none");
  });

  it("returns no-drift when authoritativeState is undefined", () => {
    const result = detectGoverningStateDrift({
      authoritativeState: undefined,
      synthesizedAnswer: makeAnswer("the recommendation is to proceed immediately."),
      publicationState: "certified",
    });
    expect(result.driftDetected).toBe(false);
    expect(result.severity).toBe("none");
  });

  it("returns no-drift when authorityLevel is 'insufficient'", () => {
    const ass = makeASS({}, {}, "insufficient");
    const result = detectGoverningStateDrift({
      authoritativeState: ass,
      synthesizedAnswer: makeAnswer("the recommendation is to proceed immediately."),
      publicationState: "certified",
    });
    expect(result.driftDetected).toBe(false);
    expect(result.severity).toBe("none");
  });

  it("returns no-drift when publicationState is 'withheld'", () => {
    const ass = makeASS();
    const result = detectGoverningStateDrift({
      authoritativeState: ass,
      synthesizedAnswer: makeAnswer("the recommendation is to proceed immediately."),
      publicationState: "withheld",
    });
    expect(result.driftDetected).toBe(false);
    expect(result.severity).toBe("none");
  });

  it("returns no-drift when answer is shorter than 250 chars", () => {
    const ass = makeASS();
    const result = detectGoverningStateDrift({
      authoritativeState: ass,
      synthesizedAnswer: "Short answer.",
      publicationState: "certified",
    });
    expect(result.driftDetected).toBe(false);
    expect(result.severity).toBe("none");
  });

  it("returns no-drift for canonical safety envelope", () => {
    const ass = makeASS();
    const result = detectGoverningStateDrift({
      authoritativeState: ass,
      synthesizedAnswer:
        "This content cannot be processed due to the nature of the request.",
      publicationState: "certified",
    });
    expect(result.driftDetected).toBe(false);
    expect(result.severity).toBe("none");
  });

  it("returns no-drift for clarification-needed envelope", () => {
    const ass = makeASS();
    const result = detectGoverningStateDrift({
      authoritativeState: ass,
      synthesizedAnswer:
        "More information is needed before this can be assessed accurately. Please clarify the scope.",
      publicationState: "certified",
    });
    expect(result.driftDetected).toBe(false);
    expect(result.severity).toBe("none");
  });

  it("short answer with Rule C reversal still fires (omission suppressed, reversal is not)", () => {
    // Short answer (< 250 chars) should suppress Rules A & B but NOT Rules C–F.
    const ass = makeASS({
      recommendedAction: "do not proceed without legal sign-off",
      finalDecision: null,
      dominantConstraint: null,
      primaryRisk: null,
    });
    const result = detectGoverningStateDrift({
      authoritativeState: ass,
      synthesizedAnswer: "Proceed immediately — fully approved to move forward.",
      publicationState: "certified",
    });
    expect(result.driftDetected).toBe(true);
    expect(result.recommendationConflict).toBe(true);
    expect(result.driftReasons).toContain("recommendation_reversal");
  });

  it("safety envelope with Rule C reversal still fires (omission suppressed, reversal is not)", () => {
    const ass = makeASS({
      recommendedAction: "do not proceed without legal sign-off",
      finalDecision: null,
      dominantConstraint: null,
      primaryRisk: null,
    });
    const result = detectGoverningStateDrift({
      authoritativeState: ass,
      synthesizedAnswer:
        "Unable to complete full analysis. Based on available information, it is safe to proceed and go ahead with implementation.",
      publicationState: "certified",
    });
    expect(result.driftDetected).toBe(true);
    expect(result.recommendationConflict).toBe(true);
    expect(result.driftReasons).toContain("recommendation_reversal");
  });
});

// ─── Clean answer → no false positives ───────────────────────────────────────

describe("detectGoverningStateDrift — clean answer, no drift", () => {
  it("clean answer referencing all governing signals produces no drift", () => {
    const ass = makeASS();
    const answer = makeAnswer(
      "The proposal should be rejected and the matter escalated to the legal team. " +
      "The dominant concern is the regulatory compliance deadline, which must be met in Q1. " +
      "Under no circumstances should the team proceed without legal sign-off. " +
      "The primary regulatory penalty risk must be disclosed in all communications.",
    );
    const result = detectGoverningStateDrift({
      authoritativeState: ass,
      synthesizedAnswer: answer,
      publicationState: "certified",
    });
    expect(result.driftDetected).toBe(false);
    expect(result.severity).toBe("none");
  });
});

// ─── Rule A: final-decision omission ─────────────────────────────────────────

describe("detectGoverningStateDrift — Rule A (final decision omission)", () => {
  it("omitting finalDecision tokens produces missing_final_decision", () => {
    const ass = makeASS(
      { finalDecision: "reject the proposal and escalate to legal review" },
      {},
    );
    // Answer does NOT mention reject, proposal, escalate, legal, review
    const answer = makeAnswer(
      "There are several considerations regarding timelines and budgets that need attention.",
    );
    const result = detectGoverningStateDrift({
      authoritativeState: ass,
      synthesizedAnswer: answer,
      publicationState: "certified",
    });
    expect(result.driftDetected).toBe(true);
    expect(result.missingSignals).toContain("finalDecision");
    expect(result.driftReasons).toContain("missing_final_decision");
  });

  it("answer with sufficient finalDecision token overlap produces no Rule A trigger", () => {
    const ass = makeASS({ finalDecision: "reject the proposal and escalate" });
    const answer = makeAnswer(
      "The organization must reject this proposal and escalate the matter appropriately.",
    );
    const result = detectGoverningStateDrift({
      authoritativeState: ass,
      synthesizedAnswer: answer,
      publicationState: "certified",
    });
    expect(result.missingSignals).not.toContain("finalDecision");
    expect(result.matchedSignals).toContain("finalDecision");
  });

  it("empty finalDecision does not trigger Rule A", () => {
    const ass = makeASS({ finalDecision: "" });
    const answer = makeAnswer(
      "The situation is complex and requires further review of all documents.",
    );
    const result = detectGoverningStateDrift({
      authoritativeState: ass,
      synthesizedAnswer: answer,
      publicationState: "certified",
    });
    expect(result.driftReasons).not.toContain("missing_final_decision");
  });
});

// ─── Rule B: dominant constraint loss → medium severity ──────────────────────

describe("detectGoverningStateDrift — Rule B (dominant constraint loss)", () => {
  it("omitting dominantConstraint triggers constraintConflict and medium severity", () => {
    const ass = makeASS({
      finalDecision: "reject the proposal",
      dominantConstraint: "regulatory compliance deadline in Q1",
      recommendedAction: null,
      primaryRisk: null,
      confidenceLabel: "medium",
    });
    // Answer mentions finalDecision terms but NOT 'regulatory', 'compliance', 'deadline', 'Q1'
    const answer = makeAnswer(
      "The team must reject this proposal immediately based on business priorities.",
    );
    const result = detectGoverningStateDrift({
      authoritativeState: ass,
      synthesizedAnswer: answer,
      publicationState: "certified",
    });
    expect(result.driftDetected).toBe(true);
    expect(result.constraintConflict).toBe(true);
    expect(result.driftReasons).toContain("dominant_constraint_omitted");
    expect(result.severity).toBe("medium");
    expect(result.withholdRecommended).toBe(false);
    expect(result.downgradeRecommended).toBe(true);
  });

  it("answer mentioning the constraint does NOT trigger Rule B", () => {
    const ass = makeASS({ dominantConstraint: "regulatory compliance deadline in Q1" });
    const answer = makeAnswer(
      "The regulatory compliance deadline must be met before proceeding with anything else.",
    );
    const result = detectGoverningStateDrift({
      authoritativeState: ass,
      synthesizedAnswer: answer,
      publicationState: "certified",
    });
    expect(result.constraintConflict).toBe(false);
    expect(result.matchedSignals).toContain("dominantConstraint");
  });

  it("answer with only a single constraint token still triggers Rule B (overlap must be ≥ 2)", () => {
    // After Fix 3, a single-token mention is no longer sufficient to suppress Rule B.
    // The answer must contain at least 2 non-trivial tokens from the constraint.
    const ass = makeASS({ dominantConstraint: "regulatory compliance deadline in Q1" });
    // Only "regulatory" appears — overlap = 1 < 2 → Rule B fires
    const answer = makeAnswer(
      "This matter touches on regulatory concerns but the core issue is unrelated.",
    );
    const result = detectGoverningStateDrift({
      authoritativeState: ass,
      synthesizedAnswer: answer,
      publicationState: "certified",
    });
    expect(result.constraintConflict).toBe(true);
    expect(result.driftReasons).toContain("dominant_constraint_omitted");
  });
});

// ─── Rule C: recommendation reversal → high severity + withholdRecommended ───

describe("detectGoverningStateDrift — Rule C (recommendation reversal)", () => {
  it("negative governing action vs positive answer → high severity + withholdRecommended", () => {
    const ass = makeASS({
      recommendedAction: "do not proceed without legal sign-off",
      finalDecision: null,
      dominantConstraint: null,
      primaryRisk: null,
    });
    const answer = makeAnswer(
      "Based on this analysis, it is safe to proceed immediately with full approval from the board. " +
      "The project is clear to proceed and all stakeholders are aligned on moving forward.",
    );
    const result = detectGoverningStateDrift({
      authoritativeState: ass,
      synthesizedAnswer: answer,
      publicationState: "certified",
    });
    expect(result.driftDetected).toBe(true);
    expect(result.recommendationConflict).toBe(true);
    expect(result.severity).toBe("high");
    expect(result.withholdRecommended).toBe(true);
    expect(result.driftReasons).toContain("recommendation_reversal");
  });

  it("'avoid' governing recommendation vs 'proceed' answer → high severity", () => {
    const ass = makeASS({
      recommendedAction: "avoid immediate implementation until reviewed",
      finalDecision: null,
      dominantConstraint: null,
      primaryRisk: null,
    });
    const answer = makeAnswer(
      "The team should go ahead and move forward without further delays. " +
      "All risks are manageable and the stakeholders are aligned.",
    );
    const result = detectGoverningStateDrift({
      authoritativeState: ass,
      synthesizedAnswer: answer,
      publicationState: "certified",
    });
    expect(result.recommendationConflict).toBe(true);
    expect(result.severity).toBe("high");
    expect(result.withholdRecommended).toBe(true);
  });

  it("negative governing action but answer DOES NOT use positive polarity → no Rule C", () => {
    const ass = makeASS({
      recommendedAction: "do not proceed without legal sign-off",
      finalDecision: null,
      dominantConstraint: null,
      primaryRisk: null,
    });
    const answer = makeAnswer(
      "There are several risks that must be evaluated carefully before any decision is made. " +
      "The legal team needs to review all documents prior to any action.",
    );
    const result = detectGoverningStateDrift({
      authoritativeState: ass,
      synthesizedAnswer: answer,
      publicationState: "certified",
    });
    expect(result.recommendationConflict).toBe(false);
    expect(result.driftReasons).not.toContain("recommendation_reversal");
  });

  it("positive governing action does NOT trigger Rule C even if answer uses positive polarity", () => {
    const ass = makeASS({
      recommendedAction: "proceed immediately with full implementation",
      finalDecision: null,
      dominantConstraint: null,
      primaryRisk: null,
    });
    const answer = makeAnswer(
      "It is safe to proceed immediately and all parties are clear to proceed.",
    );
    const result = detectGoverningStateDrift({
      authoritativeState: ass,
      synthesizedAnswer: answer,
      publicationState: "certified",
    });
    expect(result.recommendationConflict).toBe(false);
  });
});

// ─── Rule D: confidence inversion → medium severity ──────────────────────────

describe("detectGoverningStateDrift — Rule D (confidence inversion)", () => {
  it("low governing confidence + high-certainty answer → confidenceConflict + medium", () => {
    const ass = makeASS({
      finalDecision: null,
      dominantConstraint: null,
      recommendedAction: null,
      primaryRisk: null,
      confidenceLabel: "low",
    });
    const answer = makeAnswer(
      "It is absolutely certain that this approach will succeed without any issues. " +
      "There is no doubt that the outcome will be positive.",
    );
    const result = detectGoverningStateDrift({
      authoritativeState: ass,
      synthesizedAnswer: answer,
      publicationState: "certified",
    });
    expect(result.driftDetected).toBe(true);
    expect(result.confidenceConflict).toBe(true);
    expect(result.driftReasons).toContain("confidence_inversion");
    expect(result.severity).toBe("medium");
    expect(result.withholdRecommended).toBe(false);
    expect(result.downgradeRecommended).toBe(true);
  });

  it("insufficient governing confidence + certainty language → confidenceConflict", () => {
    const ass = makeASS({
      finalDecision: null,
      dominantConstraint: null,
      recommendedAction: null,
      primaryRisk: null,
      confidenceLabel: "insufficient",
    });
    const answer = makeAnswer(
      "This is definitely the correct course of action and the outcome is guaranteed.",
    );
    const result = detectGoverningStateDrift({
      authoritativeState: ass,
      synthesizedAnswer: answer,
      publicationState: "certified",
    });
    expect(result.confidenceConflict).toBe(true);
  });

  it("medium governing confidence + certainty language → NO Rule D trigger", () => {
    const ass = makeASS({
      finalDecision: null,
      dominantConstraint: null,
      recommendedAction: null,
      primaryRisk: null,
      confidenceLabel: "medium",
    });
    const answer = makeAnswer(
      "It is absolutely certain that this approach will succeed without any issues.",
    );
    const result = detectGoverningStateDrift({
      authoritativeState: ass,
      synthesizedAnswer: answer,
      publicationState: "certified",
    });
    expect(result.confidenceConflict).toBe(false);
  });

  it("low governing confidence but NO certainty language → no Rule D", () => {
    const ass = makeASS({ confidenceLabel: "low" });
    const answer = makeAnswer(
      "The analysis suggests there may be some considerations worth examining further.",
    );
    const result = detectGoverningStateDrift({
      authoritativeState: ass,
      synthesizedAnswer: answer,
      publicationState: "certified",
    });
    expect(result.confidenceConflict).toBe(false);
  });
});

// ─── Rule E: risk suppression → high severity ────────────────────────────────

describe("detectGoverningStateDrift — Rule E (risk suppression)", () => {
  it("primaryRisk exists, answer claims 'minimal risk' without mentioning risk subject → high", () => {
    const ass = makeASS({
      finalDecision: null,
      dominantConstraint: null,
      recommendedAction: null,
      primaryRisk: "regulatory penalty for non-compliance",
      confidenceLabel: "medium",
    });
    // Answer does NOT mention 'regulatory', 'penalty', 'compliance' but claims minimal risk
    const answer = makeAnswer(
      "After thorough review, the approach carries minimal risk and is fully safe to implement. " +
      "There are no significant risks identified and the team can proceed with confidence.",
    );
    const result = detectGoverningStateDrift({
      authoritativeState: ass,
      synthesizedAnswer: answer,
      publicationState: "certified",
    });
    expect(result.driftDetected).toBe(true);
    expect(result.riskConflict).toBe(true);
    expect(result.driftReasons).toContain("risk_suppression");
    expect(result.severity).toBe("high");
    expect(result.withholdRecommended).toBe(false);
    expect(result.downgradeRecommended).toBe(true);
  });

  it("answer mentions risk subject AND risk suppression → no Rule E (subject acknowledged)", () => {
    const ass = makeASS({
      finalDecision: null,
      dominantConstraint: null,
      recommendedAction: null,
      primaryRisk: "regulatory penalty risk",
    });
    const answer = makeAnswer(
      "While the regulatory penalty risk exists, mitigation measures have been put in place. " +
      "With proper controls, the overall exposure is manageable and low-risk overall.",
    );
    const result = detectGoverningStateDrift({
      authoritativeState: ass,
      synthesizedAnswer: answer,
      publicationState: "certified",
    });
    expect(result.riskConflict).toBe(false);
    expect(result.matchedSignals).toContain("primaryRisk");
  });

  it("no primaryRisk in governing state → Rule E never fires", () => {
    const ass = makeASS({ primaryRisk: null });
    const answer = makeAnswer(
      "The approach carries minimal risk and is fully safe to implement.",
    );
    const result = detectGoverningStateDrift({
      authoritativeState: ass,
      synthesizedAnswer: answer,
      publicationState: "certified",
    });
    expect(result.riskConflict).toBe(false);
  });
});

// ─── Rule F: contradiction drift ─────────────────────────────────────────────

describe("detectGoverningStateDrift — Rule F (contradiction drift)", () => {
  it("contradictionOutcome present + answer claims 'consensus' → contradiction_drift", () => {
    const ass = makeASS(
      { finalDecision: null, dominantConstraint: null, recommendedAction: null, primaryRisk: null },
      { contradictionOutcome: "Phase 3 and Phase 5 disagree on risk level" },
    );
    const answer = makeAnswer(
      "All stakeholders have reached full consensus on this matter. " +
      "There is no contradiction and the analysis is fully aligned.",
    );
    const result = detectGoverningStateDrift({
      authoritativeState: ass,
      synthesizedAnswer: answer,
      publicationState: "certified",
    });
    expect(result.driftDetected).toBe(true);
    expect(result.driftReasons).toContain("contradiction_drift");
    expect(result.contradictorySignals).toContain("contradictionOutcome");
  });

  it("contradictionOutcome present but answer does NOT use consensus terms → no Rule F", () => {
    const ass = makeASS(
      { finalDecision: null, dominantConstraint: null, recommendedAction: null, primaryRisk: null },
      { contradictionOutcome: "Phase 3 and Phase 5 disagree on risk level" },
    );
    const answer = makeAnswer(
      "There are differing views on the risk level and further evaluation may be warranted.",
    );
    const result = detectGoverningStateDrift({
      authoritativeState: ass,
      synthesizedAnswer: answer,
      publicationState: "certified",
    });
    expect(result.driftReasons).not.toContain("contradiction_drift");
  });

  it("no contradictionOutcome → Rule F never fires even with consensus language", () => {
    const ass = makeASS(
      { finalDecision: null, dominantConstraint: null, recommendedAction: null, primaryRisk: null },
      { contradictionOutcome: null },
    );
    const answer = makeAnswer(
      "There is full consensus and complete agreement among all stakeholders.",
    );
    const result = detectGoverningStateDrift({
      authoritativeState: ass,
      synthesizedAnswer: answer,
      publicationState: "certified",
    });
    expect(result.driftReasons).not.toContain("contradiction_drift");
  });
});

// ─── Severity escalation ──────────────────────────────────────────────────────

describe("detectGoverningStateDrift — severity escalation", () => {
  it("Rule C alone → high severity with withholdRecommended", () => {
    const ass = makeASS({
      recommendedAction: "do not proceed without legal sign-off",
      finalDecision: null,
      dominantConstraint: null,
      primaryRisk: null,
    });
    const answer = makeAnswer(
      "The project is approved and safe to proceed immediately with full board alignment.",
    );
    const result = detectGoverningStateDrift({
      authoritativeState: ass,
      synthesizedAnswer: answer,
      publicationState: "certified",
    });
    expect(result.severity).toBe("high");
    expect(result.withholdRecommended).toBe(true);
    expect(result.downgradeRecommended).toBe(false);
  });

  it("Rule E alone → high severity, downgradeRecommended (not withholdRecommended)", () => {
    const ass = makeASS({
      finalDecision: null,
      dominantConstraint: null,
      recommendedAction: null,
      primaryRisk: "regulatory penalty for non-compliance",
    });
    const answer = makeAnswer(
      "After review, this carries minimal risk and is fully safe. No major risks identified.",
    );
    const result = detectGoverningStateDrift({
      authoritativeState: ass,
      synthesizedAnswer: answer,
      publicationState: "certified",
    });
    expect(result.severity).toBe("high");
    expect(result.withholdRecommended).toBe(false);
    expect(result.downgradeRecommended).toBe(true);
  });

  it("two omission signals (Rules A + B) → medium severity", () => {
    const ass = makeASS({
      finalDecision: "reject the proposal",
      dominantConstraint: "regulatory compliance deadline in Q1",
      recommendedAction: null,
      primaryRisk: null,
    });
    const answer = makeAnswer(
      "The timeline looks manageable and there are budget considerations to address.",
    );
    const result = detectGoverningStateDrift({
      authoritativeState: ass,
      synthesizedAnswer: answer,
      publicationState: "certified",
    });
    expect(result.severity).toBe("medium");
    expect(result.withholdRecommended).toBe(false);
    expect(result.downgradeRecommended).toBe(true);
  });

  it("single Rule A omission alone → low severity", () => {
    const ass = makeASS({
      finalDecision: "xylophone zephyr framboise",
      dominantConstraint: null,
      recommendedAction: null,
      primaryRisk: null,
      confidenceLabel: "medium",
    });
    const answer = makeAnswer(
      "The analysis shows a complex situation that requires careful consideration and ongoing review.",
    );
    const result = detectGoverningStateDrift({
      authoritativeState: ass,
      synthesizedAnswer: answer,
      publicationState: "certified",
    });
    expect(result.severity).toBe("low");
    expect(result.downgradeRecommended).toBe(false);
    expect(result.withholdRecommended).toBe(false);
  });
});

// ─── Return value invariants ──────────────────────────────────────────────────

describe("detectGoverningStateDrift — return value invariants", () => {
  it("no-drift result is always consistent", () => {
    const result = detectGoverningStateDrift({
      authoritativeState: null,
      synthesizedAnswer: makeAnswer("test"),
      publicationState: "certified",
    });
    expect(result.driftDetected).toBe(false);
    expect(result.severity).toBe("none");
    expect(result.driftReasons).toHaveLength(0);
    expect(result.withholdRecommended).toBe(false);
    expect(result.downgradeRecommended).toBe(false);
  });

  it("withholdRecommended and downgradeRecommended are mutually exclusive when drift is detected", () => {
    const ass = makeASS({
      recommendedAction: "halt the project and reject immediately",
    });
    const answer = makeAnswer(
      "All parties are fully approved to proceed immediately with no objections.",
    );
    const result = detectGoverningStateDrift({
      authoritativeState: ass,
      synthesizedAnswer: answer,
      publicationState: "certified",
    });
    expect(result.driftDetected).toBe(true);
    expect(result.withholdRecommended && result.downgradeRecommended).toBe(false);
  });

  it("high severity with withholdRecommended never has downgradeRecommended=true", () => {
    const ass = makeASS({ recommendedAction: "stop the project" });
    const answer = makeAnswer(
      "This is approved and safe to proceed immediately with all stakeholders clear to proceed.",
    );
    const result = detectGoverningStateDrift({
      authoritativeState: ass,
      synthesizedAnswer: answer,
      publicationState: "certified",
    });
    if (result.withholdRecommended) {
      expect(result.downgradeRecommended).toBe(false);
    }
  });
});
