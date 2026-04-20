// ═══════════════════════════════════════════════════════════════════════════
// TONE CLASSIFIER — Pure signal detectors (Task #836).
//
// Each detector is a pure function over the (already lower-cased) input text
// plus the canonical lexicon exports. NO inline word lists. NO LLM calls.
// NO randomness. Same input → same output, always.
// ═══════════════════════════════════════════════════════════════════════════

import {
  ADVERSARIAL_PHRASES,
  AFFECTIVE_MARKERS,
  DIRECTIVE_MODALS,
  EVALUATIVE_ADJECTIVES,
  GENERATIVE_VERBS,
  HEDGING_TOKENS,
  IMPERATIVE_BARE_VERBS,
  INTENSIFIERS,
  META_SYSTEM_PHRASES,
  MULTI_CLAUSE_CONNECTORS,
  TC7_ALTERNATIVE_CONNECTORS,
  TC7_ALTERNATIVE_STOPWORDS,
  TC7_CONSEQUENCE_PHRASES,
  TC7_CONSTRAINT_PHRASES,
  TC7_DECISION_FRAMING_PHRASES,
  TC7_TRADEOFF_PHRASES,
} from "./tone-lexicon";

export interface NormalizedInput {
  raw: string;
  lower: string;
  trimmed: string;
  wordCount: number;
  sentences: string[];
  firstSentenceLower: string;
}

export function normalizeInput(text: string): NormalizedInput {
  const raw = typeof text === "string" ? text : "";
  const trimmed = raw.trim();
  const lower = trimmed.toLowerCase();
  const sentences = trimmed
    .split(/[.!?]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  const firstSentenceLower = (sentences[0] ?? "").toLowerCase();
  const words = trimmed.split(/\s+/).filter(Boolean);
  return {
    raw,
    lower,
    trimmed,
    wordCount: words.length,
    sentences,
    firstSentenceLower,
  };
}

function findHits(haystack: string, needles: readonly string[]): string[] {
  const hits: string[] = [];
  for (const n of needles) {
    if (n.length === 0) continue;
    if (haystack.includes(n)) hits.push(n);
  }
  return hits;
}

export function detectAffectiveMarkers(input: NormalizedInput): string[] {
  return findHits(input.lower, AFFECTIVE_MARKERS);
}

export function detectIntensifiers(input: NormalizedInput): string[] {
  return findHits(input.lower, INTENSIFIERS);
}

export function detectHedgingTokens(input: NormalizedInput): string[] {
  return findHits(input.lower, HEDGING_TOKENS);
}

export function detectDirectiveModals(input: NormalizedInput): string[] {
  return findHits(input.lower, DIRECTIVE_MODALS);
}

export function detectGenerativeVerbs(input: NormalizedInput): string[] {
  // Generative verbs are checked as standalone tokens to avoid matching
  // substrings inside other words.
  const tokens = new Set(input.lower.split(/[^a-z']+/).filter(Boolean));
  const phrases = input.lower;
  const hits: string[] = [];
  for (const v of GENERATIVE_VERBS) {
    if (v.includes(" ")) {
      if (phrases.includes(v)) hits.push(v);
    } else if (tokens.has(v)) {
      hits.push(v);
    }
  }
  return hits;
}

export function detectAdversarialPhrases(input: NormalizedInput): string[] {
  // "actually" is overloaded; only count it when accompanied by a clearer
  // adversarial phrase to avoid tripping TC5 on harmless prose.
  const hits = findHits(input.lower, ADVERSARIAL_PHRASES);
  if (hits.length === 1 && hits[0] === "actually") return [];
  return hits;
}

export function detectMetaSystemReferences(input: NormalizedInput): string[] {
  return findHits(input.lower, META_SYSTEM_PHRASES);
}

export function detectEvaluativeAdjectives(input: NormalizedInput): string[] {
  const tokens = new Set(input.lower.split(/[^a-z']+/).filter(Boolean));
  return EVALUATIVE_ADJECTIVES.filter((a) => tokens.has(a));
}

export function detectSentenceInitialBareVerb(input: NormalizedInput): {
  matched: boolean;
  verb: string | null;
} {
  const first = input.firstSentenceLower;
  if (!first) return { matched: false, verb: null };
  // Accept up to one leading punctuation/whitespace stripped by the splitter.
  const firstWord = first.split(/[\s,;:]+/)[0] ?? "";
  if (!firstWord) return { matched: false, verb: null };
  if (IMPERATIVE_BARE_VERBS.includes(firstWord)) {
    return { matched: true, verb: firstWord };
  }
  return { matched: false, verb: null };
}

export function detectMultiClauseQuestion(input: NormalizedInput): boolean {
  const trimmed = input.trimmed;
  if (!trimmed.includes("?")) return false;
  const lower = input.lower;
  const connectorHits = MULTI_CLAUSE_CONNECTORS.filter((c) => lower.includes(c)).length;
  // Multi-clause question if at least one connector OR more than one clause
  // ends in '?' OR sentence has comma + question mark.
  const questionMarks = (trimmed.match(/\?/g) ?? []).length;
  return connectorHits >= 1 || questionMarks >= 2;
}

export function detectNamedAlternatives(input: NormalizedInput): boolean {
  for (const re of TC7_ALTERNATIVE_CONNECTORS) {
    const m = input.lower.match(re);
    if (!m) continue;
    // For the simple "X or Y" / "X vs Y" patterns, require both captures to be
    // non-stopwords so plain "yes or no" / "and or but" don't trip us.
    if (m.length >= 3) {
      const a = (m[1] ?? "").toLowerCase();
      const b = (m[2] ?? "").toLowerCase();
      if (a && b && !TC7_ALTERNATIVE_STOPWORDS.has(a) && !TC7_ALTERNATIVE_STOPWORDS.has(b)) return true;
    } else {
      // The "either X or Y" pattern matched as a whole; trust it.
      return true;
    }
  }
  return false;
}

export interface Tc7Signals {
  decisionFraming: string[];
  tradeoff: string[];
  constraints: string[];
  consequences: string[];
  namedAlternatives: boolean;
  qualifies: boolean;
  satisfiedCategories: string[];
}

export function detectTc7Signals(input: NormalizedInput): Tc7Signals {
  const decisionFraming = findHits(input.lower, TC7_DECISION_FRAMING_PHRASES);
  const tradeoff = findHits(input.lower, TC7_TRADEOFF_PHRASES);
  const constraints = findHits(input.lower, TC7_CONSTRAINT_PHRASES);
  const consequences = findHits(input.lower, TC7_CONSEQUENCE_PHRASES);
  const namedAlternatives = detectNamedAlternatives(input);
  const satisfiedCategories: string[] = [];
  if (decisionFraming.length > 0) satisfiedCategories.push("decision_framing");
  if (tradeoff.length > 0) satisfiedCategories.push("tradeoff");
  if (constraints.length > 0) satisfiedCategories.push("constraints");
  if (consequences.length > 0) satisfiedCategories.push("consequences");
  if (namedAlternatives) satisfiedCategories.push("named_alternatives");
  return {
    decisionFraming,
    tradeoff,
    constraints,
    consequences,
    namedAlternatives,
    qualifies: satisfiedCategories.length > 0,
    satisfiedCategories,
  };
}

export interface AffectiveDensitySignal {
  affectiveHits: string[];
  intensifierHits: string[];
  density: number;
  meetsThreshold: boolean;
  intensifierOnly: boolean;
}

export function computeAffectiveDensity(
  input: NormalizedInput,
  threshold: number,
): AffectiveDensitySignal {
  const affectiveHits = detectAffectiveMarkers(input);
  const intensifierHits = detectIntensifiers(input);
  const wc = Math.max(1, input.wordCount);
  const density = affectiveHits.length / wc;
  const meetsThreshold = affectiveHits.length >= 1 && density >= threshold;
  const intensifierOnly = affectiveHits.length === 0 && intensifierHits.length > 0;
  return {
    affectiveHits,
    intensifierHits,
    density,
    meetsThreshold,
    intensifierOnly,
  };
}
