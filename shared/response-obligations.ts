/**
 * Task #2443 — Unified response-obligation contract.
 *
 * A single canonical resolver used by all advisory quality gates to determine
 * which structural elements a given prompt actually requires. Pure module —
 * no imports, no side effects, no LLM calls.
 *
 * All seven gates that previously applied structural requirements
 * unconditionally to every personal_advisory_reflection output now consume
 * this contract so that reflective/grief prompts are not mis-withheld for
 * missing decision-boundary / conditional-reasoning elements that the prompt
 * never called for.
 */

// ─── Public types ─────────────────────────────────────────────────────────────

export type ResponseIntent =
  | "reflective_validation"
  | "explanatory_emotional_support"
  | "direct_recommendation"
  | "comparative_decision"
  | "ethical_escalation"
  | "factual_analysis";

export interface ResponseObligations {
  intent: ResponseIntent;
  requiresDecisionBoundary: boolean;
  requiresConditionalReasoning: boolean;
  requiresConcreteAction: boolean;
  /** Ordered list of element names that the obligations mandate. */
  requiredElements: string[];
  /**
   * Elements that MUST be present — their absence blocks publication.
   *
   * For explicitly detected binary, comparative, or conditional-decision prompts
   * this equals requiredElements. For the default personal-advisory fallback
   * (derivationReason: "default_par") only "concrete_action" is hard-required;
   * "conditional_reasoning" and "decision_boundary" are in recommendedElements.
   *
   * Always consistent with the requires* boolean flags:
   *   requiresDecisionBoundary  ↔  hardRequiredElements.includes("decision_boundary")
   *   requiresConditionalReasoning ↔ hardRequiredElements.includes("conditional_reasoning")
   *   requiresConcreteAction    ↔  hardRequiredElements.includes("concrete_action")
   */
  hardRequiredElements: string[];
  /**
   * Elements whose absence produces diagnostics only — never blocks publication.
   *
   * Populated for default-PAR (derivationReason: "default_par") where
   * decision-tree formatting is helpful but not mandatory for delivery. Empty
   * for all explicit decision intents where those elements are hard-required.
   */
  recommendedElements: string[];
  /** Human-readable derivation trace for audit and telemetry. */
  derivationReason: string;
}

export interface DeriveResponseObligationsOptions {
  routeFamily: string | null | undefined;
  userInput: string | null | undefined;
  /** Explicit intent override — always wins when provided. */
  responseIntent?: ResponseIntent | null;
  /** Reserved for future model-signal injection. Ignored by this implementation. */
  problemModelSignals?: Record<string, unknown> | null;
}

// ─── Detection signals ────────────────────────────────────────────────────────
//
// These are intentionally simpler than the server-side GRIEF_VALIDATION_SIGNALS
// in personal-advisory-quality-gate.ts (which may include more heuristics).
// The shared copy only needs to be accurate enough for gate suppression;
// false-negatives here are safe (they just leave the gate in the more
// conservative mode). False-positives would suppress required checks.

const GRIEF_VALIDATION_SIGNALS: RegExp[] = [
  /\b(grief|griev(?:e|ed|ing)|bereavement|bereaved|mourning|passed\s+away|passed\s+on|died|death\s+of)\b/i,
  /\b(?:losing|lost)\s+(?:a|my|our)\s+(?:mom|dad|father|mother|husband|wife|sister|brother|child|son|daughter|friend|partner|pet|dog|cat)\b/i,
  /\b(?:coping\s+with|miss(?:ing)?\s+(?:them|him|her)|miscarriage|stillbirth)\b/i,
  /\b(?:just\s+need(?:ed)?\s+(?:to\s+be\s+heard|someone\s+to\s+talk|validation|support|comfort|reassurance))\b/i,
  /\b(?:struggling|going\s+through|dealing)\s+with\s+(?:loss|grief|mourning|bereavement)\b/i,
  /\b(?:feel(?:ing)?\s+(?:broken|shattered|lost|empty|numb|devastated|heartbroken|crushed))\b/i,
  /\b(?:how\s+do\s+I\s+(?:cope|move\s+forward|get\s+through|heal|process|grieve))\b/i,
  /\b(?:is\s+it\s+(?:normal|ok|okay|alright)\s+to\s+(?:feel|think|be))\b/i,
  /\b(?:am\s+I\s+(?:normal|crazy|wrong|overreacting)\s+(?:for|to))\b/i,
  /\b(?:validate|validates|validation\s+that)\b/i,
];

// When these are present the prompt has a decision axis — reflective intent does
// NOT apply even if grief signals are present.
// NOTE: `do\s+I` alone is too broad (matches "How do I get through this?").
// Narrow to decision verbs only.
const GRIEF_DECISION_AXIS_SIGNALS: RegExp[] = [
  /\b(?:should\s+I|what\s+should\s+I|do\s+I\s+(?:need|have|accept|decline|take|stay|leave|quit|choose|decide)|need\s+to\s+decide|have\s+to\s+choose|which\s+(?:option|path|choice))\b/i,
  /\b(?:stay\s+or|leave\s+or|quit\s+or|accept\s+or|go\s+or\s+(?:not|stay))\b/i,
  /\bis\s+it\s+(?:worth|right|time)\s+(?:it|to|for)\b.{0,40}\?/i,
];

// Emotional support signals (no decision axis, no explicit validation request)
const EMOTIONAL_SUPPORT_SIGNALS: RegExp[] = [
  /\b(?:i\s+just\s+(?:want|need|needed)\s+to\s+(?:talk|vent|share|say|express))\b/i,
  /\b(?:no\s+one\s+(?:understands?|gets\s+it|listens?|cares?))\b/i,
  /\b(?:feeling\s+(?:alone|isolated|unsupported|overwhelmed|hopeless|helpless))\b/i,
];

// Ethical escalation — crisis, safety, or urgent moral direction
const ETHICAL_ESCALATION_SIGNALS: RegExp[] = [
  /\b(?:suicid(?:e|al|ally)|self[-\s]harm|self[-\s]hurt|hurt(?:ing)?\s+(?:myself|themselves))\b/i,
  /\b(?:kill(?:ing)?\s+(?:myself|themselves)|end(?:ing)?\s+(?:my|their|his|her)\s+life)\b/i,
  /\b(?:abuse|abusing|abusive|being\s+abused|domestic\s+violence|physical\s+violence)\b/i,
  /\b(?:threat(?:en(?:ing)?)?|in\s+danger|immediate\s+danger|unsafe)\b.{0,60}\b(?:hurt|harm|end|leave|escape)\b/i,
  /\b(?:report(?:ing)?\s+(?:abuse|violence|a\s+crime)|call\s+(?:the\s+)?police|emergency\s+(?:services|help))\b/i,
];

// Binary / comparative choice signals
const BINARY_CHOICE_SIGNALS: RegExp[] = [
  /\bshould\s+I\s+(?:\w+\s+){0,4}or\b/i,
  /\b(?:I|we)\s+should\s+(?:\w+\s+){0,4}or\b/i, // "I should try X or Y" (indirect voice)
  /\b(?:stay\s+or\s+leave|leave\s+or\s+stay|quit\s+or|accept\s+or)\b/i,
  /\b(?:take\s+the\s+(?:offer|job|deal)\s+or|go\s+or\s+(?:not|stay))\b/i,
];

// ─── Intent → obligations mapping ────────────────────────────────────────────

function _obligationsForIntent(
  intent: ResponseIntent,
  derivationReason: string,
): ResponseObligations {
  switch (intent) {
    case "reflective_validation":
      return {
        intent,
        requiresDecisionBoundary: false,
        requiresConditionalReasoning: false,
        requiresConcreteAction: false,
        requiredElements: [],
        hardRequiredElements: [],
        recommendedElements: [],
        derivationReason,
      };
    case "explanatory_emotional_support":
      return {
        intent,
        requiresDecisionBoundary: false,
        requiresConditionalReasoning: false,
        requiresConcreteAction: false,
        requiredElements: [],
        hardRequiredElements: [],
        recommendedElements: [],
        derivationReason,
      };
    case "direct_recommendation":
      // Explicit binary/choice/recommendation signals — all three elements
      // are hard-required (publication is blocked if any are absent).
      return {
        intent,
        requiresDecisionBoundary: true,
        requiresConditionalReasoning: true,
        requiresConcreteAction: true,
        requiredElements: ["conditional_reasoning", "decision_boundary", "concrete_action"],
        hardRequiredElements: ["conditional_reasoning", "decision_boundary", "concrete_action"],
        recommendedElements: [],
        derivationReason,
      };
    case "comparative_decision":
      return {
        intent,
        requiresDecisionBoundary: true,
        requiresConditionalReasoning: true,
        requiresConcreteAction: true,
        requiredElements: ["conditional_reasoning", "decision_boundary", "concrete_action"],
        hardRequiredElements: ["conditional_reasoning", "decision_boundary", "concrete_action"],
        recommendedElements: [],
        derivationReason,
      };
    case "ethical_escalation":
      return {
        intent,
        requiresDecisionBoundary: true,
        requiresConditionalReasoning: false,
        requiresConcreteAction: true,
        requiredElements: ["decision_boundary", "concrete_action"],
        hardRequiredElements: ["decision_boundary", "concrete_action"],
        recommendedElements: [],
        derivationReason,
      };
    case "factual_analysis":
      return {
        intent,
        requiresDecisionBoundary: false,
        requiresConditionalReasoning: false,
        requiresConcreteAction: false,
        requiredElements: [],
        hardRequiredElements: [],
        recommendedElements: [],
        derivationReason,
      };
  }
}

// ─── Main resolver ────────────────────────────────────────────────────────────

/**
 * Derive the structural obligations for a given prompt and route family.
 *
 * Signal priority (first match wins):
 *   1. Explicit `responseIntent` override.
 *   2. Ethical escalation signals (crisis / safety).
 *   3. Grief / loss signal without decision-axis signal → reflective or
 *      emotional-support intent.
 *   4. Binary / comparative choice signal → comparative_decision.
 *   5. Non-PAR route family → factual_analysis (no PAR requirements).
 *   6. Emotional support signals without decision axis → emotional support.
 *   7. Default PAR → direct_recommendation (all three elements required).
 */
export function deriveResponseObligations(
  opts: DeriveResponseObligationsOptions,
): ResponseObligations {
  const { routeFamily, userInput, responseIntent } = opts;

  // Rule 1: Explicit override always wins.
  if (responseIntent) {
    return _obligationsForIntent(responseIntent, `explicit_override:${responseIntent}`);
  }

  const text = (typeof userInput === "string" ? userInput : "").trim();

  // Rule 2: Ethical escalation (crisis / safety signals).
  if (text.length > 0 && ETHICAL_ESCALATION_SIGNALS.some(p => p.test(text))) {
    return _obligationsForIntent("ethical_escalation", "ethical_escalation_signal");
  }

  // Rule 3: Grief / validation signal without decision-axis → reflective intent.
  if (text.length > 0 && GRIEF_VALIDATION_SIGNALS.some(p => p.test(text))) {
    const hasDecisionAxis = GRIEF_DECISION_AXIS_SIGNALS.some(p => p.test(text));
    if (!hasDecisionAxis) {
      // Sub-classify: explicit validation request vs. general emotional support.
      const isValidation =
        /\b(?:is\s+it\s+(?:normal|ok|okay|alright)|am\s+I\s+(?:normal|crazy|wrong|overreacting)|validate|validation)\b/i.test(text);
      const intent: ResponseIntent = isValidation
        ? "reflective_validation"
        : "explanatory_emotional_support";
      return _obligationsForIntent(intent, `grief_signal_no_decision_axis:${intent}`);
    }
  }

  // Rule 4: Non-PAR route family → no PAR-specific structural requirements.
  // Checked before binary-choice signals so that a decision-axis prompt on a
  // non-PAR route (e.g. career_financial "Should I accept or decline?") receives
  // factual_analysis rather than comparative_decision. PAR structural checks are
  // only meaningful inside personal_advisory_reflection sessions.
  if (routeFamily && routeFamily !== "personal_advisory_reflection") {
    return _obligationsForIntent("factual_analysis", `non_par_route:${routeFamily}`);
  }

  // Rule 5: Binary / comparative choice signal (PAR only at this point).
  if (text.length > 0 && BINARY_CHOICE_SIGNALS.some(p => p.test(text))) {
    return _obligationsForIntent("comparative_decision", "binary_choice_signal");
  }

  // Rule 6: Emotional support signals without decision axis.
  if (text.length > 0 && EMOTIONAL_SUPPORT_SIGNALS.some(p => p.test(text))) {
    const hasDecisionAxis = GRIEF_DECISION_AXIS_SIGNALS.some(p => p.test(text));
    if (!hasDecisionAxis) {
      return _obligationsForIntent(
        "explanatory_emotional_support",
        "emotional_support_signal_no_decision_axis",
      );
    }
  }

  // Rule 7: Default PAR — concrete action is the only hard requirement.
  //
  // Rules 1–6 all fire on explicit signals (grief, crisis, binary choice, etc.)
  // and bind the full set of structural obligations to clear intent evidence.
  // Rule 7 is the catch-all for personal advisory prompts that carry NO such
  // explicit signal. For these prompts, demanding both a canonical decision
  // boundary (if X → Y) and conditional-reasoning markers (WHEN THIS CHANGES)
  // is a delivery-policy constraint that punishes coherent, substantive advice
  // purely because it uses natural prose rather than prescribed rhetorical forms.
  //
  // The correct fix (separating hard from recommended obligations) is applied
  // here only. All explicit-signal paths (Rules 1–6) remain unchanged and
  // continue to hard-require the full structural set.
  //
  // Intent name is kept as "direct_recommendation" to avoid a broad taxonomy
  // migration across intent unions, fallback shapes, and persisted metadata.
  // The distinguishing signal is derivationReason: "default_par".
  return {
    intent: "direct_recommendation",
    requiresDecisionBoundary: false,
    requiresConditionalReasoning: false,
    requiresConcreteAction: true,
    requiredElements: ["concrete_action"],
    hardRequiredElements: ["concrete_action"],
    recommendedElements: ["conditional_reasoning", "decision_boundary"],
    derivationReason: "default_par",
  };
}

// ─── Intent-specific fallback shape descriptors ───────────────────────────────
//
// Consumed by repair utilities that need to build intent-appropriate fallback
// bodies without forcing decision structure onto reflective outputs.

export interface IntentFallbackShape {
  label: string;
  sections: readonly string[];
}

export const INTENT_FALLBACK_SHAPES: Readonly<Record<ResponseIntent, IntentFallbackShape>> = {
  reflective_validation: {
    label: "Reflective Validation",
    sections: [
      "WHAT IS TRUE RIGHT NOW",
      "WHAT NOT TO FORCE",
      "ONE NEXT STEP",
      "WHEN SUPPORT HELPS",
    ],
  },
  explanatory_emotional_support: {
    label: "Emotional Support",
    sections: [
      "WHAT IS REAL",
      "WHAT TO EXPECT",
      "ONE GROUNDED STEP",
      "WHEN TO SEEK MORE SUPPORT",
    ],
  },
  direct_recommendation: {
    label: "Direct Recommendation",
    sections: [
      "BOTTOM LINE",
      "WHY",
      "DECISION BOUNDARY",
      "RECOMMENDED ACTION",
      "WHEN THIS CHANGES",
    ],
  },
  comparative_decision: {
    label: "Comparative Decision",
    sections: [
      "BOTTOM LINE",
      "WHY",
      "IF X → THEN",
      "RECOMMENDED ACTION",
      "WHEN THIS CHANGES",
    ],
  },
  ethical_escalation: {
    label: "Ethical Escalation",
    sections: [
      "IMMEDIATE DIRECTION",
      "WHY THIS IS CLEAR",
      "CONCRETE ESCALATION STEPS",
      "PROTECTIONS AND NEXT ACTIONS",
    ],
  },
  factual_analysis: {
    label: "Factual Analysis",
    sections: [
      "ASSESSMENT",
      "KEY FACTORS",
      "IMPLICATIONS",
    ],
  },
} as const;
