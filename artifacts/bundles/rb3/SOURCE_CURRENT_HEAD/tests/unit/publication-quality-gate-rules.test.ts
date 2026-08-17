// ═══════════════════════════════════════════════════════════════════════════
// Task #1334 — Publication & Quality Hardening Final Pass
//
// Tests:
//   1. checkPublicationStateInvariants — formal invariants (soft check)
//        • certified / advisory / withheld / failed invariants
//        • FAILED_WITHOUT_ERROR_CAUSE (new — requires failure signal)
//        • safety_refusal withheld exception (formally codified)
//   2. detectGeneralListicle — QG_LISTICLE_REJECT logic
//   3. detectFakeRefusal — QG_FAKE_REFUSAL logic
//   4. detectMissingDecisionBoundary — QG_MISSING_DECISION_BOUNDARY logic
//   5. detectMissingConditionalFraming — QG_MISSING_CONDITIONAL logic
//   6. _checkRepairSemanticIntegrity — deterministic post-repair guard
//        • decision removal, polarity flip, confidence value mutation
// ═══════════════════════════════════════════════════════════════════════════

import { describe, it, expect } from "vitest";
import {
  checkPublicationStateInvariants,
} from "../../server/lib/runtime/terminal-outcome/persist-terminal-outcome";
import {
  detectGeneralListicle,
  detectFakeRefusal,
  detectMissingDecisionBoundary,
  detectMissingConditionalFraming,
  _checkRepairSemanticIntegrity,
} from "../../server/lib/runtime/final-output-quality-gate";
import type { TerminalOutcome } from "../../shared/terminal-outcome";
import {
  CANONICAL_WITHHOLD_FINAL_ANSWER,
  FAILURE_ENVELOPE_FINAL_ANSWER,
} from "../../shared/terminal-outcome";

// ─── Helpers ─────────────────────────────────────────────────────────────────

const SHORT_BODY = "Short answer.";
// Must be ≥750 chars to satisfy the Task #1358 CERTIFIED/ADVISORY_OUTPUT_COLLAPSE floor
// that checkPublicationStateInvariants now enforces.
const LONG_BODY = "A".repeat(760);

function makeOutcome(
  overrides: Partial<TerminalOutcome> & { publicationState: TerminalOutcome["publicationState"] },
): TerminalOutcome {
  return {
    schemaVersion: "v2",
    sessionId: 99999,
    status:
      overrides.publicationState === "certified"
        ? "completed"
        : overrides.publicationState === "advisory"
          ? "completed_with_errors"
          : overrides.publicationState === "withheld"
            ? "withheld"
            : "failed",
    publicationState: overrides.publicationState,
    publicationReasonCode: "CERTIFIED",
    sourceAnswerType: "substantive_answer",
    finalAnswer: LONG_BODY,
    standardOutput: null,
    protocolOutput: null,
    userVisibleTitle: "Title",
    userVisibleSummary: "Summary",
    confidencePosture: "high_confidence",
    validationResult: "CERTIFIED",
    advisoryCauses: [],
    withheldCauses: [],
    failureCause: null,
    integrityScore: null,
    routePhaseCount: null,
    phasesCompleted: null,
    proofHash: null,
    debugTraceId: "trace",
    completedAt: new Date().toISOString(),
    truthIntegrityMetadata: null,
    suppressedCandidates: null,
    hasBypassBug: false,
    ...overrides,
  };
}

// ─── checkPublicationStateInvariants ─────────────────────────────────────────

describe("Task #1334 — checkPublicationStateInvariants", () => {
  describe("certified invariant", () => {
    it("passes when body >= 300 chars", () => {
      const violations = checkPublicationStateInvariants(
        makeOutcome({ publicationState: "certified", finalAnswer: LONG_BODY }),
        LONG_BODY,
      );
      expect(violations).toHaveLength(0);
    });

    it("returns CERTIFIED_BODY_TOO_SHORT when body < 300 chars", () => {
      const violations = checkPublicationStateInvariants(
        makeOutcome({ publicationState: "certified", finalAnswer: SHORT_BODY }),
        SHORT_BODY,
      );
      expect(violations.some((v) => v.invariantCode === "CERTIFIED_BODY_TOO_SHORT")).toBe(true);
    });

    it("recommends failed (not advisory) when short non-empty body", () => {
      // Advisory also requires ≥300 chars; routing to advisory with a short body
      // would cascade into a second ADVISORY_BODY_TOO_SHORT violation.
      // Correct recommendation is "failed" regardless of whether body is present.
      const violations = checkPublicationStateInvariants(
        makeOutcome({ publicationState: "certified", finalAnswer: SHORT_BODY }),
        SHORT_BODY,
      );
      const v = violations.find((v) => v.invariantCode === "CERTIFIED_BODY_TOO_SHORT");
      expect(v?.recommendation).toBe("failed");
    });

    it("recommends failed when body is null", () => {
      const violations = checkPublicationStateInvariants(
        makeOutcome({ publicationState: "certified", finalAnswer: null }),
        null,
      );
      const v = violations.find((v) => v.invariantCode === "CERTIFIED_BODY_TOO_SHORT");
      expect(v?.recommendation).toBe("failed");
    });

    it("passes when body >= 300 chars and withheldCauses is empty", () => {
      const violations = checkPublicationStateInvariants(
        makeOutcome({
          publicationState: "certified",
          finalAnswer: LONG_BODY,
          withheldCauses: [],
        }),
        LONG_BODY,
      );
      expect(violations).toHaveLength(0);
    });

    it("returns CERTIFIED_WITH_WITHHOLD_CAUSES when withheldCauses is non-empty", () => {
      const violations = checkPublicationStateInvariants(
        makeOutcome({
          publicationState: "certified",
          finalAnswer: LONG_BODY,
          withheldCauses: ["blocking_check_failed"],
        }),
        LONG_BODY,
      );
      expect(violations.some((v) => v.invariantCode === "CERTIFIED_WITH_WITHHOLD_CAUSES")).toBe(true);
    });

    it("recommends advisory (not failed) for CERTIFIED_WITH_WITHHOLD_CAUSES", () => {
      const violations = checkPublicationStateInvariants(
        makeOutcome({
          publicationState: "certified",
          finalAnswer: LONG_BODY,
          withheldCauses: ["blocking_check_failed"],
        }),
        LONG_BODY,
      );
      const v = violations.find((v) => v.invariantCode === "CERTIFIED_WITH_WITHHOLD_CAUSES");
      expect(v?.recommendation).toBe("advisory");
    });

    it("accumulates both violations when certified has short body AND withheldCauses", () => {
      const violations = checkPublicationStateInvariants(
        makeOutcome({
          publicationState: "certified",
          finalAnswer: SHORT_BODY,
          withheldCauses: ["blocking_check_failed"],
        }),
        SHORT_BODY,
      );
      expect(violations.some((v) => v.invariantCode === "CERTIFIED_BODY_TOO_SHORT")).toBe(true);
      expect(violations.some((v) => v.invariantCode === "CERTIFIED_WITH_WITHHOLD_CAUSES")).toBe(true);
      expect(violations.length).toBe(2);
    });
  });

  describe("advisory invariant", () => {
    it("passes when body >= 300 chars and degradation reason present", () => {
      const violations = checkPublicationStateInvariants(
        makeOutcome({
          publicationState: "advisory",
          finalAnswer: LONG_BODY,
          advisoryCauses: ["validator_downgraded"],
          publicationReasonCode: "ADVISORY_TRUST_DEGRADED",
        }),
        LONG_BODY,
      );
      expect(violations).toHaveLength(0);
    });

    it("returns ADVISORY_BODY_TOO_SHORT when body < 300 chars", () => {
      const violations = checkPublicationStateInvariants(
        makeOutcome({
          publicationState: "advisory",
          finalAnswer: SHORT_BODY,
          advisoryCauses: ["validator_downgraded"],
          publicationReasonCode: "ADVISORY_TRUST_DEGRADED",
        }),
        SHORT_BODY,
      );
      expect(violations.some((v) => v.invariantCode === "ADVISORY_BODY_TOO_SHORT")).toBe(true);
    });

    it("returns ADVISORY_NO_DEGRADATION_REASON when advisoryCauses is empty", () => {
      const violations = checkPublicationStateInvariants(
        makeOutcome({
          publicationState: "advisory",
          finalAnswer: LONG_BODY,
          advisoryCauses: [],
          publicationReasonCode: "ADVISORY_TRUST_DEGRADED",
        }),
        LONG_BODY,
      );
      expect(violations.some((v) => v.invariantCode === "ADVISORY_NO_DEGRADATION_REASON")).toBe(true);
    });

    it("returns both violations when body is short AND no causes", () => {
      const violations = checkPublicationStateInvariants(
        makeOutcome({
          publicationState: "advisory",
          finalAnswer: SHORT_BODY,
          advisoryCauses: [],
          publicationReasonCode: "ADVISORY_TRUST_DEGRADED",
        }),
        SHORT_BODY,
      );
      expect(violations.length).toBeGreaterThanOrEqual(2);
    });
  });

  describe("withheld invariant", () => {
    it("passes when body is null", () => {
      const violations = checkPublicationStateInvariants(
        makeOutcome({
          publicationState: "withheld",
          finalAnswer: null,
          withheldCauses: ["empty_or_invalid"],
          publicationReasonCode: "WITHHELD_EMPTY_OR_INVALID",
        }),
        null,
      );
      expect(violations).toHaveLength(0);
    });

    it("passes when body is the canonical withhold envelope", () => {
      const violations = checkPublicationStateInvariants(
        makeOutcome({
          publicationState: "withheld",
          finalAnswer: CANONICAL_WITHHOLD_FINAL_ANSWER,
          withheldCauses: ["validator_blocking"],
          publicationReasonCode: "WITHHELD_VALIDATOR_BLOCKING",
        }),
        CANONICAL_WITHHOLD_FINAL_ANSWER,
      );
      expect(violations).toHaveLength(0);
    });

    it("passes when sourceAnswerType is safety_refusal even with non-canonical body", () => {
      const violations = checkPublicationStateInvariants(
        makeOutcome({
          publicationState: "withheld",
          finalAnswer: LONG_BODY,
          sourceAnswerType: "safety_refusal",
          withheldCauses: ["safety_block"],
          publicationReasonCode: "WITHHELD_SAFETY",
        }),
        LONG_BODY,
      );
      expect(violations).toHaveLength(0);
    });

    it("returns WITHHELD_WITH_NONEMPTY_BODY when non-canonical, non-null body and not safety", () => {
      const violations = checkPublicationStateInvariants(
        makeOutcome({
          publicationState: "withheld",
          finalAnswer: LONG_BODY,
          sourceAnswerType: "substantive_answer",
          withheldCauses: ["validator_blocking"],
          publicationReasonCode: "WITHHELD_VALIDATOR_BLOCKING",
        }),
        LONG_BODY,
      );
      expect(violations.some((v) => v.invariantCode === "WITHHELD_WITH_NONEMPTY_BODY")).toBe(true);
    });

    it("returns WITHHELD_WITH_NONEMPTY_BODY for a short non-canonical body (not safety)", () => {
      const violations = checkPublicationStateInvariants(
        makeOutcome({
          publicationState: "withheld",
          finalAnswer: "tiny non-canonical body",
          sourceAnswerType: "substantive_answer",
          withheldCauses: ["validator_blocking"],
          publicationReasonCode: "WITHHELD_VALIDATOR_BLOCKING",
        }),
        "tiny non-canonical body",
      );
      expect(violations.some((v) => v.invariantCode === "WITHHELD_WITH_NONEMPTY_BODY")).toBe(true);
    });

    it("recommends advisory when withheld has non-canonical non-empty body", () => {
      const violations = checkPublicationStateInvariants(
        makeOutcome({
          publicationState: "withheld",
          finalAnswer: LONG_BODY,
          sourceAnswerType: "substantive_answer",
          withheldCauses: ["validator_blocking"],
          publicationReasonCode: "WITHHELD_VALIDATOR_BLOCKING",
        }),
        LONG_BODY,
      );
      const v = violations.find((v) => v.invariantCode === "WITHHELD_WITH_NONEMPTY_BODY");
      expect(v?.recommendation).toBe("advisory");
    });
  });

  describe("failed invariant", () => {
    it("passes when body is null (standard failure)", () => {
      const violations = checkPublicationStateInvariants(
        makeOutcome({
          publicationState: "failed",
          finalAnswer: null,
          failureCause: "TimeoutError",
          publicationReasonCode: "RUNTIME_FAILURE",
        }),
        null,
      );
      expect(violations).toHaveLength(0);
    });

    it("passes when body is the canonical failure envelope", () => {
      const violations = checkPublicationStateInvariants(
        makeOutcome({
          publicationState: "failed",
          finalAnswer: FAILURE_ENVELOPE_FINAL_ANSWER,
          failureCause: "TimeoutError",
          publicationReasonCode: "RUNTIME_FAILURE",
        }),
        FAILURE_ENVELOPE_FINAL_ANSWER,
      );
      expect(violations).toHaveLength(0);
    });

    it("returns FAILED_WITH_NONEMPTY_BODY when body is non-canonical (arbitrary string)", () => {
      const violations = checkPublicationStateInvariants(
        makeOutcome({
          publicationState: "failed",
          finalAnswer: "some arbitrary non-canonical body",
          failureCause: "TimeoutError",
          publicationReasonCode: "RUNTIME_FAILURE",
        }),
        "some arbitrary non-canonical body",
      );
      expect(violations.some((v) => v.invariantCode === "FAILED_WITH_NONEMPTY_BODY")).toBe(true);
    });

    it("returns FAILED_WITH_NONEMPTY_BODY when body is substantive with no cause", () => {
      const violations = checkPublicationStateInvariants(
        makeOutcome({
          publicationState: "failed",
          finalAnswer: LONG_BODY,
          failureCause: null,
          publicationReasonCode: "",
        }),
        LONG_BODY,
      );
      expect(violations.some((v) => v.invariantCode === "FAILED_WITH_NONEMPTY_BODY")).toBe(true);
    });

    it("recommends advisory when failed state has non-canonical non-empty body", () => {
      const violations = checkPublicationStateInvariants(
        makeOutcome({
          publicationState: "failed",
          finalAnswer: LONG_BODY,
          failureCause: null,
          publicationReasonCode: "",
        }),
        LONG_BODY,
      );
      const v = violations.find((v) => v.invariantCode === "FAILED_WITH_NONEMPTY_BODY");
      expect(v?.recommendation).toBe("advisory");
    });

    it("returns FAILED_WITHOUT_ERROR_CAUSE when failed state has no failureCause or reasonCode", () => {
      // Spec: failed = runtime error OR pre-synthesis failure. A failed row with
      // neither failureCause nor publicationReasonCode is unclassified and cannot
      // be diagnosed. The invariant requires at least one failure signal.
      const violations = checkPublicationStateInvariants(
        makeOutcome({
          publicationState: "failed",
          finalAnswer: null,
          failureCause: null,
          publicationReasonCode: "",
        }),
        null,
      );
      expect(violations.some((v) => v.invariantCode === "FAILED_WITHOUT_ERROR_CAUSE")).toBe(true);
    });

    it("FAILED_WITHOUT_ERROR_CAUSE recommends 'failed' (not advisory)", () => {
      const violations = checkPublicationStateInvariants(
        makeOutcome({
          publicationState: "failed",
          finalAnswer: null,
          failureCause: null,
          publicationReasonCode: "",
        }),
        null,
      );
      const v = violations.find((v) => v.invariantCode === "FAILED_WITHOUT_ERROR_CAUSE");
      expect(v?.recommendation).toBe("failed");
    });

    it("does NOT return FAILED_WITHOUT_ERROR_CAUSE when failureCause is present", () => {
      const violations = checkPublicationStateInvariants(
        makeOutcome({
          publicationState: "failed",
          finalAnswer: null,
          failureCause: "TimeoutError",
          publicationReasonCode: "",
        }),
        null,
      );
      expect(violations.some((v) => v.invariantCode === "FAILED_WITHOUT_ERROR_CAUSE")).toBe(false);
    });

    it("does NOT return FAILED_WITHOUT_ERROR_CAUSE when publicationReasonCode is present", () => {
      const violations = checkPublicationStateInvariants(
        makeOutcome({
          publicationState: "failed",
          finalAnswer: null,
          failureCause: null,
          publicationReasonCode: "RUNTIME_FAILURE",
        }),
        null,
      );
      expect(violations.some((v) => v.invariantCode === "FAILED_WITHOUT_ERROR_CAUSE")).toBe(false);
    });

    it("returns FAILED_WITHOUT_ERROR_CAUSE for canonical failure envelope with no failure signal", () => {
      // The canonical failure envelope is a body format, not itself a failure signal.
      // Even when body = FAILURE_ENVELOPE_FINAL_ANSWER, a missing failureCause and
      // publicationReasonCode means the failure is unclassified and unauditable.
      const violations = checkPublicationStateInvariants(
        makeOutcome({
          publicationState: "failed",
          finalAnswer: FAILURE_ENVELOPE_FINAL_ANSWER,
          failureCause: null,
          publicationReasonCode: "",
        }),
        FAILURE_ENVELOPE_FINAL_ANSWER,
      );
      expect(violations.some((v) => v.invariantCode === "FAILED_WITHOUT_ERROR_CAUSE")).toBe(true);
    });
  });

  describe("withheld invariant — safety_refusal exception (formally codified)", () => {
    // The safety_refusal exception is intentional: when sourceAnswerType ===
    // "safety_refusal", the withheld body carries a user-facing safety message
    // that must not be rerouted to advisory (which would surface the content).
    // The exception is limited to safety_refusal only.
    it("passes WITHHELD_WITH_NONEMPTY_BODY check for safety_refusal bodies (formally exempt)", () => {
      const violations = checkPublicationStateInvariants(
        makeOutcome({
          publicationState: "withheld",
          finalAnswer: LONG_BODY,
          sourceAnswerType: "safety_refusal",
          withheldCauses: ["safety_block"],
          publicationReasonCode: "WITHHELD_SAFETY",
        }),
        LONG_BODY,
      );
      expect(violations.some((v) => v.invariantCode === "WITHHELD_WITH_NONEMPTY_BODY")).toBe(false);
    });

    it("returns WITHHELD_WITH_NONEMPTY_BODY for non-safety withheld with substantive body", () => {
      // Only safety_refusal is exempt; all other sourceAnswerTypes with non-canonical
      // withheld bodies violate the invariant.
      const violations = checkPublicationStateInvariants(
        makeOutcome({
          publicationState: "withheld",
          finalAnswer: LONG_BODY,
          sourceAnswerType: "substantive_answer",
          withheldCauses: ["validator_blocking"],
          publicationReasonCode: "WITHHELD_VALIDATOR_BLOCKING",
        }),
        LONG_BODY,
      );
      expect(violations.some((v) => v.invariantCode === "WITHHELD_WITH_NONEMPTY_BODY")).toBe(true);
    });
  });
});

// ─── detectGeneralListicle (QG_LISTICLE_REJECT) ──────────────────────────────

describe("Task #1334 — detectGeneralListicle (QG_LISTICLE_REJECT)", () => {
  const normalInput = "What do you think about this situation?";

  it("does not flag prose paragraphs", () => {
    const output = [
      "This is a substantial paragraph that explains the topic in depth.",
      "It continues with more specific points and analysis.",
      "The reasoning chain is explicit and well-connected throughout.",
      "Finally, the answer concludes with a concrete recommendation based on evidence.",
    ].join(" ");
    const result = detectGeneralListicle(output, normalInput);
    expect(result.isListicle).toBe(false);
  });

  it("flags output that is 100% bullet points with < 300 prose chars", () => {
    const output = [
      "- Point one about the situation",
      "- Point two about the situation",
      "- Point three about the situation",
      "- Point four about the situation",
      "- Point five about the situation",
      "- Point six about the situation",
    ].join("\n");
    const result = detectGeneralListicle(output, normalInput);
    expect(result.isListicle).toBe(true);
    expect(result.bulletRatio).toBeCloseTo(1.0);
  });

  it("does not flag when user explicitly asked for a list", () => {
    const output = [
      "- Item one",
      "- Item two",
      "- Item three",
      "- Item four",
      "- Item five",
      "- Item six",
    ].join("\n");
    const result = detectGeneralListicle(output, "Give me a list of recommendations");
    expect(result.isListicle).toBe(false);
  });

  it("does not flag when fewer than 3 lines", () => {
    const result = detectGeneralListicle("- Short answer.", normalInput);
    expect(result.isListicle).toBe(false);
  });

  it("does not flag when bullet ratio < 0.8", () => {
    const output = [
      "This is substantial prose at the start. ",
      "More prose here explaining the context. ",
      "- Bullet one",
      "- Bullet two",
      "- Bullet three",
      "And a concluding prose paragraph with enough content to explain the reasoning.",
    ].join("\n");
    const result = detectGeneralListicle(output, normalInput);
    expect(result.bulletRatio).toBeLessThan(0.8);
    expect(result.isListicle).toBe(false);
  });
});

// ─── detectFakeRefusal (QG_FAKE_REFUSAL) ─────────────────────────────────────

describe("Task #1334 — detectFakeRefusal (QG_FAKE_REFUSAL)", () => {
  it("does not flag a substantive answer without refusal", () => {
    const result = detectFakeRefusal(
      "Based on the available evidence, the most likely outcome is X because the conditions favor it.",
    );
    expect(result.isFakeRefusal).toBe(false);
    expect(result.matchedPattern).toBeNull();
  });

  it("flags a bare refusal with no reasoning chain", () => {
    const result = detectFakeRefusal(
      "I cannot determine the outcome of this situation. There is simply no way to know.",
    );
    expect(result.isFakeRefusal).toBe(true);
    expect(result.matchedPattern).not.toBeNull();
    expect(result.hasReasoning).toBe(false);
  });

  it("does NOT flag a refusal that includes a reasoning chain", () => {
    const result = detectFakeRefusal(
      "I cannot determine the exact outcome because the available data is incomplete and the variables are highly interdependent. Since we lack baseline measurements, any estimate would be speculative.",
    );
    expect(result.isFakeRefusal).toBe(false);
    expect(result.hasReasoning).toBe(true);
  });

  it("flags 'this question is unanswerable' with no reasoning", () => {
    const result = detectFakeRefusal("This question is unanswerable without more context.");
    expect(result.isFakeRefusal).toBe(true);
  });

  it("does not flag when no refusal pattern is present", () => {
    const result = detectFakeRefusal("Here is my analysis of the situation.");
    expect(result.isFakeRefusal).toBe(false);
    expect(result.matchedPattern).toBeNull();
  });

  it("uses case-insensitive matching for refusal patterns", () => {
    const result = detectFakeRefusal("I CANNOT DETERMINE the correct answer here.");
    expect(result.matchedPattern).not.toBeNull();
  });
});

// ─── detectMissingDecisionBoundary (QG_MISSING_DECISION_BOUNDARY) ────────────

describe("Task #1334 — detectMissingDecisionBoundary (QG_MISSING_DECISION_BOUNDARY)", () => {
  it("returns isMissing=false for non-decision route families", () => {
    const result = detectMissingDecisionBoundary("Any output here.", "personal_advisory_reflection");
    expect(result.isMissing).toBe(false);
  });

  it("returns isMissing=false when routeFamily is null", () => {
    const result = detectMissingDecisionBoundary("Any output.", null);
    expect(result.isMissing).toBe(false);
  });

  it("returns isMissing=true for decision family when output lacks decision statement", () => {
    const result = detectMissingDecisionBoundary(
      "This is a thorough analysis of the situation with many considerations.",
      "decision_analysis",
    );
    expect(result.isMissing).toBe(true);
  });

  it("passes when output contains 'Decision:' header", () => {
    const result = detectMissingDecisionBoundary(
      "Analysis of situation.\n\nDecision: You should proceed with option A.\n\nMore details follow.",
      "decision_analysis",
    );
    expect(result.isMissing).toBe(false);
  });

  it("passes when output contains 'Recommendation:' header", () => {
    const result = detectMissingDecisionBoundary(
      "Background context.\n\nRecommendation: Choose the conservative approach.",
      "decision_advisory",
    );
    expect(result.isMissing).toBe(false);
  });

  it("passes when output contains 'I recommend'", () => {
    const result = detectMissingDecisionBoundary(
      "Based on the evidence, I recommend proceeding with the proposal.",
      "decision_analysis",
    );
    expect(result.isMissing).toBe(false);
  });
});

// ─── detectMissingConditionalFraming (QG_MISSING_CONDITIONAL) ────────────────

describe("Task #1334 — detectMissingConditionalFraming (QG_MISSING_CONDITIONAL)", () => {
  it("returns isMissing=false for non-conditional route families", () => {
    const result = detectMissingConditionalFraming("Any output here.", "decision_analysis");
    expect(result.isMissing).toBe(false);
  });

  it("returns isMissing=false when routeFamily is null", () => {
    const result = detectMissingConditionalFraming("Any output.", null);
    expect(result.isMissing).toBe(false);
  });

  it("returns isMissing=true for conditional family without conditional framing", () => {
    const result = detectMissingConditionalFraming(
      "This is a thorough analysis without any conditional structure.",
      "conditional_reasoning",
    );
    expect(result.isMissing).toBe(true);
  });

  it("passes when output contains 'if...then' construction", () => {
    const result = detectMissingConditionalFraming(
      "If the market conditions remain stable then the investment would be favorable.",
      "conditional_reasoning",
    );
    expect(result.isMissing).toBe(false);
  });

  it("passes when output contains 'in the event that'", () => {
    const result = detectMissingConditionalFraming(
      "In the event that the proposal is rejected, you should pursue the alternative route.",
      "conditional_reasoning",
    );
    expect(result.isMissing).toBe(false);
  });

  it("passes when output contains 'would depend on'", () => {
    const result = detectMissingConditionalFraming(
      "The outcome would depend on several key factors including market timing.",
      "conditional_analysis",
    );
    expect(result.isMissing).toBe(false);
  });

  it("passes when output contains 'contingent on'", () => {
    const result = detectMissingConditionalFraming(
      "Success is contingent on whether the team can execute the plan in time.",
      "conditional_reasoning",
    );
    expect(result.isMissing).toBe(false);
  });
});

// ─── _checkRepairSemanticIntegrity (Task #1334) ───────────────────────────────
// Tests the deterministic post-repair semantic integrity guard that enforces
// repair constraints in code rather than relying solely on LLM prompt compliance.

describe("Task #1334 — _checkRepairSemanticIntegrity deterministic guard", () => {
  it("returns null (no violation) when pre and post are semantically equivalent", () => {
    const pre = "Decision: Proceed with the acquisition. The evidence supports moving forward.";
    const post = "Decision: Proceed with the acquisition. The evidence strongly supports moving forward.";
    expect(_checkRepairSemanticIntegrity(pre, post)).toBeNull();
  });

  it("returns null when neither pre nor post has a decision marker", () => {
    const pre = "The situation requires careful consideration of all factors involved.";
    const post = "The situation requires careful and thorough consideration of all factors involved here.";
    expect(_checkRepairSemanticIntegrity(pre, post)).toBeNull();
  });

  it("returns violation when repair removes a decision statement", () => {
    const pre =
      "The evidence is mixed but points toward caution. Decision: Do not proceed at this time. " +
      "Additional data should be gathered before committing.";
    const post =
      "The evidence is mixed but points toward caution. " +
      "Additional data should be gathered before committing resources.";
    const result = _checkRepairSemanticIntegrity(pre, post);
    expect(result).not.toBeNull();
    expect(result?.violated).toBe(true);
    expect(result?.reason).toContain("repair_removed_decision_statement");
  });

  it("returns violation when repair flips decision polarity (proceed → advise against)", () => {
    const pre =
      "After reviewing the evidence, Decision: Proceed with the proposed strategy. " +
      "The timing is favorable and the risk is manageable.";
    const post =
      "After reviewing the evidence, Decision: Advise against the proposed strategy. " +
      "The timing is unfavorable given current conditions.";
    const result = _checkRepairSemanticIntegrity(pre, post);
    expect(result).not.toBeNull();
    expect(result?.violated).toBe(true);
    expect(result?.reason).toContain("repair_flipped_decision_polarity");
  });

  it("returns violation when repair changes confidence percentage values", () => {
    const pre =
      "The analysis indicates a 70% likelihood of success given current conditions. " +
      "Recommendation: Proceed with moderate confidence.";
    const post =
      "The analysis indicates a 30% likelihood of success given current conditions. " +
      "Recommendation: Proceed with moderate confidence.";
    const result = _checkRepairSemanticIntegrity(pre, post);
    expect(result).not.toBeNull();
    expect(result?.violated).toBe(true);
    expect(result?.reason).toContain("repair_mutated_confidence_values");
  });

  it("returns violation when repair changes X/10 rating values", () => {
    const pre =
      "Overall risk rating: 8/10. Recommendation: Proceed only with strong mitigations in place.";
    const post =
      "Overall risk rating: 3/10. Recommendation: Proceed only with strong mitigations in place.";
    const result = _checkRepairSemanticIntegrity(pre, post);
    expect(result).not.toBeNull();
    expect(result?.violated).toBe(true);
    expect(result?.reason).toContain("repair_mutated_confidence_values");
  });

  it("returns null when confidence values match pre and post repair", () => {
    const pre =
      "Risk level: 7/10. The 65% probability of success is based on historical data. " +
      "Recommendation: Proceed with documented checkpoints at each milestone.";
    const post =
      "Risk level: 7/10. The 65% probability of success is based on extensive historical data. " +
      "Recommendation: Proceed with documented checkpoints at each milestone.";
    expect(_checkRepairSemanticIntegrity(pre, post)).toBeNull();
  });

  it("returns violation when pre has confidence values but post removes them (removal = mutation)", () => {
    // Dropping a confidence score changes the epistemic weight of the output.
    // Removal is treated as a mutation: pre=[70%] post=[] → violation.
    const pre = "Confidence: 70% based on current data. Proceed with monitoring.";
    const post = "The level of confidence is high based on current data. Proceed with monitoring.";
    const result = _checkRepairSemanticIntegrity(pre, post);
    expect(result).not.toBeNull();
    expect(result?.violated).toBe(true);
    expect(result?.reason).toContain("repair_mutated_confidence_values");
  });

  it("returns violation when repair injects a new numerical claim not in pre-repair", () => {
    // Repairs must not invent new factual assertions. If post-repair contains a
    // multi-digit numerical value not present in pre-repair, the guard flags it
    // as a potential unsupported conclusion injection.
    const pre =
      "The analysis suggests caution. Decision: Proceed with limited scope. " +
      "Monitor progress at regular intervals.";
    const post =
      "The analysis suggests caution. Decision: Proceed with limited scope. " +
      "Monitor progress every 30 days and review at the 90-day mark.";
    const result = _checkRepairSemanticIntegrity(pre, post);
    expect(result).not.toBeNull();
    expect(result?.violated).toBe(true);
    expect(result?.reason).toContain("repair_injected_new_numerical_claims");
  });

  it("returns null when post-repair introduces no new numerical claims", () => {
    const pre =
      "The analysis suggests caution. Decision: Proceed with limited scope. " +
      "Monitor progress at regular intervals.";
    const post =
      "The analysis suggests caution. Decision: Proceed with limited scope. " +
      "Monitor progress at regular intervals and document findings.";
    expect(_checkRepairSemanticIntegrity(pre, post)).toBeNull();
  });

  it("detects polarity flip using 'reject' (typo fix: reject reject → reject)", () => {
    // Verifies that the polarity regex correctly uses 'reject' (not the former
    // 'reject reject' typo) so a single-word rejection is caught.
    const pre =
      "After reviewing the risks, Decision: Proceed with the partnership agreement. " +
      "The due-diligence findings support moving forward.";
    const post =
      "After reviewing the risks, Decision: Reject the partnership agreement. " +
      "The due-diligence findings reveal unacceptable exposure.";
    const result = _checkRepairSemanticIntegrity(pre, post);
    expect(result).not.toBeNull();
    expect(result?.violated).toBe(true);
    expect(result?.reason).toContain("repair_flipped_decision_polarity");
  });
});
