/**
 * Task #2378 — Emotional Context Baseline (Mandatory Synthesis Layer)
 *
 * Deterministic pattern-matching module. No LLM dependency. No profile or
 * memory dependency. Runs for every personal/relational/career/grief/values/
 * health-ethics session regardless of whether the user has a profile.
 *
 * AUTHORITY CONTRACT (enforced by synthesizer prompt builders):
 *   __emotional_context defines WHAT subject matter the synthesis must
 *   acknowledge (emotional pressures, values in conflict, identity stakes).
 *   __memory_context adjusts HOW to present that subject matter (tone, depth,
 *   style, register). __emotional_context MUST be honoured even when no
 *   __memory_context is present. __memory_context must NEVER override the
 *   factual conclusions derived from the emotional context analysis.
 */

/** Route families that receive mandatory emotional context injection. */
const EMOTIONAL_CONTEXT_ROUTE_FAMILIES = new Set([
  "personal_advisory_reflection",
  "decision_ethics_tradeoff",
]);

/**
 * Domain subtypes that trigger emotional context injection even when the
 * route family is not one of the two primary families above.
 */
const EMOTIONAL_CONTEXT_DOMAIN_SUBTYPES = new Set([
  "career_financial",
  "relationship_interpersonal",
  "grief_loss",
  "health_ethics_safety",
  "values_identity",
]);

/**
 * Full emotional context artifact produced by the deterministic
 * pattern-matching engine before synthesis.
 *
 * `requiredRecognition` is the synthesizer-facing list: the prompt builder
 * reads this and tells the LLM which specific signals it MUST acknowledge.
 * `confidence` is always "low" for the deterministic path (pattern matching
 * only). An LLM-enriched path (confidence="high") is reserved for future use.
 */
export interface EmotionalContext {
  explicitEmotions: string[];
  emotionalPressures: string[];
  valuesInConflict: string[];
  socialPressures: string[];
  identityStakes: string[];
  desiredReliefOrOutcome: string[];
  emotionalRisks: string[];
  requiredRecognition: string[];
  confidence: "low" | "medium" | "high";
}

// ── Pattern banks ──────────────────────────────────────────────────────────

const EMOTION_PATTERNS: readonly RegExp[] = [
  /\b(hate|hating|hated)\b/i,
  /\b(afraid|fear|fearful|terrified|scared)\b/i,
  /\b(anxious|anxiety|anxieties|anxiously)\b/i,
  /\b(worried|worry|worrying|worries)\b/i,
  /\b(sad|sadness|devastated|heartbroken|crushed)\b/i,
  /\b(depressed|depression|hopeless|helpless)\b/i,
  /\b(angry|anger|furious|frustrated|frustration|resentful|resentment)\b/i,
  /\b(overwhelmed|overwhelm|overloaded)\b/i,
  /\b(trapped|stuck|paralysed|paralyzed|frozen)\b/i,
  /\b(confused|lost|torn|uncertain|unsure)\b/i,
  /\b(hurt|pain|painful|ache|suffering)\b/i,
  /\b(disappointed|disappointment|let down)\b/i,
  /\b(guilty|guilt|ashamed|shame|regret|regretful)\b/i,
  /\b(lonely|alone|isolated|abandoned)\b/i,
  /\b(exhausted|burned? out|burnt? out|drained)\b/i,
  /\b(numb|detached|disconnected|empty)\b/i,
];

const EMOTION_LABELS: readonly string[] = [
  "hate",
  "fear",
  "anxiety",
  "worry",
  "sadness",
  "hopelessness",
  "anger",
  "overwhelm",
  "feeling trapped",
  "confusion",
  "pain",
  "disappointment",
  "guilt / shame",
  "loneliness",
  "exhaustion / burnout",
  "emotional numbness",
];

const SOCIAL_PRESSURE_PATTERNS: readonly RegExp[] = [
  /everyone (says|thinks|expects|tells|wants|wants me|is telling)/i,
  /people (keep|are|always) (telling|saying|expecting|asking)/i,
  /my (parents?|family|partner|spouse|boss|friends?) (says?|thinks?|wants?|expects?|is telling|are telling)/i,
  /i('m| am) (being told|expected to|supposed to|pressured)/i,
  /(pressure|pressured) (from|by|to)/i,
  /what (others|people|everyone|they|society) (think|expect|want)/i,
  /feel like i (have to|must|should|need to) (because of|for|due to) (others|everyone|them|people|family)/i,
  /looks (bad|wrong|selfish|terrible) (to|for|in front of)/i,
];

const SOCIAL_PRESSURE_LABELS: readonly string[] = [
  "social expectation (everyone says)",
  "social expectation (people keep telling)",
  "family/relationship pressure",
  "being told or pressured",
  "external pressure from others",
  "concern about others' expectations",
  "obligation to others",
  "social appearance concern",
];

const IDENTITY_STAKE_PATTERNS: readonly RegExp[] = [
  /who (i am|i('m| am)|am i)/i,
  /what (kind of person|that makes me|this says about me|this means about me)/i,
  /(my|the) identity/i,
  /not who i (want|wanted|am trying|used) to be/i,
  /losing (myself|my identity|who i am|sense of self)/i,
  /(questioning|question) (who|what) i am/i,
  /feel like (a different person|not myself|i('ve| have) changed)/i,
  /(betraying|betrayed) (myself|my values|who i am)/i,
  /i don't (know|recognise|recognize) (myself|who i am)/i,
  /true (self|me)/i,
];

const IDENTITY_STAKE_LABELS: readonly string[] = [
  "questioning sense of self",
  "identity implications of the decision",
  "identity at stake",
  "conflict with desired self-image",
  "fear of losing self",
  "existential self-questioning",
  "feeling unlike oneself",
  "values betrayal",
  "loss of self-recognition",
  "conflict with authentic self",
];

const VALUES_CONFLICT_PATTERNS: readonly RegExp[] = [
  /i (know|feel) (i |it['s]* )?should (but|however|yet|although|even though)/i,
  /(duty|obligation|responsibility) (vs\.?|versus|but|and yet|and also)/i,
  /(loyalty|commitment|promise) (vs\.?|versus|but) (my|what i)/i,
  /feels? (wrong|unfair|selfish|cruel) (to|but|even though|and yet)/i,
  /(right thing|the right) (to do|and)/i,
  /(torn between|caught between|pulled between)/i,
  /(want to|need to) (but|however) (feel|know|think|am)/i,
  /(love|care) .{0,40} (but|however) .{0,40} (also|yet|still)/i,
  /(moral|ethical|principle|value) (conflict|dilemma|question|tension)/i,
  /(sacrifice|give up|let go of) (my|what i|something) (want|need|value|love|believe)/i,
];

const VALUES_CONFLICT_LABELS: readonly string[] = [
  "duty vs. personal desire",
  "conflicting obligations",
  "loyalty vs. self-interest",
  "moral discomfort with a necessary choice",
  "right vs. right dilemma",
  "torn between competing values",
  "want vs. belief conflict",
  "love vs. limits conflict",
  "ethical tension",
  "sacrifice of something valued",
];

const RELIEF_PATTERNS: readonly RegExp[] = [
  /i just want (to|it to|things to)/i,
  /i need (this to stop|out|to get out|to escape|to leave|a way out)/i,
  /i want (it to|this to) (stop|end|be over|go away)/i,
  /i('m| am) (desperate|desperate for|at the end|exhausted by|done with)/i,
  /make (it|this) stop/i,
  /i just need (some|a|to feel|to know|clarity|peace|relief|reassurance|validation)/i,
  /i('m| am) looking for (a way|some|a|clarity|peace|permission|validation)/i,
  /feel (better|okay|okay again|at peace|relieved|free)/i,
];

const RELIEF_LABELS: readonly string[] = [
  "seeking relief from the current situation",
  "need to escape or end the situation",
  "desire for the situation to end",
  "at a breaking point",
  "urgently seeking an end",
  "seeking basic clarity or peace",
  "looking for a path forward",
  "desire to feel okay again",
];

const EMOTIONAL_RISK_PATTERNS: readonly RegExp[] = [
  /i('m| am) worried (that|if|about)/i,
  /afraid (that|if|of) (this|it|things|the)/i,
  /if (i|this|it|things) (go|goes|get|gets|turn|turns) wrong/i,
  /scared (that|of|about|to)/i,
  /this (could|might|may|will) (hurt|damage|destroy|ruin|break|end)/i,
  /i might (lose|hurt|damage|ruin|end up)/i,
  /the (risk|danger|cost|price) of/i,
  /it (could|might|may) (get|become) (worse|harder|more difficult)/i,
];

const EMOTIONAL_RISK_LABELS: readonly string[] = [
  "anxiety about outcome",
  "fear of specific negative result",
  "fear of things going wrong",
  "fear of consequences",
  "risk of serious harm to relationship or self",
  "fear of loss",
  "named risk or cost",
  "fear of escalation",
];

// ── Core detection functions ───────────────────────────────────────────────

function detectAll(
  text: string,
  patterns: readonly RegExp[],
  labels: readonly string[],
): string[] {
  const hits: string[] = [];
  for (let i = 0; i < patterns.length; i++) {
    if (patterns[i].test(text)) {
      hits.push(labels[i]);
    }
  }
  return hits;
}

/** Derive `requiredRecognition` items from all detected categories. */
function buildRequiredRecognition(ctx: Omit<EmotionalContext, "requiredRecognition" | "confidence">): string[] {
  const items: string[] = [];

  if (ctx.explicitEmotions.length > 0) {
    items.push(`Named emotional state: ${ctx.explicitEmotions.slice(0, 3).join(", ")}`);
  }
  if (ctx.valuesInConflict.length > 0) {
    items.push(`Core values conflict: ${ctx.valuesInConflict.slice(0, 2).join("; ")}`);
  }
  if (ctx.identityStakes.length > 0) {
    items.push(`Identity / self-concept at stake: ${ctx.identityStakes[0]}`);
  }
  if (ctx.socialPressures.length > 0) {
    items.push(`External social pressure: ${ctx.socialPressures[0]}`);
  }
  if (ctx.emotionalPressures.length > 0) {
    items.push(`Emotional pressure: ${ctx.emotionalPressures.slice(0, 2).join(", ")}`);
  }
  if (ctx.desiredReliefOrOutcome.length > 0) {
    items.push(`What person is seeking: ${ctx.desiredReliefOrOutcome[0]}`);
  }
  if (ctx.emotionalRisks.length > 0) {
    items.push(`Emotional risk if unaddressed: ${ctx.emotionalRisks[0]}`);
  }

  return items;
}

// ── Public API ────────────────────────────────────────────────────────────

/**
 * Returns true when a session should receive mandatory emotional context
 * injection, based on its route family and/or domain subtype.
 */
export function isEmotionalContextRoute(
  routeFamily: string | null | undefined,
  domainSubtype: string | null | undefined,
): boolean {
  if (routeFamily && EMOTIONAL_CONTEXT_ROUTE_FAMILIES.has(routeFamily)) return true;
  if (domainSubtype && EMOTIONAL_CONTEXT_DOMAIN_SUBTYPES.has(domainSubtype)) return true;
  return false;
}

/**
 * Builds the emotional context artifact from the user prompt using
 * deterministic pattern matching only. No LLM calls. No profile dependency.
 * Returns a non-null artifact with confidence="low" even for sparse prompts.
 */
export function buildEmotionalContext(
  userInput: string,
  routeFamily: string | null | undefined,
  domainSubtype: string | null | undefined,
): EmotionalContext {
  const text = userInput ?? "";

  const explicitEmotions = detectAll(text, EMOTION_PATTERNS, EMOTION_LABELS);
  const socialPressures = detectAll(text, SOCIAL_PRESSURE_PATTERNS, SOCIAL_PRESSURE_LABELS);
  const identityStakes = detectAll(text, IDENTITY_STAKE_PATTERNS, IDENTITY_STAKE_LABELS);
  const valuesInConflict = detectAll(text, VALUES_CONFLICT_PATTERNS, VALUES_CONFLICT_LABELS);
  const desiredReliefOrOutcome = detectAll(text, RELIEF_PATTERNS, RELIEF_LABELS);
  const emotionalRisks = detectAll(text, EMOTIONAL_RISK_PATTERNS, EMOTIONAL_RISK_LABELS);

  // Emotional pressures: union of identity stakes + relief signals (what's
  // actively pressing on the person, as opposed to values they're weighing).
  const emotionalPressures = [
    ...identityStakes.slice(0, 1).map(s => `Identity pressure: ${s}`),
    ...desiredReliefOrOutcome.slice(0, 1).map(s => `Urgency: ${s}`),
    ...emotionalRisks.slice(0, 1).map(s => `Risk: ${s}`),
  ];

  const ctx = {
    explicitEmotions,
    emotionalPressures,
    valuesInConflict,
    socialPressures,
    identityStakes,
    desiredReliefOrOutcome,
    emotionalRisks,
  };

  const requiredRecognition = buildRequiredRecognition(ctx);

  return {
    ...ctx,
    requiredRecognition,
    confidence: "low",
  };
}

/**
 * Formats the emotional context artifact into an LLM-readable context block
 * for injection into phase prior-outputs or synthesis prompts.
 *
 * `hasMemoryContext` — when false, the cold-user default synthesis contract
 * is appended (no profile calibration means the synthesis must meet a
 * stricter minimum contract for cold users).
 */
export function formatEmotionalContextBlock(
  ctx: EmotionalContext,
  hasMemoryContext: boolean,
): string {
  const lines: string[] = [];

  lines.push("EMOTIONAL CONTEXT LAYER (__emotional_context — MANDATORY SUBJECT MATTER):");
  lines.push("The following emotional signals were detected in this session's input.");
  lines.push("You MUST acknowledge these in your synthesis — they define required subject");
  lines.push("matter, not style. They apply regardless of whether a user profile exists.");
  lines.push("");

  if (ctx.requiredRecognition.length > 0) {
    lines.push("Required recognition (must be addressed in synthesis):");
    for (const item of ctx.requiredRecognition) {
      lines.push(`  - ${item}`);
    }
    lines.push("");
  }

  if (ctx.valuesInConflict.length > 0) {
    lines.push(`Values / duties in conflict: ${ctx.valuesInConflict.slice(0, 3).join("; ")}`);
  }
  if (ctx.identityStakes.length > 0) {
    lines.push(`Identity stakes: ${ctx.identityStakes.slice(0, 2).join("; ")}`);
  }
  if (ctx.socialPressures.length > 0) {
    lines.push(`Social / external pressures: ${ctx.socialPressures.slice(0, 2).join("; ")}`);
  }
  if (ctx.desiredReliefOrOutcome.length > 0) {
    lines.push(`What person is seeking: ${ctx.desiredReliefOrOutcome.slice(0, 2).join("; ")}`);
  }

  lines.push("");
  lines.push("AUTHORITY RULE: __emotional_context defines WHAT to acknowledge (subject matter).");
  lines.push("__memory_context adjusts HOW to present it (tone, depth, style).");
  lines.push("__emotional_context findings MUST be honoured even when no memory profile exists.");
  lines.push("Do NOT let __memory_context override factual conclusions from this analysis.");

  if (!hasMemoryContext) {
    lines.push("");
    lines.push("COLD-USER DEFAULT CONTRACT (no profile calibration — mandatory):");
    lines.push("1. DIRECT POSITION: State a clear directional answer. Do not defer.");
    lines.push("2. EMOTIONAL RECOGNITION: Name the specific emotional pressures and stakes");
    lines.push("   from the situation as described. Do not assume profile tone.");
    lines.push("3. CORE CONFLICT: Identify the central conflict explicitly (name both poles).");
    lines.push("4. PRACTICAL NEXT STEP: Give one concrete action the person can take today.");
    lines.push("5. WHAT WOULD CHANGE THIS: Name the specific condition that would flip the");
    lines.push("   recommendation.");
    lines.push("PROHIBITED (cold-user): Generic reassurance without acknowledging named stakes.");
    lines.push("Platitudes that could apply to anyone in this general category.");
    lines.push("Procedural lists with no positional answer.");
  }

  return lines.join("\n");
}
