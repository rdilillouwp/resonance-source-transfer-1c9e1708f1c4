/**
 * Task #1227 — Interpretive Synthesis Candidate Contract.
 *
 * Single source of truth for:
 *   1) the `SynthesisFailureClass` enum surfaced in admin telemetry,
 *   2) the canonical banned-phrase list that synthesis MUST NOT emit
 *      as a candidate (the public withhold copy stays as-is — only
 *      the synthesizer is forbidden from generating equivalent hedge
 *      text and forwarding it as a candidate),
 *   3) the per-route candidate-contract requirements (direct answer,
 *      prompt grounding, reasoning links, uncertainty boundary,
 *      actionable payoff) that both the route-aware prompt builders
 *      and the synthesis-time validator import.
 *
 * IMPORTANT — scope discipline
 *
 *   The validator implemented here ONLY classifies candidate-construction
 *   failure and blocks boilerplate. It MUST NOT replace, weaken, or
 *   short-circuit:
 *     - the truth-integrity gate (`shared/truth-integrity.ts`),
 *     - the finalization gate baseline-lock contract,
 *     - the publication gates / canonical publication decision.
 *
 *   The hardcoded `PLAIN_LANGUAGE_WITHHOLD_MESSAGE` constant
 *   (`server/lib/runtime/ades-containment.ts`) remains the public
 *   copy for true withholds. This module never emits user-facing
 *   text — it only classifies and labels.
 */

export type SynthesisFailureClass =
  | "missing_core_input"
  | "route_prompt_mismatch"
  | "candidate_generation_empty"
  | "boilerplate_abstain_generated"
  | "structural_candidate_invalid"
  /** Task #1398: BOTTOM LINE was a single sentence-count-only structure failure with
   *  substantive output (>800 chars). qualityPass was preserved (no hard fail) and
   *  the session was routed to advisory/degraded delivery. This class is used as an
   *  explicit, non-heuristic token so the finalization-gate safety-net guard (Step 3)
   *  can precisely identify and clear resolver-forced withholds arising from this path. */
  | "sentence_count_advisory_degradation"
  /** Task #1401: WHAT MATTERS MOST had 1–2 bullets (spec requires 3–5) but was the only
   *  structure failure and synthesized output was substantive (>800 chars). qualityPass
   *  preserved; session routed to advisory/degraded delivery rather than canned withhold.
   *  Mirrors exactly the sentence_count_advisory_degradation pattern from Task #1398.
   *  0-bullet cases always hard-fail regardless of output length (not eligible). */
  | "bullet_count_advisory_degradation";

export const SYNTHESIS_FAILURE_CLASSES: readonly SynthesisFailureClass[] = [
  "missing_core_input",
  "route_prompt_mismatch",
  "candidate_generation_empty",
  "boilerplate_abstain_generated",
  "structural_candidate_invalid",
  "sentence_count_advisory_degradation",
  "bullet_count_advisory_degradation",
] as const;

/**
 * Canonical banned-phrase list. These are substrings (case-insensitive) of
 * the public `PLAIN_LANGUAGE_WITHHOLD_MESSAGE` and the historical hedge
 * patterns the model has been observed to regenerate verbatim. If any
 * appear in a synthesized candidate body, the validator flags
 * `boilerplate_abstain_generated` and blocks the candidate from being
 * forwarded to downstream gates. The resolver's normal fall-through to
 * the canonical withhold envelope still happens — but with an explicit
 * upstream attribution recorded in admin telemetry.
 *
 * SCOPE NOTE — "cannot be fully resolved" was intentionally removed from
 * this list. As a bare substring match it caused false positives on
 * legitimate relationship-advisory prose (e.g. "trust between them cannot
 * be fully resolved overnight", "the question of disclosure cannot be
 * fully resolved here"). The original intent — catching the model
 * regenerating the public withhold message verbatim — is satisfied by the
 * remaining phrases, which are more specific to that failure mode. Prompts
 * in the relationship_interpersonal domain must not be blocked by a
 * fragment that appears naturally in substantive advisory output.
 */
export const SYNTHESIS_BANNED_PHRASES: readonly string[] = [
  "providing a confident answer here would require certainty",
  "please clarify the key constraints",
  "need clearer information about the specific constraints",
] as const;

/**
 * Canonical route-family identifiers for the RESONANCE routing system.
 *
 * SINGLE SOURCE OF TRUTH for the five canonical route families. This type lives
 * in `shared/` because both shared consumers (candidate contract, QA fixtures)
 * and server-runtime consumers (`route-families.ts` `RouteFamilyId`,
 * `deep-shield.ts` `DomainRouteFamily`) depend on it. `shared/` cannot import
 * server modules, so the canonical declaration must live here and be aliased by
 * the server-side names. Do NOT redeclare these members anywhere else — derive
 * from this type instead, or the enumerations will drift.
 */
export type SynthesisRouteFamily =
  | "symbolic_creative_platform"
  | "decision_ethics_tradeoff"
  | "diagnostic_software_architecture"
  | "research_analysis_evidence"
  | "personal_advisory_reflection";

/**
 * Canonical RUNTIME VALUE LIST of the five route families declared by
 * `SynthesisRouteFamily`.
 *
 * SINGLE SOURCE OF TRUTH for any runtime code that needs to enumerate,
 * iterate, or validate against the family *strings* (e.g. the LLM
 * route-classifier's accepted-output `VALID_FAMILIES` set and the
 * capability-ordering list in `route-families.ts`). Do NOT hand-maintain a
 * parallel array of these strings anywhere — import this constant (or validate
 * a locally-ordered list against it with a compile-time guard like the one
 * below) instead, or the lists silently drift out of sync with the union.
 *
 * Drift is impossible at compile time:
 *   - `satisfies readonly SynthesisRouteFamily[]` rejects any element that is
 *     NOT a valid family (catches a stale/renamed entry), and
 *   - `_AssertRouteFamilyArrayExhaustive` below resolves to `never` (failing the
 *     `= true` assignment) if a family is added to / removed from the union
 *     without being mirrored here (catches a missing entry).
 */
export const SYNTHESIS_ROUTE_FAMILIES = [
  "symbolic_creative_platform",
  "decision_ethics_tradeoff",
  "diagnostic_software_architecture",
  "research_analysis_evidence",
  "personal_advisory_reflection",
] as const satisfies readonly SynthesisRouteFamily[];

// Compile-time exhaustiveness guard for `SYNTHESIS_ROUTE_FAMILIES`. If the
// union and the value list ever fall out of sync, the conditional resolves to
// `never` and this assignment stops type-checking.
type _AssertRouteFamilyArrayExhaustive =
  SynthesisRouteFamily extends (typeof SYNTHESIS_ROUTE_FAMILIES)[number] ? true : never;
const _routeFamilyArrayExhaustive: _AssertRouteFamilyArrayExhaustive = true;
void _routeFamilyArrayExhaustive;

export interface RouteCandidateRequirements {
  /** What the candidate must directly do for this route family. */
  directAnswerExpectation: string;
  /** Route-specific framing the prompt builder must inject and the
   *  validator may use as soft hints (not hard regex). */
  promptGroundingExpectation: string;
  /** What kind of reasoning links must appear in the body. */
  reasoningLinksExpectation: string;
  /** How uncertainty must be acknowledged. */
  uncertaintyBoundaryExpectation: string;
  /** What the candidate must leave the reader with. */
  actionablePayoffExpectation: string;
}

/**
 * Per-route-family lexical signals that, if present in the user's prompt,
 * indicate the prompt is genuinely shaped for the corresponding route.
 *
 * Used by the `route_prompt_mismatch` detector. The detector fires when:
 *   • a route family was locked for the session, AND
 *   • the user's prompt contains ZERO signals from that family's set
 *
 * The lists are intentionally broad so legitimate multi-shape prompts
 * pass without raising the class. The intent is to catch only obvious
 * miscategorizations (e.g. a personal-grief prompt locked onto the
 * decision-ethics route, or a comparative-research prompt locked onto
 * the personal-advisory route).
 *
 * Symbolic / diagnostic families share signal vocabulary with the three
 * primary interpretive families and are intentionally omitted from the
 * detector — they pass through without producing the class.
 */
export const ROUTE_PROMPT_SHAPE_SIGNALS: Partial<Record<SynthesisRouteFamily, readonly string[]>> = {
  personal_advisory_reflection: [
    "feel", "felt", "feeling", "feelings", "emotion", "emotional",
    "grief", "grieving", "loss", "lost", "breakup", "broke up",
    "hurt", "hurting", "lonely", "alone", "comfort", "advice",
    "advise", "what should i", "i should", "my", "mine",
    "struggle", "struggling", "cope", "coping", "reflect", "reflection",
    "mean to me", "means to me", "personal", "myself", "remind",
    "reminds me", "reminded me", "recognize", "resonate", "resonates",
    "experience", "experienced", "moved", "touched", "heart", "soul",
    "sad", "sadness", "joy", "joyful", "pain", "painful", "happiness",
    "love", "loved", "love-life", "relationship", "relationships",
    "family", "friend", "friends", "lonely", "longing", "ache", "aching",
    "grief", "mourning", "depressed", "depression", "anxious", "anxiety",
    "interpret", "interpretation", "appears to express",
    // Professional / organizational advisory signals — professional advisory
    // prompts (e.g. "how should we implement X policy") share the personal-advisory
    // framing of seeking guidance for a specific situation without being a research
    // comparison or an ethics dilemma. These signals ensure prompts that contain
    // zero personal-emotional vocabulary but are still advisory in nature don't
    // erroneously trigger route_prompt_mismatch.
    "what are", "what should", "how should", "how do we", "how to",
    "our team", "our department", "our organization", "our firm",
    "we need", "we are", "we have", "we want", "we must",
    "implement", "implementing", "implementation", "policy", "policies",
    "governance", "legal", "counsel", "attorney", "lawyer",
    "practice", "practitioner", "professional", "department", "organization",
    "recommend", "recommendation", "guide", "guidance", "approach",
    "best practice", "obligation", "obligations", "responsibility",
    "compliance", "compliant", "procedure", "procedures",
  ],
  decision_ethics_tradeoff: [
    "should", "ought", "must", "right", "wrong", "ethical", "ethics",
    "moral", "morality", "morally", "fair", "unfair", "fairness",
    "decision", "decide", "choose", "choice", "allow", "allowed",
    "permit", "permitted", "permissible", "justified", "justify",
    "dilemma", "dilemmas", "tradeoff", "trade-off", "tradeoffs",
    "competing", "weigh", "weighing", "balance", "balancing",
    "ban", "banned", "censor", "remove", "moderation", "publish",
    "harm", "harmful", "obligation", "duty", "consent",
    "responsibility", "responsible", "accountability", "policy",
    "principle", "principles", "values", "value", "tension",
    "do the right thing", "is it ok", "is it okay", "would it be",
    "may i", "can i", "is it acceptable", "acceptable",
    // Arts / creative content ethics signals
    "art", "artwork", "image", "images", "photo", "photograph", "depict",
    "depiction", "portray", "portrayal", "visual", "creative", "museum",
    "gallery", "exhibit", "artistic", "imagery", "depictions",
    // Trauma / disturbing content signals
    "trauma", "traumatic", "traumatizing", "disturbing", "graphic",
    "sensitive", "trigger", "triggering", "distressing", "distress",
    "upsetting", "offensive", "shock", "shocking",
    // War / conflict imagery signals
    "war", "combat", "conflict", "military", "violence", "violent",
    "weapon", "weapons", "death", "casualties", "soldier", "battlefield",
    "atrocity", "atrocities", "genocide", "massacre", "torture",
    // Cultural sensitivity signals
    "culture", "cultural", "tradition", "traditional", "indigenous",
    "appropriation", "insensitive", "diversity", "inclusion",
    "representation", "stereotype", "stereotyping", "discriminat",
    // Platform / content policy signals
    "platform", "community standards", "terms of service", "content policy",
    "content moderation", "take down", "takedown", "flag", "flagged",
    "post", "posting", "share", "sharing", "upload",
  ],
  research_analysis_evidence: [
    "research", "study", "studies", "evidence", "data", "analyze",
    "analysis", "analyses", "framework", "doctrine", "criterion",
    "criteria", "compare", "comparison", "contrast", "theory",
    "theories", "hypothesis", "hypotheses", "interpret",
    "interpretation", "interpretive", "hermeneutic", "hermeneutical",
    "philosophy", "philosophical", "epistemology", "epistemic",
    "ontology", "argument", "arguments", "premise", "premises",
    "fair-use", "fair use", "four-factor", "transformative",
    "doctrine", "literature", "scholarship", "scholar", "thesis",
    "claim", "claims", "evaluate", "evaluation", "synthesize",
    "synthesis", "rebut", "rebuttal", "counterargument",
    "objection", "objections", "support", "refute", "establish",
    // Legal / compliance / professional domain signals
    // These appear in professional advisory prompts that the route classifier
    // correctly maps to research_analysis_evidence (legal analysis, regulatory
    // compliance, technical due-diligence) but whose vocabulary is professional
    // rather than academic.
    "legal", "law", "lawyer", "attorney", "counsel", "court",
    "contract", "agreement", "clause", "liability", "indemnif",
    "compliance", "comply", "compliant", "regulation", "regulatory",
    "requirement", "requirements", "documentation", "document",
    "due diligence", "fiduciary", "obligation", "obligations",
    "exposure", "risk", "risks", "assess", "assessment",
    "policy", "policies", "procedure", "procedures", "standard",
    "standards", "audit", "auditing", "oversight", "governance",
    "vendor", "client", "disclosure", "enforce", "enforcement",
    "jurisdiction", "applicable", "provision", "provisions",
  ],
};

export const ROUTE_CANDIDATE_REQUIREMENTS: Record<SynthesisRouteFamily, RouteCandidateRequirements> = {
  personal_advisory_reflection: {
    directAnswerExpectation:
      "Take a clear directional lean — commit to your best-current-judgment read on what the person should do, how they should orient, or what the most useful interpretation is. State the lean explicitly ('I lean toward X because Y'). Do not treat the prompt as un-answerable. A reflective or open-ended topic still requires a directional position, not just a description of the dynamic.",
    promptGroundingExpectation:
      "Reference the specific concrete details supplied in the prompt (the figure, the artwork, the situation, the emotion described). Generic 'people often feel X' framing without prompt-specific anchoring is a failure.",
    reasoningLinksExpectation:
      "Connect the lean and interpretation to the prompt content with explicit reasoning ('this suggests...', 'because the figure is...', 'the muted palette implies...'). Do not list adjectives without causal chains.",
    uncertaintyBoundaryExpectation:
      "Acknowledge genuine uncertainty in a single bounded clause inside WHERE THIS GETS COMPLICATED — not as a substitute for the directional lean. State what is offered as a best-current-judgment read, not as the only possible answer.",
    actionablePayoffExpectation:
      "Leave the reader with one concrete next step they can take — specific enough to begin today without further research. Do not end on 'it depends', 'only you can decide', or 'please clarify'.",
  },
  decision_ethics_tradeoff: {
    directAnswerExpectation:
      "Surface the competing values in tension and commit to a principled framing of how they should be weighed. Do not enumerate considerations and stop.",
    promptGroundingExpectation:
      "Anchor the analysis in the specific scenario the prompt describes (the actor, the act, the stakes). Generic ethics taxonomy without scenario anchoring is a failure.",
    reasoningLinksExpectation:
      "Make the tradeoff structure explicit: which value is privileged under which condition, what would flip the analysis, where the pivotal disagreement lies.",
    uncertaintyBoundaryExpectation:
      "State the explicit conditions under which the recommended framing would change. Uncertainty is bounded to the disputed premise, not extended to the entire decision.",
    actionablePayoffExpectation:
      "Leave the reader with a usable decision frame (e.g., 'leave the post up with a content label, remove only if X') rather than a summary of considerations.",
  },
  research_analysis_evidence: {
    directAnswerExpectation:
      "Produce a structured analytical answer with an explicit position or synthesis of the evidence — not a literature survey without a thesis.",
    promptGroundingExpectation:
      "Tie the analysis to the specific research question, framework, or comparison the prompt asks about. Naming the relevant doctrine / framework (e.g., fair-use four-factor test) is part of grounding.",
    reasoningLinksExpectation:
      "Show the analytical chain: what criterion applies, how it cuts on this prompt, what the criterion-by-criterion result is.",
    uncertaintyBoundaryExpectation:
      "Caveat the conclusion in proportion to the evidence. State which criteria are unsettled and which are not. Do not collapse the entire conclusion into 'this depends on context'.",
    actionablePayoffExpectation:
      "Leave the reader with a defensible conclusion (e.g., 'on balance this leans transformative, with X as the closest contestable factor').",
  },
  symbolic_creative_platform: {
    directAnswerExpectation:
      "Offer a substantive interpretive / aesthetic reading. Symbolic, narrative, or metaphorical analysis is the expected output shape.",
    promptGroundingExpectation:
      "Engage with the specific symbolic, narrative, or aesthetic content in the prompt. Generic creative theory without prompt anchoring is a failure.",
    reasoningLinksExpectation:
      "Tie the interpretive moves back to the imagery, motifs, or structure described in the prompt.",
    uncertaintyBoundaryExpectation:
      "Acknowledge that symbolic readings are plural, but in a bounded way — do not collapse the entire reading into 'meaning is subjective'.",
    actionablePayoffExpectation:
      "Leave the reader with a substantive interpretive payoff (a reading, a frame, an evaluative judgment).",
  },
  diagnostic_software_architecture: {
    directAnswerExpectation:
      "Produce a concrete diagnostic or architectural recommendation tied to the artifact / system the prompt describes.",
    promptGroundingExpectation:
      "Reference the specific symptoms, components, or constraints in the prompt rather than generic architecture talk.",
    reasoningLinksExpectation:
      "Trace from observed symptom to candidate cause to recommended action with explicit causal links.",
    uncertaintyBoundaryExpectation:
      "Mark which elements of the diagnosis depend on unverified assumptions and what evidence would confirm or refute them.",
    actionablePayoffExpectation:
      "Leave the reader with a concrete next step (the change to make, the metric to inspect, the test to run).",
  },
};

export interface CandidateContractInput {
  /** The user's original prompt body. */
  originalUserInput: string;
  /** The candidate body emitted by the synthesis model (post-stripping). */
  candidate: string;
  /** Locked / detected route family for the session. May be null when
   *  the synthesizer was unable to obtain a route decision (very rare —
   *  every session should carry a route by the time synthesis runs). */
  routeFamily: SynthesisRouteFamily | null;
}

export interface CandidateContractResult {
  /** True when the candidate cleared every contract check. */
  pass: boolean;
  /** Specific failure class on failure; null on pass. Surfaced
   *  through the synthesis result and admin telemetry. */
  failureClass: SynthesisFailureClass | null;
  /** Human-readable detail (sanitized; no raw user content) for
   *  audit logs. Null on pass. */
  failureDetail: string | null;
  /**
   * Set to true only for the confirmed route-contamination branch of
   * `structural_candidate_invalid` (cross-route section-header bleed —
   * e.g. commerce/compliance headers inside a personal-advisory answer).
   * Distinguishes genuine contamination from an ordinary missed-heuristic-
   * phrase failure that happens to share the same `failureClass` string.
   * The string value is intentionally left unchanged (not split into a
   * new failure class) to avoid widening the blast radius across the
   * other places in the codebase that switch on
   * `"structural_candidate_invalid"`. See `isFatalCandidateContractFailure`,
   * which is the single source of truth for consuming this flag.
   */
  routeContamination?: boolean;
}

/**
 * Fatal vs. repairable candidate-contract failure classification.
 *
 * `validateSynthesisCandidate` conflates two very different situations
 * under `structural_candidate_invalid`: (a) genuine route contamination
 * (e.g. a personal-advisory answer bleeding commerce/compliance section
 * headers from another route) and (b) an otherwise coherent, substantive
 * answer that simply doesn't happen to contain one of the heuristic
 * regex-recognized reasoning/uncertainty/payoff phrases. Only (a) — plus
 * empty output and boilerplate refusal — represents output that must
 * never reach the user. (b) is a style/completeness weakness that should
 * trigger repair (retry / advisory recovery), never outright withholding
 * of an otherwise-usable answer (the car-02 class of failure).
 *
 * This predicate is the SINGLE SOURCE OF TRUTH for "is this failure fatal
 * enough to block publication." Every consumer that branches on
 * `verdict.failureClass` for a withhold/reject/rescue-eligibility decision
 * (`final-answer-resolver.ts`, `phase-controller.ts`) MUST use this
 * function instead of hand-rolling a parallel failureClass check, or the
 * fatal/repairable line will drift out of sync between call sites again.
 *
 * Fatal (must block / withhold):
 *   - missing_core_input            — no usable prompt to ground synthesis
 *   - candidate_generation_empty    — model returned empty/trivially short
 *   - boilerplate_abstain_generated — refusal / banned-phrase hedge body
 *   - structural_candidate_invalid  WITH routeContamination === true
 *     — confirmed cross-route section-header contamination
 *
 * Repairable (must NOT block; attempt repair, else publish the original
 * substantive candidate):
 *   - structural_candidate_invalid  WITHOUT routeContamination
 *     — missed heuristic phrase(s) only
 *   - route_prompt_mismatch         — route/prompt shape mismatch heuristic
 *   - sentence_count_advisory_degradation — explicit non-hard-fail marker
 */
export function isFatalCandidateContractFailure(
  verdict: Pick<CandidateContractResult, "failureClass" | "routeContamination">,
): boolean {
  switch (verdict.failureClass) {
    case "missing_core_input":
    case "candidate_generation_empty":
    case "boilerplate_abstain_generated":
      return true;
    case "structural_candidate_invalid":
      return verdict.routeContamination === true;
    default:
      return false;
  }
}

const STOPWORDS = new Set([
  "the", "a", "an", "and", "or", "but", "if", "of", "to", "for", "on", "in",
  "is", "it", "with", "as", "by", "at", "be", "are", "was", "were", "this",
  "that", "these", "those", "from", "into", "than", "then", "there", "their",
  "they", "them", "what", "when", "where", "which", "who", "whom", "whose",
  "how", "why", "you", "your", "we", "our", "us", "i", "me", "my", "mine",
  "do", "does", "did", "should", "would", "could", "can", "may", "might",
  "have", "has", "had", "been", "being", "about", "above", "below", "under",
  "over", "such", "some", "any", "no", "not", "yes", "so", "very", "much",
  "more", "less", "also", "only", "just", "even", "still", "again", "ever",
  "while", "before", "after", "during", "without", "within", "across",
  "between", "among", "through", "around", "off", "up", "down", "out",
]);

function tokenizePromptKeywords(input: string): string[] {
  const cleaned = input.toLowerCase().replace(/[^a-z0-9\s]/g, " ");
  const tokens = cleaned.split(/\s+/).filter(Boolean);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const t of tokens) {
    if (t.length < 5) continue;
    if (STOPWORDS.has(t)) continue;
    if (seen.has(t)) continue;
    seen.add(t);
    out.push(t);
  }
  return out;
}

const REASONING_LINK_PATTERNS: RegExp[] = [
  /\bbecause\b/i,
  /\bsince\b/i,
  /\bwhich (suggests|implies|means|points|indicates)\b/i,
  /\bthis (suggests|implies|means|points|indicates|reflects|signals|conveys)\b/i,
  /\b(therefore|thus|hence|consequently)\b/i,
  /\bgiven that\b/i,
  /\bfollows from\b/i,
  /\bif .* then\b/i,
  /\b(reflects|reveals|exposes|signals|indicates|conveys)\b/i,
  // ── Task #1237: recognize canonical-shell + markdown-style reasoning
  // headers produced by route-aware synthesis builders. The shell's
  // `WHAT MATTERS MOST` section is the explicit reasoning chain that
  // links the answer to the prompt, and `## Reasoning links` is the
  // markdown-style equivalent some routes may emit. Marker is scoped
  // exclusively to reasoning-link recognition (no double-counting in
  // ACTIONABLE_PAYOFF — see comment there).
  /^(\s*#{1,6}\s*)?WHAT\s+MATTERS\s+MOST\b/im,
  /^\s*#{1,6}\s*Reasoning\s+links?\b/im,
];

const UNCERTAINTY_BOUNDARY_PATTERNS: RegExp[] = [
  /\b(however|though|although|but)\b/i,
  /\b(depends on|conditional on|contingent on)\b/i,
  /\b(one reading|another reading|alternatively|on the other hand)\b/i,
  /\b(less certain|not certain|uncertain|with the caveat|caveat)\b/i,
  /\b(would change if|would flip if|reverses if|under conditions where)\b/i,
  /\b(limit(s|ation|ations)?|boundary|boundaries)\b/i,
  // ── Task #1237: canonical-shell + markdown-style uncertainty markers ──
  /^(\s*#{1,6}\s*)?WHERE\s+THIS\s+GETS\s+UNSTABLE\b/im,
  /^(\s*#{1,6}\s*)?WHEN\s+THE\s+ANSWER\s+CHANGES\b/im,
  /^\s*#{1,6}\s*Uncertainty\s+boundary\b/im,
];

const ACTIONABLE_PAYOFF_PATTERNS: RegExp[] = [
  /\b(recommend|recommendation|suggest|advise|the takeaway|bottom line|net assessment|on balance|the verdict|the call|next step|approach this|treat this)\b/i,
  /\b(I would|the framing|read it as|interpret it as)\b/i,
  // ── Task #1237: canonical-shell + markdown-style payoff markers.
  // NOTE: `WHAT MATTERS MOST` is intentionally NOT included here — that
  // header serves the reasoning-link contract (see REASONING_LINK_PATTERNS).
  // Reusing the same header across two contract checks would risk passing
  // a candidate that has reasoning structure but no payoff statement, which
  // would be a silent loosening of the validator. Payoff is recognized only
  // via genuine payoff signals: `BOTTOM LINE`, `## Usable takeaway`, or
  // any of the natural-prose payoff verbs above.
  /^(\s*#{1,6}\s*)?BOTTOM\s+LINE\b/im,
  /^\s*#{1,6}\s*(Usable\s+takeaway|Direct\s+answer|Recommendation)\b/im,
];

/**
 * Task #1237 — `personal_advisory_reflection` route-contamination guard.
 *
 * When the synthesis route is locked to `personal_advisory_reflection`,
 * the candidate body must NOT contain section markers that belong to the
 * symbolic_creative_platform / commerce / compliance routes. Phase
 * outputs from those routes occasionally bleed into the synthesizer's
 * context, and a contaminated body presented under an advisory route
 * fails the user's expectation of a personal-reflective response.
 *
 * The guard is intentionally narrow — it scans only for section header
 * patterns that are unmistakably from the contaminating routes (e.g.
 * "Compliance Review", "Platform Guideline Risk", "Affiliate Prompts",
 * "Tag Reporting", "Bundle Construction", "Use Case Variants",
 * "Traffic Forecasting", "Product Resonance Targeting"). Pure word
 * matches like "playlist" or "song" are not flagged because they may
 * legitimately appear inside a personal-reflective answer.
 *
 * On hit, the validator returns `structural_candidate_invalid` with a
 * `route_contamination` detail so admin telemetry can attribute the
 * structural failure to contamination rather than generic thinness.
 */
const PERSONAL_ADVISORY_BANNED_SECTION_PATTERNS: RegExp[] = [
  // Commerce / marketing route contamination
  /\bCompliance\s+Review\b/i,
  /\bPlatform\s+Guideline(s)?\s+Risk\b/i,
  /\bModeration\s+Risk\b/i,
  /\bTag\s+Reporting\b/i,
  /\bAffiliate\s+(Prompts?|Recommendations?)\b/i,
  /\bBundle\s+Construction\b/i,
  /\bSuppression\s+Risk\b/i,
  /\bUse[-\s]+Case\s+Variants?\b/i,
  /\bTraffic\s+Forecast(ing)?\b/i,
  /\bProduct\s+Resonance\s+Targeting\b/i,
  /\b(Operational|Marketing)\s+Workflow\b/i,
  /\bPackaging\s+Strategy\b/i,
  // Stakeholder / process / validation contamination — these are
  // organizational-process language that should never appear in a
  // personal-reflective answer.
  /\bStakeholder\s+Feedback\b/i,
  /\bStakeholder\s+(Sign[-\s]?off|Review)\b/i,
  /\bDeliverables\s+Verified\b/i,
  /\b(Validation|Verification)\s+Complete\b/i,
  /\bAcceptance\s+Criteria\b/i,
  /\bSign[-\s]?off\s+Required\b/i,
  // Music-recommendation contamination as section markers — only the
  // header forms (with a trailing colon or as markdown heading) are
  // banned. Pure word matches like "song" or "playlist" appearing
  // inline in a reflective answer are NOT flagged because the prompt
  // legitimately may reference songs/artists/playlists.
  /^(\s*#{1,6}\s*)?Recommended\s+(Songs?|Artists?|Albums?|Playlists?)\s*:?\s*$/im,
  /^(\s*#{1,6}\s*)?(Song|Artist|Album|Playlist)\s+Recommendations?\s*:?\s*$/im,
  /^(\s*#{1,6}\s*)?Suggested\s+Tracks?\s*:?\s*$/im,
];

const HEDGE_BOILERPLATE_PATTERNS: RegExp[] = [
  /\b(unable to (?:provide|give|offer)|cannot (?:provide|give|offer))\b.*\b(answer|response|guidance)\b/i,
  /\bnot enough (information|context|detail)\b.*\b(to (?:provide|give|answer|respond))\b/i,
  /\bwithout (more|further) (?:context|information|detail)\b.*\b(cannot|unable|difficult to)\b/i,
];

/**
 * Validate a synthesized candidate against the per-route contract and the
 * boilerplate / structural / banned-phrase checks.
 *
 * The validator is conservative: it only fires when the candidate
 * exhibits a clear failure pattern. Soft quality concerns (length,
 * tone, etc.) remain the job of the existing quality gate downstream.
 *
 * Failure-class precedence (first match wins):
 *   1. missing_core_input            — input missing / empty prompt
 *   2. candidate_generation_empty    — candidate empty or trivially short
 *   3. boilerplate_abstain_generated — banned phrase or hedge-only body
 *   4. route_prompt_mismatch         — locked route is structurally
 *                                      inconsistent with the prompt shape:
 *                                      the prompt contains ZERO lexical
 *                                      signals from the locked family's
 *                                      `ROUTE_PROMPT_SHAPE_SIGNALS` set.
 *                                      Conservative — any single signal hit
 *                                      passes; symbolic / diagnostic families
 *                                      have no signal set and are skipped.
 *   5. structural_candidate_invalid  — passes none of: prompt grounding,
 *                                      reasoning links, actionable payoff.
 */
export function validateSynthesisCandidate(input: CandidateContractInput): CandidateContractResult {
  const original = (input.originalUserInput ?? "").trim();
  if (original.length < 10) {
    return {
      pass: false,
      failureClass: "missing_core_input",
      failureDetail: `originalUserInput length=${original.length} (<10) — cannot synthesize without prompt`,
    };
  }

  const candidate = (input.candidate ?? "").trim();
  if (candidate.length < 200) {
    return {
      pass: false,
      failureClass: "candidate_generation_empty",
      failureDetail: `candidate length=${candidate.length} (<200) — model returned empty / trivially short body`,
    };
  }

  const lowered = candidate.toLowerCase();
  for (const phrase of SYNTHESIS_BANNED_PHRASES) {
    if (lowered.includes(phrase.toLowerCase())) {
      return {
        pass: false,
        failureClass: "boilerplate_abstain_generated",
        failureDetail: `banned phrase present: "${phrase}"`,
      };
    }
  }
  for (const pat of HEDGE_BOILERPLATE_PATTERNS) {
    if (pat.test(candidate)) {
      return {
        pass: false,
        failureClass: "boilerplate_abstain_generated",
        failureDetail: `hedge boilerplate pattern matched: ${pat.source}`,
      };
    }
  }

  const lockedFamily = input.routeFamily;

  // ── Task #1237: personal_advisory_reflection route-contamination guard ──
  // Scans candidate body for section headers that belong to other routes
  // (commerce / compliance / symbolic_creative). Fires only when the locked
  // route is personal_advisory_reflection — other routes legitimately use
  // some of these headers and are not subject to this guard.
  //
  // Runs BEFORE route_prompt_mismatch so that a structurally contaminated
  // body returns a fatal structural_candidate_invalid verdict even when the
  // user's prompt has no PAR shape signals (route_prompt_mismatch is
  // non-fatal and would otherwise short-circuit before reaching this guard).
  if (lockedFamily === "personal_advisory_reflection") {
    const contaminationHits: string[] = [];
    for (const pat of PERSONAL_ADVISORY_BANNED_SECTION_PATTERNS) {
      const m = candidate.match(pat);
      if (m) contaminationHits.push(m[0]);
    }
    if (contaminationHits.length > 0) {
      return {
        pass: false,
        failureClass: "structural_candidate_invalid",
        failureDetail: `route_contamination: personal_advisory_reflection candidate contains banned section markers from contaminating routes — hits=[${contaminationHits.slice(0, 5).join(", ")}]`,
        routeContamination: true,
      };
    }
  }

  // ── route_prompt_mismatch detector ──────────────────────────────────────
  // Fires when the locked route family is structurally inconsistent with
  // the user's prompt shape — i.e. the prompt contains ZERO lexical
  // signals from the family's signal set. Conservative on purpose: any
  // single signal hit lets the prompt pass. Symbolic / diagnostic
  // families have no signal set and are skipped (legitimate domain
  // breadth means we can't reliably miscall them).
  if (lockedFamily) {
    const signals = ROUTE_PROMPT_SHAPE_SIGNALS[lockedFamily];
    if (signals && signals.length > 0) {
      const promptLower = original.toLowerCase();
      const hits = signals.filter(s => promptLower.includes(s)).length;
      if (hits === 0) {
        return {
          pass: false,
          failureClass: "route_prompt_mismatch",
          failureDetail: `route=${lockedFamily} locked but prompt contains no shape signals from that family (0 hits across ${signals.length} canonical markers) — likely route-classifier miscategorization`,
        };
      }
    }
  }

  const promptKeywords = tokenizePromptKeywords(original);
  const distinctKeywordHits = promptKeywords.filter(k => lowered.includes(k)).length;
  const promptGroundingPass = distinctKeywordHits >= 2;

  let reasoningLinksPass = false;
  for (const pat of REASONING_LINK_PATTERNS) {
    if (pat.test(candidate)) { reasoningLinksPass = true; break; }
  }

  let uncertaintyBoundaryPass = false;
  for (const pat of UNCERTAINTY_BOUNDARY_PATTERNS) {
    if (pat.test(candidate)) { uncertaintyBoundaryPass = true; break; }
  }

  let actionablePayoffPass = false;
  for (const pat of ACTIONABLE_PAYOFF_PATTERNS) {
    if (pat.test(candidate)) { actionablePayoffPass = true; break; }
  }

  // Structural validity = at least 3 of the 4 contract elements present.
  // This is intentionally permissive — the goal is to block boilerplate and
  // empty hedge bodies, not to second-guess legitimate substantive answers
  // that may be missing one of the heuristic patterns. Quality gates
  // downstream still enforce stricter requirements.
  const structuralChecks = [
    { name: "prompt_grounding", pass: promptGroundingPass },
    { name: "reasoning_links", pass: reasoningLinksPass },
    { name: "uncertainty_boundary", pass: uncertaintyBoundaryPass },
    { name: "actionable_payoff", pass: actionablePayoffPass },
  ];
  const passingStructural = structuralChecks.filter(c => c.pass).length;
  if (passingStructural < 3) {
    const missing = structuralChecks.filter(c => !c.pass).map(c => c.name);
    return {
      pass: false,
      failureClass: "structural_candidate_invalid",
      failureDetail: `candidate failed ${structuralChecks.length - passingStructural}/4 contract elements: missing=[${missing.join(",")}]`,
    };
  }

  return { pass: true, failureClass: null, failureDetail: null };
}

/**
 * Determine whether a value is one of the known `SynthesisFailureClass`
 * literals. Useful for serializers / telemetry projectors that want to
 * narrow incoming `unknown` values.
 */
export function isSynthesisFailureClass(value: unknown): value is SynthesisFailureClass {
  return typeof value === "string" && (SYNTHESIS_FAILURE_CLASSES as readonly string[]).includes(value);
}

/**
 * Task #2393 — Semantic coverage record.
 *
 * Produced by `evaluatePromptCoverage` (advisory-obligation-validator.ts)
 * for every synthesis candidate before selector entry. A candidate that
 * fails `explicitQuestionAnswered` or `centralDilemmaAddressed` is routed
 * to the coverage repair pass before submission, or marked with
 * `deliveryEligible: false` when no repair slot remains.
 */
export interface PromptQuestionCoverage {
  /** True when the candidate directly engages with the user's primary question. */
  explicitQuestionAnswered: boolean;
  /**
   * True when the candidate addresses the central dilemma as a distinct
   * issue — not just mentioning the topic generically. For prompts with
   * required distinctions this means the answer names the specific
   * distinguishing concepts, not treats them as a single process.
   */
  centralDilemmaAddressed: boolean;
  /** Fact texts from materialFacts whose content was referenced in the candidate. */
  keyFactsUsed: string[];
  /** Fact texts from critical materialFacts that the candidate does not reference. */
  unresolvedFacts: string[];
  /** True when the candidate contains a recommendation or directional lean. */
  recommendationPresent: boolean;
  /** True when reasoning references specific facts, not just generic topic commentary. */
  reasoningSpecificToFacts: boolean;
  /** True when the candidate closes with a concrete actionable next step. */
  concreteNextActionPresent: boolean;
}

/**
 * Task #1231 — `WITHHELD_MISSING_CORE_OUTPUT` attribution invariant.
 *
 * Every persisted record whose `publicationReasonCode` is
 * `WITHHELD_MISSING_CORE_OUTPUT` MUST carry a non-null
 * `synthesisFailureClass` so admin telemetry and downstream incident
 * tooling can attribute the withhold without having to re-derive the
 * cause from the audit log.
 *
 * Several non-synthesis exits in `phase-controller.ts` (delivery-gate
 * structural rejection, fail-closed canonical-resolver-unavailable, and
 * the R6 core-fields-missing branch in `publication-state.ts`) write
 * this reason code without the synthesizer's candidate-contract validator
 * ever running, which leaves the class null. This helper produces the
 * authoritative attribution for those branches.
 *
 * Precedence (first match wins):
 *   1. reason code is not WITHHELD_MISSING_CORE_OUTPUT       → return null
 *      (helper is a no-op outside its narrow contract).
 *   2. an upstream class is already attached                 → return null
 *      (idempotent — never overwrite the synthesizer's own attribution).
 *   3. synth-validation state is `core_fields_missing`       →
 *      `structural_candidate_invalid` (R6 path: body may be present but
 *      certificate decision fields are absent).
 *   4. synthesized output is empty / absent                  →
 *      `candidate_generation_empty`.
 *   5. synthesized output is trivially short (<200 chars)    →
 *      `candidate_generation_empty` (mirrors the wrapper threshold in
 *      `applySynthesisCandidateContract`).
 *   6. substantive body present but downstream still demanded
 *      WITHHELD_MISSING_CORE_OUTPUT                          →
 *      `structural_candidate_invalid` (the body did not satisfy the
 *      substantive-output contract checked in
 *      `publication-state.ts#isSubstantiveOutput`).
 *
 * The function is pure — callers spread the returned fields into their
 * AI patch when non-null.
 */
export interface MissingCoreOutputAttributionInput {
  publicationReasonCode: string | null | undefined;
  existingSynthesisFailureClass?: SynthesisFailureClass | string | null | undefined;
  synthValidationState?: string | null | undefined;
  synthesizedOutput?: string | null | undefined;
}

export interface MissingCoreOutputAttribution {
  synthesisFailureClass: SynthesisFailureClass;
  synthesisFailureDetail: string;
}

export function deriveMissingCoreOutputAttribution(
  input: MissingCoreOutputAttributionInput,
): MissingCoreOutputAttribution | null {
  if (input.publicationReasonCode !== "WITHHELD_MISSING_CORE_OUTPUT") {
    return null;
  }
  if (
    typeof input.existingSynthesisFailureClass === "string" &&
    input.existingSynthesisFailureClass.length > 0
  ) {
    return null;
  }

  const trimmed = (input.synthesizedOutput ?? "").trim();

  if (input.synthValidationState === "core_fields_missing") {
    return {
      synthesisFailureClass: "structural_candidate_invalid",
      synthesisFailureDetail:
        "WITHHELD_MISSING_CORE_OUTPUT — core decision fields missing in synthesized output (certificate projection could not confirm decision/why/next_action).",
    };
  }

  if (trimmed.length === 0) {
    return {
      synthesisFailureClass: "candidate_generation_empty",
      synthesisFailureDetail:
        "WITHHELD_MISSING_CORE_OUTPUT — synthesizedOutput absent or empty at delivery time.",
    };
  }

  if (trimmed.length < 200) {
    return {
      synthesisFailureClass: "candidate_generation_empty",
      synthesisFailureDetail: `WITHHELD_MISSING_CORE_OUTPUT — synthesizedOutput length=${trimmed.length} (<200) at delivery time.`,
    };
  }

  return {
    synthesisFailureClass: "structural_candidate_invalid",
    synthesisFailureDetail: `WITHHELD_MISSING_CORE_OUTPUT — synthesizedOutput length=${trimmed.length} did not satisfy the substantive-output contract.`,
  };
}
