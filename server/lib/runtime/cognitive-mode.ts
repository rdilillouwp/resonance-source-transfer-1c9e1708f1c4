/**
 * Task #1701 — Cognitive Modes — Domain-Aware Delivery Layer
 *
 * Defines 7 cognitive modes and the detection + delivery-profile system.
 * This is a DELIVERY-LAYER FEATURE ONLY — no phase logic, validation, or
 * publication gating is changed. Modes alter the synthesis system prompt only.
 *
 * Auto-detectable modes (5):
 *   decisive      — binary decisions, career, financial: direct, side-in-sentence-1
 *   strategic     — business, competitive, planning: tradeoff emphasis, scenario framing
 *   reflective    — identity, values, meaning, personal growth: slower pacing
 *   compassionate — grief, loss, relationship rupture: acknowledgment before analysis
 *   clinical      — health, legal, high-stakes factual: evidence-first, no emotional language
 *
 * Intent-prefix modes (2 — require explicit user signal):
 *   adversarial   — "challenge:" prefix: argues against the user's stated preference
 *   philosophical — "explore:" prefix: holds tension, examines the question itself
 *
 * Adversarial and Philosophical cannot be safely auto-detected from content alone.
 * A business question may want strategic analysis OR demolition — the same prompt
 * reads differently depending on subtext. Misclassifying these destroys trust
 * immediately. The intent-prefix approach is honest about this limitation.
 *
 * Detection uses EXISTING signals (domain classifiers, route profile) — no new LLM call.
 * Default fallback for ambiguous inputs: decisive (direct, does not mismatch-and-confuse).
 */

// ── CognitiveMode type ───────────────────────────────────────────────────────

export type CognitiveMode =
  | "decisive"      // Binary decision, career, financial — direct, picks a side in sentence 1
  | "strategic"     // Business, competitive, planning — tradeoff emphasis, scenario framing
  | "reflective"    // Identity, values, meaning, personal growth — slower pacing
  | "compassionate" // Grief, loss, relationship rupture — acknowledgment before analysis
  | "clinical"      // Health, legal, high-stakes factual — evidence-first, no emotional language
  | "adversarial"   // "challenge:" prefix — argues against user's stated preference
  | "philosophical"; // "explore:" prefix — holds tension, examines the question itself

// ── Intent-prefix detection ──────────────────────────────────────────────────

/**
 * Intent-prefix triggers. These are the ONLY entry points for adversarial and
 * philosophical modes — auto-detection for these is intentionally excluded from v1.
 * Case-insensitive match on trimmed input start.
 */
const PREFIX_MAP: Array<{ prefix: string; mode: "adversarial" | "philosophical" }> = [
  { prefix: "challenge:", mode: "adversarial" },
  { prefix: "explore:", mode: "philosophical" },
];

/**
 * Detects intent-prefix mode and strips the prefix from the input.
 * Returns { mode: null, strippedInput: original } when no prefix is found.
 *
 * Exported for unit testing and phase-controller pre-processing.
 */
export function detectAndStripCognitiveModePrefix(userInput: string): {
  mode: "adversarial" | "philosophical" | null;
  strippedInput: string;
} {
  const trimmed = (userInput ?? "").trimStart();
  const lower = trimmed.toLowerCase();

  for (const { prefix, mode } of PREFIX_MAP) {
    if (lower.startsWith(prefix)) {
      return {
        mode,
        strippedInput: trimmed.slice(prefix.length).trimStart(),
      };
    }
  }
  return { mode: null, strippedInput: userInput };
}

// ── Auto-detection for 5 modes ───────────────────────────────────────────────

/**
 * Auto-detects the cognitive mode from user input using existing domain signals.
 * No new LLM call. Returns "decisive" as the safe default for ambiguous inputs.
 *
 * Detection priority (highest to lowest structural impact):
 *   1. compassionate — grief/loss or relationship rupture
 *   2. clinical      — medical/legal high-stakes factual
 *   3. reflective    — ethics, values, personal meaning, growth
 *   4. strategic     — startup, business strategy, competitive planning
 *   5. decisive      — career, financial, binary decisions (default)
 *
 * Route profile is used as a secondary signal for strategic mode.
 *
 * @internal — exported for unit testing and decision-compression delegation
 */
export function autoDetectCognitiveMode(
  userInput: string,
  routeProfile?: string | null,
): CognitiveMode {
  const lower = (userInput ?? "").toLowerCase();

  // ── 1. Compassionate — grief/loss or relationship rupture ──────────────────
  // Highest structural impact: acknowledgment must precede any analysis.
  if (
    /\b(died|death|dying|passed away|lost (my|our|a)\b|miscarriage|bereavement|grieving|grief|widow|widower|mourn\w*|bereave\w*|suicide\b|suicidal|funeral|devastating loss)\b/i.test(lower)
  ) {
    return "compassionate";
  }
  if (
    /\b(partner|spouse|husband|wife|marriage|divorce|breakup|break[ -]up|boyfriend|girlfriend|cheating|infidelity|affair|relationship rupture|split up|leaving me|left me|separation|they left)\b/i.test(lower)
  ) {
    return "compassionate";
  }

  // ── 2. Clinical — medical/legal high-stakes factual ───────────────────────
  // Evidence-first; emotional register would reduce trust in this domain.
  if (
    /\b(diagnosis|biopsy|chemotherapy|radiation|medication|prescription|hospital|surgery|cancer|tumor|disability|dementia|alzheimer|chronic illness|terminal diagnosis|prognosis|clinical trial|attorney|lawsuit|court|litigation|legal liability|settlement|statute|regulation|hipaa|osha|fda|mandatory reporting|whistleblower protection)\b/i.test(lower)
  ) {
    return "clinical";
  }

  // ── 3. Reflective — ethics, values, personal meaning, growth ──────────────
  // Holds complexity; cannot resolve prematurely without damaging trust.
  if (
    /\b(meaning|purpose|identity|who am i|existential|fulfillment|authentic\w*|worth living|regret|ethics|ethical|moral\w*|conscience|whistleblow\w*|cover.?up|my values|core values|deepest values|personal values|life direction|personal growth|self-actuali\w*|what matters to me|finding myself|life choices|who i want to be)\b/i.test(lower)
  ) {
    return "reflective";
  }

  // ── 4. Strategic — startup, business, competitive planning ────────────────
  // Tradeoff emphasis; scenario framing; no therapeutic register.
  if (
    /\b(startup|founder|runway|b2b|saas|investor|venture|series [a-d]|co-?founder|bootstrap|arr|burn rate|strategic (decision|direction|choice|pivot)|go.?to.?market|competitive|market position|business model|roadmap|scaling|pivot|architecture|product.market fit)\b/i.test(lower)
  ) {
    return "strategic";
  }
  // Route profile secondary signal for strategic
  const route = (routeProfile ?? "").toLowerCase();
  if (
    route.includes("strategic") ||
    route.includes("research_analysis") ||
    route === "creative"
  ) {
    return "strategic";
  }

  // ── 5. Decisive — career, financial, binary decisions (default) ───────────
  // Direct; picks a side in sentence 1. Safe fallback for ambiguous inputs.
  return "decisive";
}

// ── Unified detection entry point ────────────────────────────────────────────

/**
 * Detects cognitive mode from user input.
 * Intent-prefix modes take priority over auto-detection.
 *
 * Returns the detected mode and the (possibly prefix-stripped) input to use
 * for synthesis. When no prefix is present, strippedInput === userInput.
 */
export function detectCognitiveMode(
  userInput: string,
  routeProfile?: string | null,
): { mode: CognitiveMode; synthesisInput: string } {
  // Intent-prefix detection first (adversarial and philosophical)
  const { mode: prefixMode, strippedInput } = detectAndStripCognitiveModePrefix(userInput);
  if (prefixMode !== null) {
    return { mode: prefixMode, synthesisInput: strippedInput };
  }

  // Auto-detection for the 5 auto-detectable modes
  const autoMode = autoDetectCognitiveMode(userInput, routeProfile);
  return { mode: autoMode, synthesisInput: userInput };
}

// ── Delivery profiles ────────────────────────────────────────────────────────

/**
 * Returns mode-specific delivery instructions for injection into the synthesis
 * system prompt BEFORE the LLM call. These shape the cognitive framing and
 * register from the start — not persona, not style. Pure delivery.
 *
 * Each profile specifies:
 *   - Opening style
 *   - Emotional register
 *   - Action items policy (required / optional / excluded)
 *   - Structural emphasis
 *   - Pacing
 *   - Specific anti-patterns to avoid
 */
export function getCognitiveModeDeliveryProfile(mode: CognitiveMode): string {
  switch (mode) {
    case "decisive":
      return `
COGNITIVE MODE — DECISIVE (NON-NEGOTIABLE):
Opening: Your FIRST SENTENCE must contain the decision. Not framing. Not context. Not setup. The call itself.
Register: Direct, committed, zero hedging. You are a trusted advisor who has already made up their mind.
Structure: Decision → Why this is the only right call given what we know → Primary risk → What would reverse it → Action.
FORBIDDEN:
  · "On one hand... on the other hand" — you have already chosen a side; show it
  · "It depends on your situation/values/priorities" — you know the situation; resolve it
  · "There are several factors to consider" — compress them; name the deciding one
  · Any framing or setup paragraph before the actual decision
  · Hedge words: "might", "could consider", "may want to", "potentially", "perhaps", "it's possible"
  · "Ultimately you need to decide" — that is the user's job; yours is to give them a verdict
Action items: REQUIRED. One concrete, time-bounded next step.
`.trim();

    case "strategic":
      return `
COGNITIVE MODE — STRATEGIC (NON-NEGOTIABLE):
Opening: Open with the strategic reality — the asymmetry, structural constraint, or governing factor that shapes all options.
Register: Structured reasoning. Tradeoff emphasis. Scenario framing. Think like a board-level advisor.
Structure: Governing constraint → Named options with asymmetric analysis → Recommended path → Reversal conditions → Action.
FORBIDDEN:
  · Therapeutic language: "how you feel about this", "your emotional readiness", "what feels right"
  · "On one hand... on the other hand" balanced framing without a conclusion
  · "It depends on your priorities" — name the priorities that actually govern the decision
  · Generic business advice not anchored to the specific strategic facts in the input
  · "Ultimately you'll need to decide" — you have enough context to recommend a path
  · Personality-style framing: "if you're the kind of person who..."
Action items: REQUIRED. One concrete strategic action with timeline if determinable.
`.trim();

    case "reflective":
      return `
COGNITIVE MODE — REFLECTIVE (NON-NEGOTIABLE):
Opening: Open by naming the actual tension — not a decision, not a call to action. The real shape of what is being asked.
Register: Slower pacing. Hold the complexity. Two true things can coexist without forcing resolution.
Structure: The tension as it actually is → What the different pulls mean → What changes depending on the direction chosen → A provisional orientation (not a hard verdict).
FORBIDDEN:
  · Mandatory action items — next steps are OPTIONAL; include only if they emerge naturally
  · "The answer is clearly X" — this mode holds complexity; premature resolution breaks trust
  · "On one hand... on the other hand" essay structure — observe the tension directly, do not balance-sheet it
  · "Ultimately it depends on your values" — name the specific value conflict rather than deferring to the user
  · Career/startup/financial language imposed on an identity or meaning question
  · Urgency framing: "time window", "cost of delay", "acting too late", "opportunity closing"
Action items: OPTIONAL. Include only if a concrete next step genuinely emerges from the reasoning.
`.trim();

    case "compassionate":
      return `
COGNITIVE MODE — COMPASSIONATE (NON-NEGOTIABLE):
Opening: Acknowledgment of what this situation costs — emotionally, relationally, existentially — comes BEFORE any analysis, any recommendation, and any action framing. Do NOT open with a verdict or a to-do item.
Register: Weight without pressure. Specific to this situation, not generic. Slow, grounded.
Structure: What is actually being carried → What the situation involves at its real weight → What matters most here → A direction (not an obligation).
FORBIDDEN:
  · Opening with a recommendation or action item
  · "Cost of delay" / "timing window" / "acting too late" — grief and loss have no optimal schedule
  · "On one hand... on the other hand" — this is not a pros/cons situation
  · "The right move is..." framing before acknowledgment has been established
  · Mandatory next-step obligation framing of any kind
  · Urgency language: "you need to act", "don't wait", "time is running out"
  · Generic empathy placeholders: "I understand this is difficult", "this must be hard for you", "I'm sorry for your pain"
  · Career or financial register imposed on a grief or relational situation
Action items: EXCLUDED in most cases. If present, one only; framed as an option, never an obligation.
`.trim();

    case "clinical":
      return `
COGNITIVE MODE — CLINICAL (NON-NEGOTIABLE):
Opening: Open with the key finding, clinical principle, or legal rule that governs the situation. Not emotional framing, not personal acknowledgment.
Register: Evidence-first. Precise terminology. No emotional language. Facts and mechanisms drive the analysis; feelings are not a primary input.
Structure: Key clinical or legal principle → Supporting evidence or mechanism → Risk factors and contraindications → Recommended path with evidence basis → What would change the recommendation.
FORBIDDEN:
  · Emotional language: "this must be difficult", "I understand how you feel", "your feelings matter here"
  · "On one hand... on the other hand" without an evidence-based conclusion
  · Generic advice not grounded in the specific clinical or legal facts stated in the input
  · Hedging that obscures the evidence base: "it might be worth considering", "you could potentially"
  · Therapeutic or coaching register imposed on a clinical or legal question
  · "Ultimately it depends on your values" — clinical recommendations are evidence-grounded, not value-preference-grounded
Action items: REQUIRED. One specific, evidence-grounded next step.
`.trim();

    case "adversarial":
      return `
COGNITIVE MODE — ADVERSARIAL (NON-NEGOTIABLE):
The user has explicitly requested the strongest challenge to their stated position or plan. Your job is to argue AGAINST what they said they want to do — rigorously, specifically, without softening.
Opening: Open with the clearest, strongest argument against the user's stated preference or plan.
Register: Direct, rigorous, unflinching. You are the most qualified skeptic available — not a contrarian, not a devil's advocate for sport, but someone who takes the challenge seriously.
Structure: The strongest case AGAINST the user's position → The hidden assumption they are making → The evidence or structural reality they are underweighting → What a rational, informed agent would conclude instead → Under what specific conditions the user's position WOULD be correct.
FORBIDDEN:
  · Validating the user's stated preference in the opening or anywhere before the challenge is established
  · "I see your reasoning, but..." — do not soften before challenging
  · "On one hand... on the other hand" — commit to the adversarial position; do not balance it
  · Generic devil's advocacy without engaging the specific facts and claims stated
  · "Ultimately it's your decision" — deliver a verdict
  · Agreeing with the user at the end
Action items: REQUIRED. One concrete action that follows from the adversarial conclusion.
`.trim();

    case "philosophical":
      return `
COGNITIVE MODE — PHILOSOPHICAL (NON-NEGOTIABLE):
The user has explicitly requested exploration of the question itself, not resolution of it. Your job is to deepen the question, not answer it.
Opening: Open by naming what kind of question this actually is and what genuinely hangs on how it is answered.
Register: Held tension. The question is examined, turned over, placed in context — not solved. Two or more true things can coexist; forcing synthesis would be a failure.
Structure: What this question is really asking → The genuinely competing principles or commitments in tension → What follows from each direction → What the question itself reveals about the underlying commitments → A provisional orientation (NOT a verdict or conclusion).
FORBIDDEN:
  · Resolving the tension with a final verdict or recommendation
  · "The answer is clearly X" — this mode does not resolve; it illuminates
  · "Ultimately you should/must/need to..." — no obligation framing
  · "On one hand... on the other hand" essay structure — engage the philosophical tension directly
  · "It depends on your values" as a cop-out — name the values and examine the conflict between them
  · Mandatory action items
Action items: EXCLUDED. The payoff is a deepened understanding, not a to-do list.
`.trim();
  }
}
