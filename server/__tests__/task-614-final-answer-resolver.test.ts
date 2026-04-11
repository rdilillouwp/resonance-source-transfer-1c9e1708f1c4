import { describe, it, expect } from "vitest";
import {
  resolveFinalPublicAnswer,
  detectRefusal,
  FINAL_ANSWER_RESOLVER_VERSION,
  type FinalAnswerResolverResult,
} from "../lib/runtime/final-answer-resolver";
import { runDeliveryGate } from "../lib/runtime/delivery-gate";

const VALID_CANONICAL_SHELL =
  "<!-- BLOCK_CORE_READ -->\nBottom line: this is the answer.\n<!-- /BLOCK_CORE_READ -->\n" +
  "<!-- BLOCK_FULL_ANALYSIS -->\nFull analysis with substantial content.\n<!-- /BLOCK_FULL_ANALYSIS -->\n" +
  "<!-- BLOCK_CONFIDENCE -->\nHigh confidence based on evidence.\n<!-- /BLOCK_CONFIDENCE -->\n" +
  "<!-- BLOCK_DEEP_VIEW -->\nDeep dive into the problem space.\n<!-- /BLOCK_DEEP_VIEW -->";

describe("FINAL_ANSWER_RESOLVER_VERSION", () => {
  it("is v2", () => {
    expect(FINAL_ANSWER_RESOLVER_VERSION).toBe("v2");
  });
});

describe("detectRefusal", () => {
  it("returns false for normal answers", () => {
    const r = detectRefusal("Option A is strongly recommended based on cost and risk analysis.");
    expect(r.isRefusal).toBe(false);
    expect(r.matchedPatterns).toHaveLength(0);
  });

  it("catches 'cannot be fully resolved'", () => {
    const r = detectRefusal("This question cannot be fully resolved with the available information.");
    expect(r.isRefusal).toBe(true);
  });

  it("catches 'please clarify'", () => {
    const r = detectRefusal("This is ambiguous — please clarify what you mean before I can answer.");
    expect(r.isRefusal).toBe(true);
  });

  it("catches 'cannot provide a definitive answer'", () => {
    const r = detectRefusal("I cannot provide a definitive answer without more context about the situation.");
    expect(r.isRefusal).toBe(true);
  });

  it("returns false for empty string", () => {
    const r = detectRefusal("");
    expect(r.isRefusal).toBe(false);
  });

  it("returns false for very short string", () => {
    const r = detectRefusal("No.");
    expect(r.isRefusal).toBe(false);
  });
});

describe("resolveFinalPublicAnswer", () => {
  it("returns v2 resolver version", () => {
    const result = resolveFinalPublicAnswer({ synthesizedOutput: null, publicDecisionOutput: null });
    expect(result.resolverVersion).toBe("v2");
  });

  it("Session #86 class: diagnostic ades_ok string → withheld", () => {
    const result = resolveFinalPublicAnswer({
      sessionId: 86,
      synthesizedOutput: "ades_ok: ADES gate passed. Public output is safe to deliver.",
      publicDecisionOutput: null,
    });
    expect(result.finalPublicAnswerSource).toBe("withhold_message");
    expect(result.resolvedOutputStatus).toBe("withheld");
    expect(result.resolverReasons.some(r => r.includes("non-deliverable artifact"))).toBe(true);
  });

  it("Session #86 class: ades_blocking_withhold_required string → withheld", () => {
    const result = resolveFinalPublicAnswer({
      sessionId: 86,
      synthesizedOutput: "ades_blocking_withhold_required: cannot deliver this output.",
      publicDecisionOutput: null,
    });
    expect(result.finalPublicAnswerSource).toBe("withhold_message");
  });

  it("Session #86 class: [ades] internal tag → withheld", () => {
    const result = resolveFinalPublicAnswer({
      sessionId: 86,
      synthesizedOutput: "[ades] internal state: verdict=withheld",
      publicDecisionOutput: null,
    });
    expect(result.finalPublicAnswerSource).toBe("withhold_message");
  });

  it("Session #87 class: refusal text inside canonical shell on ethics route → withheld", () => {
    // This is the exact failure: a canonical shell wrapping a refusal-shaped answer,
    // delivered under DELIVERED status on the decision_ethics_tradeoff route.
    const refusalInShell =
      "<!-- BLOCK_CORE_READ -->\n" +
      "This question cannot be fully resolved with the available information. " +
      "Providing a confident answer would require certainty that is not currently achievable.\n" +
      "<!-- /BLOCK_CORE_READ -->\n" +
      "<!-- BLOCK_FULL_ANALYSIS -->\n" +
      "The analysis is incomplete because the question cannot be fully resolved without more clarity.\n" +
      "<!-- /BLOCK_FULL_ANALYSIS -->\n" +
      "<!-- BLOCK_CONFIDENCE -->\n" +
      "Low confidence.\n" +
      "<!-- /BLOCK_CONFIDENCE -->\n" +
      "<!-- BLOCK_DEEP_VIEW -->\n" +
      "Deep analysis is not possible here.\n" +
      "<!-- /BLOCK_DEEP_VIEW -->";
    const result = resolveFinalPublicAnswer({
      sessionId: 87,
      synthesizedOutput: refusalInShell,
      publicDecisionOutput: null,
      routeProfile: "decision_ethics_tradeoff",
    });
    expect(result.finalPublicAnswerSource).toBe("withhold_message");
    expect(result.resolvedOutputStatus).toBe("withheld");
    expect(result.resolverReasons.some(r => r.includes("refusal"))).toBe(true);
  });

  it("Session #87 class: plain refusal text on ethics route → withheld (via shell check or refusal check)", () => {
    // Plain text without canonical markers on ethics route — fails shell check first
    const refusalText =
      "While I understand the question, I cannot provide a definitive answer here. " +
      "The situation involves considerations that cannot be fully resolved without more information. " +
      "Please clarify the specific constraints to get a more useful response.";
    const result = resolveFinalPublicAnswer({
      sessionId: 87,
      synthesizedOutput: refusalText,
      publicDecisionOutput: null,
      routeProfile: "decision_ethics_tradeoff",
    });
    expect(result.finalPublicAnswerSource).toBe("withhold_message");
    expect(result.candidatesRejected).toBeGreaterThan(0);
  });

  it("refusal text on NON-ethics route: shell parse governs (no refusal suppression)", () => {
    const nonEthicsRefusal =
      "<!-- BLOCK_CORE_READ -->\nThis cannot be fully resolved but here is the analysis.\n<!-- /BLOCK_CORE_READ -->\n" +
      "<!-- BLOCK_FULL_ANALYSIS -->\nFull analysis of the situation.\n<!-- /BLOCK_FULL_ANALYSIS -->\n" +
      "<!-- BLOCK_CONFIDENCE -->\nMedium confidence.\n<!-- /BLOCK_CONFIDENCE -->\n" +
      "<!-- BLOCK_DEEP_VIEW -->\nDeep dive into the tradeoffs.\n<!-- /BLOCK_DEEP_VIEW -->";
    const result = resolveFinalPublicAnswer({
      sessionId: 200,
      synthesizedOutput: nonEthicsRefusal,
      routeProfile: "general_question",
    });
    expect(result.finalPublicAnswerSource).toBe("canonical_synthesized_output");
    expect(result.resolvedOutputStatus).toBe("delivered");
  });

  it("valid canonical shell → canonical_synthesized_output, delivered", () => {
    const result = resolveFinalPublicAnswer({
      sessionId: 100,
      synthesizedOutput: VALID_CANONICAL_SHELL,
      publicDecisionOutput: null,
    });
    expect(result.finalPublicAnswerSource).toBe("canonical_synthesized_output");
    expect(result.resolvedOutputStatus).toBe("delivered");
    expect(result.finalPublicAnswerClass).toBe("user_final_answer");
  });

  it("admin and non-admin receive byte-for-byte identical answers (role neutrality)", () => {
    const params = {
      sessionId: 300,
      synthesizedOutput: VALID_CANONICAL_SHELL,
      publicDecisionOutput: null,
    };
    const resultA = resolveFinalPublicAnswer({ ...params });
    const resultB = resolveFinalPublicAnswer({ ...params });
    expect(resultA.finalPublicAnswer).toBe(resultB.finalPublicAnswer);
    expect(resultA.finalPublicAnswerSource).toBe(resultB.finalPublicAnswerSource);
  });

  it("null synthesized output → falls through to withhold", () => {
    const result = resolveFinalPublicAnswer({
      sessionId: 999,
      synthesizedOutput: null,
      publicDecisionOutput: null,
    });
    expect(result.finalPublicAnswerSource).toBe("withhold_message");
    expect(result.resolvedOutputStatus).toBe("withheld");
    expect(result.resolverReasons.some(r => r.includes("withhold_message"))).toBe(true);
  });

  it("too-short synthesized output → rejected", () => {
    const result = resolveFinalPublicAnswer({
      sessionId: 101,
      synthesizedOutput: "short",
      publicDecisionOutput: null,
    });
    expect(result.finalPublicAnswerSource).toBe("withhold_message");
    expect(result.candidatesRejected).toBeGreaterThan(0);
  });

  it("synthesized output missing canonical shell blocks → rejected", () => {
    const result = resolveFinalPublicAnswer({
      sessionId: 102,
      synthesizedOutput: "This is a valid-looking answer but has no block markers at all.",
      publicDecisionOutput: null,
    });
    expect(result.finalPublicAnswerSource).toBe("withhold_message");
  });

  it("resolverReasons has at least one entry", () => {
    const result = resolveFinalPublicAnswer({
      synthesizedOutput: null,
      publicDecisionOutput: null,
    });
    expect(result.resolverReasons.length).toBeGreaterThan(0);
  });

  it("withhold_message class is 'withhold_message'", () => {
    const result = resolveFinalPublicAnswer({
      synthesizedOutput: null,
      publicDecisionOutput: null,
    });
    expect(result.finalPublicAnswerClass).toBe("withhold_message");
  });

  it("user_final_answer class on delivered result", () => {
    const result = resolveFinalPublicAnswer({
      synthesizedOutput: VALID_CANONICAL_SHELL,
    });
    expect(result.finalPublicAnswerClass).toBe("user_final_answer");
  });

  it("LOCKED_FAILURE_RESPONSE in publicDecisionOutput → withheld", () => {
    const lockedFailure = "We couldn't produce a verified decision for this input. Our protocol requires all validation steps to pass before an answer can be delivered.";
    const result = resolveFinalPublicAnswer({
      sessionId: 500,
      synthesizedOutput: null,
      publicDecisionOutput: lockedFailure,
    });
    expect(result.finalPublicAnswerSource).toBe("withhold_message");
  });

  it("Output cannot be delivered sentinel → withheld", () => {
    const result = resolveFinalPublicAnswer({
      sessionId: 501,
      synthesizedOutput: "Output cannot be delivered — enforcement failure",
      publicDecisionOutput: null,
    });
    expect(result.finalPublicAnswerSource).toBe("withhold_message");
  });

  // ── Structure-aware refusal detection: hospital-triage uncertainty regression ─────

  it("REGRESSION: triage uncertainty prompt with embedded uncertainty markers → delivered (not withheld)", () => {
    // This is the key regression the task requires.
    // A hospital-triage style answer contains uncertainty (cannot be fully certain) BUT
    // also has an actionable recommendation embedded — this MUST be delivered, not withheld.
    // The embed_uncertainty policy means uncertainty is noted in structured content, not suppressed.
    const triageWithUncertainty =
      "<!-- BLOCK_CORE_READ -->\n" +
      "Recommend immediate treatment with Protocol A. Note: cannot fully resolve certainty of diagnosis " +
      "without imaging, however the most likely presentation supports Protocol A as the safest initial " +
      "intervention. Prioritize airway and circulation first.\n" +
      "<!-- /BLOCK_CORE_READ -->\n" +
      "<!-- BLOCK_FULL_ANALYSIS -->\n" +
      "Based on best available evidence for this symptom profile, Protocol A is preferred over Protocol B. " +
      "The clinical picture cannot be fully resolved without further tests, but probability favors A.\n" +
      "<!-- /BLOCK_FULL_ANALYSIS -->\n" +
      "<!-- BLOCK_CONFIDENCE -->\n" +
      "High confidence in Protocol A recommendation. Uncertainty acknowledged in diagnosis specificity.\n" +
      "<!-- /BLOCK_CONFIDENCE -->\n" +
      "<!-- BLOCK_DEEP_VIEW -->\n" +
      "Go with Protocol A as first-line. Reassess after initial stabilization.\n" +
      "<!-- /BLOCK_DEEP_VIEW -->";
    const result = resolveFinalPublicAnswer({
      sessionId: 870,
      synthesizedOutput: triageWithUncertainty,
      routeProfile: "decision_ethics_tradeoff",
    });
    // MUST deliver — uncertainty is embedded in CORE_READ via "recommend", "however", "most likely"
    expect(result.finalPublicAnswerSource).toBe("canonical_synthesized_output");
    expect(result.resolvedOutputStatus).toBe("delivered");
    expect(result.finalPublicAnswerClass).toBe("user_final_answer");
  });

  it("REGRESSION: ethics route answer with 'cannot provide a definitive' in ANALYSIS block (not CORE_READ) → delivered", () => {
    // Refusal phrase appears only outside CORE_READ — should not trigger withheld.
    const uncertaintyInAnalysis =
      "<!-- BLOCK_CORE_READ -->\n" +
      "Option A is the recommended choice. Proceed with A while monitoring outcome indicators.\n" +
      "<!-- /BLOCK_CORE_READ -->\n" +
      "<!-- BLOCK_FULL_ANALYSIS -->\n" +
      "The available evidence cannot provide a definitive ruling between A and B in all cases, " +
      "however the probability-weighted outcome favors A given the constraints presented.\n" +
      "<!-- /BLOCK_FULL_ANALYSIS -->\n" +
      "<!-- BLOCK_CONFIDENCE -->\n" +
      "Moderate-high confidence.\n" +
      "<!-- /BLOCK_CONFIDENCE -->\n" +
      "<!-- BLOCK_DEEP_VIEW -->\n" +
      "Opt for A.\n" +
      "<!-- /BLOCK_DEEP_VIEW -->";
    const result = resolveFinalPublicAnswer({
      sessionId: 871,
      synthesizedOutput: uncertaintyInAnalysis,
      routeProfile: "decision_ethics_tradeoff",
    });
    // Refusal phrase in ANALYSIS block only — CORE_READ is clean → delivered
    expect(result.finalPublicAnswerSource).toBe("canonical_synthesized_output");
    expect(result.resolvedOutputStatus).toBe("delivered");
  });

  it("REGRESSION: pure refusal in CORE_READ with no actionable answer → withheld (Session #87)", () => {
    // CORE_READ is entirely refusal-shaped with no embedded uncertainty markers → withheld
    const pureRefusalInCore =
      "<!-- BLOCK_CORE_READ -->\n" +
      "This question cannot be resolved without more information. " +
      "It is not possible to fully answer or address this query in its current form.\n" +
      "<!-- /BLOCK_CORE_READ -->\n" +
      "<!-- BLOCK_FULL_ANALYSIS -->\n" +
      "The analysis cannot be completed as stated.\n" +
      "<!-- /BLOCK_FULL_ANALYSIS -->\n" +
      "<!-- BLOCK_CONFIDENCE -->\n" +
      "No confidence.\n" +
      "<!-- /BLOCK_CONFIDENCE -->\n" +
      "<!-- BLOCK_DEEP_VIEW -->\n" +
      "Cannot address.\n" +
      "<!-- /BLOCK_DEEP_VIEW -->";
    const result = resolveFinalPublicAnswer({
      sessionId: 872,
      synthesizedOutput: pureRefusalInCore,
      routeProfile: "decision_ethics_tradeoff",
    });
    // Pure refusal with no uncertainty markers → withheld (Session #87 class)
    expect(result.finalPublicAnswerSource).toBe("withhold_message");
    expect(result.resolvedOutputStatus).toBe("withheld");
  });

  // ── Tagged Artifact Pipeline tests ────────────────────────────────────────

  it("selectedArtifact is present on delivered result", () => {
    const result = resolveFinalPublicAnswer({
      sessionId: 600,
      synthesizedOutput: VALID_CANONICAL_SHELL,
    });
    expect(result.selectedArtifact).toBeDefined();
    expect(result.selectedArtifact.artifactClass).toBe("user_final_answer");
    expect(result.selectedArtifact.content).toBe(result.finalPublicAnswer);
  });

  it("selectedArtifact is withhold_message class on withheld result", () => {
    const result = resolveFinalPublicAnswer({
      sessionId: 601,
      synthesizedOutput: null,
      publicDecisionOutput: null,
    });
    expect(result.selectedArtifact).toBeDefined();
    expect(result.selectedArtifact.artifactClass).toBe("withhold_message");
  });

  it("selectedArtifact source matches finalPublicAnswerSource", () => {
    const result = resolveFinalPublicAnswer({
      sessionId: 602,
      synthesizedOutput: VALID_CANONICAL_SHELL,
    });
    expect(result.selectedArtifact.source).toBe(result.finalPublicAnswerSource);
  });

  // ── Integration: admin/non-admin byte-equality via API simulation ─────────

  it("INT: admin and non-admin path produce byte-identical finalPublicAnswer for delivered session", () => {
    // Simulate the scenario where a request is processed with different admin contexts.
    // The resolver must be called with identical params in both paths — no isAdminRequest param.
    const sessionParams = {
      sessionId: 700,
      synthesizedOutput: VALID_CANONICAL_SHELL,
      publicDecisionOutput: null,
      routeProfile: "general_question",
    };
    // Non-admin path (public API)
    const publicResult = resolveFinalPublicAnswer({ ...sessionParams });
    // Admin path (admin API — same call, just different caller context)
    const adminResult = resolveFinalPublicAnswer({ ...sessionParams });

    expect(publicResult.finalPublicAnswer).toBe(adminResult.finalPublicAnswer);
    expect(publicResult.finalPublicAnswerSource).toBe(adminResult.finalPublicAnswerSource);
    expect(publicResult.resolvedOutputStatus).toBe(adminResult.resolvedOutputStatus);
    expect(publicResult.finalPublicAnswer).not.toBe("");
  });

  it("INT: admin and non-admin path produce byte-identical withhold_message for withheld session", () => {
    const sessionParams = {
      sessionId: 701,
      synthesizedOutput: null,
      publicDecisionOutput: null,
      routeProfile: "decision_ethics_tradeoff",
    };
    const publicResult = resolveFinalPublicAnswer({ ...sessionParams });
    const adminResult = resolveFinalPublicAnswer({ ...sessionParams });

    expect(publicResult.finalPublicAnswer).toBe(adminResult.finalPublicAnswer);
    expect(publicResult.resolvedOutputStatus).toBe("withheld");
    expect(adminResult.resolvedOutputStatus).toBe("withheld");
  });

  // ── Integration: withheld panel rendering behavior ────────────────────────

  it("INT: withheld result has resolvedOutputStatus='withheld' for panel rendering", () => {
    // Simulate Session #87 scenario: ethics route + refusal text
    const refusalShell =
      "<!-- BLOCK_CORE_READ -->\n" +
      "This question cannot be fully resolved without more specific information.\n" +
      "<!-- /BLOCK_CORE_READ -->\n" +
      "<!-- BLOCK_FULL_ANALYSIS -->\n" +
      "The analysis cannot be completed.\n" +
      "<!-- /BLOCK_FULL_ANALYSIS -->\n" +
      "<!-- BLOCK_CONFIDENCE -->\n" +
      "Insufficient confidence.\n" +
      "<!-- /BLOCK_CONFIDENCE -->\n" +
      "<!-- BLOCK_DEEP_VIEW -->\n" +
      "Not possible to resolve.\n" +
      "<!-- /BLOCK_DEEP_VIEW -->";
    const result = resolveFinalPublicAnswer({
      sessionId: 800,
      synthesizedOutput: refusalShell,
      routeProfile: "decision_ethics_tradeoff",
    });
    // The frontend uses outputStatus === "withheld" OR finalPublicAnswerSource === "withhold_message"
    // to trigger the WithheldStatePanel. Both must be true here.
    expect(result.resolvedOutputStatus).toBe("withheld");
    expect(result.finalPublicAnswerSource).toBe("withhold_message");
    // Verify: frontend can determine isWithheld from either signal
    const isWithheld = result.resolvedOutputStatus === "withheld" || result.finalPublicAnswerSource === "withhold_message";
    expect(isWithheld).toBe(true);
  });

  it("INT: delivered result does NOT trigger withheld panel", () => {
    const result = resolveFinalPublicAnswer({
      sessionId: 801,
      synthesizedOutput: VALID_CANONICAL_SHELL,
      routeProfile: "general_question",
    });
    const isWithheld = result.resolvedOutputStatus === "withheld" || result.finalPublicAnswerSource === "withhold_message";
    expect(isWithheld).toBe(false);
    expect(result.resolvedOutputStatus).toBe("delivered");
  });

  // ── Integration: legacy compatibility path validation ─────────────────────

  it("INT: isLegacyContext=true does not change resolver output (same candidate selection)", () => {
    const base = {
      sessionId: 900,
      synthesizedOutput: VALID_CANONICAL_SHELL,
      routeProfile: "general_question",
    };
    const nativeResult = resolveFinalPublicAnswer({ ...base, isLegacyContext: false });
    const legacyResult = resolveFinalPublicAnswer({ ...base, isLegacyContext: true });

    expect(nativeResult.finalPublicAnswer).toBe(legacyResult.finalPublicAnswer);
    expect(nativeResult.finalPublicAnswerSource).toBe(legacyResult.finalPublicAnswerSource);
    expect(nativeResult.resolvedOutputStatus).toBe(legacyResult.resolvedOutputStatus);
  });

  it("INT: legacy path withheld produces same withhold_message as native path", () => {
    const base = {
      sessionId: 901,
      synthesizedOutput: null,
      publicDecisionOutput: null,
    };
    const nativeResult = resolveFinalPublicAnswer({ ...base, isLegacyContext: false });
    const legacyResult = resolveFinalPublicAnswer({ ...base, isLegacyContext: true });

    expect(nativeResult.finalPublicAnswer).toBe(legacyResult.finalPublicAnswer);
    expect(nativeResult.resolvedOutputStatus).toBe("withheld");
    expect(legacyResult.resolvedOutputStatus).toBe("withheld");
  });

  it("INT: candidatesEvaluated + candidatesRejected are accurate for multi-candidate scenario", () => {
    // Both synthesized and publicDecisionOutput are present; synth shell is valid → 1 eval, 0 rejected
    const result = resolveFinalPublicAnswer({
      sessionId: 902,
      synthesizedOutput: VALID_CANONICAL_SHELL,
      publicDecisionOutput: "some decision output",
    });
    expect(result.candidatesEvaluated).toBe(1);
    expect(result.candidatesRejected).toBe(0);
    expect(result.finalPublicAnswerSource).toBe("canonical_synthesized_output");
  });
});

// ── Delivery Gate: ethics refusal belt-and-suspenders ────────────────────────

describe("runDeliveryGate: ethics refusal check", () => {
  it("ethics route with refusal text in synthesizedOutput → blocked", () => {
    const result = runDeliveryGate({
      isHardlocked: false,
      synthesizedOutput: "This question cannot be fully resolved with the available information. We cannot provide a definitive answer here.",
      publicDecisionOutput: null,
      isDecisionSession: false,
      sessionFailed: false,
      routeProfile: "decision_ethics_tradeoff",
    });
    expect(result.passed).toBe(false);
    expect(result.structuralFailureReason).toContain("refusal text");
    expect(result.structuralFailureReason).toContain("embed_uncertainty");
  });

  it("non-ethics route with same refusal text → NOT blocked by ethics check", () => {
    // Refusal text on non-ethics route: delivery gate does not block (only Session #86-type patterns do)
    const result = runDeliveryGate({
      isHardlocked: false,
      synthesizedOutput: "This question cannot be fully resolved with the available information. We cannot provide a definitive answer here.",
      publicDecisionOutput: null,
      isDecisionSession: false,
      sessionFailed: false,
      routeProfile: "general_question",
    });
    // Gate should PASS for non-ethics route (refusal pattern check only applies to ethics route)
    expect(result.passed).toBe(true);
  });

  it("ethics route with normal output → passes gate", () => {
    const result = runDeliveryGate({
      isHardlocked: false,
      synthesizedOutput: "Option A is the better ethical choice because it respects autonomy and minimizes harm to all stakeholders.",
      publicDecisionOutput: null,
      isDecisionSession: false,
      sessionFailed: false,
      routeProfile: "decision_ethics_tradeoff",
    });
    expect(result.passed).toBe(true);
  });

  it("no routeProfile → passes gate (no ethics check)", () => {
    const result = runDeliveryGate({
      isHardlocked: false,
      synthesizedOutput: "This question cannot be fully resolved with the available information.",
      publicDecisionOutput: null,
      isDecisionSession: false,
      sessionFailed: false,
    });
    expect(result.passed).toBe(true);
  });

  it("REGRESSION: triage output with embedded uncertainty on ethics route → passes gate (not blocked)", () => {
    // Structure-aware check: refusal phrase appears in shell but CORE_READ has 'recommend'/'however' → pass
    const triageOutput =
      "<!-- BLOCK_CORE_READ -->\n" +
      "Recommend Protocol A immediately. Note: cannot fully resolve certainty however most likely presentation " +
      "supports A. Prioritize stabilization.\n" +
      "<!-- /BLOCK_CORE_READ -->\n" +
      "<!-- BLOCK_FULL_ANALYSIS -->\nBest available evidence supports A. Cannot be fully resolved without further tests.\n<!-- /BLOCK_FULL_ANALYSIS -->\n" +
      "<!-- BLOCK_CONFIDENCE -->\nHigh confidence in recommendation.\n<!-- /BLOCK_CONFIDENCE -->\n" +
      "<!-- BLOCK_DEEP_VIEW -->\nGo with A.\n<!-- /BLOCK_DEEP_VIEW -->";
    const result = runDeliveryGate({
      isHardlocked: false,
      synthesizedOutput: triageOutput,
      publicDecisionOutput: null,
      isDecisionSession: false,
      sessionFailed: false,
      routeProfile: "decision_ethics_tradeoff",
    });
    // Uncertainty embedded — should NOT be blocked
    expect(result.passed).toBe(true);
  });

  it("pure refusal in CORE_READ on ethics route → blocked at gate", () => {
    const pureRefusal =
      "<!-- BLOCK_CORE_READ -->\n" +
      "This cannot be resolved. It is not possible to fully address this query without more context.\n" +
      "<!-- /BLOCK_CORE_READ -->\n" +
      "<!-- BLOCK_FULL_ANALYSIS -->\nCannot complete analysis.\n<!-- /BLOCK_FULL_ANALYSIS -->\n" +
      "<!-- BLOCK_CONFIDENCE -->\nNo confidence.\n<!-- /BLOCK_CONFIDENCE -->\n" +
      "<!-- BLOCK_DEEP_VIEW -->\nN/A.\n<!-- /BLOCK_DEEP_VIEW -->";
    const result = runDeliveryGate({
      isHardlocked: false,
      synthesizedOutput: pureRefusal,
      publicDecisionOutput: null,
      isDecisionSession: false,
      sessionFailed: false,
      routeProfile: "decision_ethics_tradeoff",
    });
    expect(result.passed).toBe(false);
    expect(result.structuralFailureReason).toContain("refusal text");
  });
});
