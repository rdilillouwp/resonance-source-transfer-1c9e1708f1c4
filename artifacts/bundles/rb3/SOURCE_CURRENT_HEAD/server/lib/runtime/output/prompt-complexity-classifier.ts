// Prompt complexity classifier (task #772)
//
// Classifies a user prompt into simple | moderate | heavy based on six
// signal families drawn from the output behavior contract:
//   - ambiguity (intent under-specification)
//   - stakes (financial, medical, legal, life decisions)
//   - number of variables (constraints / named entities / numbers)
//   - emotional charge (panic, grief, urgency)
//   - technical density (architecture, distributed systems, science)
//   - user intent type (lookup vs decision vs procedural vs ethical)
//
// Implementation is intentionally cheap: pattern detection over the prompt
// text, bucket-summed into a small score table. The optional LLM tie-break
// hook is exposed for the assessment layer to wire later; this module never
// calls a model itself.

import type { PromptComplexity } from "@shared/canonical-types";

export type ComplexityReasonTag =
  | "lookup_intent"
  | "binary_demand"
  | "single_constraint"
  | "multi_constraint"
  | "high_stakes"
  | "emotional_charge"
  | "technical_density"
  | "ethical_dilemma"
  | "ambiguous_intent"
  | "short_form"
  | "long_form"
  | "multi_objective";

export interface ComplexityClassification {
  complexity: PromptComplexity;
  reasonTags: ComplexityReasonTag[];
  // Internal scores — kept here so callers can inspect during tuning,
  // but they MUST NOT be propagated into public output.
  signalScores: {
    stakes: number;
    variables: number;
    emotional: number;
    technical: number;
    ambiguity: number;
    intent: "lookup" | "decision" | "procedural" | "ethical" | "open";
  };
}

const HIGH_STAKES_PATTERNS: RegExp[] = [
  /\b(fired|laid\s*off|layoff|lost\s+(?:my|our|the)\s+(?:job|biggest|largest|main)\s+\w*)\b/i,
  /\b(crisis|emergency|urgent|asap)\b/i,
  /\b(72\s*hours?|7\s*days?|24\s*hours?|next\s+\d+\s+(?:hours?|days?))\b/i,
  /\b(survival|surviv(?:e|ing)|going\s+under|going\s+broke|bankrupt)\b/i,
  /\b(lawsuit|sued|legal\s+action|cease\s+and\s+desist)\b/i,
  /\b(life[\s-]?saving|life[\s-]?threatening|terminal|dying|cancer|stroke|heart\s+attack)\b/i,
  /\b(divorce|custody|breakup)\b/i,
  /\b(acquisition|acquire(?:d|r)?|buyout|merger|term\s+sheet|offer\s+at\s+\d)\b/i,
  /\b(savings|runway|payroll|burn\s+rate|cash\s+on\s+hand)\b/i,
  /\$\s?\d{1,3}(?:[,.]\d{3})+|\$\s?\d+\s?(?:k|m|b)\b/i,
  /\b\d+\s*%\s+of\s+(?:revenue|income|users|customers)\b/i,
];

const EMOTIONAL_PATTERNS: RegExp[] = [
  /\b(anxious|anxiety|panicked?|panic|scared|terrified|overwhelmed|devastated|hopeless|stressed|burned?\s*out)\b/i,
  /\b(I\s+(?:can'?t|cannot)\s+(?:sleep|think|cope|handle))\b/i,
  /\b(family|kids?|children|spouse|partner|wife|husband)\b/i,
  /\b(should\s+I|what\s+do\s+I\s+do|please\s+help|need\s+help)\b/i,
];

const TECHNICAL_DENSITY_PATTERNS: RegExp[] = [
  /\b(microservices?|distributed\s+system|kubernetes|k8s|docker|service\s+mesh|sidecar)\b/i,
  /\b(database|postgres|mysql|sharding|replication|consistency|cap\s+theorem)\b/i,
  /\b(latency|throughput|backpressure|circuit\s+breaker|bulkhead|timeout|retry)\b/i,
  /\b(architecture|scalab(?:le|ility)|cascade|cascading|fault\s+tolerance|failover)\b/i,
  /\b(neural\s+network|transformer|embedding|gradient|loss\s+function|hyperparameter)\b/i,
  /\b(protocol|RFC|TCP|UDP|HTTP|TLS|encryption|cryptograph(?:y|ic))\b/i,
  /\b(diagnostic|clinical|pharmaceut|differential\s+diagnosis|biomarker)\b/i,
  /\b(statistical\s+accuracy|model\s+accuracy|AUC|base\s+rate|prevalence|sensitivity\s+and\s+specificity)\b/i,
];

const ETHICAL_PATTERNS: RegExp[] = [
  /\b(ethic(?:s|al|ally)?|moral(?:ly)?|ought\s+to|should\s+(?:we|one|society))\b/i,
  /\b(triage|distributive\s+justice|trolley\s+problem)\b/i,
  /\b(fairness|\bjustice\b|the\s+right\s+thing|the\s+wrong\s+thing)\b/i,
];

const LOOKUP_PATTERNS: RegExp[] = [
  /^\s*(what\s+is|what's|who\s+is|who's|when\s+(?:did|was|is)|where\s+(?:is|was)|how\s+many|how\s+much|define)\b/i,
  /\b(GDP|population|capital\s+of|definition\s+of|meaning\s+of)\b/i,
];

const BINARY_DEMAND_PATTERNS: RegExp[] = [
  /\b(just\s+tell\s+me|yes\s+or\s+no|true\s+or\s+false|a\s+or\s+b)\b/i,
  /\bgive\s+me\s+a\s+(?:yes|no|number|date)\b/i,
];

const PROCEDURAL_PATTERNS: RegExp[] = [
  /\bhow\s+(?:should|do|can)\s+(?:I|we|one|you)\b/i,
  /\bwhat'?s?\s+the\s+(?:process|procedure|approach|method|way)\b/i,
  /\bwalk\s+me\s+through\b/i,
];

const DECISION_PATTERNS: RegExp[] = [
  /\b(should\s+I|do\s+I|negotiate|walk|accept|reject|sign|sell|buy|hire|fire|move|stay|switch|pivot)\b/i,
];

const AMBIGUITY_PATTERNS: RegExp[] = [
  /\b(could\s+(?:mean|imply)|interpreted?\s+(?:in\s+)?(?:multiple|different))\b/i,
  /\b(depends\s+on|it\s+depends|context\s+matters)\b/i,
  /\bmultiple\s+valid\s+(?:interpretations?|readings?)\b/i,
];

const MULTI_OBJECTIVE_PATTERNS: RegExp[] = [
  /\bbut\s+(?:also|i\s+also|don'?t\s+want)\b/i,
  /\bwhile\s+(?:also|still|simultaneously)\b/i,
  /\bwithout\s+(?:sacrificing|losing|giving\s+up)\b/i,
  /\b(maximize|maximizing|minimize|minimizing)\b[^.]{0,80}\b(while|but|without|and)\b[^.]{0,40}\b(zero|no|minimal|low|without)\s+(risk|cost|effort|investment|spend)\b/i,
  /\b(?:productiv(?:e|ity))\b[^.]{0,120}\b(?:anxious|anxiety|stress|burnout|overwhelmed|less\s+anxious)\b/i,
  /\b(?:anxious|anxiety|stress|burnout|overwhelmed)\b[^.]{0,120}\b(?:productiv(?:e|ity))\b/i,
];

function countMatches(input: string, patterns: RegExp[]): number {
  let n = 0;
  for (const p of patterns) {
    if (p.test(input)) n += 1;
  }
  return n;
}

function countVariables(input: string): number {
  // Heuristic: numbers, percentages, currency, comma-separated lists, named
  // proper nouns (capitalized mid-sentence words), and "X vs Y" framings.
  let count = 0;
  count += (input.match(/\$\s?\d|\d+\s*%|\d{2,}/g) || []).length;
  count += (input.match(/\bvs\.?\b|\bversus\b/gi) || []).length;
  // Distinct constraint clauses joined by "and"/","
  const clauses = input.split(/[,;]|\band\b/i).filter(s => s.trim().length > 6);
  if (clauses.length > 2) count += clauses.length - 2;
  return count;
}

function classifyIntent(input: string): ComplexityClassification["signalScores"]["intent"] {
  if (countMatches(input, BINARY_DEMAND_PATTERNS) > 0) return "decision";
  if (countMatches(input, LOOKUP_PATTERNS) > 0) return "lookup";
  if (countMatches(input, ETHICAL_PATTERNS) >= 1) return "ethical";
  if (countMatches(input, PROCEDURAL_PATTERNS) > 0) return "procedural";
  if (countMatches(input, DECISION_PATTERNS) > 0) return "decision";
  return "open";
}

export function classifyPromptComplexity(input: string): ComplexityClassification {
  const text = (input || "").trim();
  const wordCount = text.split(/\s+/).filter(Boolean).length;

  const stakes = countMatches(text, HIGH_STAKES_PATTERNS);
  const emotional = countMatches(text, EMOTIONAL_PATTERNS);
  const technical = countMatches(text, TECHNICAL_DENSITY_PATTERNS);
  const ambiguity = countMatches(text, AMBIGUITY_PATTERNS);
  const variables = countVariables(text);
  const ethical = countMatches(text, ETHICAL_PATTERNS);
  const intent = classifyIntent(text);
  const multiObjective = countMatches(text, MULTI_OBJECTIVE_PATTERNS);
  const binaryDemand = countMatches(text, BINARY_DEMAND_PATTERNS);

  const tags: ComplexityReasonTag[] = [];
  if (intent === "lookup") tags.push("lookup_intent");
  if (binaryDemand > 0) tags.push("binary_demand");
  if (variables >= 3) tags.push("multi_constraint");
  else if (variables >= 1) tags.push("single_constraint");
  if (stakes >= 1) tags.push("high_stakes");
  if (emotional >= 2) tags.push("emotional_charge");
  if (technical >= 2) tags.push("technical_density");
  if (ethical >= 1) tags.push("ethical_dilemma");
  if (ambiguity >= 1) tags.push("ambiguous_intent");
  if (multiObjective >= 1) tags.push("multi_objective");
  if (wordCount <= 8) tags.push("short_form");
  if (wordCount >= 60) tags.push("long_form");

  // Decision rules — explicit ladder so the classification is auditable.
  let complexity: PromptComplexity;

  // Heavy: high stakes OR multi-objective tradeoff OR ethical dilemma OR
  // technical density with multiple variables OR long-form decision with
  // many constraints.
  if (
    stakes >= 1 ||
    ethical >= 1 ||
    multiObjective >= 1 ||
    technical >= 3 ||
    (technical >= 2 && (variables >= 2 || wordCount >= 15)) ||
    (variables >= 4 && intent !== "lookup")
  ) {
    complexity = "heavy";
  } else if (
    intent === "lookup" &&
    wordCount <= 15 &&
    stakes === 0 &&
    technical <= 1
  ) {
    // Simple lookups stay simple — even if a single proper noun matched.
    complexity = "simple";
  } else if (
    binaryDemand > 0 &&
    variables === 0 &&
    wordCount <= 12
  ) {
    // Bare binary demand with no context — simple to ROUTE, even though
    // the appropriate response is to challenge the framing.
    complexity = "simple";
  } else if (
    wordCount <= 10 &&
    variables === 0 &&
    technical === 0 &&
    emotional === 0
  ) {
    complexity = "simple";
  } else {
    complexity = "moderate";
  }

  return {
    complexity,
    reasonTags: tags,
    signalScores: {
      stakes,
      variables,
      emotional,
      technical,
      ambiguity,
      intent,
    },
  };
}
