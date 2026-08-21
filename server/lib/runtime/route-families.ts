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

// Type-only import (erased at compile time — no runtime import cycle) so the
// active-capability helper below can express the PhaseFamily reasoning layers
// each route capability brings. The PhaseFamily taxonomy is owned by
// decision-route-authority.ts.
import type { PhaseFamily } from "./decision-route-authority";
import type { SynthesisRouteFamily } from "@shared/synthesis-failure";

// Canonical route families — single source of truth is `SynthesisRouteFamily`
// in `shared/synthesis-failure.ts`. `RouteFamilyId` is the server-runtime-facing
// name and stays identical to the shared union by deriving from it rather than
// redeclaring the members. `ROUTE_FAMILIES` below is keyed by this type, so tsc
// enforces a definition for every family.
export type RouteFamilyId = SynthesisRouteFamily;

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
      // "symbolism" and "metaphor" are already captured by the pattern above
      // (poem|poetry|...symbolism|metaphor). This pattern adds the verb forms
      // (symbolize/symbolizes/symbolized/symbolizing/symbolization) that are NOT
      // covered by that pattern, so that prompts like "What does X symbolize?"
      // fire a symbolic_creative signal without double-counting "symbolism".
      /\b(resonance|emotional\s+depth|archetype|mytholog|symbol|symbolize[ds]?|symboliz(e|es|ing|ation))\b/i,
      // Task #1237: removed standalone /\b(grief|loss|mourning|memorial|tribute)\b/.
      // The bare grief-keyword set was over-claiming personal-processing prompts
      // (e.g. grounded prompt #1) into the symbolic_creative route. Personal
      // grief-processing language now routes to personal_advisory_reflection.
      // A creative/symbolic grief context (e.g. "tribute album", "memorial
      // sculpture", "mourning poem") is still captured because the broader
      // creative-medium signals fire alongside.
      /\b(brand\s+voice|creative\s+brief|content\s+strategy|marketing\s+copy)\b/i,
      // ── Task #1770: compound symbolize + music-entity signal ──
      // "symbolize/symbolism" alone can surface in research/philosophy prompts.
      // The compound pattern anchors it to a music/artist context so that
      // album-artist symbolism prompts correctly reach this route instead
      // of drifting to personal_advisory_reflection.
      /\b(symbolize[sd]?|symboliz(e|es|ing|ation)|symbolism|symbolic\s+(meaning|value|weight|resonance))\b.{0,120}\b(album|artist|record|track|song|band|musician|songwriter|discography)\b/i,
      /\b(album|artist|record|track|song|band|musician|songwriter|discography)\b.{0,120}\b(symbolize[sd]?|symboliz(e|es|ing|ation)|symbolism|symbolic\s+(meaning|value|weight|resonance))\b/i,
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
      /\b(ought|is\s+it\s+right|is\s+it\s+wrong|justify|justifiable)\b/i,
      /\b(tradeoffs?|trade[\s-]?offs?|competing\s+(values?|principles?|obligations?))/i,
      /\b(harm|harming|hurt|injure|damage|responsibility|accountab)\b/i,
      /\b(fairness|justice|autonomy|dignity|consent|rights)\b/i,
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
      // ── M&A / corporate acquisition signals (Task #1794) ──────────────────
      // P06-type prompts ("board is split, do we proceed with the $80M
      // acquisition?") score 0 across all families and fall back to
      // personal_advisory_reflection, triggering the A3 personal advisory gate
      // which demands "start today" / "WHEN THIS CHANGES" structures that don't
      // fit board-level strategic output. Patterns require explicit
      // corporate/deal scope — acquisition target, board authority, deal
      // closure, deal valuation, deal financing — to avoid consumer-product or
      // personal-finance contamination.
      /\b(acquir(e|es|ed|ing)\s+(a\s+)?(competitor|rival|company|business|startup|firm))\b/i,
      /\b(acquisition\s+of\s+(a\s+)?(competitor|rival|company|business|startup|firm)|acqui[\s-]?hire)\b/i,
      /\b(M\s*&\s*A\b|mergers?\s+and\s+acquisitions?|hostile\s+takeover|change\s+of\s+control)\b/i,
      /\b(board\s+(is\s+split|voted|approved|blocked|rejected|is\s+divided|has\s+(approved|blocked|rejected))|the\s+board\s+(split|divided))\b/i,
      /\b(deal\s+(closes?|closing|terms?|structure|falls?\s+through)|seller\s+walks?|close\s+the\s+deal|deal\s+price)\b/i,
      /\b(letter\s+of\s+intent\b|LOI\b|definitive\s+agreement|term\s+sheet)\b/i,
      /\b(\d+(\.\d+)?x\s+ARR|\d+(\.\d+)?x\s+(revenue|EBITDA)|revenue\s+multiple|EBITDA\s+multiple|acquisition\s+premium)\b/i,
      /\b(debt\s+(financing|to\s+fund|facility|raise|tranche)|raise\s+debt|leveraged?\s+(buyout|acquisition)|deal\s+financing)\b/i,
      // ── Career progression & personal-finance decision signals ──
      // Career setbacks and personal financial decisions that require
      // principled analysis (workplace fairness, financial tradeoffs,
      // debt/asset decisions) but contain no explicit ethical vocabulary.
      // Without these, car-01/car-02/car-03 score 0 decision_ethics signals
      // and fall back to LLM (stochastic).
      /\b(passed\s+over\s+(for\s+(a\s+)?)?promotion|overlooked\s+for\s+promotion|denied\s+(a\s+)?promotion|promotion\s+denied)\b/i,
      /\b(performance\s+reviews?|annual\s+(review|evaluation)|performance\s+rating|performance\s+evaluation)\b/i,
      /\b(financially\s+(irresponsible|reckless|precarious)|financial\s+(irresponsibility|recklessness))\b/i,
      /\$[\d,]+[kK]?\s*(in\s+)?(savings|emergency\s+fund)\b/i,
      /\b(student\s+(debt|loan|loans?))\b/i,
      /\b(down\s+payment)\b/i,
      // ── Competitor-contract / business-loyalty conflict signals ──────────────
      // Prompts where someone has been offered a contract to build for a
      // competitor, or is weighing whether to accelerate a rival's roadmap,
      // or is under financial pressure (runway) to take an ethically fraught
      // deal. These have no explicit ethics vocabulary but ARE principled
      // dilemmas requiring tradeoff analysis. Without these, biz-03-class
      // prompts score 0 decision_ethics signals and fall back to
      // personal_advisory_reflection, causing R6 field-projection failure.
      /\b(months?\s+of\s+runway|weeks?\s+of\s+runway|runway\s+left|running\s+out\s+of\s+runway)\b/i,
      /\b(build(?:ing)?\s+(?:a\s+|the\s+)?product\s+for\s+(?:a\s+)?(?:competitor|rival))\b/i,
      /\b((?:core|primary|main)\s+market|accelerate\s+(?:their|our|your|the)\s+(?:roadmap|timeline|product|development))\b/i,
      // ── Corporate financing / outside-investment decision signals (B-1 fix) ──
      // Founder-financing prompts ("should we take outside investment vs stay
      // bootstrapped?") have no personal-life markers but match the old broad
      // PERSONAL_RELATIONSHIP_CAREER_RX on "should I" / "I want". The narrower
      // PERSONAL_LIFE_CAREER_CONTEXT_RX no longer mis-routes them, so add
      // explicit corporate-financing signals here so they score positively for
      // decision_ethics_tradeoff instead of falling below ROUTE_FAMILY_CONFIDENCE_THRESHOLD.
      /\b(outside\s+investment|stay\s+bootstrapped|remain\s+bootstrapped|take\s+(outside\s+)?investment|raise\s+(?:outside\s+)?(?:capital|money|funding))\b/i,
      /\b(investor\s+(?:is\s+)?offering|term\s+sheet|give\s+up\s+equity|dilute\s+(?:our\s+)?ownership|seed\s+(?:round|funding)|series\s+[A-Z]\b)\b/i,
      /\b(venture[\s-]?backed|bootstrapped\s+vs|vs\.?\s+bootstrapped|remain\s+self[\s-]?funded|self[\s-]?funded\s+vs)\b/i,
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
    hardExcludedPhaseCategories: [],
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
    hardExcludedPhaseCategories: [],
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
      // ── Task #1770: cognitive performance / sleep / neuroscience research signals ──
      // "cognitive" + "performance" was false-positive firing software-architecture
      // signals via the bare /performance/ pattern. Anchoring these compound
      // patterns to research_analysis_evidence ensures sleep-performance and
      // neuroscience prompts score higher in this family than in
      // diagnostic_software_architecture.
      /\b(neuroscience|neuroscientific|neurological|neurocognitive|cognitive\s+(performance|function|functioning|impairment|decline|enhancement|load|processing|ability|health)|brain\s+(function|performance|health|activity|plasticity)|mental\s+(performance|function|acuity|clarity|sharpness))\b/i,
      /\b(sleep\s+(research|science|study|studies|quality|deprivation|optimization|patterns?|stages?|architecture|health|medicine|disorder|hygiene)|circadian\s+(rhythm|cycle|clock|disruption)|REM\s+sleep|deep\s+sleep|slow[\s-]wave\s+sleep|sleep[\s-]wake\s+cycle|sleep\s+and\s+(cognitive|memory|learning|performance|health))\b/i,
      /\b(psycholog(y|ical|ist)|psychiatr(y|ic|ist)|behavioral\s+science|behavioral\s+research|cognitive\s+science|cognitive\s+psychology|neuropsycholog)\b/i,
    ],
    allowedPhaseCategories: [
      "decision",
      "literal_observation",
      "content_object",
      "packaging",
    ],
    optionalPhaseCategories: ["packaging"],
    hardExcludedPhaseCategories: [],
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
      /\b(grief|grieve[sd]?|grieving|mourning|bereaved|bereavement)\b/i,
      /\b(alzheimer'?s?|dementia|memory\s+care|care\s+facility|nursing\s+home|assisted\s+living)\b/i,
      /\b(miscarriage|stillbirth|pregnancy\s+loss)\b/i,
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
      // ── Task #1770: consumer product purchase signals ──
      // "choose between X and Y" / "which should I buy" consumer framing
      // pattern-matched decision_ethics signals ("whether to buy") despite
      // being personal purchase decisions with no ethical/tradeoff dimension.
      // These compound patterns anchor consumer product comparisons firmly in
      // personal_advisory_reflection so they score above the decision family.
      /\b(which\s+(laptop|phone|smartphone|computer|tablet|device|headphones?|camera|tv|television|appliance|car|vehicle|model|brand)\s+should\s+I\s+(buy|get|choose|pick|go\s+with|purchase))\b/i,
      /\b(should\s+I\s+(buy|get|purchase)\s+(the\s+|a\s+)?(laptop|phone|smartphone|computer|tablet|device|headphones?|camera|MacBook|iPhone|iPad|Android|Galaxy|ThinkPad|Surface|Chromebook|Pixel))\b/i,
      /\b(MacBook|ThinkPad|Dell\s+XPS|Surface\s+Pro|Chromebook|Galaxy\s+S|Pixel\s+\d|iPhone\s+\d|iPad\s+(Pro|Air|mini))\b.{0,100}\b(should\s+I|which\s+(should|one)|recommend|better\s+for|help\s+me\s+(choose|decide|pick))\b/i,
      /\b(I'?m\s+(trying|looking)\s+to\s+(choose|decide|pick)\s+between|can'?t\s+decide\s+between|torn\s+between\s+(the\s+)?(\w+\s+){0,3}(and|or)\s+(the\s+)?(\w+\s+){0,3}(laptop|phone|computer|tablet|device|model))\b/i,
    ],
    allowedPhaseCategories: [
      "decision",
      "literal_observation",
      "content_object",
      "packaging",
      "psychological",
    ],
    optionalPhaseCategories: ["packaging", "psychological"],
    hardExcludedPhaseCategories: [],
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
  /** Score of the second-best family (0 when only one family matched). Used for ambiguity detection. */
  secondBestScore: number;
  /** True when the top-2 families scored within ROUTE_AMBIGUITY_MARGIN of each other — signals that
   *  the LLM classifier should be consulted even when the keyword winner cleared the fallback threshold. */
  isAmbiguous: boolean;
  /** Name of the override hint that was applied, if any. Non-null means a hardcoded hint overrode the
   *  raw keyword winner. Used by routes.ts shadow-mode: LLM is run in parallel and disagreements logged. */
  hintApplied: string | null;
  /** Task #2048: True when the input contains first-person personal framing + emotional/stakes signals.
   *  Set independently of routeFamily — useful for downstream injection gating even after PAR promotion. */
  hasPersonalStakes: boolean;
}

export const ROUTE_FAMILY_CLASSIFIER_VERSION = "1.5.0"; // Task #2762: narrowed ETHICS_LOW_CONFIDENCE override (B-1 fix) + corporate-financing signals
export const ROUTE_FAMILY_CONFIDENCE_THRESHOLD = 0.25;
/**
 * Task #1972 — LLM invocation threshold.
 *
 * When keyword confidence is below this value, or when the top-2 families are within
 * ROUTE_AMBIGUITY_MARGIN of each other, `classifyRouteFamilyWithLLM` is called in routes.ts.
 *
 * Threshold derivation from the canonical corpus (35-prompt grounded suite):
 *   1 keyword match → score 0.24–0.36 (varies by family weight)
 *   2 keyword matches → score 0.34–0.50
 *   3 keyword matches → score 0.54 (research, weight=0.9)
 *   4 keyword matches → score 0.66 (research, weight=0.9) / 0.79 (ethics, weight=1.2)
 *
 * At 0.65: any prompt with < 4 clear signal matches consults the LLM. This ensures that
 * single-word matches — which previously locked the route without LLM confirmation — go
 * through the LLM. The keyword result is kept only for unambiguous high-confidence hits.
 */
export const ROUTE_LLM_CONFIDENCE_THRESHOLD = 0.65;
/**
 * Maximum score gap between the top-2 families that is still considered "ambiguous".
 * When bestScore - secondBestScore < this value, the LLM is consulted even if bestScore
 * clears ROUTE_LLM_CONFIDENCE_THRESHOLD.
 */
export const ROUTE_AMBIGUITY_MARGIN = 0.15;
export const SAFE_FALLBACK_ROUTE: RouteFamilyId = "personal_advisory_reflection";

const SIGNAL_WEIGHT: Record<RouteFamilyId, number> = {
  symbolic_creative_platform: 1.0,
  decision_ethics_tradeoff: 1.2,
  diagnostic_software_architecture: 1.0,
  research_analysis_evidence: 0.9,
  personal_advisory_reflection: 0.8,
};

// ── Task #2166: Semantic intent classifier ───────────────────────────────
// Returns additive score boosts keyed by RouteFamilyId based on the grammatical
// and rhetorical INTENT of the input, independent of domain vocabulary.
// Boosts are small (≤0.15) so they only tip borderline keyword-score races —
// they cannot override a decisive keyword winner.
function _detectSemanticIntent(input: string): Partial<Record<RouteFamilyId, number>> {
  const boosts: Partial<Record<RouteFamilyId, number>> = {};
  const first300 = input.slice(0, 300);

  // "Should I / Should we / Is it ethical / Is it moral / Is it right" opener
  // → signals a normative decision question, boosting ethics/tradeoff family.
  if (/^\s*(should\s+(?:i|we|one)\b|is\s+it\s+(?:ethical|moral|right|wrong|okay|acceptable|fair|just)\b)/i.test(first300)) {
    boosts.decision_ethics_tradeoff = 0.12;
  }

  // "How do I cope / What should I do about my / How can I deal with my"
  // → signals a first-person personal-coping question, boosting PAR family.
  if (/^\s*(?:how\s+(?:do|should|can)\s+i\s+(?:cope|deal|handle|manage|process|get\s+through|move\s+(?:forward|on))|what\s+should\s+i\s+do\s+(?:about|with|when\s+i))/i.test(first300)) {
    boosts.personal_advisory_reflection = 0.12;
  }

  // "How do I fix / debug / implement / build / deploy / configure / integrate"
  // → signals a technical how-to question, boosting software/diagnostic family.
  if (/^\s*how\s+(?:do\s+i|to)\s+(?:fix|debug|implement|build|create|configure|deploy|integrate|connect|set\s+up|install|migrate|refactor|test|run)\b/i.test(first300)) {
    boosts.diagnostic_software_architecture = 0.10;
  }

  return boosts;
}

export function isInformationalTechnicalComparison(input: string): boolean {
  const technicalSubject = /\b(relational|document[- ]oriented|document database|sql|nosql|database|datastore|api|framework|library|language|runtime|architecture|microservice|monolith|technology|system|protocol)\b/i.test(input);
  const comparisonFraming = /\b(compare|comparison|versus|vs\.?|difference(?:s)?\s+between|trade[- ]?offs?\s+between|advantages?\s+and\s+disadvantages?|pros?\s+and\s+cons?)\b/i.test(input);
  const actionCommitment = /\b(should\s+(?:i|we)|which\s+(?:one\s+)?should|choose|adopt|migrate|implement|deploy|buy|purchase|commit|recommend\s+for\s+(?:my|our)|for\s+our\s+(?:company|team|production)|decision\s+I\s+must\s+make|given\s+my\s+constraints?)\b/i.test(input);
  const normativeEthics = /\b(ethical|ethically|moral|morally|fairness|justice|harm\s+to|stakeholders?|rights?|duties?)\b/i.test(input);
  return technicalSubject && comparisonFraming && !actionCommitment && !normativeEthics;
}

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

// ─── Task #2048: Personal-stakes signal detector ─────────────────────────────
//
// Returns true when the input contains an UNAMBIGUOUSLY personal-stakes
// expression. Designed to fire only when the person is clearly describing
// their own distress, not when they mention related terms as research topics
// (e.g. "I'm interested in anxiety disorders" must NOT trigger; "I'm anxious
// about my career" MUST trigger).
//
// Implementation: a single combined pattern of specific personal-distress
// phrases. Each branch requires a clear subject + distress/stakes relationship:
//   Branch A — "I'm/I've/I feel" + explicit distress word
//   Branch B — decisive personal-uncertainty phrases ("I don't know what to do")
//   Branch C — personal ownership + explicit deterioration verb
//
// Biases toward false negatives. Academic, clinical, or research contexts that
// happen to use words like "anxiety" or "struggling" as topic terms do NOT fire.
//
// Used by:
//   1. classifyRouteFamily — to promote personally-framed prompts to PAR.
//   2. selectAndBuildSynthesisPrompt — to gate psychHypothesisContext injection.

const _PERSONAL_STAKES_RX = new RegExp(
  [
    // Branch A: first-person subject + explicit personal-distress predicate
    String.raw`\bI'm\s+(?:worried|scared|afraid|terrified|overwhelmed|desperate|struggling|anxious|helpless|hopeless|devastated|panicking|lost|stuck|not\s+sure\s+what)\b`,
    String.raw`\bI['']?ve\s+been\s+(?:struggling|worried|scared|failing|falling\s+apart|spiraling|overwhelmed|losing\s+(?:my|everything|sleep))\b`,
    String.raw`\bI\s+(?:feel|felt)\s+(?:lost|stuck|scared|afraid|overwhelmed|desperate|helpless|hopeless|anxious|devastated|completely\s+lost)\b`,
    String.raw`\bI\s+am\s+(?:scared|afraid|terrified|overwhelmed|desperate|lost|at\s+a\s+loss)\b`,
    // Branch B: decisive uncertainty expressions
    String.raw`\bI\s+don['']t\s+know\s+what\s+to\s+do\b`,
    String.raw`\bI\s+have\s+no\s+idea\s+what\s+to\s+do\b`,
    String.raw`\bI\s+can['']t\s+(?:decide|figure\s+out\s+what)\b`,
    // Branch C: personal ownership noun + explicit deterioration verb (tight verb set)
    String.raw`\bmy\s+(?:business|company|startup|relationship|marriage|career|job|family)\s+(?:is|has|was|might\s+be|could\s+be)\s+(?:failing|failed|falling\s+apart|collapsing|over|broken|gone|at\s+risk)\b`,
  ].join("|"),
  "i",
);

/**
 * Task #2048 — Returns true when the user input signals personal stakes:
 * requires an unambiguous personal-distress or personal-crisis expression.
 * Clean analytical, research, or third-person factual prompts always return false.
 */
export function detectPersonalStakes(input: string): boolean {
  if (!input || typeof input !== "string") return false;
  _PERSONAL_STAKES_RX.lastIndex = 0;
  return _PERSONAL_STAKES_RX.test(input);
}

/**
 * Task #2206 — Per-family score builder, extracted verbatim from
 * classifyRouteFamily so the same deterministic scores can be reused by the
 * read-only routing-shadow instrumentation WITHOUT re-deriving them (SSOT).
 *
 * Behaviour is identical to the inlined logic that previously lived at the top
 * of classifyRouteFamily: keyword scoring (scoreFamily) + analysisType boost +
 * semantic-intent boost. It does NOT apply winner-selection or any of the
 * precedence-hint overrides — those remain in classifyRouteFamily and are the
 * authoritative routing decision. This helper is pure and side-effect free.
 */
export function computeRouteFamilyScores(
  input: string,
  analysisType?: { categoryId?: string; typeId?: string } | null,
): Record<RouteFamilyId, { score: number; matchedSignals: string[] }> {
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

  // ── Task #2166: Semantic intent classifier ───────────────────────────────
  // Detects question INTENT from grammatical / rhetorical structure, independent
  // of domain-specific vocabulary. Keyword scoring (scoreFamily above) captures
  // DOMAIN; this layer captures INTENT. Boosts are additive on top of keyword
  // scores and are intentionally small (≤0.15) to avoid overriding clear
  // keyword wins — they only shift the outcome when keyword scores are close.
  //
  // Intent → family mappings:
  //   "Should I / Is it ethical / Is it moral" opener  → decision_ethics_tradeoff
  //   "How do I cope / What should I do about my..."   → personal_advisory_reflection
  //   "How do I fix / debug / implement / deploy..."   → diagnostic_software_architecture
  const _semanticBoost = _detectSemanticIntent(input);
  for (const [fid, boost] of Object.entries(_semanticBoost) as [RouteFamilyId, number][]) {
    if (scores[fid]) {
      scores[fid].score = Math.min(1.0, scores[fid].score + boost);
      scores[fid].matchedSignals.push(`semantic_intent_boost(+${boost.toFixed(2)})`);
    }
  }

  return scores;
}

export function classifyRouteFamily(
  input: string,
  analysisType?: { categoryId?: string; typeId?: string } | null,
): RouteFamilyClassification {
  const scores = computeRouteFamilyScores(input, analysisType);

  let bestFamily: RouteFamilyId = SAFE_FALLBACK_ROUTE;
  let bestScore = 0;
  let secondBestScore = 0;

  for (const familyId of Object.keys(scores) as RouteFamilyId[]) {
    const s = scores[familyId].score;
    if (s > bestScore) {
      secondBestScore = bestScore;
      bestScore = s;
      bestFamily = familyId;
    } else if (s > secondBestScore) {
      secondBestScore = s;
    }
  }

  // Track which override hint fired (if any), for shadow-mode logging in routes.ts.
  let hintApplied: string | null = null;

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
    hintApplied = "PERSONAL_PROCESSING_HINT";
    bestFamily = "personal_advisory_reflection";
    bestScore = personalScore;
    scores.personal_advisory_reflection.matchedSignals.push(
      `precedence_personal_over_symbolic(symbolic=${symbolicScore.toFixed(3)},personal=${personalScore.toFixed(3)})`,
    );
  }

  // ── Task #1770: bereavement / estate context overrides decision_ethics_tradeoff ──
  // When decision_ethics wins but the prompt contains bereavement / death / estate
  // language, the user's intent is personal navigation of loss — not principled
  // ethical analysis. Generic decision words ("should I", "delay", "decisions",
  // "tradeoffs") that co-occur with grief/death context must not pull the session
  // into the ethics analysis pipeline.
  // Pattern is intentionally broad across death-related phrasing (died, passed,
  // estate, grief, bereavement, death of my X, etc.) because the override is
  // gated on decision_ethics already being the winner — a prompt must first
  // outscore all other families to reach this clause. This prevents it from
  // incorrectly capturing ethics prompts about trauma aestheticization or
  // content moderation, which do not contain personal death/loss language.
  // The personal_advisory score gate is intentionally omitted: with the 0.8
  // weight and only 1–2 matched signals, personal_advisory may score 0.24–0.336,
  // below the 0.25 threshold, even though the prompt is unambiguously personal.
  const BEREAVEMENT_ESTATE_HINT =
    /\b(estate|probate|inheritance|inherited|bereaved?|bereavement|executor|will\s+and\s+testament|next\s+of\s+kin|passed\s+away|grieving|grief|mourning|in\s+mourning|loss\s+of\s+(my|our|a|the)\s+\w+|died(\s+recently)?|recently\s+died|has\s+(just\s+)?died|my\s+(mother|father|parent|spouse|partner|husband|wife|son|daughter|sibling|brother|sister|loved\s+one)'?s?\s+(death|passing|dying|died|estate)|after\s+(she|he|they|my\s+\w+)\s+(died|passed|passed\s+away)|since\s+(she|he|they|my\s+\w+)\s+(died|passed)|death\s+of\s+(my|a|our|the)\s+\w+)\b/i;
  if (
    bestFamily === "decision_ethics_tradeoff" &&
    BEREAVEMENT_ESTATE_HINT.test(input)
  ) {
    hintApplied = "BEREAVEMENT_ESTATE_HINT";
    const prevScore = bestScore;
    const personalScore = scores.personal_advisory_reflection.score;
    bestFamily = "personal_advisory_reflection";
    // Guarantee the result clears the confidence threshold even when
    // personal_advisory's raw signal score is sub-threshold (e.g. 0.24 from
    // a single "should I" match). The bereavement context is conclusive.
    bestScore = Math.max(personalScore, ROUTE_FAMILY_CONFIDENCE_THRESHOLD + 0.01);
    scores.personal_advisory_reflection.matchedSignals.push(
      `precedence_personal_over_decision_ethics_bereavement(ethics=${prevScore.toFixed(3)},personal=${personalScore.toFixed(3)})`,
    );
  }

  // ── Task #1770: consumer product purchase context overrides decision_ethics_tradeoff ──
  // "whether to buy" / "choose between" consumer product framing fires
  // decision_ethics patterns but these are personal purchase decisions, not
  // ethical dilemmas. When decision_ethics wins and the prompt is clearly a
  // consumer electronics / product comparison, prefer personal_advisory.
  //
  // Two detection paths:
  // (A) Compound phrase: device-word appears immediately with "which/should I buy" in
  //     the same clause (e.g. "which laptop should I buy").
  // (B) Generic "which should I buy/get" + device term anywhere in the input.
  //     This captures prompts like "I'm choosing between a MacBook Pro and a Dell XPS.
  //     Which should I buy?" where the device words appear before the buy clause.
  //
  // The score gate is omitted for the same reason as the bereavement override:
  // personal_advisory may score 0.24–0.336 (sub-threshold) yet the consumer
  // framing is conclusive. The override is gated on decision_ethics having
  // already won, providing equivalent safety.
  const CONSUMER_PURCHASE_HINT_COMPOUND =
    /\b(which\s+(laptop|phone|smartphone|computer|tablet|device|headphones?|camera|tv|television|appliance|model|brand)\s+should\s+I\s+(buy|get|choose|pick|go\s+with|purchase)|should\s+I\s+(buy|get|purchase)\s+(the\s+|a\s+)?(laptop|phone|smartphone|computer|tablet|device|headphones?|camera|MacBook|iPhone|iPad|Android|Galaxy|ThinkPad|Surface|Chromebook|Pixel)|I'?m\s+(trying|looking)\s+to\s+(choose|decide|pick)\s+between\b.{0,80}\b(laptop|phone|smartphone|computer|tablet|device|model))\b/i;
  const CONSUMER_GENERIC_BUY_PHRASE =
    /\bwhich\s+(one\s+)?(should\s+I|would\s+you\s+recommend\s+I|do\s+I)\s+(buy|get|choose|pick|go\s+with|purchase)\b/i;
  const CONSUMER_DEVICE_PRESENT =
    /\b(laptop|phone|smartphone|computer|tablet|device|headphones?|camera|MacBook|ThinkPad|Dell\s+XPS|Dell\s+XPS\s*\d*|Surface\s+(Pro|Laptop|Go)|Chromebook|Galaxy\s+S|Pixel|iPhone|iPad|Android\s+(phone|device)|Windows\s+(laptop|computer|device))\b/i;
  const consumerPurchaseMatch =
    CONSUMER_PURCHASE_HINT_COMPOUND.test(input) ||
    (CONSUMER_GENERIC_BUY_PHRASE.test(input) && CONSUMER_DEVICE_PRESENT.test(input));
  if (bestFamily === "decision_ethics_tradeoff" && consumerPurchaseMatch) {
    hintApplied = "CONSUMER_PURCHASE_HINT";
    const prevScore = bestScore;
    const personalScore = scores.personal_advisory_reflection.score;
    bestFamily = "personal_advisory_reflection";
    bestScore = Math.max(personalScore, ROUTE_FAMILY_CONFIDENCE_THRESHOLD + 0.01);
    scores.personal_advisory_reflection.matchedSignals.push(
      `precedence_personal_over_decision_ethics_consumer(ethics=${prevScore.toFixed(3)},personal=${personalScore.toFixed(3)})`,
    );
  }

  // ── Bug-fix: personal/career/relationship inputs misrouted to decision_ethics_tradeoff ──
  // The removed `should\s+I` and singular `right` patterns were too broad and caught
  // personal advice questions ("Should I break up?", "Are they right about this?").
  // This override is a defense-in-depth safety net for any residual edge-cases where
  // ethics still wins with low confidence AND no genuine normative vocabulary is present
  // AND the input contains first-person personal/career/relationship context signals.
  const ETHICS_GENUINE_VOCAB_RX =
    /\b(ethical|ethically|ethics|moral|morally|morality|normative|tradeoffs?|utilitarian|deontolog|consequentialis|virtue\s+ethics|kantian|moral\s+dilemma|moral\s+question|moral\s+conflict|moral\s+tension)\b/i;
  // Social-pressure framing that superficially resembles ethics vocabulary but
  // is actually personal-career context ("financially irresponsible" = self-directed
  // risk assessment, not normative philosophy). When these appear without genuine
  // normative vocabulary, the override should still fire even at higher confidence.
  const SOCIAL_PRESSURE_CAREER_ETHICS_RX =
    /\b(financially?\s+irresponsible|is\s+(this|it)\s+irresponsible|is\s+it\s+wrong\s+to\s+(quit|leave|take|accept|travel|start)|was\s+it\s+irresponsible)\b/i;
  // Narrower personal-life/career context: requires genuine personal-life signals
  // (partner, family, personal career pivots) — NOT bare first-person expressions
  // like "should I", "I want", "I need" which fire on business-operator prompts.
  // "coworker", "boss", "manager", "mentor" removed — present in business contexts.
  const PERSONAL_LIFE_CAREER_CONTEXT_RX =
    /\b(my\s+(partner|boyfriend|girlfriend|husband|wife|ex|friend|best\s+friend|relationship|marriage|family|mom|dad|parent|sibling|brother|sister|kids?|children)|my\s+(?:[\w$,.%'-]+\s+){0,6}(career|job|salary)|quit(?:ting)?\s+(my|the)\s+job|(?:leave|leaving)\s+(my|the)\s+(job|career)|career\s+change|change\s+careers?|job\s+offer|take\s+a\s+sabbatical|travel\s+the\s+world|start\s+(my\s+own|a)\s+business|break\s*up|divorce|separation|relationship\s+(problem|conflict|issue)|family\s+(conflict|problem|crisis))\b/i;
  // Business-entity and strategic-operator signals: if these co-occur with
  // first-person language, the session is NOT a personal-life advisory.
  const BUSINESS_ENTITY_RX =
    /\b(my|our|the)\s+(company|startup|business|firm|organization|org)\b|\b(co[\s-]?founder|board|management\s+team)\b/i;
  const BUSINESS_OPERATOR_DECISION_RX =
    /\b(outside\s+investment|bootstrapp(?:ed|ing)|investors?|fundrais(?:e|es|ing)|capital|funding|valuation|equity|ARR|MRR|annual\s+recurring\s+revenue|monthly\s+recurring\s+revenue|runway|revenue|customers?|employees?|hire|hiring|layoffs?|term\s+sheet|board|product\s+strategy|pricing|pivot|acquisition|vendor|contract|client|competitor|market\s+share|go[\s/]no[\s-]?go|shut\s+down|wind\s+down)\b/i;
  const DIRECT_CORPORATE_FINANCING_RX =
    /\b(outside\s+investment|stay\s+bootstrapped|remain\s+bootstrapped|investor(?:s)?\s+(?:is|are|was|were)?\s*(?:offering|offered|proposing)|raise\s+(?:outside\s+)?(?:capital|funding)|fundrais(?:e|es|ing)|venture\s+capital|seed\s+round|series\s+[a-z]|\d+(?:\.\d+)?%\s+(?:of\s+)?equity|pre[\s-]?money\s+valuation|post[\s-]?money\s+valuation)\b/i;
  const hasBusinessStrategicPrimaryContext =
    DIRECT_CORPORATE_FINANCING_RX.test(input) ||
    (BUSINESS_ENTITY_RX.test(input) && BUSINESS_OPERATOR_DECISION_RX.test(input));
  if (
    bestFamily === "decision_ethics_tradeoff" &&
    bestScore <= 0.60 &&
    !hasBusinessStrategicPrimaryContext &&
    (!ETHICS_GENUINE_VOCAB_RX.test(input) || SOCIAL_PRESSURE_CAREER_ETHICS_RX.test(input)) &&
    PERSONAL_LIFE_CAREER_CONTEXT_RX.test(input)
  ) {
    hintApplied = "PERSONAL_LIFE_CAREER_OVERRIDE";
    const prevScore = bestScore;
    const personalRouteScore = scores.personal_advisory_reflection.score;
    bestFamily = "personal_advisory_reflection";
    bestScore = Math.max(
      personalRouteScore,
      ROUTE_LLM_CONFIDENCE_THRESHOLD + 0.01,
    );
    scores.personal_advisory_reflection.matchedSignals.push(
      `precedence_personal_life_over_decision(ethics=${prevScore.toFixed(3)},personal=${personalRouteScore.toFixed(3)})`,
    );
  }

  // ── Task #1770: cognitive / sleep / neuroscience context overrides diagnostic_software_architecture ──
  // The bare /performance/ signal in diagnostic_software_architecture fires on
  // "cognitive performance" and "sleep performance" despite these being
  // research/health topics with no software content. When software-arch wins
  // and the prompt contains cognitive-neuroscience or sleep-science language
  // alongside research-family signals, route to research_analysis_evidence.
  const COGNITIVE_RESEARCH_HINT =
    /\b(cognitive\s+(performance|function|functioning|impairment|decline|enhancement|load|processing|ability|health)|sleep\s+(science|research|quality|deprivation|optimization|study|studies|health|medicine)|neuroscience|neuroscientific|neurological|circadian|REM\s+sleep|deep\s+sleep|slow[\s-]wave\s+sleep|brain\s+(function|performance|health|activity)|behavioral\s+(science|research)|cognitive\s+(science|psychology))\b/i;
  if (
    bestFamily === "diagnostic_software_architecture" &&
    scores.research_analysis_evidence.score >= ROUTE_FAMILY_CONFIDENCE_THRESHOLD &&
    COGNITIVE_RESEARCH_HINT.test(input)
  ) {
    hintApplied = "COGNITIVE_RESEARCH_HINT";
    const prevScore = bestScore;
    bestFamily = "research_analysis_evidence";
    bestScore = scores.research_analysis_evidence.score;
    scores.research_analysis_evidence.matchedSignals.push(
      `precedence_research_over_software_arch_cognitive(softarch=${prevScore.toFixed(3)},research=${bestScore.toFixed(3)})`,
    );
  }

  // ── Task #2048 (revised): personal-stakes context annotation ─────────────────
  // Detect personal stakes as CONTEXT for downstream consumers (capability set,
  // PAR quality logic, synthesis). Personal stakes must NOT promote bestFamily:
  // a business/financial/professional question does not become PAR merely because
  // the user is personally affected. Route authority belongs to the domain scorer.
  //
  // Personal stakes activates PAR as a SECONDARY CAPABILITY in
  // computeActiveCapabilitySet() so EXPO can blend advisory reflection phases
  // even when the primary route is decision_ethics_tradeoff or
  // research_analysis_evidence. The LLM route-classifier already correctly keeps
  // business/strategic decisions in decision_ethics_tradeoff when phrased
  // personally — once the artificial PAR promotion is removed, low-confidence
  // ambiguous cases flow to LLM arbitration with accurate priors.
  const _hasPersonalStakes2048 = detectPersonalStakes(input);
  if (
    bestFamily !== "personal_advisory_reflection" &&
    _hasPersonalStakes2048
  ) {
    // Annotate signal only — do NOT change bestFamily or bestScore.
    scores.personal_advisory_reflection.matchedSignals.push(
      `personal_stakes_secondary_context(primary=${bestFamily},primaryScore=${bestScore.toFixed(3)},personal=${scores.personal_advisory_reflection.score.toFixed(3)})`,
    );
  }


  // Informational technical comparisons are analyses, not action decisions.
  // Bare "versus" / "trade-off" wording previously let the ethics family win
  // even when the user only asked how two database or architecture approaches
  // differ. Preserve decision/ethics only when the prompt contains an explicit
  // commitment, owner, consequence, or normative signal.
  if (bestFamily === "decision_ethics_tradeoff" && isInformationalTechnicalComparison(input)) {
    hintApplied = "INFORMATIONAL_TECHNICAL_COMPARISON_OVERRIDE";
    const previousScore = bestScore;
    const technicalScore = scores.diagnostic_software_architecture.score;
    bestFamily = "diagnostic_software_architecture";
    bestScore = Math.max(technicalScore, ROUTE_FAMILY_CONFIDENCE_THRESHOLD + 0.01);
    scores.diagnostic_software_architecture.matchedSignals.push(
      `precedence_technical_analysis_over_decision(ethics=${previousScore.toFixed(3)},technical=${technicalScore.toFixed(3)})`,
    );
  }

  const fallbackUsed = bestScore < ROUTE_FAMILY_CONFIDENCE_THRESHOLD;

  // Ambiguity: top-2 families within ROUTE_AMBIGUITY_MARGIN of each other.
  // Note: after a hint override, secondBestScore reflects the pre-hint second-best,
  // which is the honest comparison the LLM should arbitrate.
  const isAmbiguous = !fallbackUsed && (bestScore - secondBestScore) < ROUTE_AMBIGUITY_MARGIN;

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
      secondBestScore,
      isAmbiguous: false,
      hintApplied,
      hasPersonalStakes: _hasPersonalStakes2048,
    };
  }

  return {
    routeFamily: bestFamily,
    matchedSignals: scores[bestFamily].matchedSignals,
    matchRationale: `Best family match: ${bestFamily} (score=${bestScore.toFixed(3)}, secondBest=${secondBestScore.toFixed(3)}, ambiguous=${isAmbiguous}, hint=${hintApplied ?? "none"})`,
    confidenceScore: bestScore,
    classifierVersion: ROUTE_FAMILY_CLASSIFIER_VERSION,
    fallbackUsed: false,
    secondBestScore,
    isAmbiguous,
    hintApplied,
    hasPersonalStakes: _hasPersonalStakes2048,
  };
}

// ═══════════════════════════════════════════════════════════════════════════
// ACTIVE CAPABILITY SET — Task #2210 (Slice 1)
//
// Pure, side-effect-free helper that computes which reasoning CAPABILITIES are
// materially relevant to an input, beyond the single locked route family.
//
// This is the foundation for additive capability composition. Every CONSUMER of
// this helper is gated behind `featureFlags.additiveCapabilityCompositionV1`;
// the helper itself has no consumers in Slice 1 and changes no behavior. It
// only reads the same deterministic per-family scores classifyRouteFamily
// already computes, so its output is fully deterministic and reproducible.
//
// Selection rule: a non-primary family is an ACTIVE capability iff its
// keyword/intent score independently clears ROUTE_FAMILY_CONFIDENCE_THRESHOLD —
// i.e. it would have been a legitimate route winner on its own. This reuses the
// existing trusted confidence bar so a "capability" is never noise.
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Maps each route-family capability to the PhaseFamily reasoning layers it
 * brings. INVARIANT: `decision_ethics_tradeoff` maps to exactly
 * ALLOWED_FAMILIES_FOR_DECISION ({decision, packaging}) so a session with a
 * single decision capability reproduces the current decision-route allowed set
 * byte-for-byte. Locked by active-capability-set.test.ts.
 */
export const CAPABILITY_PHASE_FAMILIES: Record<RouteFamilyId, readonly PhaseFamily[]> = {
  decision_ethics_tradeoff: ["decision", "packaging"],
  research_analysis_evidence: ["decision", "literal_observation"],
  diagnostic_software_architecture: ["decision", "content_object"],
  symbolic_creative_platform: ["symbolic_interpretation", "media_analysis", "literal_observation"],
  personal_advisory_reflection: ["psychological", "decision"],
};

/**
 * Deterministic ordering for activated capabilities (audit + composition order).
 *
 * This list has a DELIBERATE ordering distinct from the canonical declaration
 * order, so it is validated against — rather than derived from —
 * `SynthesisRouteFamily`. `as const` preserves the literal members so the
 * `_AssertCapabilityOrderExhaustive` guard below can fail compilation if a
 * family is ever added to / removed from the union without being mirrored here.
 */
export const CANONICAL_CAPABILITY_ORDER = [
  "decision_ethics_tradeoff",
  "research_analysis_evidence",
  "diagnostic_software_architecture",
  "symbolic_creative_platform",
  "personal_advisory_reflection",
] as const satisfies readonly RouteFamilyId[];

// Compile-time exhaustiveness guard: resolves to `never` (failing the `= true`
// assignment) if `CANONICAL_CAPABILITY_ORDER` omits any canonical family.
type _AssertCapabilityOrderExhaustive =
  RouteFamilyId extends (typeof CANONICAL_CAPABILITY_ORDER)[number] ? true : never;
const _capabilityOrderExhaustive: _AssertCapabilityOrderExhaustive = true;
void _capabilityOrderExhaustive;

/** Deterministic ordering for composed phase-family sections. */
export const CANONICAL_PHASE_FAMILY_ORDER: readonly PhaseFamily[] = [
  "decision",
  "literal_observation",
  "media_analysis",
  "symbolic_interpretation",
  "content_object",
  "packaging",
  "psychological",
];

/** Canonical, duplicate-free capability projection. This never selects phases. */
export function deriveActivePhaseFamilies(
  activeRouteFamilies: readonly RouteFamilyId[],
): PhaseFamily[] {
  const selected = new Set<PhaseFamily>();
  for (const family of activeRouteFamilies) {
    for (const phaseFamily of CAPABILITY_PHASE_FAMILIES[family]) {
      selected.add(phaseFamily);
    }
  }
  return CANONICAL_PHASE_FAMILY_ORDER.filter((family) => selected.has(family));
}

/** Threshold a non-primary family must clear to count as a materially-relevant capability. */
export const CAPABILITY_MATERIAL_RELEVANCE_THRESHOLD = ROUTE_FAMILY_CONFIDENCE_THRESHOLD;

export interface ActiveCapability {
  routeFamily: RouteFamilyId;
  /** Primary uses classification.confidenceScore (post-hint); secondaries use the raw keyword/intent score. */
  score: number;
  isPrimary: boolean;
  matchedSignals: string[];
}

export interface ActiveCapabilitySet {
  primary: RouteFamilyId;
  /** Canonical-sorted; always includes the primary. */
  capabilities: ActiveCapability[];
  activeRouteFamilies: RouteFamilyId[];
  /** Canonical-sorted union of the active capabilities' PhaseFamily layers. */
  activePhaseFamilies: PhaseFamily[];
  /** True when more than one capability is active (composition is meaningful). */
  isComposite: boolean;
  rationale: string;
  /**
   * Persisted projections are bound to one exact sealed plan and execution
   * generation. The unbound value computed during route construction is not
   * authoritative until this binding is attached at session creation.
   */
  compositionBinding?: {
    version: "active-capability-projection-v1";
    planId: string;
    phaseIdsSha256: string;
    routeExecutionGeneration: number;
  };
}

/**
 * Compute the set of materially-relevant capabilities for an input. Pure and
 * deterministic. Pass `primaryClassification` to reuse an already-computed
 * classification (avoids re-running classifyRouteFamily); otherwise it is
 * computed here. NOTE: this helper has NO consumers until later Task #2210
 * slices wire it in behind the composition flag — calling it changes nothing.
 */
export function computeActiveCapabilitySet(
  input: string,
  analysisType?: { categoryId?: string; typeId?: string } | null,
  primaryClassification?: RouteFamilyClassification | null,
): ActiveCapabilitySet {
  const classification = primaryClassification ?? classifyRouteFamily(input, analysisType);
  const primary = classification.routeFamily;
  const scores = computeRouteFamilyScores(input, analysisType);

  const activeIds = new Set<RouteFamilyId>([primary]);
  for (const fid of Object.keys(scores) as RouteFamilyId[]) {
    if (fid === primary) continue;
    const clearsMaterialThreshold = scores[fid].score >= CAPABILITY_MATERIAL_RELEVANCE_THRESHOLD;
    // Personal stakes activates PAR as a secondary capability even when its raw
    // score misses the ordinary threshold (e.g. 0.24 < 0.25). This lets EXPO
    // blend advisory reflection phases into decision/research sessions where the
    // person is genuinely affected but the domain topic is the primary subject.
    // The primary route remains the decision/research family; only the secondary
    // capability set is widened.
    const personalStakesSecondary =
      fid === "personal_advisory_reflection" &&
      primary !== "personal_advisory_reflection" &&
      classification.hasPersonalStakes === true;
    if (clearsMaterialThreshold || personalStakesSecondary) {
      activeIds.add(fid);
    }
  }

  const capabilities: ActiveCapability[] = CANONICAL_CAPABILITY_ORDER.filter((fid) =>
    activeIds.has(fid),
  ).map((fid) => ({
    routeFamily: fid,
    score: fid === primary ? classification.confidenceScore : scores[fid].score,
    isPrimary: fid === primary,
    matchedSignals: scores[fid].matchedSignals,
  }));

  const activeRouteFamilies = capabilities.map((c) => c.routeFamily);

  const activePhaseFamilies = deriveActivePhaseFamilies(activeRouteFamilies);

  const isComposite = activeRouteFamilies.length > 1;
  const rationale = isComposite
    ? `composite capabilities [${activeRouteFamilies.join(", ")}] (primary=${primary}); phase families [${activePhaseFamilies.join(", ")}]`
    : `single capability ${primary}; phase families [${activePhaseFamilies.join(", ")}]`;

  return { primary, capabilities, activeRouteFamilies, activePhaseFamilies, isComposite, rationale };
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
