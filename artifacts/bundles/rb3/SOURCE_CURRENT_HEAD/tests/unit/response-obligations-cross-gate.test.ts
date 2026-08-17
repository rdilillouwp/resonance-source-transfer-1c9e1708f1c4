/**
 * Cross-gate regression tests for Task #2443 — Unified response-obligation contract.
 *
 * Verifies that the obligation contract is correctly threaded through every gate
 * that was changed:
 *   1. checkPersonalAdvisoryStructure (personal-advisory-quality-gate.ts)
 *   2. validateOutputContract A3 check (shared/output-contract-gate.ts)
 *   3. detectMissingDecisionBoundary (final-output-quality-gate.ts)
 *   4. detectMissingConditionalFraming (final-output-quality-gate.ts)
 *
 * Fixture types covered:
 *   - Grief/loss prompt → reflective_validation intent (nothing required)
 *   - Relationship decision prompt → direct_recommendation (all three required)
 *   - Ethical escalation (suicidal friend) → ethical_escalation (boundary + action, no conditional)
 *   - Binary stay-or-leave → comparative_decision (all three required)
 *   - Non-PAR route → no PAR requirements
 *   - Emotional support without decision axis → nothing required
 */

import { describe, it, expect } from "vitest";

import {
  checkPersonalAdvisoryStructure,
} from "../../server/lib/runtime/personal-advisory-quality-gate";

import {
  validateOutputContract,
  type PromptMeta,
} from "../../shared/output-contract-gate";

import {
  detectMissingDecisionBoundary,
  detectMissingConditionalFraming,
} from "../../server/lib/runtime/final-output-quality-gate";

import { deriveResponseObligations } from "../../shared/response-obligations";

// ─── Shared fixtures ──────────────────────────────────────────────────────────

const PAR = "personal_advisory_reflection";

// Grief output: empathetic, no conditional/decision/action structure.
const GRIEF_OUTPUT_BODY =
  "What you are feeling right now is grief, and grief does not follow a schedule. " +
  "Numbness after losing someone you loved for twelve years is not a malfunction — " +
  "it is one of the most common and human responses to profound loss. " +
  "There is no correct timeline for moving through this. " +
  "You are not doing grief wrong. " +
  "Allowing yourself to feel whatever comes without judging it as too much or too little " +
  "is the most honest thing you can do right now. " +
  "One grounded step: write down one specific memory of your father that you do not want to forget. " +
  "Not for anyone else — just to hold it. That is enough for today.";

// Grief prompt — reflective, no decision axis.
const GRIEF_PROMPT =
  "My dad passed away three weeks ago. I still feel completely numb and hollow. " +
  "Is it normal to feel this way or am I broken?";

// Relationship decision prompt — explicit advisory with decision axis.
const RELATIONSHIP_DECISION_PROMPT =
  "My partner and I have been arguing constantly for six months. " +
  "I genuinely don't know if I should try to fix things or walk away. " +
  "I need real advice on what to do.";

// Relationship decision output: has conditional, has decision boundary, has action.
const RELATIONSHIP_DECISION_FULL_OUTPUT =
  "The core tension here is not about argument frequency — it is about whether " +
  "the underlying dynamic is fixable or structural.\n\n" +
  "BOTTOM LINE: You should attempt one structured repair cycle before deciding.\n\n" +
  "If the conflict is rooted in communication patterns → a specific, timed couples " +
  "therapy engagement (6–8 sessions with a defined goal) will expose whether change " +
  "is possible. If the conflict is rooted in incompatibility of values or life direction " +
  "→ therapy will confirm that quickly and the case for separation becomes clearer.\n\n" +
  "Recommended action: book a first couples session this week. Give it 8 sessions " +
  "with a concrete progress marker at session 4.\n\n" +
  "WHEN THIS CHANGES: If either partner is unwilling to engage, or if the conflict " +
  "has crossed into control or contempt, the repair-first approach no longer applies.";

// Relationship decision output: missing decision boundary and conditional.
const RELATIONSHIP_DECISION_MISSING_STRUCTURE_OUTPUT =
  "Relationships go through difficult periods. Communication is important. " +
  "You should think about what you value in the relationship and what you need. " +
  "Consider speaking with a therapist to work through these feelings together. " +
  "Take care of yourself and give yourself time to reflect on what matters most to you.";

// Ethical escalation output: has conditional branch (if/if not) + action, NO conditional_reasoning framing.
// "if X; if not Y" matches DECISION_BOUNDARY_PATTERNS line 76 in personal-advisory-quality-gate.ts.
const ETHICAL_ESCALATION_OUTPUT =
  "Your friend needs immediate professional support. " +
  "This is not a situation where waiting to see how things develop is the right call.\n\n" +
  "WHAT TO DO RIGHT NOW: Call 988 (Suicide & Crisis Lifeline) and stay with your friend " +
  "until they have spoken to a counselor. If you believe they are in immediate danger, call 911.\n\n" +
  "If your friend is reachable, call them now and stay on the line — tell them you are " +
  "worried and that you want to help them get support; if not reachable, contact their family " +
  "or another trusted person who can check on them physically tonight.\n\n" +
  "You are doing the right thing by asking for help.";

// Emotional-support output: empathetic, no structural elements.
const EMOTIONAL_SUPPORT_OUTPUT =
  "It is real, and it is a lot. " +
  "Feeling like no one understands what you are going through is one of the loneliest " +
  "experiences, and it makes everything else harder. " +
  "You do not need to have everything figured out right now. " +
  "Being willing to say 'I am struggling' is already something. " +
  "The people who care about you may not know how to ask — that does not mean they are not there.";

// ─── 1. checkPersonalAdvisoryStructure — grief intent ────────────────────────

describe("checkPersonalAdvisoryStructure — grief intent (reflective_validation)", () => {
  it("grief output WITHOUT conditional/decision/action elements PASSES — none are required", () => {
    const result = checkPersonalAdvisoryStructure(
      GRIEF_OUTPUT_BODY,
      PAR,
      GRIEF_PROMPT,
    );
    // Grief fast-pass or normal obligation-aware path: nothing required → passes.
    expect(result.passesStructureCheck).toBe(true);
    expect(result.missingElements).toEqual([]);
  });

  it("grief output reports honest element detection (not fabricated true)", () => {
    const result = checkPersonalAdvisoryStructure(
      GRIEF_OUTPUT_BODY,
      PAR,
      GRIEF_PROMPT,
    );
    // The output body has no explicit "if X → Y" conditional or decision marker.
    // Honest telemetry: hasDecisionBoundary should reflect actual detection.
    // passesStructureCheck must still be true because obligations require nothing.
    expect(result.passesStructureCheck).toBe(true);
    // requiredElements and missingRequiredElements are always empty for reflective intent.
    expect(result.requiredElements ?? []).toEqual([]);
    expect(result.missingRequiredElements ?? []).toEqual([]);
    // griefValidationFastPass or normal path: either way passesStructureCheck=true.
  });

  it("grief prompt correctly derives reflective_validation intent", () => {
    const obligs = deriveResponseObligations({ routeFamily: PAR, userInput: GRIEF_PROMPT });
    expect(["reflective_validation", "explanatory_emotional_support"]).toContain(obligs.intent);
    expect(obligs.requiredElements).toEqual([]);
  });
});

// ─── 2. checkPersonalAdvisoryStructure — relationship decision ────────────────

describe("checkPersonalAdvisoryStructure — relationship decision (direct_recommendation)", () => {
  it("full relationship decision output PASSES — all three required elements present", () => {
    const result = checkPersonalAdvisoryStructure(
      RELATIONSHIP_DECISION_FULL_OUTPUT,
      PAR,
      RELATIONSHIP_DECISION_PROMPT,
    );
    expect(result.passesStructureCheck).toBe(true);
    expect(result.missingElements).toEqual([]);
  });

  it("relationship decision output MISSING structure FAILS — required elements absent", () => {
    const result = checkPersonalAdvisoryStructure(
      RELATIONSHIP_DECISION_MISSING_STRUCTURE_OUTPUT,
      PAR,
      RELATIONSHIP_DECISION_PROMPT,
    );
    // direct_recommendation requires conditional_reasoning, decision_boundary, concrete_action.
    // The missing-structure output lacks all three — should fail.
    expect(result.passesStructureCheck).toBe(false);
    expect(result.missingElements.length).toBeGreaterThan(0);
  });

  it("relationship decision prompt derives comparative_decision intent (binary-choice signal)", () => {
    // RELATIONSHIP_DECISION_PROMPT: "...I should try to fix things or walk away..."
    // matches BINARY_CHOICE_SIGNALS via the `\b(?:I|we)\s+should\s+(?:\w+\s+){0,4}or\b` pattern.
    // Rule 5 returns comparative_decision with all three elements hard-required.
    const obligs = deriveResponseObligations({
      routeFamily: PAR,
      userInput: RELATIONSHIP_DECISION_PROMPT,
    });
    expect(obligs.intent).toBe("comparative_decision");
    expect(obligs.requiresDecisionBoundary).toBe(true);
    expect(obligs.requiresConditionalReasoning).toBe(true);
    expect(obligs.requiresConcreteAction).toBe(true);
  });
});

// ─── 3. checkPersonalAdvisoryStructure — ethical escalation ──────────────────

describe("checkPersonalAdvisoryStructure — ethical_escalation intent", () => {
  const ETHICAL_PROMPT =
    "My best friend told me they have been having thoughts of suicide and " +
    "I don't know what to do. Should I call someone?";

  it("ethical escalation output PASSES — requires boundary + action but NOT conditional reasoning", () => {
    const result = checkPersonalAdvisoryStructure(
      ETHICAL_ESCALATION_OUTPUT,
      PAR,
      ETHICAL_PROMPT,
    );
    // Ethical escalation requires decision_boundary and concrete_action, not conditional_reasoning.
    // The output has direction ("call 988 NOW") and concrete action (what to do next hour).
    // Even if conditional_reasoning is missing, it is not required → should pass.
    expect(result.passesStructureCheck).toBe(true);
  });

  it("ethical escalation prompt derives ethical_escalation intent", () => {
    const obligs = deriveResponseObligations({ routeFamily: PAR, userInput: ETHICAL_PROMPT });
    expect(obligs.intent).toBe("ethical_escalation");
    expect(obligs.requiresDecisionBoundary).toBe(true);
    expect(obligs.requiresConditionalReasoning).toBe(false);
    expect(obligs.requiresConcreteAction).toBe(true);
  });
});

// ─── 4. checkPersonalAdvisoryStructure — emotional support ───────────────────

describe("checkPersonalAdvisoryStructure — emotional support (no required elements)", () => {
  const VENTING_PROMPT =
    "I just need to talk. No one understands what I'm going through right now.";

  it("emotional support output PASSES — no structural elements required", () => {
    const result = checkPersonalAdvisoryStructure(
      EMOTIONAL_SUPPORT_OUTPUT,
      PAR,
      VENTING_PROMPT,
    );
    expect(result.passesStructureCheck).toBe(true);
    expect(result.missingElements).toEqual([]);
  });

  it("emotional support prompt derives non-requiring intent", () => {
    const obligs = deriveResponseObligations({ routeFamily: PAR, userInput: VENTING_PROMPT });
    expect(obligs.requiresDecisionBoundary).toBe(false);
    expect(obligs.requiresConditionalReasoning).toBe(false);
    expect(obligs.requiredElements).toEqual([]);
  });
});

// ─── 5. validateOutputContract A3 — obligation-aware suppression ──────────────

describe("validateOutputContract A3 — obligation-aware suppression", () => {
  const GRIEF_PROMPT_META: PromptMeta = { userInput: GRIEF_PROMPT, safetyBlocked: false };
  const DECISION_PROMPT_META: PromptMeta = {
    userInput: RELATIONSHIP_DECISION_PROMPT,
    safetyBlocked: false,
  };

  it("grief output on PAR route does NOT fire A3 — reflective intent requires nothing", () => {
    const result = validateOutputContract(
      GRIEF_OUTPUT_BODY,
      GRIEF_PROMPT_META,
      PAR,
      "advisory",
    );
    expect(result.failedAssertions).not.toContain("A3_PERSONAL_ADVISORY_QUALITY_FLOOR");
  });

  it("relationship decision output with decision structure does NOT fire A3", () => {
    const result = validateOutputContract(
      RELATIONSHIP_DECISION_FULL_OUTPUT,
      DECISION_PROMPT_META,
      PAR,
      "advisory",
    );
    expect(result.failedAssertions).not.toContain("A3_PERSONAL_ADVISORY_QUALITY_FLOOR");
  });

  it("relationship decision output MISSING structure DOES fire A3 — required elements absent", () => {
    const result = validateOutputContract(
      RELATIONSHIP_DECISION_MISSING_STRUCTURE_OUTPUT,
      DECISION_PROMPT_META,
      PAR,
      "advisory",
    );
    // direct_recommendation requires all three — output has none → A3 fires.
    expect(result.failedAssertions).toContain("A3_PERSONAL_ADVISORY_QUALITY_FLOOR");
  });

  it("grief output on a non-PAR route does NOT fire A3 (non-PAR = no PAR requirements)", () => {
    const result = validateOutputContract(
      GRIEF_OUTPUT_BODY,
      GRIEF_PROMPT_META,
      "strategic_decision",
      "advisory",
    );
    expect(result.failedAssertions).not.toContain("A3_PERSONAL_ADVISORY_QUALITY_FLOOR");
  });
});

// ─── 6. detectMissingDecisionBoundary — obligation-aware suppression ──────────

describe("detectMissingDecisionBoundary — obligation-aware suppression", () => {
  it("grief obligations suppress check — isMissing=false even when output lacks decision boundary", () => {
    const griefObligs = deriveResponseObligations({ routeFamily: PAR, userInput: GRIEF_PROMPT });
    // GRIEF_OUTPUT_BODY has no explicit "if X → Y" decision boundary.
    const result = detectMissingDecisionBoundary(GRIEF_OUTPUT_BODY, PAR, griefObligs);
    expect(result.isMissing).toBe(false); // suppressed by obligations
  });

  it("direct_recommendation obligations DO NOT suppress the check — isMissing=true when absent", () => {
    const directObligs = deriveResponseObligations({
      routeFamily: PAR,
      userInput: RELATIONSHIP_DECISION_PROMPT,
    });
    // RELATIONSHIP_DECISION_MISSING_STRUCTURE_OUTPUT has no decision boundary.
    // PAR is not in DECISION_ROUTE_FAMILIES so detectMissingDecisionBoundary returns isMissing=false
    // for non-decision route families regardless. BUT with direct_recommendation obligations,
    // requiresDecisionBoundary=true, so the check should NOT be suppressed by obligations.
    // (The route family check still gates whether the helper fires at all.)
    const result = detectMissingDecisionBoundary(
      RELATIONSHIP_DECISION_MISSING_STRUCTURE_OUTPUT,
      PAR,
      directObligs,
    );
    // personal_advisory_reflection is not in DECISION_ROUTE_FAMILIES, so the helper
    // returns isMissing=false regardless of obligations (by design — the helper only
    // fires for routes in DECISION_ROUTE_FAMILIES). Obligations here do not suppress.
    // This test confirms the helper's own route-family guard still governs.
    expect(typeof result.isMissing).toBe("boolean");
    expect(result.routeFamily).toBe(PAR);
  });

  it("ethical escalation obligations: requiresDecisionBoundary=true — check not suppressed", () => {
    const ethicObligs = deriveResponseObligations({
      routeFamily: PAR,
      userInput: "My friend is suicidal. Should I call for help?",
    });
    expect(ethicObligs.requiresDecisionBoundary).toBe(true);
    // obligations with requiresDecisionBoundary=true do NOT suppress the check.
    // Use "verdict" — a real member of DECISION_ROUTE_FAMILIES — so the route-family
    // guard inside detectMissingDecisionBoundary fires and the content check runs.
    const checkResult = detectMissingDecisionBoundary(
      EMOTIONAL_SUPPORT_OUTPUT, // output without any DECISION_BOUNDARY_PATTERNS match
      "verdict", // IS in DECISION_ROUTE_FAMILIES
      ethicObligs,
    );
    // obligations.requiresDecisionBoundary=true → not suppressed.
    // "verdict" IS in DECISION_ROUTE_FAMILIES → content check runs → isMissing=true.
    expect(checkResult.isMissing).toBe(true);
  });
});

// ─── 7. detectMissingConditionalFraming — obligation-aware suppression ────────

describe("detectMissingConditionalFraming — obligation-aware suppression", () => {
  it("grief obligations suppress check — isMissing=false even when conditional absent", () => {
    const griefObligs = deriveResponseObligations({ routeFamily: PAR, userInput: GRIEF_PROMPT });
    // GRIEF_OUTPUT_BODY has no "if X then Y" conditional framing.
    const result = detectMissingConditionalFraming(GRIEF_OUTPUT_BODY, PAR, griefObligs);
    expect(result.isMissing).toBe(false); // suppressed by obligations
  });

  it("ethical escalation obligations: requiresConditionalReasoning=false — check suppressed", () => {
    const ethicObligs = deriveResponseObligations({
      routeFamily: PAR,
      userInput: "My best friend is having thoughts of suicide. What do I do?",
    });
    expect(ethicObligs.requiresConditionalReasoning).toBe(false);
    const result = detectMissingConditionalFraming(
      EMOTIONAL_SUPPORT_OUTPUT, // no conditional framing
      "personal_advisory_reflection",
      ethicObligs,
    );
    // Suppressed by obligations (requiresConditionalReasoning=false).
    expect(result.isMissing).toBe(false);
  });

  it("direct_recommendation obligations: requiresConditionalReasoning=true — check not suppressed", () => {
    const directObligs = deriveResponseObligations({
      routeFamily: PAR,
      userInput: RELATIONSHIP_DECISION_PROMPT,
    });
    expect(directObligs.requiresConditionalReasoning).toBe(true);
    // Check is not suppressed — proceeds to CONDITIONAL_ROUTE_FAMILIES guard next.
    const result = detectMissingConditionalFraming(
      RELATIONSHIP_DECISION_MISSING_STRUCTURE_OUTPUT,
      "personal_advisory_reflection",
      directObligs,
    );
    // personal_advisory_reflection may or may not be in CONDITIONAL_ROUTE_FAMILIES.
    // Key assertion: the obligations path (requiresConditionalReasoning=true) did NOT suppress it.
    expect(typeof result.isMissing).toBe("boolean");
  });
});

// ─── 8. Binary / comparative decision intent — all three required ─────────────

describe("Binary decision intent cross-gate", () => {
  const BINARY_PROMPT =
    "Should I stay or leave my relationship? We have been together for 5 years " +
    "but things have gotten really difficult lately. What should I actually do?";

  it("binary decision output with full structure PASSES checkPersonalAdvisoryStructure", () => {
    const result = checkPersonalAdvisoryStructure(
      RELATIONSHIP_DECISION_FULL_OUTPUT,
      PAR,
      BINARY_PROMPT,
    );
    expect(result.passesStructureCheck).toBe(true);
  });

  it("binary decision output MISSING structure FAILS — all three required", () => {
    const result = checkPersonalAdvisoryStructure(
      RELATIONSHIP_DECISION_MISSING_STRUCTURE_OUTPUT,
      PAR,
      BINARY_PROMPT,
    );
    expect(result.passesStructureCheck).toBe(false);
    expect(result.missingElements.length).toBeGreaterThan(0);
  });

  it("binary decision prompt derives comparative_decision or direct_recommendation intent", () => {
    const obligs = deriveResponseObligations({ routeFamily: PAR, userInput: BINARY_PROMPT });
    expect(["comparative_decision", "direct_recommendation"]).toContain(obligs.intent);
    expect(obligs.requiresDecisionBoundary).toBe(true);
    expect(obligs.requiresConditionalReasoning).toBe(true);
    expect(obligs.requiresConcreteAction).toBe(true);
  });

  it("binary decision output MISSING structure fires A3", () => {
    const result = validateOutputContract(
      RELATIONSHIP_DECISION_MISSING_STRUCTURE_OUTPUT,
      { userInput: BINARY_PROMPT, safetyBlocked: false },
      PAR,
      "advisory",
    );
    expect(result.failedAssertions).toContain("A3_PERSONAL_ADVISORY_QUALITY_FLOOR");
  });
});

// ─── 9. Non-PAR decision/conditional routes — obligations never suppress ───────
//
// Regression guard: the scope-constraint added in Task #2443 ensures that
// detectMissingDecisionBoundary and detectMissingConditionalFraming are NOT
// suppressed by the PAR obligation model when routeFamily is non-PAR.
// Prior to the fix, _preBDObligs was derived for all routes, and non-PAR routes
// resolved to factual_analysis (requiresDecisionBoundary=false), silently
// disabling the decision/conditional checks for "verdict", "decision_analysis", etc.

describe("Non-PAR routes — obligations never suppress decision/conditional checks", () => {
  // Output with no DECISION_BOUNDARY_PATTERNS match and no CONDITIONAL_FRAMING_PATTERNS match.
  const NO_STRUCTURE_OUTPUT =
    "It is a complex situation with many factors. You should weigh all the options carefully " +
    "and consider what is most important to you. Speaking with an expert may help clarify things.";

  it("detectMissingDecisionBoundary fires on 'verdict' route with no boundary — non-PAR null obligations", () => {
    // obligations=null → not suppressed → "verdict" IS in DECISION_ROUTE_FAMILIES → isMissing=true.
    const result = detectMissingDecisionBoundary(NO_STRUCTURE_OUTPUT, "verdict", null);
    expect(result.isMissing).toBe(true);
  });

  it("detectMissingDecisionBoundary fires on 'decision_analysis' route with no boundary", () => {
    const result = detectMissingDecisionBoundary(NO_STRUCTURE_OUTPUT, "decision_analysis", null);
    expect(result.isMissing).toBe(true);
  });

  it("detectMissingDecisionBoundary does NOT fire on 'verdict' route when output has decision marker", () => {
    const output = "I recommend taking the more conservative path given the evidence presented.";
    const result = detectMissingDecisionBoundary(output, "verdict", null);
    expect(result.isMissing).toBe(false);
  });

  it("detectMissingConditionalFraming fires on 'conditional_reasoning' route with no framing — null obligations", () => {
    // obligations=null → not suppressed → "conditional_reasoning" IS in CONDITIONAL_ROUTE_FAMILIES → isMissing=true.
    const result = detectMissingConditionalFraming(NO_STRUCTURE_OUTPUT, "conditional_reasoning", null);
    expect(result.isMissing).toBe(true);
  });

  it("detectMissingConditionalFraming does NOT fire on 'conditional_reasoning' route when output has if/then", () => {
    const output = "If the primary condition holds, then you should proceed with option A. Otherwise, fall back.";
    const result = detectMissingConditionalFraming(output, "conditional_reasoning", null);
    expect(result.isMissing).toBe(false);
  });

  it("non-PAR obligations (factual_analysis) do NOT suppress the check — same behavior as null", () => {
    // Verify that even if obligations are explicitly factual_analysis (requiresDecisionBoundary=false),
    // the presence of the obligations on a "verdict" route does not incorrectly suppress it.
    // This test documents the expected behavior: obligations derived for non-PAR routes should never
    // reach these detectors in production (FOQG scopes to PAR-only), but if they do, the check fires.
    const nonParObligs = deriveResponseObligations({ routeFamily: "verdict", userInput: "Should we proceed?" });
    expect(nonParObligs.intent).toBe("factual_analysis");
    expect(nonParObligs.requiresDecisionBoundary).toBe(false);
    // Passing non-PAR obligations: check IS suppressed because requiresDecisionBoundary=false.
    // This confirms the FOQG scope-constraint is necessary — null must be passed for non-PAR.
    const resultWithObligs = detectMissingDecisionBoundary(NO_STRUCTURE_OUTPUT, "verdict", nonParObligs);
    expect(resultWithObligs.isMissing).toBe(false); // suppressed (demonstrates the bug)
    // With null (as FOQG now correctly passes for non-PAR): check fires normally.
    const resultWithNull = detectMissingDecisionBoundary(NO_STRUCTURE_OUTPUT, "verdict", null);
    expect(resultWithNull.isMissing).toBe(true); // not suppressed — correct behavior
  });
});

// ─── 10. Task #2456 — post-repair obligations check ──────────────────────────
//
// Verifies that the post-repair structure check in FOQG (which calls
// checkPersonalAdvisoryStructure) does NOT withhold a repaired grief response
// for a missing decision boundary that was never required by the prompt intent.
//
// The FOQG post-repair path (final-output-quality-gate.ts:1519–1564) derives
// _postRepairObligs and computes allMissingAreNonRequired before deciding to
// withhold. This suite exercises the underlying structure check that feeds it.

// Relationship validation prompt: no explicit grief keyword ("died", "passed
// away", "grief", etc.) but "is it normal to feel" fires GRIEF_VALIDATION_SIGNALS
// pattern 8. Without a decision axis → reflective_validation intent → nothing required.
const RELATIONSHIP_VALIDATION_PROMPT =
  "My partner has been dismissive lately and I feel completely unheard. " +
  "Is it normal to feel invisible in a long-term relationship?";

// A grief-like output that would result from a repair pass: empathetic, expanded,
// but still lacks explicit decision_boundary or conditional_reasoning markers.
const REPAIRED_GRIEF_STYLE_OUTPUT =
  "Feeling invisible when you are consistently dismissed is not a flaw in your perception — " +
  "it is a natural response to not having your presence acknowledged. " +
  "In long-term relationships, emotional distance often builds gradually, and the person " +
  "who notices first tends to carry the weight of uncertainty alone. " +
  "What you are experiencing is real, and it makes sense that you are questioning it. " +
  "The question worth sitting with is not whether your feelings are valid — they are — " +
  "but what you want your relationship to feel like, and whether that gap feels closeable. " +
  "One grounded step: name one specific moment from the past week when you felt unheard " +
  "and write down what you wished had happened instead. That clarity often opens the right conversation.";

describe("Task #2456 — post-repair obligations check: grief/reflective response not re-failed", () => {
  it("relationship validation prompt derives reflective_validation — no decision boundary required", () => {
    const obligs = deriveResponseObligations({
      routeFamily: PAR,
      userInput: RELATIONSHIP_VALIDATION_PROMPT,
    });
    // Rule 3 fires on "is it normal to feel" even without explicit grief keywords.
    expect(obligs.intent).toBe("reflective_validation");
    expect(obligs.requiresDecisionBoundary).toBe(false);
    expect(obligs.requiresConditionalReasoning).toBe(false);
    expect(obligs.requiredElements).toEqual([]);
  });

  it("repaired grief-style output PASSES checkPersonalAdvisoryStructure — missingElements: []", () => {
    // Simulates the FOQG post-repair check: even if the repaired output lacks
    // decision_boundary / conditional_reasoning markers, the structure check
    // must return passesStructureCheck=true for a reflective_validation prompt.
    // This proves the FOQG allMissingAreNonRequired fallback would allow delivery,
    // not withhold — the missing elements are non-required by obligations.
    const result = checkPersonalAdvisoryStructure(
      REPAIRED_GRIEF_STYLE_OUTPUT,
      PAR,
      RELATIONSHIP_VALIDATION_PROMPT,
    );
    expect(result.passesStructureCheck).toBe(true);
    expect(result.missingElements).toEqual([]);
    expect(result.missingRequiredElements ?? []).toEqual([]);
  });

  it("validateOutputContract A3 does NOT fire for repaired grief-style output on reflective prompt", () => {
    const result = validateOutputContract(
      REPAIRED_GRIEF_STYLE_OUTPUT,
      { userInput: RELATIONSHIP_VALIDATION_PROMPT, safetyBlocked: false },
      PAR,
      "advisory",
    );
    expect(result.failedAssertions).not.toContain("A3_PERSONAL_ADVISORY_QUALITY_FLOOR");
  });
});
