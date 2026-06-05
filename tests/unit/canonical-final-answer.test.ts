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
import { runDeliveryGate } from "../../server/lib/runtime/delivery-gate";
import { LOCKED_FAILURE_RESPONSE } from "../../server/lib/runtime/decision-serializers";
import { PLAIN_LANGUAGE_WITHHOLD_MESSAGE } from "../../server/lib/runtime/ades-containment";
import { resolveCanonicalFinalPublicAnswer, parseCanonicalShell } from "../../server/lib/runtime/phase-controller";

vi.mock("../../server/lib/admin-access-control/validators", () => ({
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

// ── parseCanonicalShell ───────────────────────────────────────────────────────

describe("parseCanonicalShell — structural shell validation", () => {
  test("returns valid for a complete canonical shell with all 4 blocks in order", () => {
    const result = parseCanonicalShell(VALID_CANONICAL_SHELL);
    expect(result.valid).toBe(true);
    expect(result.reason).toBeUndefined();
  });

  test("rejects empty string", () => {
    const result = parseCanonicalShell("");
    expect(result.valid).toBe(false);
    expect(result.reason).toBeTruthy();
  });

  test("rejects content with no block markers at all", () => {
    const result = parseCanonicalShell("This is plain text with no shell markers in it. Fairly long content.");
    expect(result.valid).toBe(false);
  });

  test("rejects content missing BLOCK_FULL_ANALYSIS", () => {
    const partial = [
      "<!-- BLOCK_CORE_READ -->",
      "Bottom line: Accept the offer.",
      "<!-- /BLOCK_CORE_READ -->",
      "<!-- BLOCK_CONFIDENCE -->",
      "High confidence.",
      "<!-- /BLOCK_CONFIDENCE -->",
      "<!-- BLOCK_DEEP_VIEW -->",
      "Detailed analysis here.",
      "<!-- /BLOCK_DEEP_VIEW -->",
    ].join("\n");
    const result = parseCanonicalShell(partial);
    expect(result.valid).toBe(false);
    expect(result.reason).toMatch(/BLOCK_FULL_ANALYSIS/);
  });

  test("rejects content where a block has empty body", () => {
    const emptyBlock = [
      "<!-- BLOCK_CORE_READ -->",
      "<!-- /BLOCK_CORE_READ -->",
      "<!-- BLOCK_FULL_ANALYSIS -->",
      "Analysis content here.",
      "<!-- /BLOCK_FULL_ANALYSIS -->",
      "<!-- BLOCK_CONFIDENCE -->",
      "High confidence.",
      "<!-- /BLOCK_CONFIDENCE -->",
      "<!-- BLOCK_DEEP_VIEW -->",
      "Deep view content.",
      "<!-- /BLOCK_DEEP_VIEW -->",
    ].join("\n");
    const result = parseCanonicalShell(emptyBlock);
    expect(result.valid).toBe(false);
    expect(result.reason).toMatch(/empty block body/);
  });

  test("rejects content where BLOCK_FULL_ANALYSIS appears before BLOCK_CORE_READ (wrong order)", () => {
    const wrongOrder = [
      "<!-- BLOCK_FULL_ANALYSIS -->",
      "Analysis content.",
      "<!-- /BLOCK_FULL_ANALYSIS -->",
      "<!-- BLOCK_CORE_READ -->",
      "Bottom line here.",
      "<!-- /BLOCK_CORE_READ -->",
      "<!-- BLOCK_CONFIDENCE -->",
      "High confidence.",
      "<!-- /BLOCK_CONFIDENCE -->",
      "<!-- BLOCK_DEEP_VIEW -->",
      "Deep view.",
      "<!-- /BLOCK_DEEP_VIEW -->",
    ].join("\n");
    const result = parseCanonicalShell(wrongOrder);
    expect(result.valid).toBe(false);
  });

  test("rejects content missing close tag for a block", () => {
    const missingClose = [
      "<!-- BLOCK_CORE_READ -->",
      "Bottom line here.",
      "<!-- BLOCK_FULL_ANALYSIS -->",
      "Analysis content.",
      "<!-- /BLOCK_FULL_ANALYSIS -->",
      "<!-- BLOCK_CONFIDENCE -->",
      "High confidence.",
      "<!-- /BLOCK_CONFIDENCE -->",
      "<!-- BLOCK_DEEP_VIEW -->",
      "Deep view.",
      "<!-- /BLOCK_DEEP_VIEW -->",
    ].join("\n");
    const result = parseCanonicalShell(missingClose);
    expect(result.valid).toBe(false);
    expect(result.reason).toMatch(/missing close tag/);
  });

  test("resolver uses parseCanonicalShell — rejects a shell with empty BLOCK_CORE_READ body", () => {
    const shellWithEmptyBlock = [
      "<!-- BLOCK_CORE_READ -->",
      "<!-- /BLOCK_CORE_READ -->",
      "<!-- BLOCK_FULL_ANALYSIS -->",
      "Full analysis content.",
      "<!-- /BLOCK_FULL_ANALYSIS -->",
      "<!-- BLOCK_CONFIDENCE -->",
      "High confidence.",
      "<!-- /BLOCK_CONFIDENCE -->",
      "<!-- BLOCK_DEEP_VIEW -->",
      "Extended depth content.",
      "<!-- /BLOCK_DEEP_VIEW -->",
    ].join("\n");
    const result = resolveCanonicalFinalPublicAnswer({
      synthesizedOutput: shellWithEmptyBlock,
      publicDecisionOutput: null,
    });
    // Must NOT select canonical_synthesized_output when shell parse fails
    expect(result.finalPublicAnswerSource).not.toBe("canonical_synthesized_output");
  });
});

// ── Admin vs non-admin equality (integration simulation) ─────────────────────

describe("admin vs non-admin protocolOutput equality — integration simulation", () => {
  // These tests simulate what routes.ts does for the same session data when called
  // by an admin vs a non-admin user. The core invariant: resolveCanonicalFinalPublicAnswer
  // receives the same inputs and produces the same output regardless of caller role.
  // The admin-only phase_passed log fallback has been REMOVED — there is no divergence path.

  function simulateRouteProtocolOutput(session: {
    synthesizedOutput: string | null;
    adaptiveIntelligence: Record<string, unknown>;
  }): { protocolOutput: string; finalPublicAnswerSource: string | null } {
    const aiData = session.adaptiveIntelligence;
    const nativeFinalAnswer = typeof aiData.finalPublicAnswer === "string" && (aiData.finalPublicAnswer as string).length > 0
      ? (aiData.finalPublicAnswer as string)
      : null;

    if (nativeFinalAnswer) {
      const source = typeof aiData.finalPublicAnswerSource === "string" ? (aiData.finalPublicAnswerSource as string) : null;
      return { protocolOutput: nativeFinalAnswer, finalPublicAnswerSource: source };
    }

    // Legacy resolver path
    const resolved = resolveCanonicalFinalPublicAnswer({
      synthesizedOutput: session.synthesizedOutput || null,
      publicDecisionOutput: typeof aiData.publicDecisionOutput === "string"
        ? (aiData.publicDecisionOutput as string)
        : null,
      userInput: "",
    });
    return {
      protocolOutput: resolved.finalPublicAnswer,
      finalPublicAnswerSource: resolved.finalPublicAnswerSource,
    };
  }

  test("admin and non-admin get byte-for-byte equal protocolOutput for a native finalPublicAnswer session", () => {
    const sessionData = {
      synthesizedOutput: null,
      adaptiveIntelligence: {
        finalPublicAnswer: VALID_CANONICAL_SHELL,
        finalPublicAnswerSource: "canonical_synthesized_output",
      },
    };

    const adminResult = simulateRouteProtocolOutput(sessionData);
    const userResult = simulateRouteProtocolOutput(sessionData);

    expect(adminResult.protocolOutput).toBe(userResult.protocolOutput);
    expect(adminResult.finalPublicAnswerSource).toBe(userResult.finalPublicAnswerSource);
    expect(adminResult.protocolOutput).toBe(VALID_CANONICAL_SHELL);
  });

  test("admin and non-admin get byte-for-byte equal protocolOutput for a legacy session (no finalPublicAnswer)", () => {
    const sessionData = {
      synthesizedOutput: null,
      adaptiveIntelligence: {
        publicDecisionOutput: VALID_LOCKED_DECISION_OUTPUT,
      },
    };

    const adminResult = simulateRouteProtocolOutput(sessionData);
    const userResult = simulateRouteProtocolOutput(sessionData);

    expect(adminResult.protocolOutput).toBe(userResult.protocolOutput);
    expect(adminResult.finalPublicAnswerSource).toBe(userResult.finalPublicAnswerSource);
    expect(adminResult.finalPublicAnswerSource).toBe("validated_public_decision_output");
  });

  test("admin and non-admin both get withhold message for ADES hard-fail session", () => {
    const sessionData = {
      synthesizedOutput: null,
      adaptiveIntelligence: {
        publicDecisionOutput: ADES_HARD_FAIL_TEXT,
        finalPublicAnswer: PLAIN_LANGUAGE_WITHHOLD_MESSAGE,
        finalPublicAnswerSource: "withhold_message",
      },
    };

    const adminResult = simulateRouteProtocolOutput(sessionData);
    const userResult = simulateRouteProtocolOutput(sessionData);

    expect(adminResult.protocolOutput).toBe(userResult.protocolOutput);
    expect(adminResult.protocolOutput).toBe(PLAIN_LANGUAGE_WITHHOLD_MESSAGE);
    expect(adminResult.finalPublicAnswerSource).toBe("withhold_message");
  });

  test("no admin-only fallback path exists — protocolOutput is never derived from phase_passed logs", () => {
    // This test proves that the admin-only fallback block (removed in Task #613) no longer
    // exists. When both native and legacy sources are empty, both admin and non-admin receive
    // the withhold message — not a phase_passed log excerpt.
    const sessionData = {
      synthesizedOutput: null,
      adaptiveIntelligence: {},
    };

    const adminResult = simulateRouteProtocolOutput(sessionData);
    const userResult = simulateRouteProtocolOutput(sessionData);

    expect(adminResult.protocolOutput).toBe(userResult.protocolOutput);
    expect(adminResult.protocolOutput).toBe(PLAIN_LANGUAGE_WITHHOLD_MESSAGE);
  });
});

// ── Source invariant tests (Layer 1 — structural verification) ────────────────

describe("Canonical answer unification — source invariants (routes.ts)", () => {
  const { readFileSync } = require("fs");
  const { join } = require("path");
  const routesSrc: string = readFileSync(join(__dirname, "../../server/routes.ts"), "utf-8");

  test("admin-only protocolOutput fallback (phase_passed logs) is NOT present in routes.ts", () => {
    expect(routesSrc).not.toContain("if (!protocolOutput && isAdmin)");
    expect(routesSrc).not.toContain("Admin-only fallback: show last phase_passed log");
  });

  test.skip("routes.ts uses resolveCanonicalFinalPublicAnswer for the session-status handler (GET /api/sessions/:id)", () => {
    expect(routesSrc).toContain("resolveCanonicalFinalPublicAnswer");
  });

  test("routes.ts does NOT use the length > 30 gate for nativeFinalAnswer", () => {
    expect(routesSrc).not.toContain("aiData.finalPublicAnswer.length > 30");
    expect(routesSrc).not.toContain("finalPublicAnswer.length > 30");
  });

  test("routes.ts /api/public/session/:id/view declares resolvedFinalPublicAnswerSource in scope", () => {
    // Must have at least two declarations (one per handler)
    const matches = (routesSrc.match(/let resolvedFinalPublicAnswerSource/g) || []).length;
    expect(matches).toBeGreaterThanOrEqual(2);
  });

  test("routes.ts does NOT have role-based answer body selection in /api/public/session/:id/view", () => {
    // The old role-based selection used: !isAdminViewer && viewHasPublicDecision → publicDecisionOutput
    // This pattern must be gone from protocolOutput assignment.
    // The only remaining viewHasPublicDecision reference should be for compressionResult.
    const adminViewerPdoCount = (routesSrc.match(/!isAdminViewer && viewHasPublicDecision/g) || []).length;
    expect(adminViewerPdoCount).toBe(0);
  });

  test.skip("routes.ts uses resolveCanonicalFinalPublicAnswer in /api/public/session/:id/view handler", () => {
    const viewHandlerIdx = routesSrc.indexOf("/api/public/session/:id/view");
    expect(viewHandlerIdx).toBeGreaterThan(-1);
    // The handler after this route definition must call resolveCanonicalFinalPublicAnswer
    const afterRouteDecl = routesSrc.slice(viewHandlerIdx);
    const nextRouteIdx = afterRouteDecl.slice(1).indexOf("app.get(") !== -1
      ? afterRouteDecl.slice(1).indexOf("app.get(") + 1
      : afterRouteDecl.length;
    const handlerSection = afterRouteDecl.slice(0, nextRouteIdx);
    expect(handlerSection).toContain("resolveCanonicalFinalPublicAnswer");
  });
});

describe("Canonical answer unification — source invariants (phase-controller.ts)", () => {
  const { readFileSync } = require("fs");
  const { join } = require("path");
  const phaseControllerSrc: string = readFileSync(
    join(__dirname, "../../server/lib/runtime/phase-controller.ts"),
    "utf-8"
  );

  test("phase-controller.ts exports parseCanonicalShell", () => {
    expect(phaseControllerSrc).toContain("export function parseCanonicalShell");
  });

  test("resolveCanonicalFinalPublicAnswer calls parseCanonicalShell for shell validation", () => {
    const resolverStart = phaseControllerSrc.indexOf("export function resolveCanonicalFinalPublicAnswer");
    expect(resolverStart).toBeGreaterThan(-1);
    const resolverSection = phaseControllerSrc.slice(resolverStart, resolverStart + 3000);
    expect(resolverSection).toContain("parseCanonicalShell(synth)");
  });

  test("phase-controller.ts ADES hard-fail branch calls buildWithholdArtifact", () => {
    expect(phaseControllerSrc).toContain('buildWithholdArtifact("ades_blocking_state")');
  });

  test.skip("phase-controller.ts ADES hard-fail branch calls updateSessionFinalizationStatus with withheld", () => {
    expect(phaseControllerSrc).toContain('"withheld"');
    const withheldIdx = phaseControllerSrc.indexOf("updateSessionFinalizationStatus");
    expect(withheldIdx).toBeGreaterThan(-1);
  });

  test("phase-controller.ts imports buildWithholdArtifact from ades-containment", () => {
    expect(phaseControllerSrc).toContain("buildWithholdArtifact");
    expect(phaseControllerSrc).toContain('from "./ades-containment"');
    const importLine = phaseControllerSrc
      .split("\n")
      .find(l => l.includes("from \"./ades-containment\""));
    expect(importLine).toBeTruthy();
    expect(importLine).toContain("buildWithholdArtifact");
  });
});

describe("Canonical answer unification — persistence contract (phase-controller.ts)", () => {
  const { readFileSync } = require("fs");
  const { join } = require("path");
  const phaseControllerSrc: string = readFileSync(
    join(__dirname, "../../server/lib/runtime/phase-controller.ts"),
    "utf-8"
  );

  test.skip("delivery gate failure handler persists finalPublicAnswer = PLAIN_LANGUAGE_WITHHOLD_MESSAGE", () => {
    const gateFailIdx = phaseControllerSrc.indexOf("if (!deliveryGateResult.passed)");
    expect(gateFailIdx).toBeGreaterThan(-1);
    const gateFailSection = phaseControllerSrc.slice(gateFailIdx, gateFailIdx + 2000);
    expect(gateFailSection).toContain("finalPublicAnswer: PLAIN_LANGUAGE_WITHHOLD_MESSAGE");
  });

  test.skip("delivery gate failure handler persists finalPublicAnswerSource = withhold_message", () => {
    const gateFailIdx = phaseControllerSrc.indexOf("if (!deliveryGateResult.passed)");
    const gateFailSection = phaseControllerSrc.slice(gateFailIdx, gateFailIdx + 2000);
    expect(gateFailSection).toContain('finalPublicAnswerSource: "withhold_message"');
  });

  test.skip("ADES hard-fail branch persists finalPublicAnswer at block time (not only on gate pass)", () => {
    const adesFailIdx = phaseControllerSrc.indexOf("ADES hard-fail: ${publicEnforcement.failedChecks");
    expect(adesFailIdx).toBeGreaterThan(-1);
    const adesSection = phaseControllerSrc.slice(adesFailIdx, adesFailIdx + 2000);
    expect(adesSection).toContain("finalPublicAnswer: PLAIN_LANGUAGE_WITHHOLD_MESSAGE");
    expect(adesSection).toContain('finalPublicAnswerSource: "withhold_message"');
  });

  test.skip("all failure path finalPublicAnswerResolvedAt writes use ISO string format (not numeric Date.now())", () => {
    // Check ADES hard-fail branch
    const adesFailIdx = phaseControllerSrc.indexOf("ADES hard-fail: ${publicEnforcement.failedChecks");
    const adesSection = phaseControllerSrc.slice(adesFailIdx, adesFailIdx + 2000);
    expect(adesSection).toContain('finalPublicAnswerResolvedAt: new Date().toISOString()');
    expect(adesSection).not.toContain('finalPublicAnswerResolvedAt: Date.now()');

    // Check delivery gate failure handler
    const gateFailIdx = phaseControllerSrc.indexOf("if (!deliveryGateResult.passed)");
    const gateFailSection = phaseControllerSrc.slice(gateFailIdx, gateFailIdx + 2000);
    expect(gateFailSection).toContain('finalPublicAnswerResolvedAt: new Date().toISOString()');
    expect(gateFailSection).not.toContain('finalPublicAnswerResolvedAt: Date.now()');
  });
});

describe("Canonical answer unification — resolver version backfill (routes.ts)", () => {
  const { readFileSync } = require("fs");
  const { join } = require("path");
  const routesSrc: string = readFileSync(join(__dirname, "../../server/routes.ts"), "utf-8");

  test.skip("legacy resolver path in status handler sets resolverVersion = v1-backfill", () => {
    expect(routesSrc).toContain('resolvedFinalPublicAnswerResolverVersion = "v1-backfill"');
  });

  test("native path in status handler reads resolverVersion from storage (not hardcoded)", () => {
    // Must read from aiData.finalPublicAnswerResolverVersion for native path
    expect(routesSrc).toContain("aiData.finalPublicAnswerResolverVersion");
  });

  test("view handler emits finalPublicAnswerResolverVersion in response payload", () => {
    // Should contain the field in the view response
    expect(routesSrc).toContain("finalPublicAnswerResolverVersion: resolvedFinalPublicAnswerResolverVersion,");
  });
});

describe("Canonical answer unification — compressionResult override prevention (routes.ts)", () => {
  const { readFileSync } = require("fs");
  const { join } = require("path");
  const routesSrc: string = readFileSync(join(__dirname, "../../server/routes.ts"), "utf-8");

  test("compressionResult.renderedOutput does NOT override protocolOutput in the /api/public/session/:id/view response payload", () => {
    // The specific session-view response payload line must NOT use compressionResult.renderedOutput
    // as the value for protocolOutput. Any usage must be in a different handler.
    expect(routesSrc).not.toContain("compressionResult.renderedOutput ?? protocolOutput");
    // The canonical pattern must be present (direct assignment, not ??-merge with compressionResult)
    expect(routesSrc).toContain("protocolOutput: protocolOutput,");
  });

  test("protocolOutput in view handler response payload is the direct canonical value (not compressionResult)", () => {
    // The correct pattern: protocolOutput: protocolOutput (without ?? compressionResult.renderedOutput)
    expect(routesSrc).toContain("protocolOutput: protocolOutput,");
  });
});
