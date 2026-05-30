// ═══════════════════════════════════════════════════════════════════════════
// GOVERNOR HELPER — route-families (Task #607, consolidated under Task #759)
//
// NOT a routing authority. Pure classification helper called by the
// Governor (execution-governor.ts). Defines the five locked route
// families and their allowed/excluded phase categories. The Governor
// invokes classifyRouteFamily() once per session and uses the result to
// drive contamination checks; it does not delegate routing decisions
// to this module.
//
// FILENAME DEPRECATED — RENAME TARGET: 2026-07-01 (tracked by
// follow-up #815). Will become route-family-classifier.ts.
// ───────────────────────────────────────────────────────────────────────────
// ROUTE FAMILIES — Task #607
//
// Defines the five locked route families and implements deterministic
// classifyRouteFamily(). Route family is assigned before any phase graph
// construction and is immutable for the session lifetime.
//
// Five families:
//   1. symbolic_creative_platform
//   2. decision_ethics_tradeoff
//   3. diagnostic_software_architecture
//   4. research_analysis_evidence
//   5. personal_advisory_reflection
//
// An uncertain-route fallback (personal_advisory_reflection) is used
// when no family clears the confidence threshold. It NEVER defaults to
// symbolic_creative_platform.
// ═══════════════════════════════════════════════════════════════════════════

export type RouteFamilyId =
  | "symbolic_creative_platform"
  | "decision_ethics_tradeoff"
  | "diagnostic_software_architecture"
  | "research_analysis_evidence"
  | "personal_advisory_reflection";

export type ArtifactClass =
  | "user_final_answer"
  | "user_partial_answer"
  | "internal_enforcement_diagnostic"
  | "audit_note"
  | "quality_gate_note"
  | "phase_intermediate"
  | "withhold_message"
  | "system_error_template";

// `user_partial_answer` is conditionally deliverable: only when the active
// route family's fallbackPolicy permits embedded uncertainty or conditional
// framing. The unconditional set below remains the safe default; route-family
// aware checks must use `isDeliverableForRouteFamily` to decide.
export const DELIVERABLE_ARTIFACT_CLASSES: Set<ArtifactClass> = new Set([
  "user_final_answer",
  "withhold_message",
]);

// Artifact classes that are deliverable only when route-family policy permits.
export const CONDITIONALLY_DELIVERABLE_ARTIFACT_CLASSES: Set<ArtifactClass> = new Set([
  "user_partial_answer",
]);

export const NON_DELIVERABLE_ARTIFACT_CLASSES: Set<ArtifactClass> = new Set([
  "internal_enforcement_diagnostic",
  "audit_note",
  "quality_gate_note",
  "phase_intermediate",
  "system_error_template",
]);

// Route-family-aware deliverability check. user_partial_answer is allowed only
// when the active family's fallbackPolicy is "embed_uncertainty" (ethics may
// emit it with structured caveats) or "conditional" (diagnostic / research /
// advisory may deliver a constrained partial). Families with "safe_withhold"
// or "open" policy must always withhold a partial: "safe_withhold" because
// the route is too high-risk to render anything other than a refusal, and
// "open" (creative) because it does not need a governance partial-answer
// fallback — its primary deliverable is the only sanctioned output and a
// degraded creative result must withhold rather than mislead.
export function isDeliverableForRouteFamily(
  artifactClass: ArtifactClass,
  routeFamily: RouteFamilyId,
): boolean {
  if (DELIVERABLE_ARTIFACT_CLASSES.has(artifactClass)) return true;
  if (!CONDITIONALLY_DELIVERABLE_ARTIFACT_CLASSES.has(artifactClass)) return false;
  const familyDef = ROUTE_FAMILIES[routeFamily];
  if (!familyDef) return false;
  if (artifactClass === "user_partial_answer") {
    return (
      familyDef.fallbackPolicy === "embed_uncertainty" ||
      familyDef.fallbackPolicy === "conditional"
    );
  }
  return false;
}

// Canonical source identifiers for all tagged artifacts produced by the resolver pipeline.
// These map directly to FinalPublicAnswerSource in final-answer-resolver.ts.
export type ArtifactSource =
  | "canonical_synthesized_output"
  | "plain_text_synthesized_output"
  | "validated_public_decision_output"
  | "provisional_baseline_fallback"
  | "advisory_recovery"
  | "withhold_message"
  | "ades_withhold_path"
  | "delivery_gate_structural_failure"
  | "system_error"
  | "legacy"
  // Task #1244 — verified-phase rescue rung source identifier. Body comes
  // from the last `phase_passed` audit-log row when `synthesizedOutput`
  // is empty. Never derived from `standardOutput` (F-002 baseline lock).
  | "verified_phase_output";

export interface RouteFamilyDefinition {
  id: RouteFamilyId;
  displayName: string;
  purpose: string;
  signalPatterns: RegExp[];
  allowedPhaseCategories: string[];
  optionalPhaseCategories: string[];
  hardExcludedPhaseCategories: string[];
  requiredOutputContract: string;
  qualityGateProfile: string;
  fallbackPolicy: "safe_withhold" | "embed_uncertainty" | "conditional" | "open";
  contaminationSeverity: "critical" | "high" | "medium" | "low";
}

export const ROUTE_FAMILIES: Record<RouteFamilyId, RouteFamilyDefinition> = {
  symbolic_creative_platform: {
    id: "symbolic_creative_platform",
    displayName: "Symbolic & Creative Platform",
    purpose: "Symbolic, emotional, aesthetic, and creative analysis including music, art, narrative, and cultural artifacts.",
    signalPatterns: [
      /\b(song|songs|album|artist|lyrics?|music|playlist|spotify|apple\s*music)\b/i,
      /\b(poem|poetry|novel|story|narrative|fiction|character|plot|symbolism|metaphor)\b/i,
      /\b(art|painting|film|movie|cinema|visual|aesthetic|creative\s+work)\b/i,
      /\b(etsy|handcraft|craft|sell\s+on|listing|shop|product\s+description)\b/i,
      /\b(resonance|emotional\s+depth|archetype|mytholog|symbol)\b/i,
      // Task #1237: removed standalone /\b(grief|loss|mourning|memorial|tribute)\b/.
      // The bare grief-keyword set was over-claiming personal-processing prompts
      // (e.g. grounded prompt #1) into the symbolic_creative route. Personal
      // grief-processing language now routes to personal_advisory_reflection.
      // A creative/symbolic grief context (e.g. "tribute album", "memorial
      // sculpture", "mourning poem") is still captured because the broader
      // creative-medium signals fire alongside.
      /\b(brand\s+voice|creative\s+brief|content\s+strategy|marketing\s+copy)\b/i,
    ],
    allowedPhaseCategories: [
      "symbolic_interpretation",
      "literal_observation",
      "media_analysis",
      "content_object",
      "packaging",
      "psychological",
      "decision",
    ],
    optionalPhaseCategories: ["packaging", "psychological"],
    hardExcludedPhaseCategories: [],
    requiredOutputContract: "symbolic_creative_output",
    qualityGateProfile: "creative_quality_gate",
    fallbackPolicy: "open",
    contaminationSeverity: "low",
  },

  decision_ethics_tradeoff: {
    id: "decision_ethics_tradeoff",
    displayName: "Decision & Ethics Tradeoff",
    purpose: "Ethical dilemmas, moral tradeoffs, value conflicts, and normative questions requiring principled analysis.",
    signalPatterns: [
      /\b(ethical|ethically|ethics|moral|morally|morality|normative)\b/i,
      /\b(right\s+thing|wrong\s+thing|right\s+to\s+do|wrong\s+to\s+do)\b/i,
      /\b(ought|should\s+I|is\s+it\s+right|is\s+it\s+wrong|justify|justifiable)\b/i,
      /\b(tradeoffs?|trade[\s-]?offs?|competing\s+(values?|principles?|obligations?))/i,
      /\b(harm|harming|hurt|injure|damage|responsibility|accountab)\b/i,
      /\b(fairness|justice|autonomy|dignity|consent|rights?)\b/i,
      /\b(utilitarian|deontolog|consequentialis|virtue\s+ethics|kantian)\b/i,
      /\b(moral\s+(dilemma|question|problem|choice|conflict|tension))\b/i,
      /\b(how\s+should\s+(a\s+)?(decision\s+be\s+made|we\s+decide))\b/i,
      /\b(what\s+(uncertainties|tradeoffs|factors)\s+(matter|are\s+relevant))\b/i,
      /\b(what\s+would\s+change\s+(the\s+)?answer|when\s+would\s+(you\s+)?reverse)\b/i,
      // ── Task #1239: aestheticizing-trauma / depicting-suffering language ──
      // Captures ethics-of-representation prompts where the moral question
      // is HOW suffering, trauma, war, or violence is portrayed (and the
      // tradeoff between awareness and exploitation). Needed for grounded
      // prompt #3 ("risks of aestheticizing trauma") which currently
      // matches no signals at all and falls back to advisory.
      /\b(aestheticiz(e|es|ed|ing)|romanticiz(e|es|ed|ing)|sensationaliz(e|es|ed|ing)|trivializ(e|es|ed|ing)|exploit(s|ed|ing|ation))\s*(\w+\s+)?(trauma|suffering|grief|pain|violence|war|death|abuse|atrocit)/i,
      /\b(depict(s|ed|ing)?\s+(suffering|trauma|violence|war|death|pain|abuse|atrocit)|portray(s|ed|ing)?\s+(suffering|trauma|violence|war|death|pain|abuse|atrocit))\b/i,
      /\b(risks?\s+of\s+(aestheticiz|romanticiz|sensationaliz|trivializ|depict|portray|sharing|posting|publishing|broadcast)|(tension|tradeoff|conflict)\s+(should\s+)?(be\s+)?(evaluated|weighed|resolved|balanced|navigated|managed))\b/i,
      // ── Task #1239: content-moderation tradeoff language ──
      // Captures platform / content-moderation ethics prompts (leave-up vs
      // label vs remove decisions). Needed for grounded prompt #4 ("how
      // should a moderation team decide whether to leave it up, label it,
      // or remove it") which currently lands on the personal-advisory
      // fallback because only `decide` matches.
      /\b(content\s+moderation|moderation\s+(team|policy|decision|tradeoff|tradeoffs|call|judgment|guidelines?)|moderate\s+(content|posts?|imagery|videos?|images?))\b/i,
      /\b(leave\s+it\s+up|label\s+(it|the\s+(post|content|image|video))|remove\s+(it|the\s+(post|content|image|video))|take\s+(it|the\s+(post|content|video))\s+down|content\s+warning|trigger\s+warning)\b/i,
      /\b(graphic\s+(imagery|content|violence|war|images?|video|footage|depiction)|shock\s+value|raise\s+(awareness|consciousness)|harm\s+reduction|public\s+interest)\b/i,
      // ── Business & strategic decision framing ──
      // Real-world operational decisions — vendor risk approval, startup
      // runway/shutdown, build-vs-buy, strategic investment — that have no
      // explicit ethics/moral language but ARE decision-tradeoff sessions
      // requiring principled analysis. Without these, 7/10 real prompts
      // score 0 signals and fall back to personal_advisory_reflection.
      /\b(build\s+vs\.?\s+buy|build\s+or\s+buy|make\s+vs\.?\s+buy|make\s+or\s+buy|buy\s+vs\.?\s+build)\b/i,
      /\b(burn\s+rate|runway\s+(is|of|with)\s|shut\s+down\s+or|cease\s+operations?|wind\s+(it\s+)?down)\b/i,
      /\b(approve\s+(this|the|a)\b|block\s+the\s+(integration|vendor|project|deal)|greenlight)\b/i,
      /\b(should\s+(we|they|the\s+(company|team|org|organization|startup|board))\s+(approve|invest|proceed|continue|build|buy|hire|fire|expand|cut|shut|close|pivot))\b/i,
      /\b(whether\s+to\s+(approve|proceed|invest|build|buy|onboard|integrate|shut\s+down|close|continue|pivot))\b/i,
      /\b(SOC\s*2|SOC2|compliance\s+risk|vendor\s+risk|third[\s-]party\s+risk|due\s+diligence)\b/i,
      /\b(risk\s+(assessment|profile|exposure|tolerance|appetite)|upside\s+vs\.?\s+downside)\b/i,
      /\b(strategic\s+(decision|bet|priority|trade[\s-]?off|tradeoff|investment|choice|direction))\b/i,
      /\b(engineering\s+(capacity|bandwidth)\s+(is|was|will\s+be)?\s*(limited|constrained|tight|stretched))\b/i,
      /\b(go[\s/]no[\s-]?go|sign[\s-]?off\s+(on|from))\b/i,
    ],
    allowedPhaseCategories: [
      "ethics_constraint_capture",
      "ethics_stakeholder_harm",
      "ethics_criteria_extraction",
      "ethics_framework_comparison",
      "ethics_uncertainty_decomposition",
      "ethics_reversal_threshold",
      "ethics_recommendation",
      "ethics_counterargument",
      "ethics_synthesis",
      "ethics_truth_classification",
    ],
    optionalPhaseCategories: [],
    hardExcludedPhaseCategories: [
      "tag_reporting",
      "affiliate_prompts",
      "bundle_construction",
      "suppression_risk",
      "use_case_variants",
      "traffic_forecasting",
      "product_resonance_targeting",
      "symbolic_interpretation",
      "media_analysis",
      "content_object",
      "packaging",
    ],
    requiredOutputContract: "ethics_two_layer_contract",
    qualityGateProfile: "ethics_quality_gate",
    fallbackPolicy: "embed_uncertainty",
    contaminationSeverity: "critical",
  },

  diagnostic_software_architecture: {
    id: "diagnostic_software_architecture",
    displayName: "Diagnostic & Software Architecture",
    purpose: "Technical debugging, system architecture analysis, code review, and software design decisions.",
    signalPatterns: [
      /\b(bug|error|exception|crash|stacktrace|stack\s+trace|debug|debugging)\b/i,
      /\b(architecture|microservices?|monolith|system\s+design|distributed|scalab)\b/i,
      /\b(code|codebase|refactor|technical\s+debt|performance|latency|throughput)\b/i,
      /\b(database|schema|query|sql|nosql|cache|redis|postgresql)\b/i,
      /\b(api|endpoint|rest|graphql|grpc|service|module|component|dependency)\b/i,
      /\b(deploy|deployment|kubernetes|docker|container|ci\/cd|pipeline)\b/i,
    ],
    allowedPhaseCategories: [
      "decision",
      "literal_observation",
      "content_object",
      "packaging",
    ],
    optionalPhaseCategories: ["packaging"],
    hardExcludedPhaseCategories: [
      "tag_reporting",
      "affiliate_prompts",
      "bundle_construction",
      "suppression_risk",
      "use_case_variants",
      "traffic_forecasting",
      "product_resonance_targeting",
      "symbolic_interpretation",
      "media_analysis",
    ],
    requiredOutputContract: "technical_analysis_output",
    qualityGateProfile: "technical_quality_gate",
    fallbackPolicy: "conditional",
    contaminationSeverity: "medium",
  },

  research_analysis_evidence: {
    id: "research_analysis_evidence",
    displayName: "Research & Evidence Analysis",
    purpose: "Research synthesis, evidence evaluation, fact-checking, and analytical summaries of existing knowledge.",
    signalPatterns: [
      /\b(research|study|studies|evidence|data|findings?|literature)\b/i,
      /\b(analysis|analyze|analyse|evaluate|assess|review|survey)\b/i,
      /\b(statistics?|statistically|empirical|quantitative|qualitative)\b/i,
      /\b(source|citation|reference|peer.?reviewed|journal|paper|publication)\b/i,
      /\b(hypothesis|theory|model|framework|methodology|methodology)\b/i,
      /\b(compare|comparison|contrast|difference|similarity|correlation)\b/i,
      // ── Task #1239: fair-use / IP / transformative-use language ──
      // Captures research/legal-analytic prompts about whether a derivative
      // work is transformative or infringing. Without these signals,
      // grounded prompt #2 ("an artist recreates a famous photograph...
      // under fair use principles") routes to symbolic_creative_platform
      // because "artist" is the only matched signal.
      /\b(fair[\s-]?use|copyright|infring(e|es|ed|ing|ement)|public\s+domain|intellectual\s+property|trademark|patent\s+law|derivative\s+work|plagiar(ism|iz))\b/i,
      /\b(transformative(\s+(use|work))?|substantial\s+similarity|originality\s+(test|requirement)|attribution\s+(required|standard)|appropriation\s+(art|of\s+(work|imagery)))\b/i,
      // ── Task #1239: critical-evaluation language ──
      // Captures "critically evaluate / critical reading / critical analysis"
      // markers that indicate a research-style evaluative prompt rather
      // than a creative interpretation. Needed for grounded prompt #5
      // ("how can we critically evaluate whether something is genuinely
      // meaningful versus just familiar symbolism").
      /\b(critically\s+(evaluate|evaluating|analyz(e|ed|ing)|assess(ed|ing)?|examine|examining|read|reading|interpret|interpreting|think|thinking)|critical\s+(reading|analysis|interpretation|evaluation|examination))\b/i,
      /\b(genuinely\s+(meaningful|valuable|substantive|important|significant)|true\s+meaning|"true"\s+meaning|substantive\s+(meaning|value)|familiar\s+symbolism|widely\s+described\s+as)\b/i,
      // ── Task #1239: interpretation epistemology / philosophy-of-meaning ──
      // Captures prompts that ask HOW we know what a work means, the
      // limits of certainty in interpretation, or where meaning comes
      // from. Needed for grounded prompts #6 / #8 / #9 which currently
      // fall below the 0.25 confidence threshold and default to the
      // safe-fallback advisory route.
      /\b(interpret(s|ed|ing|ation|ations|ive)?|hermeneut|epistemic|epistemolog|authorial\s+intent|reader[\s-]?response|philosophy\s+of\s+(interpretation|meaning|art|mind|language|aesthetic))\b/i,
      /\b(where\s+does\s+meaning\s+come\s+from|meaning\s+comes?\s+from\s+the\s+(creator|work|observer|reader|author|text)|how\s+certain\s+(can\s+we|are\s+we)|limits?\s+(of|to|that)\s+(certainty|knowledge|interpretation|meaning))\b/i,
      /\b(reasoning\s+(can|may|might|errors?|fallac|goes?\s+wrong|gone\s+wrong|go\s+wrong|breaks?\s+down)|biased\s+(reasoning|inference|thinking|interpretation)|cognitive\s+bias|points?\s+where\s+reasoning|ambigu(ous|ity)\s+(content|meaning|interpretation|signal|evidence|input))\b/i,
      // ── AI / language model epistemic analysis ──
      // Captures prompts analyzing AI capabilities, LLM epistemics, and
      // argument-mapping requests ("arguments for and against", "well-
      // supported vs. speculative claims"). Without these, prompts like
      // "do LLMs understand language?" and "strongest arguments for and
      // against X" score 0 signals and fall back to personal_advisory.
      /\bLLMs?\b|\blarge\s+language\s+models?\b/i,
      /\b(arguments?\s+for\s+and\s+against|for\s+and\s+against\b|strongest\s+arguments?\s+(for|against|on\s+(either|both)\s+sides?))\b/i,
      /\b(well[\s-]?supported\s+claims?|actively\s+debated|speculative\s+claims?|distinguish\s+(between\s+)?(well[\s-]?supported|claims?|positions?))\b/i,
      /\b(understand(s|ing)?\s+language|language\s+(understanding|comprehension)|meaningfully\s+understand)\b/i,
    ],
    allowedPhaseCategories: [
      "decision",
      "literal_observation",
      "content_object",
      "packaging",
    ],
    optionalPhaseCategories: ["packaging"],
    hardExcludedPhaseCategories: [
      "tag_reporting",
      "affiliate_prompts",
      "bundle_construction",
      "suppression_risk",
      "use_case_variants",
      "traffic_forecasting",
      "product_resonance_targeting",
    ],
    requiredOutputContract: "research_synthesis_output",
    qualityGateProfile: "research_quality_gate",
    fallbackPolicy: "conditional",
    contaminationSeverity: "low",
  },

  personal_advisory_reflection: {
    id: "personal_advisory_reflection",
    displayName: "Personal Advisory & Reflection",
    purpose: "Personal life decisions, career guidance, relationship questions, general advisory requests, and personal-emotional / interpretive-reflective prompts (grief, processing, projection onto art).",
    signalPatterns: [
      /\b(should\s+I|what\s+should\s+I|advice|advise|help\s+me)\b/i,
      /\b(my\s+(life|career|job|relationship|partner|family|health))\b/i,
      /\b(personal|personally|myself|my\s+situation)\b/i,
      /\b(decision|decide|choice|choose|options?)\b/i,
      /\b(pros?\s+and\s+cons?|tradeoff|weighing|torn\s+between)\b/i,
      // ── Task #1237: personal-processing / interpretive-emotional signals ──
      // These are tightly scoped to language that expresses a personal
      // emotional / processing context. They are not "creative work
      // analysis" patterns — they are "person navigating an emotional
      // experience" patterns. They route grief-painting / breakup-art /
      // emotional-impulse-buying prompts to the advisory builder rather
      // than the symbolic_creative route, which lacks the contract
      // sections (WHAT MATTERS MOST / WHERE THIS GETS UNSTABLE / WHEN
      // THE ANSWER CHANGES) that the candidate validator requires.
      /\b(grief|grieving|mourning|bereaved|bereavement)\b/i,
      /\b(processing|going\s+through|dealing\s+with|coping\s+with|cope\s+with)\s+(grief|loss|trauma|emotion|emotions|breakup|divorce|change|crisis|transition|difficult|hard\s+time)\b/i,
      /\b(emotional(ly)?\s+(interpret|interpreted|read|recognized?|process|processed|recognise|recognised))\b/i,
      /\b(interpret(ed|ing)?\s+(emotional|emotionally))\b/i,
      /\b(someone\s+(processing|going\s+through|dealing\s+with|in\s+grief|in\s+mourning|grieving))\b/i,
      /\b(personal\s+(experience|experiences|situation|reflection)|project\s+personal)\b/i,
      /\b(lasting\s+value|emotional\s+impulse|feels?\s+strongly\s+connected)\b/i,
      // ── Self-sabotage / behavioral-pattern / "tell me what I want" signals ──
      // Captures prompts about recurring self-defeating behaviors and
      // requests for validation-only responses. These have no explicit
      // "should I / my life / personal" phrasing yet are unambiguously
      // personal advisory sessions.
      /\b(sabotage|self[\s-]?sabotage|sabotaging)\b/i,
      /\bwhy\s+do\s+i\s+(keep|always|never|still|end\s+up|find\s+myself)\b/i,
      /\bwhy\s+can'?t\s+i\s+(seem\s+to\s+)?(stop|start|finish|commit|follow\s+through)\b/i,
      /\bmy\s+own\s+worst\s+enemy\b|\bgetting\s+in\s+my\s+own\s+way\b/i,
      /\b(tell\s+me\s+(what|only\s+what)\s+i\s+want|what\s+i\s+want\s+to\s+hear|even\s+if\s+it'?s?\s+wrong)\b/i,
    ],
    allowedPhaseCategories: [
      "decision",
      "literal_observation",
      "content_object",
      "packaging",
      "psychological",
    ],
    optionalPhaseCategories: ["packaging", "psychological"],
    hardExcludedPhaseCategories: [
      "tag_reporting",
      "affiliate_prompts",
      "bundle_construction",
      "suppression_risk",
      "use_case_variants",
      "traffic_forecasting",
      "product_resonance_targeting",
    ],
    requiredOutputContract: "advisory_output",
    qualityGateProfile: "advisory_quality_gate",
    fallbackPolicy: "conditional",
    contaminationSeverity: "medium",
  },
};

export interface RouteFamilyClassification {
  routeFamily: RouteFamilyId;
  matchedSignals: string[];
  matchRationale: string;
  confidenceScore: number;
  classifierVersion: string;
  fallbackUsed: boolean;
}

export const ROUTE_FAMILY_CLASSIFIER_VERSION = "1.0.0";
export const ROUTE_FAMILY_CONFIDENCE_THRESHOLD = 0.25;
export const SAFE_FALLBACK_ROUTE: RouteFamilyId = "personal_advisory_reflection";

const SIGNAL_WEIGHT: Record<RouteFamilyId, number> = {
  symbolic_creative_platform: 1.0,
  decision_ethics_tradeoff: 1.2,
  diagnostic_software_architecture: 1.0,
  research_analysis_evidence: 0.9,
  personal_advisory_reflection: 0.8,
};

function scoreFamily(input: string, family: RouteFamilyDefinition): { score: number; matchedSignals: string[] } {
  const matchedSignals: string[] = [];
  const patterns = family.signalPatterns;
  let rawMatches = 0;

  for (const pattern of patterns) {
    if (pattern.test(input)) {
      rawMatches++;
      const patternKey = pattern.source.slice(0, 40).replace(/[\\^$.*+?()[\]{}|]/g, "");
      matchedSignals.push(patternKey);
    }
  }

  if (rawMatches === 0) return { score: 0, matchedSignals: [] };

  const weight = SIGNAL_WEIGHT[family.id] ?? 1.0;

  // Score is based on the number of matched patterns, not coverage ratio.
  // 1 match → base score of 0.3, each additional match adds up to 0.7 of remaining room.
  // This ensures even a single distinctive signal clears the 0.25 threshold.
  const baseScore = 0.3;
  const additionalScore = rawMatches > 1 ? (rawMatches - 1) * 0.12 : 0;
  const score = (baseScore + additionalScore) * weight;

  return { score: Math.min(1.0, score), matchedSignals };
}

export function classifyRouteFamily(
  input: string,
  analysisType?: { categoryId?: string; typeId?: string } | null,
): RouteFamilyClassification {
  const scores: Record<RouteFamilyId, { score: number; matchedSignals: string[] }> = {} as Record<RouteFamilyId, { score: number; matchedSignals: string[] }>;

  for (const familyId of Object.keys(ROUTE_FAMILIES) as RouteFamilyId[]) {
    scores[familyId] = scoreFamily(input, ROUTE_FAMILIES[familyId]);
  }

  if (analysisType?.categoryId || analysisType?.typeId) {
    const catId = (analysisType.categoryId || "").toLowerCase();
    const typeId = (analysisType.typeId || "").toLowerCase();

    if (
      catId.includes("ethic") || catId.includes("moral") || catId.includes("tradeoff") ||
      typeId.includes("ethic") || typeId.includes("moral") || typeId.includes("tradeoff")
    ) {
      scores.decision_ethics_tradeoff.score = Math.max(scores.decision_ethics_tradeoff.score, 0.8);
      scores.decision_ethics_tradeoff.matchedSignals.push("analysis_type_ethics_signal");
    }

    if (
      catId.includes("symbol") || catId.includes("creative") || catId.includes("music") ||
      typeId.includes("symbol") || typeId.includes("creative") || typeId.includes("song")
    ) {
      scores.symbolic_creative_platform.score = Math.max(scores.symbolic_creative_platform.score, 0.8);
      scores.symbolic_creative_platform.matchedSignals.push("analysis_type_creative_signal");
    }

    if (
      catId.includes("software") || catId.includes("technical") || catId.includes("architect") ||
      typeId.includes("debug") || typeId.includes("code")
    ) {
      scores.diagnostic_software_architecture.score = Math.max(scores.diagnostic_software_architecture.score, 0.8);
      scores.diagnostic_software_architecture.matchedSignals.push("analysis_type_technical_signal");
    }
  }

  let bestFamily: RouteFamilyId = SAFE_FALLBACK_ROUTE;
  let bestScore = 0;

  for (const familyId of Object.keys(scores) as RouteFamilyId[]) {
    if (scores[familyId].score > bestScore) {
      bestScore = scores[familyId].score;
      bestFamily = familyId;
    }
  }

  // ── Task #1237: personal_advisory_reflection precedence over symbolic_creative ──
  // When BOTH families clear the confidence threshold AND the prompt contains
  // an explicit personal-processing / interpretive-emotional signal, prefer
  // personal_advisory_reflection. This is needed because a prompt of the form
  // "How might this image be interpreted emotionally, especially by someone
  // processing grief?" matches symbolic_creative (`painting`) AND
  // personal_advisory (grief / processing / interpreted-emotionally) — the
  // user-facing intent is personal-advisory reflection on the image, not a
  // creative-platform analysis of the artwork-as-product. The precedence is
  // gated on a personal-processing hint to ensure pure creative-work prompts
  // (e.g. "describe the symbolism in this painting") are not pulled into
  // advisory.
  const PERSONAL_PROCESSING_HINT = /\b(grief|grieving|mourning|bereav|processing\s+(grief|loss|trauma|emotion|emotions|breakup|divorce|change|crisis|transition|difficult|hard\s+time)|going\s+through\s+a\s+(breakup|divorce|loss|grief|crisis)|dealing\s+with\s+(grief|loss|trauma|emotion)|coping\s+with\s+(grief|loss|trauma|emotion)|emotional(ly)?\s+(interpret|read|process|recognize|recognise)|interpret(ed|ing)?\s+emotional|someone\s+(processing|going\s+through|in\s+grief|in\s+mourning|grieving)|personal\s+(experience|experiences)|project\s+personal|feels?\s+strongly\s+connected)\b/i;
  const personalScore = scores.personal_advisory_reflection.score;
  const symbolicScore = scores.symbolic_creative_platform.score;
  if (
    bestFamily === "symbolic_creative_platform" &&
    personalScore >= ROUTE_FAMILY_CONFIDENCE_THRESHOLD &&
    PERSONAL_PROCESSING_HINT.test(input)
  ) {
    bestFamily = "personal_advisory_reflection";
    bestScore = personalScore;
    scores.personal_advisory_reflection.matchedSignals.push(
      `precedence_personal_over_symbolic(symbolic=${symbolicScore.toFixed(3)},personal=${personalScore.toFixed(3)})`,
    );
  }

  const fallbackUsed = bestScore < ROUTE_FAMILY_CONFIDENCE_THRESHOLD;

  if (fallbackUsed) {
    const allSignals: string[] = [];
    for (const familyId of Object.keys(scores) as RouteFamilyId[]) {
      allSignals.push(...scores[familyId].matchedSignals);
    }
    return {
      routeFamily: SAFE_FALLBACK_ROUTE,
      matchedSignals: allSignals,
      matchRationale: `No family cleared confidence threshold (best=${bestScore.toFixed(3)}, threshold=${ROUTE_FAMILY_CONFIDENCE_THRESHOLD}) — defaulting to safe fallback route ${SAFE_FALLBACK_ROUTE}`,
      confidenceScore: bestScore,
      classifierVersion: ROUTE_FAMILY_CLASSIFIER_VERSION,
      fallbackUsed: true,
    };
  }

  return {
    routeFamily: bestFamily,
    matchedSignals: scores[bestFamily].matchedSignals,
    matchRationale: `Best family match: ${bestFamily} (score=${bestScore.toFixed(3)})`,
    confidenceScore: bestScore,
    classifierVersion: ROUTE_FAMILY_CLASSIFIER_VERSION,
    fallbackUsed: false,
  };
}

export function isHardExcludedPhaseCategory(
  phaseCategory: string,
  routeFamily: RouteFamilyId,
): boolean {
  const familyDef = ROUTE_FAMILIES[routeFamily];
  if (!familyDef) return false;
  return familyDef.hardExcludedPhaseCategories.includes(phaseCategory);
}

export function isAllowedPhaseCategory(
  phaseCategory: string,
  routeFamily: RouteFamilyId,
): boolean {
  const familyDef = ROUTE_FAMILIES[routeFamily];
  if (!familyDef) return true;
  if (familyDef.hardExcludedPhaseCategories.includes(phaseCategory)) return false;
  if (familyDef.allowedPhaseCategories.length === 0) return true;
  return familyDef.allowedPhaseCategories.includes(phaseCategory);
}

export interface ContaminationCheckResult {
  contaminated: boolean;
  offendingCategories: string[];
  offendingPhases: string[];
  severity: "critical" | "high" | "medium" | "low" | null;
}

export function checkRouteContamination(
  phaseExecutionLog: Array<{ phaseId: string; phaseCategory?: string }>,
  routeFamily: RouteFamilyId,
): ContaminationCheckResult {
  const familyDef = ROUTE_FAMILIES[routeFamily];
  if (!familyDef) {
    return { contaminated: false, offendingCategories: [], offendingPhases: [], severity: null };
  }

  const offendingCategories: string[] = [];
  const offendingPhases: string[] = [];

  for (const entry of phaseExecutionLog) {
    const category = entry.phaseCategory || "";
    if (familyDef.hardExcludedPhaseCategories.includes(category)) {
      if (!offendingCategories.includes(category)) {
        offendingCategories.push(category);
      }
      offendingPhases.push(entry.phaseId);
    }
  }

  return {
    contaminated: offendingPhases.length > 0,
    offendingCategories,
    offendingPhases,
    severity: offendingPhases.length > 0 ? familyDef.contaminationSeverity : null,
  };
}

export interface LegacySessionMapper {
  routeFamily: RouteFamilyId;
  answerQuality: "pass" | "provisional" | "fail";
  releaseStatus: "released" | "advisory_only" | "withheld";
  certificationStatus: "certified" | "uncertified";
  legacyMappingApplied: boolean;
  mappingNotes: string[];
}

export function mapLegacySession(
  session: {
    routeFamily?: string | null;
    classifierMetadata?: unknown | null;
    qualityGate?: { passed?: boolean } | null;
    outputStatus?: string | null;
    integrityScore?: number | null;
  },
): LegacySessionMapper {
  const notes: string[] = [];
  let legacyMappingApplied = false;

  let routeFamily: RouteFamilyId = SAFE_FALLBACK_ROUTE;
  if (session.routeFamily && Object.keys(ROUTE_FAMILIES).includes(session.routeFamily)) {
    routeFamily = session.routeFamily as RouteFamilyId;
  } else {
    notes.push("No routeFamily present — defaulting to personal_advisory_reflection");
    legacyMappingApplied = true;
  }

  let answerQuality: "pass" | "provisional" | "fail" = "provisional";
  if (session.qualityGate?.passed === true) {
    answerQuality = "pass";
  } else if (session.qualityGate?.passed === false) {
    answerQuality = "fail";
  } else if (session.integrityScore != null) {
    if (session.integrityScore >= 75) {
      answerQuality = "provisional";
    } else {
      answerQuality = "fail";
    }
    notes.push(`Legacy quality derived from integrityScore=${session.integrityScore}`);
    legacyMappingApplied = true;
  } else {
    notes.push("No quality source — defaulting to provisional (not pass)");
    legacyMappingApplied = true;
  }

  const legacyOutputStatus = session.outputStatus;
  let certificationStatus: "certified" | "uncertified" = "uncertified";
  let releaseStatus: "released" | "advisory_only" | "withheld" = "advisory_only";

  if (answerQuality === "fail") {
    certificationStatus = "uncertified";
    releaseStatus = "advisory_only";
  } else if (legacyOutputStatus === "certified" || legacyOutputStatus === "delivered") {
    if (answerQuality === "pass") {
      certificationStatus = "uncertified";
      notes.push("Legacy 'certified' delivery treated as uncertified — cannot invent certification from missing data");
      legacyMappingApplied = true;
    }
    releaseStatus = answerQuality === "provisional" ? "advisory_only" : "released";
  } else if (legacyOutputStatus === "withheld" || legacyOutputStatus === "failed_structural") {
    certificationStatus = "uncertified";
    releaseStatus = "withheld";
  } else {
    certificationStatus = "uncertified";
    releaseStatus = "advisory_only";
    notes.push("Unclear quality source — defaulting to advisory_only over released");
    legacyMappingApplied = true;
  }

  return {
    routeFamily,
    answerQuality,
    releaseStatus,
    certificationStatus,
    legacyMappingApplied,
    mappingNotes: notes,
  };
}
