/**
 * Cognitive Mode Detector — Task #1701
 *
 * Detects the user's intent mode from their input text. Two intent-prefix modes
 * take precedence; five modes are auto-detected from content patterns.
 *
 * Intent-prefix modes (user-explicit):
 *   challenge: <input>  → CHALLENGE  (devil's advocate / stress-test assumptions)
 *   explore:   <input>  → EXPLORE    (brainstorming / possibility mapping)
 *
 * Auto-detectable modes (from content signals):
 *   DECISION    — user seeks a clear go/no-go or choice
 *   ANALYTICAL  — user wants deep evaluation without a binary decision
 *   COMPARATIVE — user is comparing options, scenarios, or approaches
 *   FACTUAL     — user wants information, facts, or explanations
 *   REFLECTIVE  — user is processing an experience, feeling, or value question
 */

export type CognitiveMode =
  | "DECISION"
  | "ANALYTICAL"
  | "COMPARATIVE"
  | "FACTUAL"
  | "REFLECTIVE"
  | "CHALLENGE"
  | "EXPLORE";

export interface CognitiveModeResult {
  mode: CognitiveMode;
  confidence: "high" | "medium" | "low";
  intentPrefix: "challenge" | "explore" | null;
  strippedInput: string;
}

// ── Intent-prefix patterns ──────────────────────────────────────────────────

const CHALLENGE_PREFIX = /^challenge:\s*/i;
const EXPLORE_PREFIX = /^explore:\s*/i;

// ── Auto-detection signal sets ──────────────────────────────────────────────

const DECISION_STRONG: RegExp[] = [
  /\bshould I\b/i,
  /\bshould we\b/i,
  // "move" excluded — "do I move on" is REFLECTIVE, not a decision
  /\bdo I (?:take|accept|leave|quit|stay|go|choose|pick|switch|apply|hire|fire|invest|buy|sell|sign|ask)\b/i,
  /\bdo we (?:do|go|take|accept|switch|hire|fire|invest|buy|sell|sign)\b/i,
  /\bis it (?:worth it|the right (?:time|move|call|decision|choice))\b/i,
  /\bwhat (?:do I|do we|should I|should we) do\b/i,
  /\bwhich (?:option|choice|path|route|approach|one) (?:should|is better|is best|is right)\b/i,
  /\bgo or (?:stay|no|not|wait)\b/i,
  /\btake it or leave it\b/i,
  /\byes or no\b/i,
];

const DECISION_WEAK: RegExp[] = [
  /\bI(?:'m| am) deciding\b/i,
  /\bI(?:'m| am) considering\b/i,
  /\bI need to (?:decide|choose|pick)\b/i,
  /\bhelp me decide\b/i,
  /\bthe right (?:move|call|choice|decision)\b/i,
  /\bmy best (?:option|choice|move)\b/i,
];

const COMPARATIVE_STRONG: RegExp[] = [
  /\b(?:vs\.?|versus)\b/i,
  /\b(?:compare|comparison|comparing)\b/i,
  /\bwhich is (?:better|best|worse|preferable|superior|right for)\b/i,
  /\b(?:pros and cons|tradeoffs?|trade-offs?)\b/i,
  /\bA (?:or|vs\.?) B\b/i,
  /\bdifferences? between\b/i,
  /\b(?:option A|option B|option 1|option 2)\b/i,
];

const COMPARATIVE_WEAK: RegExp[] = [
  /\bor alternatively\b/i,
  /\bon one hand.*on the other\b/is,
  /\bcompared to\b/i,
];

const ANALYTICAL_STRONG: RegExp[] = [
  /\banalyze\b/i,
  /\banalyse\b/i,
  /\bevaluate\b/i,
  /\bbreak (?:this )?down\b/i,
  /\bwhat (?:are the|are all the) (?:implications?|consequences?|risks?|factors?|considerations?)\b/i,
  /\bwhat (?:do|does) (?:this|that|it) (?:mean|imply|suggest|indicate)\b/i,
  /\bwhat(?:'s| is) (?:the impact|going on|happening|wrong)\b/i,
  /\bhow (?:do I|do we|should I|should we) (?:think about|approach|frame|understand)\b/i,
  /\bdiagnose\b/i,
  /\broot cause\b/i,
];

const ANALYTICAL_WEAK: RegExp[] = [
  /\bwhat are the (?:key|main|critical|important) (?:points?|things?|aspects?|elements?)\b/i,
  /\bgive me (?:your )?(?:thoughts?|take|analysis|assessment)\b/i,
  /\bwhat do you think about\b/i,
];

const FACTUAL_STRONG: RegExp[] = [
  // The broad `/^(?:what|who|when|...)$/` starter is intentionally ABSENT — it
  // double-counted with the specific patterns below, inflating FACTUAL scores and
  // crowding out domain-specific signals (ANALYTICAL, COMPARATIVE, REFLECTIVE).
  //
  // Instead: targeted patterns for clear factual signals that don't overlap
  // with "how do I..." (REFLECTIVE/ANALYTICAL) or "what do I..." (REFLECTIVE).
  /\bwhat (?:is|are|was|were) (?:the |a )?\w+\b/i,                // "what is/are/was/were X"
  /\bhow (?:much|many|long|often|frequently|soon)\b/i,            // "how much/many/long X"
  /^(?:who|when|where)\b/i,                                        // pure factual starters
  /\bwhy (?:does|did|is|are|was|were)\b/i,                        // "why does/did X"
  /\btell me (?:about|what|how|why|when|where)\b/i,
  /\bexplain\b/i,
  /\bdefine\b/i,
  /\bdescribe\b/i,
  /\bwhat does .+ (?:mean|stand for|refer to)\b/i,
];

const FACTUAL_WEAK: RegExp[] = [
  /\bhow (?:does|do) .+ work\b/i,
  /\bcan you (?:explain|describe|tell me about)\b/i,
  /\bgive me an overview\b/i,
];

const REFLECTIVE_STRONG: RegExp[] = [
  /\bI(?:'m| am) (?:feeling|struggling|dealing with|going through|processing|trying to understand)\b/i,
  /\b(?:grief|grieving|loss|losing|lost)\b/i,
  /\b(?:relationship|breakup|break-?up|divorce|separation|partner|spouse)\b/i,
  /\bI(?:'m| am) (?:not sure|confused|conflicted|torn) (?:how|what|whether|if)\b/i,
  /\bwhat (?:does|do) I (?:really )?(?:want|need|value|believe|feel)\b/i,
  /\bwhat(?:'s| is) (?:right|wrong|the right thing) (?:for me|to do)\b/i,
  /\bmy (?:values?|principles?|beliefs?|identity|purpose|meaning)\b/i,
  /\bhow do I (?:move on|cope|deal|heal|get through|recover)\b/i,
];

const REFLECTIVE_WEAK: RegExp[] = [
  /\bI feel\b/i,
  /\bsomething feels\b/i,
  /\bI(?:'m| am) (?:not )?sure\b/i,
  /\bhard to (?:know|say|tell)\b/i,
];

// ── Scorer ──────────────────────────────────────────────────────────────────

function scorePatterns(input: string, strong: RegExp[], weak: RegExp[]): number {
  let score = 0;
  for (const p of strong) if (p.test(input)) score += 2;
  for (const p of weak) if (p.test(input)) score += 1;
  return score;
}

// ── Public API ───────────────────────────────────────────────────────────────

/**
 * Detects the cognitive mode from user input. Intent prefixes take highest
 * priority. For auto-detection, the highest-scoring mode wins; ties break in
 * priority order: DECISION > COMPARATIVE > ANALYTICAL > FACTUAL > REFLECTIVE.
 */
export function detectCognitiveMode(userInput: string): CognitiveModeResult {
  if (!userInput || !userInput.trim()) {
    return { mode: "ANALYTICAL", confidence: "low", intentPrefix: null, strippedInput: "" };
  }

  const trimmed = userInput.trim();

  // Check intent prefixes first (user-explicit, always high confidence)
  const challengeMatch = trimmed.match(CHALLENGE_PREFIX);
  if (challengeMatch) {
    return {
      mode: "CHALLENGE",
      confidence: "high",
      intentPrefix: "challenge",
      strippedInput: trimmed.slice(challengeMatch[0].length).trim(),
    };
  }

  const exploreMatch = trimmed.match(EXPLORE_PREFIX);
  if (exploreMatch) {
    return {
      mode: "EXPLORE",
      confidence: "high",
      intentPrefix: "explore",
      strippedInput: trimmed.slice(exploreMatch[0].length).trim(),
    };
  }

  // Auto-detection: score all five modes
  const scores: Record<CognitiveMode, number> = {
    DECISION: scorePatterns(trimmed, DECISION_STRONG, DECISION_WEAK),
    COMPARATIVE: scorePatterns(trimmed, COMPARATIVE_STRONG, COMPARATIVE_WEAK),
    ANALYTICAL: scorePatterns(trimmed, ANALYTICAL_STRONG, ANALYTICAL_WEAK),
    FACTUAL: scorePatterns(trimmed, FACTUAL_STRONG, FACTUAL_WEAK),
    REFLECTIVE: scorePatterns(trimmed, REFLECTIVE_STRONG, REFLECTIVE_WEAK),
    CHALLENGE: 0,
    EXPLORE: 0,
  };

  // Priority order for tie-breaking
  const PRIORITY_ORDER: CognitiveMode[] = ["DECISION", "COMPARATIVE", "ANALYTICAL", "FACTUAL", "REFLECTIVE"];

  let bestMode: CognitiveMode = "ANALYTICAL";
  let bestScore = 0;

  for (const mode of PRIORITY_ORDER) {
    const s = scores[mode];
    if (s > bestScore) {
      bestScore = s;
      bestMode = mode;
    }
  }

  // Confidence based on winning score margin
  let confidence: "high" | "medium" | "low";
  if (bestScore >= 4) {
    confidence = "high";
  } else if (bestScore >= 2) {
    confidence = "medium";
  } else {
    confidence = "low";
  }

  return {
    mode: bestMode,
    confidence,
    intentPrefix: null,
    strippedInput: trimmed,
  };
}

/**
 * Returns a metadata-safe summary of a CognitiveModeResult for storage in
 * session.metadata under the "cognitiveMode" key.
 */
export function serializeCognitiveModeForStorage(result: CognitiveModeResult): Record<string, unknown> {
  return {
    mode: result.mode,
    confidence: result.confidence,
    intentPrefix: result.intentPrefix,
    detectedAt: new Date().toISOString(),
  };
}

export const COGNITIVE_MODE_METADATA_KEY = "cognitiveMode" as const;
