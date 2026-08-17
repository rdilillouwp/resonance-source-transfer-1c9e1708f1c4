import {
  PROTECTED_CATEGORY_SIGNALS,
  EXPLICIT_DEEP_SIGNALS,
  isProtectedCategory,
} from "./route-governance";

export interface DepthOverrideResult {
  fired: boolean;
  reason: string;
}

export interface DepthCalibrationDecision {
  overrideToFullProtocol: boolean;
  evaluations: {
    multiInterpretation: DepthOverrideResult;
    abstractDomainAmbiguous: DepthOverrideResult;
    hiddenDepthRisk: DepthOverrideResult;
    contextSensitivity: DepthOverrideResult;
    compressionRisk: DepthOverrideResult;
    lowConfidence: DepthOverrideResult;
  };
  firedReasons: string[];
}

const MULTI_INTERPRETATION_TERMS: RegExp[] = [
  /^what\s+is\s+(power|freedom|justice|love|truth|beauty|good|evil|nature|culture|art|god|time|space|death|life|war|peace|law|order|chaos|faith|reason|knowledge|wisdom|virtue|honor|duty|right|wrong|value|worth|meaning|purpose|success|failure|progress|history|reality|mind|self|identity|consciousness|memory|will|desire|fear|hope|anger|pride|shame|guilt|trust|authority|violence|silence|voice|language|play|work|home|family|community|society|civilization|democracy|equality|privilege|race|class|gender|age|disability|normal|natural|human|machine|intelligence|creativity|imagination|madness|sanity|health|disease|risk|security|privacy|data|technology|energy|entropy|information|signal|noise|pattern|structure|form|function|system|network|complexity|emergence|evolution|adaptation|survival|growth|decay|transformation|revolution|resistance|change|stability|balance|harmony|conflict|competition|cooperation|game|strategy|choice|chance|luck|fate|destiny|soul|spirit|body|matter|force|field|wave|particle|dimension|infinity|zero|nothing|everything|absolute|relative|certain|uncertain|possible|impossible|necessary|contingent|universal|particular|abstract|concrete|ideal|real|virtual|actual|potential|limit|boundary|edge|center|margin|surface|depth|height|ground|sky|earth|water|fire|air|light|dark|color|sound|touch|taste|smell|sense|perception|experience|phenomenon|essence|existence|being|becoming|origin|end|beginning|middle|part|whole|element|compound|mixture|solution|problem|question|answer|argument|proof|evidence|fact|opinion|belief|doubt|certainty|ambiguity|paradox|dilemma|tension|resolution|synthesis|analysis|intuition|logic|emotion|thought|action|reaction|cause|effect|process|product|input|output|model|theory|practice|method|technique|tool|instrument|medium|message|code|symbol|sign|image|word|number|name|concept|category|type|kind|sort|class|group|set|series|sequence|order|rank|level|degree|scale|measure|standard|norm|rule|principle|axiom|postulate|hypothesis|assumption|premise|conclusion|implication|consequence|impact|influence|power)\b/i,
];

const ABSTRACT_DOMAIN_AMBIGUOUS_TERMS = /\b(identity|recursion|meaning|belief|state|system|control|structure|entropy|consciousness|paradox|freedom|justice|power|emergence|complexity|agency|autonomy|sovereignty|dialectic|ontology|epistemology|phenomenology|hermeneutics|semiotics|teleology|determinism|reductionism|holism|dualism|monism|pluralism|relativism|nihilism|existentialism|pragmatism|empiricism|rationalism|idealism|materialism|naturalism)\b/i;

const HIDDEN_DEPTH_PATTERNS: RegExp[] = [
  /^what\s+is\s+\w+\s*\??$/i,
  /^(define|explain)\s+\w+\s*\??$/i,
  /^(tell\s+me\s+about|describe)\s+\w+\s*\??$/i,
];

const HIDDEN_DEPTH_TERMS = /\b(entropy|recursion|consciousness|emergence|identity|power|freedom|justice|meaning|belief|paradox|complexity|dialectic|agency|sovereignty|truth|beauty|evil|good|virtue|wisdom|reality|existence|being|becoming|essence|phenomenon|transcendence|immanence|sublime|aesthetic|ethics|morality|value|culture|civilization|progress|revolution|resistance|liberation|oppression|hegemony|ideology|discourse|narrative|subjectivity|objectivity|relativity|uncertainty|indeterminacy|chaos|order|equilibrium|symmetry|asymmetry|duality|unity|multiplicity|singularity|infinity|void|nothing|absence|presence|trace|difference|repetition|simulation|hyperreality|alienation|authenticity|anxiety|absurdity|contingency|facticity|thrownness|dasein|logos|mythos|praxis|techne|phronesis|aletheia)\b/i;

const CONTEXT_SENSITIVITY_TERMS = /\b(appropriate|depends|context|perspective|relative|subjective|situational|conditional|nuanced|qualified|circumstantial|contingent|variable|ambivalent|equivocal|indeterminate)\b/i;

const SIMPLE_FACTUAL_PATTERNS: RegExp[] = [
  /^(what|who|when|where|how much|how many|how old|how far|how long|how tall)\s+(is|are|was|were|did|does|do)\s+(the\s+)?(capital|population|currency|president|ceo|founder|author|inventor|creator|height|weight|age|birthday|color|size|length|width|area|volume|speed|temperature|distance|cost|price)\s+(of|in)\b/i,
  /^(capital|population|currency|president|ceo|founder|author|inventor|creator)\s+of\s+/i,
  /^(what('s| is) the (capital|population|currency|president|ceo) of)\b/i,
  /^(how\s+do\s+you\s+spell|spell)\s+/i,
  /^(what\s+year\s+(was|did|is))\b/i,
  /^(convert|translate)\s+/i,
  /^(calculate|compute|solve)\s+/i,
  /^(list|name)\s+(the\s+)?\d+\s+/i,
  /^(define|meaning\s+of|definition\s+of)\s+[a-z]+\s*\??$/i,
];

function evaluateMultiInterpretation(input: string): DepthOverrideResult {
  const trimmed = input.trim().toLowerCase();
  for (const rx of MULTI_INTERPRETATION_TERMS) {
    if (rx.test(trimmed)) {
      const match = trimmed.match(/^what\s+is\s+(\w+)/i);
      const term = match ? match[1] : "term";
      return { fired: true, reason: `Multi-interpretation potential: "${term}" has multiple valid meanings across domains` };
    }
  }
  return { fired: false, reason: "No multi-interpretation risk detected" };
}

function evaluateAbstractDomainAmbiguous(input: string): DepthOverrideResult {
  const trimmed = input.trim();
  const match = trimmed.match(ABSTRACT_DOMAIN_AMBIGUOUS_TERMS);
  if (match) {
    return { fired: true, reason: `Abstract/domain-ambiguous term detected: "${match[0]}"` };
  }
  return { fired: false, reason: "No abstract/domain-ambiguous terms detected" };
}

function evaluateHiddenDepthRisk(input: string): DepthOverrideResult {
  const trimmed = input.trim();
  const looksSimple = HIDDEN_DEPTH_PATTERNS.some(rx => rx.test(trimmed));
  if (looksSimple && HIDDEN_DEPTH_TERMS.test(trimmed)) {
    const match = trimmed.match(HIDDEN_DEPTH_TERMS);
    return { fired: true, reason: `Hidden depth risk: simple form ("${trimmed.slice(0, 40)}") conceals complex concept "${match?.[0]}"` };
  }
  return { fired: false, reason: "No hidden depth risk detected" };
}

function evaluateContextSensitivity(input: string): DepthOverrideResult {
  const trimmed = input.trim();

  if (CONTEXT_SENSITIVITY_TERMS.test(trimmed)) {
    const match = trimmed.match(CONTEXT_SENSITIVITY_TERMS);
    return { fired: true, reason: `Context-sensitive language detected: "${match?.[0]}"` };
  }

  const wordCount = trimmed.split(/\s+/).filter(Boolean).length;
  if (wordCount <= 6) {
    const topicMatch = trimmed.match(HIDDEN_DEPTH_TERMS);
    if (topicMatch) {
      const isSimpleFactual = SIMPLE_FACTUAL_PATTERNS.some(rx => rx.test(trimmed));
      if (!isSimpleFactual) {
        return { fired: true, reason: `Short prompt with context-dependent concept: "${topicMatch[0]}" requires interpretation context` };
      }
    }
  }

  return { fired: false, reason: "No context sensitivity detected" };
}

function evaluateCompressionRisk(input: string): DepthOverrideResult {
  const trimmed = input.trim();
  const wordCount = trimmed.split(/\s+/).filter(Boolean).length;

  if (wordCount > 8) {
    return { fired: false, reason: "Input long enough to avoid compression risk" };
  }

  const hasAbstract = ABSTRACT_DOMAIN_AMBIGUOUS_TERMS.test(trimmed);
  const hasDepth = HIDDEN_DEPTH_TERMS.test(trimmed);
  const isProtected = PROTECTED_CATEGORY_SIGNALS.some(rx => rx.test(trimmed));
  const hasExplicitDeep = EXPLICIT_DEEP_SIGNALS.some(rx => rx.test(trimmed));

  if (hasAbstract || hasDepth || isProtected || hasExplicitDeep) {
    const isSimpleFactual = SIMPLE_FACTUAL_PATTERNS.some(rx => rx.test(trimmed));
    if (!isSimpleFactual) {
      return { fired: true, reason: `Compression risk: short input (${wordCount} words) with concept requiring layered treatment` };
    }
  }

  return { fired: false, reason: "No compression risk detected" };
}

function evaluateLowConfidence(input: string): DepthOverrideResult {
  const trimmed = input.trim();
  const wordCount = trimmed.split(/\s+/).filter(Boolean).length;

  const isSimpleFactual = SIMPLE_FACTUAL_PATTERNS.some(rx => rx.test(trimmed));
  if (isSimpleFactual) {
    return { fired: false, reason: "High confidence: matches simple factual pattern" };
  }

  const hasAbstract = ABSTRACT_DOMAIN_AMBIGUOUS_TERMS.test(trimmed);
  const hasDepthTerm = HIDDEN_DEPTH_TERMS.test(trimmed);
  const hasMultiInterp = MULTI_INTERPRETATION_TERMS.some(rx => rx.test(trimmed));

  let uncertaintySignals = 0;
  if (hasAbstract) uncertaintySignals++;
  if (hasDepthTerm) uncertaintySignals++;
  if (hasMultiInterp) uncertaintySignals++;
  if (wordCount <= 5 && (hasAbstract || hasDepthTerm)) uncertaintySignals++;

  if (uncertaintySignals >= 2) {
    return { fired: true, reason: `Low confidence in low-depth classification: ${uncertaintySignals} uncertainty signals detected` };
  }

  return { fired: false, reason: "Sufficient confidence in low-depth classification" };
}

export function runDepthCalibration(input: string): DepthCalibrationDecision {
  const multiInterpretation = evaluateMultiInterpretation(input);
  const abstractDomainAmbiguous = evaluateAbstractDomainAmbiguous(input);
  const hiddenDepthRisk = evaluateHiddenDepthRisk(input);
  const contextSensitivity = evaluateContextSensitivity(input);
  const compressionRisk = evaluateCompressionRisk(input);
  const lowConfidence = evaluateLowConfidence(input);

  const evaluations = {
    multiInterpretation,
    abstractDomainAmbiguous,
    hiddenDepthRisk,
    contextSensitivity,
    compressionRisk,
    lowConfidence,
  };

  const firedReasons: string[] = [];
  if (multiInterpretation.fired) firedReasons.push(multiInterpretation.reason);
  if (abstractDomainAmbiguous.fired) firedReasons.push(abstractDomainAmbiguous.reason);
  if (hiddenDepthRisk.fired) firedReasons.push(hiddenDepthRisk.reason);
  if (contextSensitivity.fired) firedReasons.push(contextSensitivity.reason);
  if (compressionRisk.fired) firedReasons.push(compressionRisk.reason);
  if (lowConfidence.fired) firedReasons.push(lowConfidence.reason);

  return {
    overrideToFullProtocol: firedReasons.length >= 2,
    evaluations,
    firedReasons,
  };
}

export interface ExpansionGateResult {
  allowExpansion: boolean;
  reason: string;
}

const INPUT_DERIVED_EXPANSION_SIGNALS: RegExp[] = [
  ...PROTECTED_CATEGORY_SIGNALS,
  /\b(ambiguity|ambiguous|unclear|uncertain|contradictory|conflicting|competing\s+interpretations?)\b/i,
  /\b(deeper\s+structure|underlying\s+pattern|hidden\s+meaning|latent\s+content)\b/i,
  /\b(contradiction|paradox|tension|dilemma|inconsisten)\b/i,
  /\b(reinterpret|reconsider|re-?evaluate|re-?examine|re-?assess)\b/i,
];

const OUTPUT_RICHNESS_SIGNALS: RegExp[] = [
  /\b(this\s+reveals|upon\s+closer\s+examination|deeper\s+analysis\s+shows|further\s+investigation)\b/i,
  /\b(nuanced|multifaceted|layered|complex\s+interplay|rich\s+tapestry)\b/i,
  /\b(sophisticated|intricate|elaborate|comprehensive)\b/i,
];

export function evaluateExpansionGate(
  input: string,
  spineOutput: string,
): ExpansionGateResult {
  const inputHasExpansionSignal = INPUT_DERIVED_EXPANSION_SIGNALS.some(rx => rx.test(input));
  if (inputHasExpansionSignal) {
    return { allowExpansion: true, reason: "Input-derived signal justifies expansion" };
  }

  const outputHasExpansionSignal = INPUT_DERIVED_EXPANSION_SIGNALS.some(rx => rx.test(spineOutput));
  const outputIsOnlyRich = OUTPUT_RICHNESS_SIGNALS.some(rx => rx.test(spineOutput)) && !outputHasExpansionSignal;

  if (outputIsOnlyRich) {
    return { allowExpansion: false, reason: "Expansion blocked: triggered by model output richness, not input-derived signals" };
  }

  if (outputHasExpansionSignal) {
    return { allowExpansion: true, reason: "Phase output revealed genuine ambiguity or structure requiring expansion" };
  }

  return { allowExpansion: false, reason: "No expansion signals detected in input or output" };
}

export interface FailSafeEscalationResult {
  shouldEscalate: boolean;
  reason: string;
}

const UNCERTAINTY_SIGNALS: RegExp[] = [
  /\b(uncertain|uncertainty|unclear|ambiguous|ambiguity|indeterminate|equivocal)\b/i,
  /\b(competing\s+interpretations?|multiple\s+readings?|alternative\s+meanings?)\b/i,
  /\b(contradiction|contradictory|paradox|paradoxical|conflicting)\b/i,
  /\b(cannot\s+determine|difficult\s+to\s+assess|requires?\s+further|insufficient\s+context)\b/i,
  /\b(on\s+one\s+hand.*on\s+the\s+other|both.*and|either.*or)\b/i,
];

export function evaluateFailSafeEscalation(
  spineOutput: string,
  input: string,
): FailSafeEscalationResult {
  for (const rx of UNCERTAINTY_SIGNALS) {
    if (rx.test(spineOutput)) {
      return { shouldEscalate: true, reason: `Fail-safe: uncertainty/ambiguity detected in phase output: "${rx.source.slice(0, 50)}"` };
    }
  }

  if (PROTECTED_CATEGORY_SIGNALS.some(rx => rx.test(spineOutput))) {
    return { shouldEscalate: true, reason: "Fail-safe: protected-category content emerged during low-depth run" };
  }

  return { shouldEscalate: false, reason: "No fail-safe escalation triggers detected" };
}
