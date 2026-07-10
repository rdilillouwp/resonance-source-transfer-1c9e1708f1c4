const ABSTRACT_CONCEPT_BLOCKLIST: RegExp[] = [
  /\b(entropy)\b/i,
  /\b(recursion)\b/i,
  /\b(identity)\b/i,
  /\b(consciousness)\b/i,
  /\b(meaning)\b/i,
  /\b(belief)\b/i,
  /\b(contradiction)\b/i,
  /\bself\b/i,
  /\b(trauma)\b/i,
  /\b(symbolic\s+language)\b/i,
  /\b(trust)\b/i,
  /\b(leadership)\b/i,
  /\b(strategy)\b/i,
  /\b(relationships?)\b/i,
  /\b(morality)\b/i,
  /\b(reality)\b/i,
  /\b(power)\b/i,
  /\b(authority)\b/i,
  /\b(freedom)\b/i,
  /\b(love)\b/i,
  /\b(personality)\b/i,
];

const TRADEOFF_SIGNALS: RegExp[] = [
  /\b(or\s+should\s+I|vs\.?|versus|compared\s+to|instead\s+of|rather\s+than|trade\s*off|weigh)\b/i,
  /\b(quit|leave|stay|keep|switch|join|accept|reject|choose)\b/i,
  /\b(risk|stakes|consequences|impact|downside|upside)\b/i,
  /\b(should\s+I|ought\s+I|do\s+I|would\s+it\s+be)\b/i,
];

const CONSTRAINT_SIGNALS: RegExp[] = [
  /\b(budget|deadline|family|dependents?|salary|income|savings|kids?|children|mortgage|rent|debt|loan)\b/i,
  /\b(time\s+(?:limit|constraint|pressure)|limited\s+(?:time|money|resources))\b/i,
  /\b(can['']?t\s+afford|not\s+enough|limited|constraint|restriction)\b/i,
];

const STRATEGIC_PROMPT_SHAPES: RegExp[] = [
  /^what\s+makes\s+/i,
  /^what\s+is\s+the\s+best\s+(approach|way|method|strategy)\b/i,
  /^what\s+is\s+the\s+role\s+of\s+/i,
  /^what\s+is\s+the\s+difference\s+between\s+/i,
  /^what\s+causes\s+/i,
  /^should\s+I\s+/i,
  /^why\s+do\s+(people|we|I|they)\s+/i,
  /^how\s+do\s+(you|I|we|people)\s+(build|create|develop|maintain|establish)\b/i,
  /^is\s+.+\s+a\s+real\s+(indicator|sign|measure|predictor)\b/i,
];

const ANALYSIS_TRIGGER_SIGNALS: RegExp[] = [
  /\b(analyze|evaluate|assess|critique|compare|contrast|explain\s+why|explain\s+how|argue|debate|discuss|interpret|explore|examine|investigate|dissect|deconstruct)\b/i,
  /\b(what\s+are\s+the\s+(implications?|consequences?|effects?|causes?|reasons?))\b/i,
  /\b(pros?\s+and\s+cons?|advantages?\s+and\s+disadvantages?|strengths?\s+and\s+weaknesses?)\b/i,
  /\b(how\s+does\s+.+\s+affect|how\s+does\s+.+\s+impact|how\s+does\s+.+\s+influence)\b/i,
  /\b(why\s+do|why\s+does|why\s+is|why\s+are|why\s+did|why\s+was|why\s+were)\b/i,
];

const QUOTED_EMBEDDED_SIGNALS: RegExp[] = [
  /[""\u201C\u201D]/,
  /:\s+.{10,}/,
  /\n/,
  /```/,
];

const AMBIGUITY_SIGNALS: RegExp[] = [
  /\b(help)\s*$/i,
  /\b(it|this|that|something|stuff|things?)\b.*\?$/i,
  /\b(might|could\s+be|perhaps|possibly|not\s+sure)\b/i,
  /^(hmm|hm|um|uh|idk|dunno)\b/i,
];

const MULTI_TASK_SIGNALS: RegExp[] = [
  /\b(and\s+also|and\s+then|also|additionally|furthermore|moreover|plus)\b/i,
  /\b(first|second|third)\b.*\b(first|second|third)\b/i,
  /\b\d+\)\s+/,
  /\n\s*[-•*]\s+/,
];

const INTERPRETATION_SIGNALS: RegExp[] = [
  /\b(what\s+does\s+.+\s+mean\b|what\s+does\s+it\s+mean|how\s+should\s+(i|we)\s+(think|feel)\s+about)\b/i,
  /\b(significance|implications?|symbolism|metaphor|allegory|irony|paradox)\b/i,
  /\b(define\s+(love|justice|truth|freedom|beauty|good|evil|morality|ethics|happiness|success|wisdom|power|knowledge))\b/i,
  /\b(what\s+is\s+(love|justice|truth|freedom|beauty|good|evil|morality|ethics|happiness|success|wisdom|power|knowledge|philosophy|art|culture|society|democracy|capitalism|religion|spirituality|existence|reality|time|space|infinity|nature|humanity|civilization|progress|evolution|revolution))\b/i,
];

/**
 * Task #2334 (canonical runtime state propagation): `lockedRouteFamily` is the
 * already-resolved, canonical route family for this session (when one exists).
 * When present, a session locked into a non-trivial family (decision/ethics/
 * psychology/etc.) must never be re-classified as a low-depth express
 * candidate purely from a fresh regex read of the raw input — the family lock
 * is the authoritative signal and short-circuits to `false` before any
 * pattern matching runs. When absent (most callers, since this classifier
 * typically runs before any family is locked), behavior is unchanged.
 */
const LOW_DEPTH_INELIGIBLE_FAMILIES = new Set<string>([
  "decision",
  "decision_ethics_tradeoff",
]);

export function isLowDepthCandidate(input: string, lockedRouteFamily?: string | null): boolean {
  if (lockedRouteFamily && LOW_DEPTH_INELIGIBLE_FAMILIES.has(lockedRouteFamily)) {
    return false;
  }
  const trimmed = input.trim();
  if (!trimmed) return false;

  const wordCount = trimmed.split(/\s+/).filter(Boolean).length;

  if (wordCount > 12) return false;
  if (wordCount < 1) return false;

  if (MULTI_TASK_SIGNALS.some(rx => rx.test(trimmed))) return false;

  if (INTERPRETATION_SIGNALS.some(rx => rx.test(trimmed))) return false;

  if (ABSTRACT_CONCEPT_BLOCKLIST.some(rx => rx.test(trimmed))) return false;

  if (TRADEOFF_SIGNALS.some(rx => rx.test(trimmed))) return false;

  if (CONSTRAINT_SIGNALS.some(rx => rx.test(trimmed))) return false;

  if (STRATEGIC_PROMPT_SHAPES.some(rx => rx.test(trimmed))) return false;

  if (ANALYSIS_TRIGGER_SIGNALS.some(rx => rx.test(trimmed))) return false;

  if (QUOTED_EMBEDDED_SIGNALS.some(rx => rx.test(trimmed))) return false;

  if (AMBIGUITY_SIGNALS.some(rx => rx.test(trimmed))) return false;

  const isFactualOneShot =
    /^(what|who|when|where|how\s+much|how\s+many|how\s+old|how\s+far|how\s+long|how\s+tall)\s+(is|are|was|were|did|does|do)\b/i.test(trimmed)
    || /^(capital|population|currency|president|ceo|founder|author|inventor|creator)\s+of\s+/i.test(trimmed)
    || /^(what('s|\s+is)\s+the\s+(capital|population|currency|president|ceo)\s+of)\b/i.test(trimmed)
    || /^(define|spell|translate)\s+\w/i.test(trimmed)
    || /^(list|name)\s+(the\s+)?\d+\s+/i.test(trimmed)
    || /^(largest|smallest|tallest|fastest|oldest|newest|biggest|longest|shortest|highest|lowest|deepest)\s+\w/i.test(trimmed)
    || (/\?$/.test(trimmed) && wordCount <= 8
      && /^(what|who|when|where|which|how\s+(much|many|old|far|long|tall)|is|are|was|were|did|does|do|can)\b/i.test(trimmed)
      && !/\b(why|how\b(?!\s+(much|many|old|far|long|tall)))/i.test(trimmed));

  if (!isFactualOneShot) return false;

  return true;
}
