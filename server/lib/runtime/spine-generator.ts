// Phase grounding mode controls how strictly entity overlap is enforced.
// "strict_evidence"   — evidence/credibility phases (phase_9x, 10, 15x, 16, 17): zero overlap = hard fail.
// "abstract_reasoning"— cognitive modeling / early analysis phases: abstraction distance expected.
// "synthesis"         — final synthesis phases: high-level vocabulary divergence expected.
// "mixed"             — default for other phases: soft-demote when no concrete fabrication detected.
export type PhaseGroundingMode = "strict_evidence" | "abstract_reasoning" | "synthesis" | "mixed";

export interface RuntimeSpine {
  phaseId: string;
  phaseName: string;
  locks: {
    tonePrimary?: string;
    identityTier?: string;
    legalTier?: string;
  };
  keyFindings: string;
  reloadTriggers: string[];
  mustConsult: string[];
  groundingScore?: number;
  groundingFallbackUsed?: boolean;
}

export interface SpineGroundingResult {
  score: number;
  fallbackUsed: boolean;
  entityOverlapRatio: number;
  sourceEntityCount: number;
  spineEntityCount: number;
  matchedEntities: number;
}

export interface SpineIntegrityResult {
  passed: boolean;
  entityGroundingPassed: boolean;
  entityOverlapRatio: number;
  contradictionDetected: boolean;
  enforcement_verdict: "pass" | "degraded" | "fail";
  trust_impact: string[];
}

const SPINE_GROUNDING_ENFORCEMENT_THRESHOLD = 0.10;

// Minimum spine entity count for an analytical phase to be considered substantive.
// Lowered from 5 to 3 so that first-sentence-per-section fallback spines from abstract
// multi-domain questions (legal risk, reputational analysis, market positioning) that
// produce 3–4 distinct concept entities still activate the bypass. Values of 1–2 remain
// "thin" and are treated as potentially hallucinated content.
const SUBSTANTIVE_SPINE_MIN_ENTITIES = 3;

// Detect if the spine introduces specific concrete figures (monetary amounts, percentages,
// or quoted citations) that do not appear in the user input. These are signals of potential
// fabrication rather than abstraction-distance vocabulary divergence.
// Returns true only on clear mismatches; generic word differences are NOT flagged here.
function detectUnsupportedConcreteEntities(spineText: string, userInput: string): boolean {
  // Monetary amounts: $500, $1.2M, $300k, etc.
  const monetaryRe = /\$[\d,]+(?:\.\d+)?(?:\s*[MBKT](?:illion|housand)?)?/gi;
  const spineMonetary = (spineText.match(monetaryRe) || []).map(m => m.toLowerCase().replace(/\s+/g, ""));
  const inputMonetary = (userInput.match(monetaryRe) || []).map(m => m.toLowerCase().replace(/\s+/g, ""));
  if (spineMonetary.some(m => !inputMonetary.includes(m))) return true;

  // Percentages: 72%, 12.5 percent, etc.
  const pctRe = /\b\d+(?:\.\d+)?\s*(?:percent|%)/gi;
  const spinePct = (spineText.match(pctRe) || []).map(m => m.toLowerCase().replace(/\s+/g, ""));
  const inputPct = (userInput.match(pctRe) || []).map(m => m.toLowerCase().replace(/\s+/g, ""));
  if (spinePct.some(p => !inputPct.includes(p))) return true;

  // Direct quoted citations (10–80 chars) that cannot be found verbatim in the input.
  const quoteRe = /"([^"]{10,80})"/g;
  let m: RegExpExecArray | null;
  while ((m = quoteRe.exec(spineText)) !== null) {
    if (!userInput.includes(m[1])) return true;
  }

  // Named entities with organizational suffixes (e.g. "Boeing Corp.", "Tesla Inc.", "Acme LLC").
  const orgSuffixRe = /\b([A-Z][a-zA-Z]{2,}(?:\s+[A-Z][a-zA-Z]{2,})?)\s+(?:Inc|LLC|Corp|Ltd|Co|GmbH|AG|PLC|SA)\.?\b/g;
  const inputLower = userInput.toLowerCase();
  while ((m = orgSuffixRe.exec(spineText)) !== null) {
    const baseName = m[1].toLowerCase();
    if (!inputLower.includes(baseName)) return true;
  }

  // Single proper nouns introduced mid-sentence or at sentence starts, not in user input.
  // Checked using lookbehind (mid-sentence) and sentence-boundary anchors (sentence starts).
  // An allowlist of RESONANCE protocol and formal-English analytical vocabulary prevents
  // false positives on words like "Adversarial", "Epistemic", "Cognitive", etc.
  const ANALYSIS_WORD_ALLOWLIST = new Set([
    // RESONANCE Protocol technical terms
    "adversarial", "cognitive", "epistemic", "structural", "grounding", "constraint",
    "trajectory", "hypothesis", "simulation", "consequence", "uncertainty", "certification",
    "convergence", "hierarchy", "stability", "pressure", "verification", "mitigation",
    "probability", "sensitivity", "resilience", "volatility", "reversibility",
    "survivability", "intelligence", "adaptability", "credibility", "coherence",
    "completeness", "coverage", "integrity", "inference", "composite", "certainty",
    "deterministic", "probabilistic", "behavioral", "contextual", "systemic",
    // Risk and domain vocabulary
    "financial", "regulatory", "reputational", "operational", "strategic", "temporal",
    "technical", "political", "social", "environmental", "organizational",
    "institutional", "psychological", "cultural", "competitive", "contractual", "fiduciary",
    // Analysis and formal-English vocabulary
    "analysis", "assessment", "evaluation", "conclusion", "framework", "strategy",
    "approach", "mechanism", "principle", "category", "consideration", "condition",
    "position", "direction", "tension", "conflict", "alignment", "pattern", "factor",
    "domain", "target", "impact", "decision", "evidence", "criteria", "threshold",
    "boundary", "variable", "outcome", "insight", "observation", "perspective",
    "limitation", "assumption", "dependency", "vulnerability", "exposure", "capability",
    "capacity", "awareness", "commitment", "compliance",
    // Common analysis nouns (5+ chars) that may be capitalized at sentence starts
    "concern", "challenge", "failure", "problem", "barrier", "obstacle", "signal",
    "finding", "system", "scenario", "pathway", "source", "context", "structure",
    "solution", "objective", "alternative", "option", "choice", "crisis", "burden",
    "threat", "scope", "issue", "force", "phase", "layer", "model", "basis",
    // Quality and severity descriptors
    "critical", "essential", "fundamental", "significant", "substantial", "moderate",
    "minimal", "severe", "extreme", "imminent", "persistent", "chronic", "primary",
    "secondary", "tertiary", "elevated", "sustained", "constrained", "misaligned",
    "compromised", "adaptive", "causal", "irreversible", "reversible",
    "identified", "indicated", "confirmed", "unconfirmed", "detected", "reveals",
    "emerges", "persists", "remains", "exists", "appears", "suggests", "indicates",
    // Common formal-English words that may be capitalized in analytical prose
    "specific", "particular", "general", "overall", "current", "existing", "potential",
    "possible", "expected", "actual", "effective", "relevant", "appropriate", "sufficient",
    "necessary", "insufficient", "inadequate", "excessive", "optimal", "viable",
    "feasible", "practical", "successful", "dominant", "underlying", "converging",
    "limited", "reduced", "increased", "heightened", "mitigated", "resolved",
  ]);

  const midSentenceCapRe2 = /(?<=[a-z])\s+([A-Z][a-zA-Z]{4,})\b/g;
  while ((m = midSentenceCapRe2.exec(spineText)) !== null) {
    const word = m[1].toLowerCase();
    if (!ANALYSIS_WORD_ALLOWLIST.has(word) && !inputLower.includes(word)) return true;
  }

  const sentenceStartCapRe = /(?:^|[.!?]\s+)([A-Z][a-zA-Z]{4,})\b/g;
  while ((m = sentenceStartCapRe.exec(spineText)) !== null) {
    const word = m[1].toLowerCase();
    if (!ANALYSIS_WORD_ALLOWLIST.has(word) && !inputLower.includes(word)) return true;
  }

  // Multi-word proper noun sequences: 2+ consecutive capitalized words (5+ chars each)
  // not present in user input. Common in fabricated named entities (people, orgs, places).
  // An allowlist of known RESONANCE analysis phrase pairs prevents false positives.
  const ANALYSIS_PHRASE_ALLOWLIST = new Set([
    "adversarial challenge", "adversarial pressure", "adversarial risk",
    "knowledge confidence", "knowledge gap", "knowledge base",
    "epistemic grounding", "epistemic uncertainty", "epistemic failure",
    "consequence simulation", "consequence mapping",
    "cognitive modeling", "cognitive failure", "cognitive load",
    "uncertainty mapping", "uncertainty threshold",
    "constraint hierarchy", "constraint violation",
    "decision convergence", "decision space", "decision reversal", "decision matrix",
    "structural integrity", "structural failure",
    "trust impact", "trust erosion",
    "evidence grounding", "evidence completeness", "evidence coverage",
    "semantic verification", "semantic coherence",
    "spine integrity", "phase output", "phase execution",
    "four layer", "layer enforcement",
    "composite confidence", "factual certainty",
    "inference stability", "inference failure",
    "contradiction pressure", "contradiction detected",
    "certification eligible", "certification failure",
    "adaptive intelligence", "adaptive routing",
    "temporal pressure", "temporal constraint",
    "regulatory risk", "regulatory constraint",
    "reputational risk", "reputational damage",
    "operational risk", "operational failure",
    "financial pressure", "financial risk",
    "strategic pressure", "strategic risk",
    "hypothesis generation", "hypothesis testing",
    "mitigation pathway", "mitigation strategy",
    "probability distribution", "probability threshold",
    "sensitivity analysis", "resilience threshold",
  ]);

  const multiCapRe = /\b([A-Z][a-zA-Z]{4,}(?: [A-Z][a-zA-Z]{4,})+)\b/g;
  while ((m = multiCapRe.exec(spineText)) !== null) {
    const seq = m[0].toLowerCase();
    if (!ANALYSIS_PHRASE_ALLOWLIST.has(seq) && !inputLower.includes(seq)) return true;
  }

  return false;
}

export function validateSpineIntegrity(
  spineText: string,
  userInput: string,
  priorPhaseConclusions: string[],
  enforceEntityGrounding: boolean = false,
  phaseGroundingMode: PhaseGroundingMode = "mixed",
): SpineIntegrityResult {
  // enforceEntityGrounding=true is the legacy strict-enforcement flag (evidence phases).
  // phaseGroundingMode="strict_evidence" has the same effect and is the preferred API.
  // Either indicator activates strict enforcement; both are checked below via effectiveMode.
  const effectiveMode: PhaseGroundingMode = enforceEntityGrounding ? "strict_evidence" : phaseGroundingMode;

  const trust_impact: string[] = [];
  
  const spineEntities = extractEntities(spineText);
  const inputEntities = extractEntities(userInput);
  
  let entityOverlapRatio = 0;
  if (inputEntities.size > 0 && spineEntities.size > 0) {
    let matched = 0;
    for (const entity of inputEntities) {
      // BUG-35: Exact-string matching on lowercase tokens misses common morphological
      // variants (plurals, common suffixes) — e.g. input "bond" vs spine "bonds", or
      // input "treasury" vs spine "treasuries". Add simple singular/plural variant checks
      // to prevent false grounding failures on semantically-equivalent forms.
      const hasExact = spineEntities.has(entity);
      const hasPlural = !hasExact && spineEntities.has(entity + "s");
      const hasSingular = !hasExact && !hasPlural && entity.endsWith("s") && entity.length > 4 && spineEntities.has(entity.slice(0, -1));
      if (hasExact || hasPlural || hasSingular) matched++;
    }
    entityOverlapRatio = inputEntities.size > 0 ? matched / inputEntities.size : 0;
  } else if (spineEntities.size === 0) {
    entityOverlapRatio = 0;
  } else {
    entityOverlapRatio = 1;
  }
  
  // Task #1397: raised from 4 → 8. Medium-length conceptual prompts (e.g. "A founder:
  // Burn $120k/month with 8 months runway...") extract 6–8 content tokens that fully
  // represent the user's semantic space. A 10% entity-overlap threshold is inappropriate
  // for such inputs; bypass grounding enforcement for short/medium inputs.
  const shortInputBypass = inputEntities.size <= 8;
  // Reasoning/analytical phases (e.g. legal risk, reputational analysis, market positioning,
  // life-decision analysis) naturally synthesize at a higher abstraction level than the user's
  // literal words. If the spine is substantive (≥SUBSTANTIVE_SPINE_MIN_ENTITIES distinct
  // concept entities), the phase clearly produced real content — vocabulary divergence is
  // expected and correct, not a quality failure.
  // This bypass is DISABLED for evidence/factual phases (effectiveMode="strict_evidence") because
  // those phases must reference user-domain entities and zero overlap is a genuine failure.
  const spineIsSubstantive = effectiveMode !== "strict_evidence" && spineEntities.size >= SUBSTANTIVE_SPINE_MIN_ENTITIES;
  const entityGroundingPassed = shortInputBypass || spineIsSubstantive || entityOverlapRatio >= SPINE_GROUNDING_ENFORCEMENT_THRESHOLD;
  if (!entityGroundingPassed) {
    trust_impact.push(`spine_entity_grounding_failed: overlap=${(entityOverlapRatio * 100).toFixed(1)}%`);
  }
  
  let contradictionDetected = false;
  if (priorPhaseConclusions.length > 0) {
    for (const conclusion of priorPhaseConclusions) {
      const contradictionPatterns = [
        { affirm: /\b(strongly recommend|clearly the best|should definitely)\b/i, negate: /\b(not recommended|should avoid|inadvisable)\b/i },
        { affirm: /\b(high risk|risky|dangerous)\b/i, negate: /\b(low risk|minimal risk|safe)\b/i },
      ];
      for (const pattern of contradictionPatterns) {
        if (pattern.affirm.test(conclusion) && pattern.negate.test(spineText)) {
          contradictionDetected = true;
          trust_impact.push("spine_contradicts_prior_conclusion");
          break;
        }
        if (pattern.negate.test(conclusion) && pattern.affirm.test(spineText)) {
          contradictionDetected = true;
          trust_impact.push("spine_contradicts_prior_conclusion");
          break;
        }
      }
      if (contradictionDetected) break;
    }
  }
  
  const passed = entityGroundingPassed && !contradictionDetected;

  // Soft-demote: grounding failure is caused by abstraction-distance vocabulary divergence
  // (expected on reasoning/synthesis phases), not by concrete fabricated specifics.
  // Conditions:
  //   - grounding failed (entity overlap below threshold AND spine not substantive)
  //   - NOT a strict-evidence phase (those must reference user-domain entities)
  //   - no contradiction with prior conclusions
  //   - no unsupported concrete entities (monetary amounts, statistics, quoted citations)
  //   - spine text is non-empty (truly empty/silent spine cannot be soft-demoted)
  // Zero entity overlap IS allowed under this path — abstract phases (phase_1–3, phase_6)
  // and ethics phases operate at a conceptual/normative level that does not repeat the
  // user's literal vocabulary. Normative vocabulary ("harm", "fairness", "obligation")
  // may fall below the extraction threshold; a non-empty spine text is sufficient signal.
  // Task #1397: removed spineEntities.size > 0 guard; replaced with spineText.trim().length > 0
  // so that ethics phases with zero extractable entities (pure normative vocabulary)
  // yield "degraded" rather than "fail".
  const hasUnsupportedConcretes = detectUnsupportedConcreteEntities(spineText, userInput);
  const groundingSoftDemote =
    !entityGroundingPassed &&
    effectiveMode !== "strict_evidence" &&
    !contradictionDetected &&
    !hasUnsupportedConcretes &&
    spineText.trim().length > 0;

  if (groundingSoftDemote) {
    trust_impact.push(`spine_grounding_soft_demote: overlap=${(entityOverlapRatio * 100).toFixed(1)}% (abstraction-distance — advisory only, not blocking)`);
  }

  let enforcement_verdict: "pass" | "degraded" | "fail";
  if (passed) {
    enforcement_verdict = "pass";
  } else if (entityGroundingPassed && contradictionDetected) {
    // Grounding passed but spine contradicts a prior conclusion — enforcing degraded.
    enforcement_verdict = "degraded";
  } else if (groundingSoftDemote) {
    // Grounding failure caused by abstraction-distance on a non-evidence route.
    // No concrete fabrication detected; demote to degraded so enforcement gate logs an
    // advisory warning but does not block state merge on REQUIRED phases.
    enforcement_verdict = "degraded";
  } else {
    // Hard fail: evidence phase with zero overlap, concrete fabrication detected,
    // or silent (zero-entity) spine on any phase.
    enforcement_verdict = "fail";
  }

  return {
    passed,
    entityGroundingPassed,
    entityOverlapRatio,
    contradictionDetected,
    enforcement_verdict,
    trust_impact,
  };
}

function extractEntities(text: string): Set<string> {
  const entities = new Set<string>();
  const words = text.toLowerCase().replace(/[^a-z0-9\s'-]/g, " ").split(/\s+/).filter(w => w.length > 3);
  const stopWords = new Set([
    "this", "that", "with", "from", "have", "been", "were", "will", "would", "could",
    "should", "there", "their", "about", "which", "when", "what", "where", "they",
    "than", "then", "also", "into", "more", "some", "such", "only", "other", "very",
    "just", "because", "most", "does", "each", "both", "these", "those", "being",
    "between", "after", "before", "while", "during", "through", "under", "over",
    "against", "above", "below", "however", "although", "analysis", "assessment",
    "evaluation", "conclusion", "summary", "finding", "result", "section", "phase",
    "output", "input", "data", "information", "note", "based",
  ]);
  for (const w of words) {
    if (!stopWords.has(w) && !/^\d+$/.test(w)) {
      entities.add(w);
    }
  }
  return entities;
}

const PREAMBLE_SENTENCE_PATTERNS = [
  /^this\s+(phase|section|step|analysis|process|approach|component|module)\b/i,
  /^in\s+order\s+to\b/i,
  /^the\s+purpose\s+of\b/i,
  /^the\s+(goal|objective|aim|intent|intention)\s+of\b/i,
  /^this\s+is\s+(designed|intended|meant)\s+to\b/i,
  /^in\s+this\s+(section|phase|step|analysis)\b/i,
  /^as\s+(noted|described|explained|mentioned|stated)\s+(above|below|previously|earlier)?\b/i,
  /^the\s+following\s+(section|analysis|output|content)\b/i,
];

function isExplanationPreamble(sentence: string): boolean {
  return PREAMBLE_SENTENCE_PATTERNS.some(p => p.test(sentence.trim()));
}

function extractFirstSubstantiveSentence(text: string): string | null {
  const raw = text.trim();
  const sentenceRegex = /[^.!?]+[.!?]/g;
  let match: RegExpExecArray | null;
  while ((match = sentenceRegex.exec(raw)) !== null) {
    const sentence = match[0].trim();
    if (sentence.length > 10 && !isExplanationPreamble(sentence)) {
      return sentence;
    }
  }
  return null;
}

function extractFirstSentencePerSection(output: string): string {
  const sections = output.split(/^#{1,4}\s+.+$/m).filter(s => s.trim().length > 0);
  if (sections.length === 0) {
    const paragraphs = output.split(/\n\s*\n/).filter(p => p.trim().length > 20);
    return paragraphs.map(p => {
      const substantive = extractFirstSubstantiveSentence(p);
      if (substantive) return substantive;
      const sentenceMatch = p.trim().match(/^[^.!?]+[.!?]/);
      return sentenceMatch ? sentenceMatch[0].trim() : p.trim().slice(0, 200);
    }).slice(0, 10).join("\n\n");
  }
  return sections.map(section => {
    const trimmed = section.trim();
    const substantive = extractFirstSubstantiveSentence(trimmed);
    if (substantive) return substantive;
    const sentenceMatch = trimmed.match(/^[^.!?]+[.!?]/);
    return sentenceMatch ? sentenceMatch[0].trim() : trimmed.slice(0, 200);
  }).slice(0, 10).join("\n\n");
}

export function computeSpineGrounding(sourceOutput: string, spineText: string): SpineGroundingResult {
  const sourceEntities = extractEntities(sourceOutput);
  const spineEntities = extractEntities(spineText);

  if (sourceEntities.size === 0 || spineEntities.size === 0) {
    return {
      score: 0,
      fallbackUsed: false,
      entityOverlapRatio: 0,
      sourceEntityCount: sourceEntities.size,
      spineEntityCount: spineEntities.size,
      matchedEntities: 0,
    };
  }

  let matched = 0;
  for (const entity of spineEntities) {
    if (sourceEntities.has(entity)) matched++;
  }

  const overlapRatio = matched / spineEntities.size;

  return {
    score: overlapRatio,
    fallbackUsed: false,
    entityOverlapRatio: overlapRatio,
    sourceEntityCount: sourceEntities.size,
    spineEntityCount: spineEntities.size,
    matchedEntities: matched,
  };
}

const GROUNDING_THRESHOLD = 0.15;

export function extractSpineFromOutput(
  phaseId: string,
  phaseName: string,
  output: string,
  validatorFailures: string[],
  priorPhaseIds: string[],
  userInput?: string
): RuntimeSpine {
  const candidateFindings = extractKeyFindings(output);
  const grounding = computeSpineGrounding(output, candidateFindings);

  let keyFindings: string;
  let groundingFallbackUsed = false;

  if (grounding.entityOverlapRatio < GROUNDING_THRESHOLD) {
    keyFindings = extractFirstSentencePerSection(output);
    groundingFallbackUsed = true;
    console.log(`[SPINE-GROUNDING] Phase ${phaseId}: Overlap ${(grounding.entityOverlapRatio * 100).toFixed(1)}% < ${GROUNDING_THRESHOLD * 100}% threshold — using first-sentence-per-section fallback`);
  } else {
    keyFindings = candidateFindings;
  }

  return {
    phaseId,
    phaseName,
    locks: extractLocks(output),
    keyFindings,
    reloadTriggers: deriveReloadTriggers(validatorFailures, output),
    mustConsult: priorPhaseIds,
    groundingScore: grounding.entityOverlapRatio,
    groundingFallbackUsed,
  };
}

function extractKeyFindings(output: string): string {
  const headingPattern = /^#{1,3}\s*(conclusion|verdict|key\s+finding|summary|assessment|finding|result|determination|risk\s+assessment|final\s+assessment|core\s+finding|primary\s+finding|analytical\s+verdict)s?\s*:?\s*$/im;

  const match = output.match(headingPattern);
  if (match && match.index !== undefined) {
    const afterHeading = output.slice(match.index + match[0].length).trim();
    const nextHeadingOffset = afterHeading.search(/^#{1,3}\s+\w/m);
    const content = nextHeadingOffset > 0
      ? afterHeading.slice(0, nextHeadingOffset)
      : afterHeading.slice(0, 3000);
    if (content.trim().length > 80) {
      return content.trim();
    }
  }

  const sectionFallback = extractFirstSentencePerSection(output);
  return sectionFallback && sectionFallback.trim().length > 0 ? sectionFallback : "";
}

function extractLocks(output: string): RuntimeSpine["locks"] {
  const locks: RuntimeSpine["locks"] = {};

  const toneMatch = output.match(/\b(G[1-9])\b/);
  if (toneMatch) locks.tonePrimary = toneMatch[1];

  const tierMatch = output.match(/\b(T[1-3]|Tier\s+[1-3])\b/i);
  if (tierMatch) locks.identityTier = tierMatch[1];

  const legalMatch = output.match(/\b(Green|Yellow|Orange|Red)\s+(tier|flag|level|rating|zone)/i);
  if (legalMatch) locks.legalTier = legalMatch[1];

  return locks;
}

function deriveReloadTriggers(validatorFailures: string[], output: string): string[] {
  const triggers: string[] = [];

  if (validatorFailures.length > 0) triggers.push("validation_failure");

  if (/\b(uncertain|unclear|ambiguous|cannot\s+determine|insufficient\s+information|unable\s+to\s+assess)\b/i.test(output)) {
    triggers.push("low_confidence");
  }

  if (/\b(contradiction|conflicts?\s+with|inconsistent\s+with|however\s+this\s+contradicts?)\b/i.test(output)) {
    triggers.push("potential_contradiction");
  }

  if (/\b(tone\s+shift|register\s+change|unexpected\s+tone|tone\s+drift)\b/i.test(output)) {
    triggers.push("tone_drift");
  }

  return triggers;
}

export function formatSpineForContext(spine: RuntimeSpine, index: number): string {
  const lockParts = Object.entries(spine.locks)
    .filter(([, v]) => v)
    .map(([k, v]) => `${k}=${v}`);

  const lines: string[] = [
    `--- Prior Analysis Block ${index + 1} [${spine.phaseName}] ---`,
  ];

  if (lockParts.length > 0) {
    lines.push(`LOCKS: ${lockParts.join(" | ")}`);
  }

  if (spine.reloadTriggers.length > 0) {
    lines.push(`SIGNALS: ${spine.reloadTriggers.join(", ")}`);
  }

  if (spine.groundingScore !== undefined && spine.groundingScore < 1.0) {
    lines.push(`ENTITY_OVERLAP: ${(spine.groundingScore * 100).toFixed(0)}%`);
  }

  lines.push("KEY FINDINGS:");
  lines.push(spine.keyFindings);
  lines.push("");

  return lines.join("\n");
}
