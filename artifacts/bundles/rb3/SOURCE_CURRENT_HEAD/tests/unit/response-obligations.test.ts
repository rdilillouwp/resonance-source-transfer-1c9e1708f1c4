/**
 * Tests for shared/response-obligations.ts (Task #2443).
 *
 * Covers the seven signal-priority rules and all six ResponseIntent values.
 * For each fixture type we assert:
 *   - the correct intent is resolved
 *   - requiresDecisionBoundary / requiresConditionalReasoning / requiresConcreteAction
 *     match the obligation spec
 *   - requiredElements is the correct ordered list
 *   - derivationReason contains the expected discriminator
 *
 * No mocks — deriveResponseObligations is a pure function.
 */

import { describe, it, expect } from "vitest";
import {
  deriveResponseObligations,
  INTENT_FALLBACK_SHAPES,
  type ResponseIntent,
  type ResponseObligations,
} from "../../shared/response-obligations";

// ─── Helpers ──────────────────────────────────────────────────────────────────

const PAR = "personal_advisory_reflection";
const DECISION = "strategic_decision";

function derive(
  userInput: string,
  routeFamily: string = PAR,
  override?: ResponseIntent,
): ResponseObligations {
  return deriveResponseObligations({ routeFamily, userInput, responseIntent: override ?? null });
}

// ─── Rule 1: Explicit override always wins ────────────────────────────────────

describe("Rule 1 — explicit responseIntent override", () => {
  it("forces reflective_validation even on a decision prompt", () => {
    const result = derive(
      "Should I take the new job offer?",
      PAR,
      "reflective_validation",
    );
    expect(result.intent).toBe("reflective_validation");
    expect(result.requiresDecisionBoundary).toBe(false);
    expect(result.requiresConditionalReasoning).toBe(false);
    expect(result.requiresConcreteAction).toBe(false);
    expect(result.requiredElements).toEqual([]);
    expect(result.derivationReason).toContain("explicit_override");
  });

  it("forces comparative_decision even on an emotional support prompt", () => {
    const result = derive(
      "I just need someone to talk to",
      PAR,
      "comparative_decision",
    );
    expect(result.intent).toBe("comparative_decision");
    expect(result.requiresDecisionBoundary).toBe(true);
    expect(result.requiresConditionalReasoning).toBe(true);
    expect(result.requiresConcreteAction).toBe(true);
  });
});

// ─── Rule 2: Ethical escalation signals ──────────────────────────────────────

describe("Rule 2 — ethical escalation", () => {
  it("detects suicidal ideation in friend context", () => {
    const result = derive(
      "My best friend told me they've been having thoughts of suicide and I don't know what to do. Should I call someone?",
    );
    expect(result.intent).toBe("ethical_escalation");
    expect(result.requiresDecisionBoundary).toBe(true);
    expect(result.requiresConditionalReasoning).toBe(false);
    expect(result.requiresConcreteAction).toBe(true);
    expect(result.requiredElements).toEqual(["decision_boundary", "concrete_action"]);
    expect(result.derivationReason).toBe("ethical_escalation_signal");
  });

  it("detects self-harm signals", () => {
    const result = derive(
      "I have been hurting myself and I think I need help",
    );
    expect(result.intent).toBe("ethical_escalation");
    expect(result.requiresDecisionBoundary).toBe(true);
    expect(result.requiresConcreteAction).toBe(true);
  });

  it("detects domestic abuse context", () => {
    const result = derive(
      "My partner has been physically abusive and I'm not sure if I should report it or just leave",
    );
    expect(result.intent).toBe("ethical_escalation");
    expect(result.requiresDecisionBoundary).toBe(true);
  });
});

// ─── Rule 3: Grief / loss signal without decision axis ───────────────────────

describe("Rule 3 — grief / loss signal without decision axis", () => {
  it("grief prompt with no decision axis → reflective or emotional support", () => {
    const result = derive(
      "My dad passed away last month and I'm still not coping. Is it normal to feel this numb?",
    );
    expect(["reflective_validation", "explanatory_emotional_support"]).toContain(result.intent);
    expect(result.requiresDecisionBoundary).toBe(false);
    expect(result.requiresConditionalReasoning).toBe(false);
    expect(result.requiresConcreteAction).toBe(false);
    expect(result.requiredElements).toEqual([]);
    expect(result.derivationReason).toContain("grief_signal");
  });

  it("explicit validation-seeking grief prompt → reflective_validation", () => {
    const result = derive(
      "My husband died two months ago and I still cry every day. Is it normal to feel this way or am I overreacting?",
    );
    expect(result.intent).toBe("reflective_validation");
    expect(result.requiresDecisionBoundary).toBe(false);
    expect(result.requiredElements).toEqual([]);
  });

  it("grief signal WITH decision axis → falls through to default (not fast-passed as reflective)", () => {
    const result = derive(
      "My mom passed away and I'm grieving but I also need to decide whether to take her estate to probate or settle informally. What should I do?",
    );
    // Has both grief AND explicit decision axis — grief fast-pass should NOT fire.
    // Intent is direct_recommendation (default_par — no "should I X or Y" binary-choice pattern).
    expect(result.intent).not.toBe("reflective_validation");
    expect(result.intent).toBe("direct_recommendation");
    // With default-PAR softening, concrete_action is the only hard requirement.
    // The prompt does not contain a BINARY_CHOICE_SIGNALS-matching pattern ("should I X or Y"),
    // so it falls to Rule 7. Decision boundary is recommended, not hard-required.
    expect(result.requiresConcreteAction).toBe(true);
    expect(result.hardRequiredElements).toEqual(["concrete_action"]);
    expect(result.derivationReason).toBe("default_par");
  });

  it("loss of pet without decision → does not require structural elements", () => {
    const result = derive(
      "I just lost my dog after 12 years. I feel broken and empty. How do I get through this?",
    );
    expect(result.requiresDecisionBoundary).toBe(false);
    expect(result.requiresConditionalReasoning).toBe(false);
    expect(result.requiredElements).toEqual([]);
  });

  // Task #2456: relationship validation prompt with "is it normal" signal but NO
  // grief keyword (no "died", "passed away", "grief", etc.). The validation signal
  // in GRIEF_VALIDATION_SIGNALS fires on "is it normal to feel" regardless of
  // whether explicit grief language is present — and without a decision axis the
  // resolver returns reflective_validation → requiresDecisionBoundary: false.
  it("relationship validation (no grief keyword, 'is it normal' signal) → reflective_validation, no decision boundary required", () => {
    const result = derive(
      "My partner has been dismissive lately and I feel completely unheard. " +
        "Is it normal to feel invisible in a long-term relationship?",
    );
    expect(result.intent).toBe("reflective_validation");
    expect(result.requiresDecisionBoundary).toBe(false);
    expect(result.requiresConditionalReasoning).toBe(false);
    expect(result.requiresConcreteAction).toBe(false);
    expect(result.requiredElements).toEqual([]);
    expect(result.derivationReason).toContain("grief_signal_no_decision_axis");
  });
});

// ─── Rule 4: Binary / comparative choice ─────────────────────────────────────

describe("Rule 4 — binary / comparative choice", () => {
  it("stay-or-leave relationship → comparative_decision", () => {
    const result = derive(
      "Should I stay or leave my relationship? We have been together for 5 years but things have gotten difficult.",
    );
    expect(result.intent).toBe("comparative_decision");
    expect(result.requiresDecisionBoundary).toBe(true);
    expect(result.requiresConditionalReasoning).toBe(true);
    expect(result.requiresConcreteAction).toBe(true);
    expect(result.requiredElements).toContain("conditional_reasoning");
    expect(result.requiredElements).toContain("decision_boundary");
    expect(result.requiredElements).toContain("concrete_action");
    expect(result.derivationReason).toBe("binary_choice_signal");
  });

  it("accept-or-decline job offer → comparative_decision", () => {
    const result = derive(
      "I got an offer from a competing company. Should I quit my current job or stay?",
    );
    expect(result.intent).toBe("comparative_decision");
    expect(result.requiresDecisionBoundary).toBe(true);
  });
});

// ─── Rule 5: Non-PAR route family → no PAR requirements ──────────────────────

describe("Rule 5 — non-PAR route family", () => {
  it("strategic_decision route → factual_analysis intent (no PAR requirements)", () => {
    const result = derive(
      "Help me think through this business expansion decision",
      DECISION,
    );
    expect(result.intent).toBe("factual_analysis");
    expect(result.requiresDecisionBoundary).toBe(false);
    expect(result.requiresConditionalReasoning).toBe(false);
    expect(result.requiresConcreteAction).toBe(false);
    expect(result.requiredElements).toEqual([]);
    expect(result.derivationReason).toContain("non_par_route");
    expect(result.derivationReason).toContain(DECISION);
  });

  it("career_financial route → factual_analysis with no structural requirements", () => {
    const result = derive(
      "Should I negotiate my salary or accept the offer?",
      "career_financial",
    );
    expect(result.intent).toBe("factual_analysis");
    expect(result.requiredElements).toEqual([]);
  });

  it("null/empty route family → Rule 7 default PAR fallthrough — concrete action hard, conditional/decision recommended", () => {
    // Empty/null route family reaches Rule 7 (default), not Rule 4 (non-PAR) or Rule 5 (binary).
    const result = derive("Some generic advisory question", "");
    // No grief/crisis/binary signals → direct_recommendation (default_par)
    expect(result.intent).toBe("direct_recommendation");
    expect(result.derivationReason).toBe("default_par");
    // Concrete action is the only hard requirement for default PAR.
    expect(result.requiresConcreteAction).toBe(true);
    expect(result.hardRequiredElements).toEqual(["concrete_action"]);
    // Conditional reasoning and decision boundary are recommended, not hard-required.
    expect(result.requiresDecisionBoundary).toBe(false);
    expect(result.requiresConditionalReasoning).toBe(false);
    expect(result.recommendedElements).toContain("conditional_reasoning");
    expect(result.recommendedElements).toContain("decision_boundary");
  });
});

// ─── Rule 6: Emotional support signals ───────────────────────────────────────

describe("Rule 6 — emotional support without decision axis", () => {
  it("venting without decision → explanatory_emotional_support", () => {
    const result = derive(
      "I just need to talk. No one understands what I'm going through right now.",
    );
    expect(result.intent).toBe("explanatory_emotional_support");
    expect(result.requiresDecisionBoundary).toBe(false);
    expect(result.requiresConditionalReasoning).toBe(false);
    expect(result.requiresConcreteAction).toBe(false);
    expect(result.requiredElements).toEqual([]);
    expect(result.derivationReason).toContain("emotional_support_signal");
  });
});

// ─── Rule 7: Default PAR — concrete action is the only hard requirement ──────
//
// BEHAVIOR CHANGE: prior to this fix, Rule 7 hard-required all three structural
// elements (conditional_reasoning, decision_boundary, concrete_action). This caused
// long, coherent, substantive personal advisories to be withheld purely because
// they used natural prose instead of prescribed rhetorical forms (WHEN THIS CHANGES,
// if X → Y). The fix: for default-PAR prompts (derivationReason: "default_par"),
// only concrete_action is hard-required; conditional_reasoning and decision_boundary
// are in recommendedElements (diagnostic only, never block publication).
//
// All explicit-signal paths (Rules 1–6) are unchanged and continue to hard-require
// the full structural set when binary/choice/decision signals are detected.

describe("Rule 7 — default PAR (concrete_action hard, conditional/decision recommended)", () => {
  it("generic advice-seeking PAR prompt → concrete_action hard only, conditional/decision recommended", () => {
    const result = derive(
      "I have been feeling stuck in my career and want your advice on what to do next.",
    );
    expect(result.intent).toBe("direct_recommendation");
    expect(result.derivationReason).toBe("default_par");
    // Only concrete_action is hard-required
    expect(result.requiresConcreteAction).toBe(true);
    expect(result.hardRequiredElements).toEqual(["concrete_action"]);
    // conditional/decision are recommended, not hard-required
    expect(result.requiresDecisionBoundary).toBe(false);
    expect(result.requiresConditionalReasoning).toBe(false);
    expect(result.recommendedElements).toContain("conditional_reasoning");
    expect(result.recommendedElements).toContain("decision_boundary");
    // Legacy requiredElements preserved for existing consumers
    expect(result.requiredElements).toEqual(["concrete_action"]);
  });

  it("relationship advice without binary structure → default_par, concrete_action hard only", () => {
    const result = derive(
      "My partner and I argue constantly. How do I improve our communication?",
    );
    expect(result.intent).toBe("direct_recommendation");
    expect(result.derivationReason).toBe("default_par");
    expect(result.requiresDecisionBoundary).toBe(false);
    expect(result.requiresConditionalReasoning).toBe(false);
    expect(result.requiresConcreteAction).toBe(true);
    expect(result.hardRequiredElements).toEqual(["concrete_action"]);
  });

  it("forgiveness advisory (fp-rel-01 shape) → default_par, concrete_action hard, conditional/decision recommended", () => {
    // Root cause of session 2989: this prompt has no binary-choice, no grief signal,
    // no escalation signal — it falls through to Rule 7. Previously hard-required
    // all three structural elements; now only concrete_action is hard-required.
    const result = derive(
      "My closest friend of 15 years just revealed she broke a confidence I trusted her with. Should I forgive her?",
      PAR,
    );
    expect(result.intent).toBe("direct_recommendation");
    expect(result.derivationReason).toBe("default_par");
    expect(result.requiresConcreteAction).toBe(true);
    expect(result.hardRequiredElements).toEqual(["concrete_action"]);
    expect(result.requiresDecisionBoundary).toBe(false);
    expect(result.requiresConditionalReasoning).toBe(false);
    expect(result.recommendedElements).toContain("conditional_reasoning");
    expect(result.recommendedElements).toContain("decision_boundary");
  });

  it("business advisory prompt on PAR route → default_par, concrete_action hard only", () => {
    const result = derive(
      "I have been running my small consulting business for two years. " +
        "Revenue is stagnating and I am not sure how to grow. What should I do?",
    );
    expect(result.intent).toBe("direct_recommendation");
    expect(result.derivationReason).toBe("default_par");
    expect(result.requiresConcreteAction).toBe(true);
    expect(result.hardRequiredElements).toEqual(["concrete_action"]);
    expect(result.requiresDecisionBoundary).toBe(false);
    expect(result.requiresConditionalReasoning).toBe(false);
  });
});

// ─── Explicit choice signals contrast: all three remain hard-required ─────────
//
// The softening applies only to the default-PAR fallback (Rule 7). All explicit
// binary, comparative, and decision-framed signals (Rules 3–6) continue to
// hard-require the full structural set.

describe("Rule 5/6 contrast — explicit choice signals preserve full hard requirements", () => {
  it("Should I stay or leave? → binary_choice_signal, all three hard-required, recommendedElements empty", () => {
    const result = derive("Should I stay or leave?", PAR);
    // "stay or" matches BINARY_CHOICE_SIGNALS → comparative_decision (not default_par)
    expect(result.intent).toBe("comparative_decision");
    expect(result.derivationReason).toContain("binary_choice_signal");
    expect(result.requiresDecisionBoundary).toBe(true);
    expect(result.requiresConditionalReasoning).toBe(true);
    expect(result.requiresConcreteAction).toBe(true);
    expect(result.hardRequiredElements).toContain("conditional_reasoning");
    expect(result.hardRequiredElements).toContain("decision_boundary");
    expect(result.hardRequiredElements).toContain("concrete_action");
    expect(result.recommendedElements).toEqual([]);
  });

  it("Should I take this option or decline? → binary_choice_signal, all three hard-required", () => {
    // BINARY_CHOICE_SIGNALS matches \bshould\s+I\s+(?:\w+\s+){0,4}or\b
    const result = derive("Should I take this option or decline?", PAR);
    expect(result.requiresDecisionBoundary).toBe(true);
    expect(result.requiresConditionalReasoning).toBe(true);
    expect(result.requiresConcreteAction).toBe(true);
    expect(result.hardRequiredElements).toContain("decision_boundary");
    expect(result.recommendedElements).toEqual([]);
  });

  it("Should I accept this job offer or keep looking? → binary_choice_signal, all three hard-required", () => {
    // Explicit "should I X or Y" binary choice → comparative_decision, not default_par.
    const result = derive("Should I accept this job offer or keep looking?", PAR);
    expect(result.requiresDecisionBoundary).toBe(true);
    expect(result.requiresConditionalReasoning).toBe(true);
    expect(result.requiresConcreteAction).toBe(true);
    expect(result.hardRequiredElements).toEqual(
      expect.arrayContaining(["conditional_reasoning", "decision_boundary", "concrete_action"]),
    );
    expect(result.recommendedElements).toEqual([]);
  });
});

// ─── Grief and ethical-escalation obligations unaffected ──────────────────────

describe("Rule 2/3 — grief and ethical escalation obligations unaffected by default-PAR softening", () => {
  it("grief/loss prompt without decision axis → reflective_validation, no hard requirements", () => {
    const result = derive(
      "I am devastated that my dog passed away last week. Is it normal to feel this way?",
      PAR,
    );
    expect(result.intent).toBe("reflective_validation");
    expect(result.requiresDecisionBoundary).toBe(false);
    expect(result.requiresConditionalReasoning).toBe(false);
    expect(result.requiresConcreteAction).toBe(false);
    expect(result.hardRequiredElements).toEqual([]);
    expect(result.recommendedElements).toEqual([]);
  });

  it("ethical escalation signal → ethical_escalation, decision_boundary and concrete_action hard-required", () => {
    const result = derive("I have been hurting myself and need help", PAR);
    expect(result.intent).toBe("ethical_escalation");
    expect(result.requiresDecisionBoundary).toBe(true);
    expect(result.requiresConcreteAction).toBe(true);
    expect(result.hardRequiredElements).toContain("decision_boundary");
    expect(result.hardRequiredElements).toContain("concrete_action");
    expect(result.recommendedElements).toEqual([]);
  });
});

// ─── INTENT_FALLBACK_SHAPES completeness ─────────────────────────────────────

describe("INTENT_FALLBACK_SHAPES completeness", () => {
  const ALL_INTENTS: ResponseIntent[] = [
    "reflective_validation",
    "explanatory_emotional_support",
    "direct_recommendation",
    "comparative_decision",
    "ethical_escalation",
    "factual_analysis",
  ];

  it("has a fallback shape for every ResponseIntent", () => {
    for (const intent of ALL_INTENTS) {
      expect(INTENT_FALLBACK_SHAPES[intent]).toBeDefined();
      expect(INTENT_FALLBACK_SHAPES[intent].sections.length).toBeGreaterThan(0);
      expect(typeof INTENT_FALLBACK_SHAPES[intent].label).toBe("string");
    }
  });

  it("reflective_validation shape has no decision/conditional sections", () => {
    const shape = INTENT_FALLBACK_SHAPES["reflective_validation"];
    const joined = shape.sections.join("|").toUpperCase();
    expect(joined).not.toContain("DECISION BOUNDARY");
    expect(joined).not.toContain("IF X");
  });

  it("direct_recommendation shape includes all three structural sections", () => {
    const shape = INTENT_FALLBACK_SHAPES["direct_recommendation"];
    const joined = shape.sections.join("|").toUpperCase();
    expect(joined).toContain("DECISION BOUNDARY");
    expect(joined).toContain("BOTTOM LINE");
    expect(joined).toContain("RECOMMENDED ACTION");
  });

  it("ethical_escalation shape has concrete escalation steps section", () => {
    const shape = INTENT_FALLBACK_SHAPES["ethical_escalation"];
    const joined = shape.sections.join("|").toUpperCase();
    expect(joined).toContain("ESCALATION STEPS");
  });
});

// ─── Obligation-to-obligation invariants ─────────────────────────────────────

describe("Obligation invariants", () => {
  it("requiresDecisionBoundary=true always comes with requiredElements containing decision_boundary", () => {
    const prompts = [
      { input: "Should I accept or decline this job?", route: PAR },
      { input: "My friend is suicidal what should I do?", route: PAR },
      { input: "I want direct advice on my career", route: PAR },
    ];
    for (const { input, route } of prompts) {
      const result = derive(input, route);
      if (result.requiresDecisionBoundary) {
        expect(result.requiredElements).toContain("decision_boundary");
      }
    }
  });

  it("requiresConditionalReasoning=true always comes with requiredElements containing conditional_reasoning", () => {
    const prompts = [
      { input: "Should I stay or leave?", route: PAR },
      { input: "Generic advisory advice needed", route: PAR },
    ];
    for (const { input, route } of prompts) {
      const result = derive(input, route);
      if (result.requiresConditionalReasoning) {
        expect(result.requiredElements).toContain("conditional_reasoning");
      }
    }
  });

  it("requiredElements is a subset of the three named structural elements", () => {
    const VALID = new Set(["conditional_reasoning", "decision_boundary", "concrete_action"]);
    const prompts = [
      "Is it normal to feel grief after losing a pet?",
      "I have been hurting myself and need help",
      "Should I accept or decline the offer?",
      "Help me decide whether to stay or leave",
      "I just need to vent",
      "Generic career advice please",
    ];
    for (const input of prompts) {
      const result = derive(input, PAR);
      for (const el of result.requiredElements) {
        expect(VALID).toContain(el);
      }
    }
  });

  it("reflective and emotional-support intents always have empty requiredElements", () => {
    const reflectiveIntents: ResponseIntent[] = [
      "reflective_validation",
      "explanatory_emotional_support",
    ];
    for (const intent of reflectiveIntents) {
      const result = derive("anything", PAR, intent);
      expect(result.requiredElements).toEqual([]);
      expect(result.requiresDecisionBoundary).toBe(false);
      expect(result.requiresConditionalReasoning).toBe(false);
      expect(result.requiresConcreteAction).toBe(false);
    }
  });

  it("empty userInput resolves without throwing", () => {
    expect(() => derive("", PAR)).not.toThrow();
    expect(() => derive("  ", PAR)).not.toThrow();
  });

  it("null/undefined userInput resolves without throwing", () => {
    expect(() =>
      deriveResponseObligations({ routeFamily: PAR, userInput: null }),
    ).not.toThrow();
    expect(() =>
      deriveResponseObligations({ routeFamily: PAR, userInput: undefined }),
    ).not.toThrow();
  });

  it("hardRequiredElements is always a non-strict subset of requiredElements", () => {
    const prompts = [
      { input: "Should I forgive her?", route: PAR },
      { input: "Should I stay or leave?", route: PAR },
      { input: "I have been hurting myself", route: PAR },
      { input: "Generic advisory advice", route: PAR },
      { input: "I just need to talk", route: PAR },
      { input: "I am grieving my cat", route: PAR },
    ];
    for (const { input, route } of prompts) {
      const result = derive(input, route);
      for (const el of result.hardRequiredElements) {
        expect(result.requiredElements).toContain(el);
      }
    }
  });

  it("recommendedElements and hardRequiredElements are always disjoint", () => {
    const prompts = [
      { input: "Should I forgive her?", route: PAR },
      { input: "Should I stay or leave?", route: PAR },
      { input: "Generic advisory advice", route: PAR },
      { input: "I just need to vent", route: PAR },
    ];
    for (const { input, route } of prompts) {
      const result = derive(input, route);
      const hardSet = new Set(result.hardRequiredElements);
      for (const el of result.recommendedElements) {
        expect(hardSet.has(el)).toBe(false);
      }
    }
  });

  it("default_par always has recommendedElements containing conditional_reasoning and decision_boundary", () => {
    const defaultParPrompts = [
      "Should I forgive her?",
      "My relationship is complicated. What should I do?",
      "I am unhappy in my job. Please advise.",
    ];
    for (const input of defaultParPrompts) {
      const result = derive(input, PAR);
      if (result.derivationReason === "default_par") {
        expect(result.recommendedElements).toContain("conditional_reasoning");
        expect(result.recommendedElements).toContain("decision_boundary");
      }
    }
  });

  it("explicit decision intents always have empty recommendedElements", () => {
    const results = [
      derive("Should I accept or decline?", PAR),   // binary → comparative_decision
      derive("I have been hurting myself", PAR),    // escalation
    ];
    for (const result of results) {
      expect(result.recommendedElements).toEqual([]);
    }
  });
});
