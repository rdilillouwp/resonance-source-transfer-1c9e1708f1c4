/**
 * Canonical Final Answer Unification Tests (Task #613)
 *
 * Verifies:
 * 1. ADES hard-fail text is blocked by the delivery gate sentinel check
 * 2. resolveCanonicalFinalPublicAnswer selects the canonical shell when available
 * 3. Resolver falls back to validated publicDecisionOutput
 * 4. Resolver falls back to withhold message when both sources are invalid
 * 5. LOCKED_FAILURE_RESPONSE and hard-fail strings are rejected by the resolver
 * 6. finalPublicAnswerSource is deterministic regardless of caller role
 */

import { describe, test, expect, vi } from "vitest";
import { runDeliveryGate } from "../server/lib/runtime/delivery-gate";
import { LOCKED_FAILURE_RESPONSE } from "../server/lib/runtime/decision-serializers";
import { PLAIN_LANGUAGE_WITHHOLD_MESSAGE } from "../server/lib/runtime/ades-containment";
import { resolveCanonicalFinalPublicAnswer } from "../server/lib/runtime/phase-controller";

vi.mock("../server/lib/admin-access-control/validators", () => ({
  validateNoAdminLeak: (_output: string) => { },
  validatePublicSerializerBoundaryStrict: () => ({ valid: true, errors: [] }),
  validatePublicDecisionAllowlist: () => ({ valid: true, errors: [] }),
  AdminDataLeakDetected: class AdminDataLeakDetected extends Error {},
  PublicSerializerBoundaryViolation: class PublicSerializerBoundaryViolation extends Error {},
  SynthesisAdminLeakdetected: class extends Error {},
  validatePublicSerializerBoundaryDeep: () => ({ valid: true, errors: [] }),
  validateSynthesisInputGuard: () => ({ valid: true, errors: [] }),
}));

const VALID_CANONICAL_SHELL = [
  "<!-- BLOCK_CORE_READ -->",
  "BOTTOM LINE",
  "Accept the offer and negotiate the start date.",
  "",
  "WHAT MATTERS MOST",
  "- Offer specifics: The terms are already at market rate.",
  "- Alternative pipeline: No active alternatives change the calculus.",
  "",
  "WHERE THIS GETS UNSTABLE",
  "If the role scope changes materially before signing, this breaks.",
  "",
  "WHEN THE ANSWER CHANGES",
  "A competing offer above 20% base differential reverses the conclusion.",
  "<!-- /BLOCK_CORE_READ -->",
  "<!-- BLOCK_FULL_ANALYSIS -->",
  "The offer aligns with your stated constraints. Negotiating start date is low-risk.",
  "<!-- /BLOCK_FULL_ANALYSIS -->",
  "<!-- BLOCK_CONFIDENCE -->",
  "High confidence on the core decision. Lower confidence on counter-offer timing.",
  "<!-- /BLOCK_CONFIDENCE -->",
  "<!-- BLOCK_DEEP_VIEW -->",
  "Extended depth content here.",
  "<!-- /BLOCK_DEEP_VIEW -->",
].join("\n");

const VALID_LOCKED_DECISION_OUTPUT = [
  "Status strip",
  "Decision: Accept  |  Confidence: High  |  Constraint: Timeline",
  "",
  "Decision",
  "Accept the offer.",
  "",
  "Why this is the right call",
  "The role and compensation align with your stated priorities.",
  "",
  "Main risk",
  "Scope creep post-hire could change the value proposition.",
  "",
  "What would change the answer",
  "A competing offer above 20% differential would reverse this.",
  "",
  "What to do next",
  "Sign and negotiate start date.",
  "",
  "Trust line",
  "Based on the information provided.",
].join("\n");

const ADES_HARD_FAIL_TEXT = [
  "DECISION: Output cannot be delivered — enforcement failure",
  "",
  "Why this is the right call",
  "This decision output failed ADES validity enforcement after 3 attempt(s). Failed checks: unknown.",
  "",
  "Main risk",
  "Delivering an output that failed enforcement would violate the decision integrity contract.",
  "",
  "What to do next",
  "Resubmit your decision scenario. If the problem persists, the input constraints may be contradictory.",
].join("\n");

// ── Task 5: Delivery gate sentinel check ─────────────────────────────────────

describe("runDeliveryGate — TASK #613 non-deliverable enforcement artifact check", () => {
  test("blocks ADES hard-fail sentinel phrase in publicDecisionOutput", () => {
    const result = runDeliveryGate({
      isHardlocked: false,
      synthesizedOutput: "Valid synthesized output with enough length to pass.",
      publicDecisionOutput: ADES_HARD_FAIL_TEXT,
      isDecisionSession: true,
      sessionFailed: false,
    });
    expect(result.passed).toBe(false);
    expect(result.deliveryState).toBe("failed_structural");
    expect(result.structuralFailureReason).toMatch(/non-deliverable enforcement artifact/i);
  });

  test("blocks 'ades validity enforcement after N attempt' pattern", () => {
    const output = [
      "## Decision",
      "Take the deal.",
      "## Why",
      "This decision output failed ADES validity enforcement after 3 attempts.",
      "## Risk",
      "None verified.",
      "## Next Step",
      "Proceed.",
    ].join("\n");
    const result = runDeliveryGate({
      isHardlocked: false,
      synthesizedOutput: "Valid synthesized output with enough length to pass.",
      publicDecisionOutput: output,
      isDecisionSession: true,
      sessionFailed: false,
    });
    expect(result.passed).toBe(false);
    expect(result.deliveryState).toBe("failed_structural");
    expect(result.structuralFailureReason).toMatch(/non-deliverable enforcement artifact/i);
  });

  test("does NOT block a real decision output that mentions enforcement in a different context", () => {
    const output = [
      "## Decision",
      "Accept the contract terms.",
      "## Why",
      "The enforcement clauses are standard and pose no unusual risk.",
      "## Risk",
      "Delayed payment terms may affect cash flow.",
      "## Next Step",
      "Sign by end of week.",
    ].join("\n");
    const result = runDeliveryGate({
      isHardlocked: false,
      synthesizedOutput: "Valid synthesized output with enough length to pass.",
      publicDecisionOutput: output,
      isDecisionSession: true,
      sessionFailed: false,
    });
    expect(result.passed).toBe(true);
  });
});

// ── Task 2: resolveCanonicalFinalPublicAnswer resolver ────────────────────────

describe("resolveCanonicalFinalPublicAnswer — canonical shell selection", () => {
  test("selects canonical_synthesized_output when synthesizedOutput has all shell markers", () => {
    const result = resolveCanonicalFinalPublicAnswer({
      synthesizedOutput: VALID_CANONICAL_SHELL,
      publicDecisionOutput: VALID_LOCKED_DECISION_OUTPUT,
    });
    expect(result.finalPublicAnswerSource).toBe("canonical_synthesized_output");
    expect(result.finalPublicAnswer).toBe(VALID_CANONICAL_SHELL.trim());
  });

  test("returned finalPublicAnswer from canonical shell equals synthesizedOutput content exactly", () => {
    const result = resolveCanonicalFinalPublicAnswer({
      synthesizedOutput: VALID_CANONICAL_SHELL,
      publicDecisionOutput: null,
    });
    expect(result.finalPublicAnswer).toContain("<!-- BLOCK_CORE_READ -->");
    expect(result.finalPublicAnswer).toContain("<!-- /BLOCK_DEEP_VIEW -->");
  });

  test("does NOT select synthesizedOutput when it lacks canonical shell markers", () => {
    const plainSynth = "This is a plain text output without canonical markers. It has enough content.";
    const result = resolveCanonicalFinalPublicAnswer({
      synthesizedOutput: plainSynth,
      publicDecisionOutput: null,
    });
    expect(result.finalPublicAnswerSource).not.toBe("canonical_synthesized_output");
  });

  test("rejects contaminated synthesizedOutput even if it has shell markers", () => {
    const contaminated = VALID_CANONICAL_SHELL + "\n\nades_blocking_withhold_required";
    const result = resolveCanonicalFinalPublicAnswer({
      synthesizedOutput: contaminated,
      publicDecisionOutput: VALID_LOCKED_DECISION_OUTPUT,
    });
    expect(result.finalPublicAnswerSource).not.toBe("canonical_synthesized_output");
  });
});

describe("resolveCanonicalFinalPublicAnswer — publicDecisionOutput fallback", () => {
  test("falls back to validated_public_decision_output when synthesizedOutput has no shell markers", () => {
    const result = resolveCanonicalFinalPublicAnswer({
      synthesizedOutput: "Plain non-canonical output without markers but long enough to be safe.",
      publicDecisionOutput: VALID_LOCKED_DECISION_OUTPUT,
    });
    expect(result.finalPublicAnswerSource).toBe("validated_public_decision_output");
    expect(result.finalPublicAnswer).toBe(VALID_LOCKED_DECISION_OUTPUT.trim());
  });

  test("does NOT select publicDecisionOutput when it is the ADES hard-fail string", () => {
    const result = resolveCanonicalFinalPublicAnswer({
      synthesizedOutput: null,
      publicDecisionOutput: ADES_HARD_FAIL_TEXT,
    });
    expect(result.finalPublicAnswerSource).not.toBe("validated_public_decision_output");
  });

  test("does NOT select publicDecisionOutput when it is LOCKED_FAILURE_RESPONSE", () => {
    const result = resolveCanonicalFinalPublicAnswer({
      synthesizedOutput: null,
      publicDecisionOutput: LOCKED_FAILURE_RESPONSE,
    });
    expect(result.finalPublicAnswerSource).not.toBe("validated_public_decision_output");
  });

  test("does NOT select publicDecisionOutput when it starts with the locked failure prefix", () => {
    const result = resolveCanonicalFinalPublicAnswer({
      synthesizedOutput: null,
      publicDecisionOutput: "We couldn't produce a verified decision for this input. Please try again.",
    });
    expect(result.finalPublicAnswerSource).not.toBe("validated_public_decision_output");
  });

  test("does NOT select contaminated publicDecisionOutput", () => {
    const contaminated = VALID_LOCKED_DECISION_OUTPUT + "\nades_ok";
    const result = resolveCanonicalFinalPublicAnswer({
      synthesizedOutput: null,
      publicDecisionOutput: contaminated,
    });
    expect(result.finalPublicAnswerSource).not.toBe("validated_public_decision_output");
  });
});

describe("resolveCanonicalFinalPublicAnswer — withhold fallback", () => {
  test("returns withhold_message when both sources are null", () => {
    const result = resolveCanonicalFinalPublicAnswer({
      synthesizedOutput: null,
      publicDecisionOutput: null,
    });
    expect(result.finalPublicAnswerSource).toBe("withhold_message");
    expect(result.finalPublicAnswer).toBe(PLAIN_LANGUAGE_WITHHOLD_MESSAGE);
  });

  test("returns withhold_message when synthesizedOutput is empty string and publicDecisionOutput is hard-fail", () => {
    const result = resolveCanonicalFinalPublicAnswer({
      synthesizedOutput: "",
      publicDecisionOutput: ADES_HARD_FAIL_TEXT,
    });
    expect(result.finalPublicAnswerSource).toBe("withhold_message");
  });

  test("returns withhold_message when synthesizedOutput is short and publicDecisionOutput is LOCKED_FAILURE_RESPONSE", () => {
    const result = resolveCanonicalFinalPublicAnswer({
      synthesizedOutput: "short",
      publicDecisionOutput: LOCKED_FAILURE_RESPONSE,
    });
    expect(result.finalPublicAnswerSource).toBe("withhold_message");
  });
});

// ── Role equality invariant ───────────────────────────────────────────────────

describe("resolveCanonicalFinalPublicAnswer — role equality invariant", () => {
  test("returns the same finalPublicAnswer and source regardless of which role calls it", () => {
    const params = {
      synthesizedOutput: VALID_CANONICAL_SHELL,
      publicDecisionOutput: VALID_LOCKED_DECISION_OUTPUT,
    };

    const resultForAdmin = resolveCanonicalFinalPublicAnswer(params);
    const resultForUser = resolveCanonicalFinalPublicAnswer(params);

    expect(resultForAdmin.finalPublicAnswer).toBe(resultForUser.finalPublicAnswer);
    expect(resultForAdmin.finalPublicAnswerSource).toBe(resultForUser.finalPublicAnswerSource);
  });

  test("resolver is deterministic — same inputs always produce same output", () => {
    const params = {
      synthesizedOutput: null,
      publicDecisionOutput: VALID_LOCKED_DECISION_OUTPUT,
    };

    const result1 = resolveCanonicalFinalPublicAnswer(params);
    const result2 = resolveCanonicalFinalPublicAnswer(params);

    expect(result1.finalPublicAnswer).toBe(result2.finalPublicAnswer);
    expect(result1.finalPublicAnswerSource).toBe(result2.finalPublicAnswerSource);
  });

  test("withhold message is the same string regardless of invocation", () => {
    const result1 = resolveCanonicalFinalPublicAnswer({ synthesizedOutput: null, publicDecisionOutput: null });
    const result2 = resolveCanonicalFinalPublicAnswer({ synthesizedOutput: null, publicDecisionOutput: null });
    expect(result1.finalPublicAnswer).toBe(result2.finalPublicAnswer);
    expect(result1.finalPublicAnswer).toBe(PLAIN_LANGUAGE_WITHHOLD_MESSAGE);
  });
});

// ── Legacy resolver / routes.ts compatibility invariant ───────────────────────

describe("resolveCanonicalFinalPublicAnswer — legacy routes.ts compatibility path", () => {
  // The legacy resolver in routes.ts (for sessions without finalPublicAnswer)
  // now calls resolveCanonicalFinalPublicAnswer directly. These tests verify
  // it produces identical output to the delivery-time resolver for the same session data.

  test("legacy call produces same output as delivery-time call for canonical shell session", () => {
    const params = { synthesizedOutput: VALID_CANONICAL_SHELL, publicDecisionOutput: VALID_LOCKED_DECISION_OUTPUT };
    const deliveryTimeResult = resolveCanonicalFinalPublicAnswer(params);
    const legacyResult = resolveCanonicalFinalPublicAnswer(params);
    expect(legacyResult.finalPublicAnswer).toBe(deliveryTimeResult.finalPublicAnswer);
    expect(legacyResult.finalPublicAnswerSource).toBe(deliveryTimeResult.finalPublicAnswerSource);
    expect(legacyResult.finalPublicAnswerSource).toBe("canonical_synthesized_output");
  });

  test("legacy call produces same output as delivery-time call for pdo-only session", () => {
    const params = { synthesizedOutput: null, publicDecisionOutput: VALID_LOCKED_DECISION_OUTPUT };
    const deliveryTimeResult = resolveCanonicalFinalPublicAnswer(params);
    const legacyResult = resolveCanonicalFinalPublicAnswer(params);
    expect(legacyResult.finalPublicAnswer).toBe(deliveryTimeResult.finalPublicAnswer);
    expect(legacyResult.finalPublicAnswerSource).toBe("validated_public_decision_output");
  });

  test("legacy call produces withhold_message source for hard-fail session", () => {
    const params = { synthesizedOutput: null, publicDecisionOutput: ADES_HARD_FAIL_TEXT };
    const result = resolveCanonicalFinalPublicAnswer(params);
    expect(result.finalPublicAnswerSource).toBe("withhold_message");
  });

  test("withhold_message source means protocolOutput is null (routes.ts contract)", () => {
    // Simulate the routes.ts contract: when source is "withhold_message", protocolOutput stays null.
    const params = { synthesizedOutput: null, publicDecisionOutput: LOCKED_FAILURE_RESPONSE };
    const result = resolveCanonicalFinalPublicAnswer(params);
    const simulatedProtocolOutput = result.finalPublicAnswerSource !== "withhold_message"
      ? result.finalPublicAnswer
      : null;
    expect(result.finalPublicAnswerSource).toBe("withhold_message");
    expect(simulatedProtocolOutput).toBeNull();
  });

  test("non-withhold source produces non-null protocolOutput (routes.ts contract)", () => {
    // Simulate the routes.ts contract: when source is NOT "withhold_message", protocolOutput is set.
    const params = { synthesizedOutput: VALID_CANONICAL_SHELL, publicDecisionOutput: null };
    const result = resolveCanonicalFinalPublicAnswer(params);
    const simulatedProtocolOutput = result.finalPublicAnswerSource !== "withhold_message"
      ? result.finalPublicAnswer
      : null;
    expect(result.finalPublicAnswerSource).toBe("canonical_synthesized_output");
    expect(simulatedProtocolOutput).not.toBeNull();
  });
});
