import { storage, type TransactionDB } from "../../../storage";
import { logSessionEvent } from "../audit-logger";
import { createHash } from "crypto";
import type {
  EvidenceItem,
  EvidenceClaim,
  CredibilityDimensionScore,
  EvidenceConflict,
  BroadTermDefinition,
  EvidenceDecisionOutcome,
} from "@shared/schema";
import {
  evidenceItems,
  evidenceClaims,
  credibilityDimensionScores,
  evidenceConflicts,
  broadTermDefinitions,
  evidenceDecisionOutcomes,
} from "@shared/schema";

// ── Source Type Classification (Section 3) ────────────────────────────────────

export type SourceTypeClass = "A" | "B" | "C" | "D" | "E" | "F" | "G" | "H" | "I" | "J";

const SOURCE_TYPE_MAP: Record<SourceTypeClass, { label: string; defaultPrior: number }> = {
  A: { label: "Direct System Telemetry", defaultPrior: 0.90 },
  B: { label: "Aggregated Behavioral Metrics", defaultPrior: 0.80 },
  C: { label: "Structured Survey Data", defaultPrior: 0.70 },
  D: { label: "Peer-Reviewed Research", defaultPrior: 0.78 },
  E: { label: "Preprint / Non-Peer-Reviewed Research", defaultPrior: 0.55 },
  F: { label: "Secondary Reporting", defaultPrior: 0.40 },
  G: { label: "Prompt-Provided Claim", defaultPrior: 0.15 },
  H: { label: "Single-User Anecdote", defaultPrior: 0.25 },
  I: { label: "Expert Annotation", defaultPrior: 0.60 },
  J: { label: "Unknown Source", defaultPrior: 0.10 },
};

const SOURCE_LABEL_TO_CLASS: Record<string, SourceTypeClass> = {};
for (const [cls, info] of Object.entries(SOURCE_TYPE_MAP)) {
  SOURCE_LABEL_TO_CLASS[info.label.toLowerCase()] = cls as SourceTypeClass;
}

const PHASE_SOURCE_MAP: Record<string, SourceTypeClass> = {
  "phase i": "I",
  "phase ii": "I",
  "phase iii": "I",
  "phase iv": "I",
  "phase v": "I",
  "phase vi": "I",
  "phase vii": "I",
  "phase viii": "I",
  "phase ix": "B",
  "phase x": "I",
  "phase xi": "I",
  "phase xii": "I",
  "phase xiii": "I",
  "phase xiv": "I",
  "phase xv": "I",
  "phase xv-b": "B",
  "literal observation": "A",
  "symbolic interpretation": "I",
  "emotional/tonal": "I",
  "traffic simulation": "B",
  "discovery forecasting": "B",
  "behavioral resonance": "B",
  "resonance pattern registry": "B",
};

export function classifySourceType(sourceName: string): { sourceClass: SourceTypeClass; label: string; defaultPrior: number } {
  const lower = sourceName.toLowerCase();

  for (const [key, cls] of Object.entries(PHASE_SOURCE_MAP)) {
    if (lower.includes(key)) {
      return { sourceClass: cls, ...SOURCE_TYPE_MAP[cls] };
    }
  }

  if (lower.includes("telemetry") || lower.includes("clickstream") || lower.includes("hover") || lower.includes("scroll")) {
    return { sourceClass: "A", ...SOURCE_TYPE_MAP.A };
  }
  if (lower.includes("aggregated") || lower.includes("average") || lower.includes("rate") || lower.includes("metric")) {
    return { sourceClass: "B", ...SOURCE_TYPE_MAP.B };
  }
  if (lower.includes("survey") || lower.includes("likert") || lower.includes("questionnaire")) {
    return { sourceClass: "C", ...SOURCE_TYPE_MAP.C };
  }
  if (lower.includes("peer-review") || lower.includes("journal") || lower.includes("meta-analy") || lower.includes("systematic review")) {
    return { sourceClass: "D", ...SOURCE_TYPE_MAP.D };
  }
  if (lower.includes("preprint") || lower.includes("arxiv") || lower.includes("working paper")) {
    return { sourceClass: "E", ...SOURCE_TYPE_MAP.E };
  }
  if (lower.includes("blog") || lower.includes("news") || lower.includes("article") || lower.includes("summary") || lower.includes("secondary")) {
    return { sourceClass: "F", ...SOURCE_TYPE_MAP.F };
  }
  if (lower.includes("prompt") || lower.includes("user claim") || lower.includes("assertion")) {
    return { sourceClass: "G", ...SOURCE_TYPE_MAP.G };
  }
  if (lower.includes("anecdot") || lower.includes("single user") || lower.includes("personal")) {
    return { sourceClass: "H", ...SOURCE_TYPE_MAP.H };
  }
  if (lower.includes("expert") || lower.includes("annotation") || lower.includes("reviewer") || lower.includes("specialist")) {
    return { sourceClass: "I", ...SOURCE_TYPE_MAP.I };
  }
  if (lower.includes("phase") && lower.includes("output")) {
    return { sourceClass: "I", ...SOURCE_TYPE_MAP.I };
  }
  return { sourceClass: "J", ...SOURCE_TYPE_MAP.J };
}

// ── Evidence Type Classification (Section 4) ──────────────────────────────────

export const EVIDENCE_TYPES = [
  "direct_measurement",
  "aggregated_measurement",
  "self_report",
  "observational_report",
  "inferential_interpretation",
  "literature_finding",
  "causal_finding",
  "correlational_finding",
  "expert_judgment",
  "anecdotal_account",
  "synthetic_prompt_condition",
] as const;
export type EvidenceType = typeof EVIDENCE_TYPES[number];

export function classifyEvidenceType(text: string, sourceClass: SourceTypeClass): EvidenceType {
  const lower = text.toLowerCase();
  if (sourceClass === "A") return "direct_measurement";
  if (sourceClass === "B") return "aggregated_measurement";
  if (sourceClass === "G") return "synthetic_prompt_condition";
  if (sourceClass === "H") return "anecdotal_account";
  if (lower.includes("caus") && (lower.includes("effect") || lower.includes("result"))) return "causal_finding";
  if (lower.includes("correlat")) return "correlational_finding";
  if (lower.includes("self-report") || lower.includes("survey response")) return "self_report";
  if (lower.includes("observ")) return "observational_report";
  if (lower.includes("interpret") || lower.includes("infer")) return "inferential_interpretation";
  if (lower.includes("research") || lower.includes("study") || lower.includes("paper") || lower.includes("finding")) return "literature_finding";
  if (sourceClass === "I") return "expert_judgment";
  return "observational_report";
}

// ── Claim Categories (Section 2) ──────────────────────────────────────────────

export const CLAIM_CATEGORIES = [
  "behavioral",
  "interpretive",
  "emotional",
  "causal",
  "correlational",
  "descriptive",
  "methodological",
  "meta_analytic",
  "normative",
] as const;
export type ClaimCategory = typeof CLAIM_CATEGORIES[number];

export function classifyClaimCategory(claimText: string): ClaimCategory {
  const lower = claimText.toLowerCase();
  if (lower.includes("caus") || lower.includes("led to") || lower.includes("resulted in") || lower.includes("because")) return "causal";
  if (lower.includes("correlat") || lower.includes("co-occur") || lower.includes("associated with")) return "correlational";
  if (lower.includes("method") || lower.includes("sample") || lower.includes("respondent") || lower.includes("instrument")) return "methodological";
  if (lower.includes("meta-analy") || lower.includes("systematic review")) return "meta_analytic";
  if (lower.includes("should") || lower.includes("ought") || lower.includes("must be read as")) return "normative";
  if (lower.includes("emotion") || lower.includes("feel") || lower.includes("affect") || lower.includes("mood")) return "emotional";
  if (lower.includes("interpret") || lower.includes("perceived") || lower.includes("saw it as") || lower.includes("viewed as")) return "interpretive";
  if (lower.includes("behav") || lower.includes("click") || lower.includes("save") || lower.includes("share") || lower.includes("engage")) return "behavioral";
  return "descriptive";
}

// ── Broad Term Detection (Section 6) ──────────────────────────────────────────

const BROAD_TERMS = new Set([
  "engagement", "resonance", "humor", "satire", "grief", "emotional impact",
  "conversion", "trust", "attention", "interpretation", "audience response",
  "strong reaction", "meaningful", "relevance", "influence", "virality",
  "private sharing", "public sharing", "confusion", "discomfort", "credibility",
  "evidence", "support", "contradiction",
]);

const ADDITIONAL_BROAD_PATTERNS = [
  /\b(high[- ]quality)\b/i,
  /\b(low[- ]quality)\b/i,
  /\b(effective(?:ness)?)\b/i,
  /\b(impactful|impact)\b/i,
  /\b(popular(?:ity)?)\b/i,
  /\b(success(?:ful)?)\b/i,
  /\b(valuable|value)\b/i,
  /\b(authentic(?:ity)?)\b/i,
  /\b(innovative|innovation)\b/i,
  /\b(intuitive)\b/i,
  /\b(compelling)\b/i,
  /\b(user[- ]friendly)\b/i,
  /\b(brand[- ]awareness)\b/i,
  /\b(sentiment)\b/i,
  /\b(loyalty)\b/i,
  /\b(satisfaction)\b/i,
  /\b(well[- ]received)\b/i,
  /\b(appealing|appeal)\b/i,
];

export function detectBroadTerms(text: string): string[] {
  const lower = text.toLowerCase();
  const found: string[] = [];
  for (const term of BROAD_TERMS) {
    if (lower.includes(term)) found.push(term);
  }
  for (const pattern of ADDITIONAL_BROAD_PATTERNS) {
    const match = text.match(pattern);
    if (match && match[1]) {
      const normalized = match[1].toLowerCase();
      if (!found.includes(normalized)) found.push(normalized);
    }
  }
  return found;
}

export function operationalizeTerm(termName: string): {
  localOperationalDefinition: string;
  measurableIndicators: string[];
  ambiguityNotes: string;
} {
  const definitions: Record<string, { def: string; indicators: string[]; notes: string }> = {
    engagement: {
      def: "Observable sustained interaction with the artifact beyond initial glance, including hover time, revisit behavior, save actions, or detailed scan behavior",
      indicators: ["hover_duration", "repeat_views", "scroll_pause", "zoom", "save_rate"],
      notes: "Engagement does not automatically mean approval, resonance, or purchase intent",
    },
    resonance: {
      def: "Measurable alignment between symbolic content and user behavioral response patterns that indicate personal significance",
      indicators: ["repeat_view_rate", "save_rate", "share_rate", "dwell_time", "return_visit"],
      notes: "Resonance is not equivalent to agreement or positive sentiment",
    },
    humor: {
      def: "User behavioral signals indicating amusement or comedic interpretation of content",
      indicators: ["share_rate_in_social_context", "comment_sentiment", "emoji_usage", "context_of_sharing"],
      notes: "Humor does not imply lack of seriousness or depth",
    },
    satire: {
      def: "Content structure using irony, exaggeration, or ridicule to critique, as evidenced by compositional analysis",
      indicators: ["irony_detection", "exaggeration_markers", "target_identification", "tonal_contrast"],
      notes: "Satire detection requires cultural context awareness",
    },
    grief: {
      def: "Behavioral and symbolic indicators of loss-processing engagement patterns",
      indicators: ["prolonged_dwell_time", "return_visits", "private_save_rate", "low_share_rate"],
      notes: "Grief engagement often manifests as quiet sustained attention rather than active sharing",
    },
    "emotional impact": {
      def: "Observable changes in user behavior attributable to emotional response to content",
      indicators: ["behavioral_shift_post_exposure", "engagement_intensity_change", "save_or_share_decisions"],
      notes: "Impact does not specify valence  -  can be positive or negative",
    },
    conversion: {
      def: "User completing a defined target action after content exposure",
      indicators: ["click_through_rate", "purchase_completion", "signup_rate", "download_rate"],
      notes: "Conversion is context-dependent and must specify the target action",
    },
    trust: {
      def: "User willingness to rely on or act upon information from a source without additional verification",
      indicators: ["return_visit_rate", "action_completion_rate", "recommendation_following"],
      notes: "Trust is not binary and varies by context and domain",
    },
    attention: {
      def: "Measurable allocation of user cognitive resources to content",
      indicators: ["view_duration", "scroll_depth", "focus_events", "tab_switching_rate"],
      notes: "Attention does not imply comprehension or agreement",
    },
    interpretation: {
      def: "User-constructed meaning from content, as expressed through behavioral or verbal signals",
      indicators: ["comment_content", "sharing_context", "tagging_behavior", "response_framing"],
      notes: "Multiple valid interpretations may coexist",
    },
    "audience response": {
      def: "Aggregate behavioral and engagement signals from the target audience",
      indicators: ["engagement_rate", "sentiment_distribution", "action_rates", "abandonment_rate"],
      notes: "Aggregate response may mask subgroup divergence",
    },
    "strong reaction": {
      def: "Behavioral signals exceeding baseline thresholds by a significant margin",
      indicators: ["engagement_deviation_from_mean", "share_rate_spike", "comment_volume"],
      notes: "Strong reaction can be positive or negative",
    },
    meaningful: {
      def: "Content that produces sustained engagement patterns indicating personal significance beyond surface interest",
      indicators: ["return_rate", "save_rate", "extended_dwell_time", "private_sharing"],
      notes: "Meaningfulness is subjective and culturally dependent",
    },
    relevance: {
      def: "Degree to which evidence or content directly addresses the current analytical construct",
      indicators: ["domain_match", "temporal_alignment", "population_fit"],
      notes: "High relevance does not guarantee accuracy",
    },
    influence: {
      def: "Measurable change in downstream behavior or belief attributable to content exposure",
      indicators: ["pre_post_behavior_change", "decision_attribution", "persuasion_metrics"],
      notes: "Influence attribution requires careful causal reasoning",
    },
    virality: {
      def: "Rate of content propagation through social sharing networks exceeding organic discovery rates",
      indicators: ["share_chain_length", "velocity_of_spread", "cross_platform_appearance"],
      notes: "Virality does not imply quality, accuracy, or positive reception",
    },
    "private sharing": {
      def: "Content transmission through direct messaging or non-public channels",
      indicators: ["dm_share_rate", "email_forward_rate", "private_link_usage"],
      notes: "Private sharing often indicates deeper personal resonance",
    },
    "public sharing": {
      def: "Content transmission through visible social feeds or public platforms",
      indicators: ["repost_rate", "public_link_clicks", "social_media_mentions"],
      notes: "Public sharing involves social signaling considerations",
    },
    confusion: {
      def: "User behavioral signals indicating difficulty in constructing coherent meaning from content",
      indicators: ["rapid_navigation_changes", "help_seeking", "abandonment_after_brief_exposure", "erratic_scroll"],
      notes: "Confusion may be intentional (e.g., surrealist art) or unintentional",
    },
    discomfort: {
      def: "User behavioral signals indicating aversive response to content",
      indicators: ["rapid_exit", "negative_feedback_signals", "avoidance_behavior", "content_reporting"],
      notes: "Discomfort is distinct from disagreement or confusion",
    },
    credibility: {
      def: "Estimated likelihood that evidence is reliable enough to influence reasoning based on structured assessment",
      indicators: ["traceability", "verification_status", "methodological_quality", "independence"],
      notes: "Credibility is not truth  -  it is a structured reliability estimate",
    },
    evidence: {
      def: "Information introduced to adjust confidence in an interpretation, prediction, or model",
      indicators: ["source_traceability", "claim_specificity", "measurement_type"],
      notes: "Evidence presence does not equal evidence validity",
    },
    support: {
      def: "Evidence that increases confidence in a specific model or interpretation when accepted as credible",
      indicators: ["reasoning_weight", "directional_alignment", "convergence_with_other_evidence"],
      notes: "Support strength depends on both credibility and evidentiary strength",
    },
    contradiction: {
      def: "Two accepted claims that cannot both be true under the same interpretation and time frame",
      indicators: ["claim_polarity_opposition", "same_scope_verification", "temporal_alignment_check"],
      notes: "Apparent disagreement must pass scope/measurement/temporal checks before being declared contradiction",
    },
    "high quality": {
      def: "Artifact characteristics that correlate with elevated engagement, resonance, or conversion metrics relative to baseline",
      indicators: ["above_baseline_engagement", "positive_sentiment_ratio", "repeat_interaction_rate"],
      notes: "Quality is context-dependent and must be defined relative to specific metrics",
    },
    "high-quality": {
      def: "Artifact characteristics that correlate with elevated engagement, resonance, or conversion metrics relative to baseline",
      indicators: ["above_baseline_engagement", "positive_sentiment_ratio", "repeat_interaction_rate"],
      notes: "Quality is context-dependent and must be defined relative to specific metrics",
    },
    "low quality": {
      def: "Artifact characteristics that correlate with below-baseline engagement, resonance, or conversion metrics",
      indicators: ["below_baseline_engagement", "negative_sentiment_ratio", "high_abandonment_rate"],
      notes: "Low quality is relative to context and baseline performance",
    },
    "low-quality": {
      def: "Artifact characteristics that correlate with below-baseline engagement, resonance, or conversion metrics",
      indicators: ["below_baseline_engagement", "negative_sentiment_ratio", "high_abandonment_rate"],
      notes: "Low quality is relative to context and baseline performance",
    },
    effectiveness: {
      def: "Measurable achievement of a defined objective within a specified context and timeframe",
      indicators: ["goal_completion_rate", "conversion_lift", "behavioral_change_metric"],
      notes: "Effectiveness requires a predefined objective to be meaningful",
    },
    effective: {
      def: "Measurable achievement of a defined objective within a specified context and timeframe",
      indicators: ["goal_completion_rate", "conversion_lift", "behavioral_change_metric"],
      notes: "Effectiveness requires a predefined objective to be meaningful",
    },
    impact: {
      def: "Observable change in user behavior, perception, or outcome attributable to the artifact or intervention",
      indicators: ["behavioral_delta", "pre_post_comparison", "attribution_confidence"],
      notes: "Impact requires causal or quasi-causal evidence, not just correlation",
    },
    impactful: {
      def: "Observable change in user behavior, perception, or outcome attributable to the artifact or intervention",
      indicators: ["behavioral_delta", "pre_post_comparison", "attribution_confidence"],
      notes: "Impact requires causal or quasi-causal evidence, not just correlation",
    },
    popularity: {
      def: "Frequency of interaction, selection, or endorsement by users relative to comparable alternatives",
      indicators: ["selection_rate", "share_count", "view_count_relative", "ranking_position"],
      notes: "Popularity does not imply quality, resonance, or lasting engagement",
    },
    popular: {
      def: "Frequency of interaction, selection, or endorsement by users relative to comparable alternatives",
      indicators: ["selection_rate", "share_count", "view_count_relative", "ranking_position"],
      notes: "Popularity does not imply quality, resonance, or lasting engagement",
    },
    success: {
      def: "Achievement of predefined measurable objectives within specified constraints",
      indicators: ["objective_completion", "KPI_achievement", "threshold_met"],
      notes: "Success must be defined against explicit criteria before measurement",
    },
    successful: {
      def: "Achievement of predefined measurable objectives within specified constraints",
      indicators: ["objective_completion", "KPI_achievement", "threshold_met"],
      notes: "Success must be defined against explicit criteria before measurement",
    },
    value: {
      def: "Perceived or measured benefit relative to cost, effort, or opportunity cost in a specific context",
      indicators: ["benefit_cost_ratio", "willingness_to_pay", "perceived_utility_score"],
      notes: "Value is subjective and context-dependent without operational definition",
    },
    valuable: {
      def: "Perceived or measured benefit relative to cost, effort, or opportunity cost in a specific context",
      indicators: ["benefit_cost_ratio", "willingness_to_pay", "perceived_utility_score"],
      notes: "Value is subjective and context-dependent without operational definition",
    },
    authenticity: {
      def: "Degree to which content is perceived as genuine, unmanufactured, and consistent with source identity",
      indicators: ["consistency_score", "source_verification", "audience_trust_signal"],
      notes: "Authenticity perception varies by audience and cultural context",
    },
    authentic: {
      def: "Degree to which content is perceived as genuine, unmanufactured, and consistent with source identity",
      indicators: ["consistency_score", "source_verification", "audience_trust_signal"],
      notes: "Authenticity perception varies by audience and cultural context",
    },
    innovation: {
      def: "Introduction of novel approaches, features, or methods not previously observed in the relevant domain",
      indicators: ["novelty_score", "prior_art_comparison", "adoption_rate_of_new_element"],
      notes: "Innovation does not imply improvement without outcome measurement",
    },
    innovative: {
      def: "Introduction of novel approaches, features, or methods not previously observed in the relevant domain",
      indicators: ["novelty_score", "prior_art_comparison", "adoption_rate_of_new_element"],
      notes: "Innovation does not imply improvement without outcome measurement",
    },
    intuitive: {
      def: "User ability to accomplish tasks without external guidance or training, measurable via task completion metrics",
      indicators: ["time_to_first_action", "error_rate", "help_seeking_frequency", "task_completion_without_guidance"],
      notes: "Intuitiveness varies by user expertise level and cultural context",
    },
    compelling: {
      def: "Content characteristic that drives sustained attention and action beyond passive consumption",
      indicators: ["completion_rate", "action_after_exposure", "return_rate", "sharing_behavior"],
      notes: "Compelling is not synonymous with agreement or enjoyment",
    },
    "user friendly": {
      def: "System characteristic enabling task completion with minimal friction, errors, or cognitive load",
      indicators: ["task_success_rate", "error_rate", "time_on_task", "satisfaction_score"],
      notes: "User-friendliness depends on target user population and task complexity",
    },
    "user-friendly": {
      def: "System characteristic enabling task completion with minimal friction, errors, or cognitive load",
      indicators: ["task_success_rate", "error_rate", "time_on_task", "satisfaction_score"],
      notes: "User-friendliness depends on target user population and task complexity",
    },
    "brand awareness": {
      def: "Measurable recognition or recall of a brand identity among a defined audience segment",
      indicators: ["aided_recall_rate", "unaided_recall_rate", "brand_search_volume", "recognition_test_score"],
      notes: "Awareness does not equal preference, trust, or purchase intent",
    },
    "brand-awareness": {
      def: "Measurable recognition or recall of a brand identity among a defined audience segment",
      indicators: ["aided_recall_rate", "unaided_recall_rate", "brand_search_volume", "recognition_test_score"],
      notes: "Awareness does not equal preference, trust, or purchase intent",
    },
    sentiment: {
      def: "Classified emotional valence (positive, negative, neutral) of user-generated responses toward content",
      indicators: ["sentiment_classification_score", "valence_distribution", "intensity_measure"],
      notes: "Sentiment classification accuracy depends on context and language model quality",
    },
    loyalty: {
      def: "Sustained preferential behavior toward a brand or content source over time and across alternatives",
      indicators: ["repeat_purchase_rate", "retention_rate", "share_of_wallet", "churn_rate"],
      notes: "Loyalty may be habitual rather than attitudinal without deeper measurement",
    },
    satisfaction: {
      def: "Self-reported or behaviorally inferred fulfillment of user expectations after interaction",
      indicators: ["satisfaction_survey_score", "NPS", "repeat_usage", "complaint_rate"],
      notes: "Satisfaction is not equivalent to delight, loyalty, or long-term retention",
    },
    "well received": {
      def: "Positive aggregate audience response measured by engagement, sentiment, and behavioral outcome metrics",
      indicators: ["positive_sentiment_ratio", "engagement_rate", "share_rate", "low_bounce_rate"],
      notes: "Reception varies by audience segment and context",
    },
    "well-received": {
      def: "Positive aggregate audience response measured by engagement, sentiment, and behavioral outcome metrics",
      indicators: ["positive_sentiment_ratio", "engagement_rate", "share_rate", "low_bounce_rate"],
      notes: "Reception varies by audience segment and context",
    },
    appeal: {
      def: "Measurable attractiveness of content to a defined audience segment based on interaction patterns",
      indicators: ["click_through_rate", "selection_rate", "dwell_time", "return_visit_rate"],
      notes: "Appeal is audience-specific and does not imply universal attractiveness",
    },
    appealing: {
      def: "Measurable attractiveness of content to a defined audience segment based on interaction patterns",
      indicators: ["click_through_rate", "selection_rate", "dwell_time", "return_visit_rate"],
      notes: "Appeal is audience-specific and does not imply universal attractiveness",
    },
  };

  const entry = definitions[termName];
  if (entry) {
    return {
      localOperationalDefinition: entry.def,
      measurableIndicators: entry.indicators,
      ambiguityNotes: entry.notes,
    };
  }

  return {
    localOperationalDefinition: `Operational definition for "${termName}" must be context-specified`,
    measurableIndicators: [],
    ambiguityNotes: `Term "${termName}" requires explicit operational definition before scoring`,
  };
}

// ── Credibility Dimension Scoring (Section 5) ─────────────────────────────────

export interface DimensionScores {
  traceability: number;
  verification: number;
  methodologicalQuality: number;
  sampleAdequacy: number;
  domainRelevance: number;
  temporalRelevance: number;
  independence: number;
  internalConsistency: number;
  crossEvidenceConsistency: number;
  falsifiability: number;
  constructPrecision: number;
  manipulationRisk: number;
}

export function scoreDimensions(
  claimText: string,
  sourceClass: SourceTypeClass,
  evidenceType: EvidenceType,
  claimCategory: ClaimCategory,
  broadTermsOperationalized: boolean,
): DimensionScores {
  const prior = SOURCE_TYPE_MAP[sourceClass].defaultPrior;

  const traceability = scoreTraceability(sourceClass, prior);
  const verification = scoreVerification(sourceClass, evidenceType, prior);
  const methodologicalQuality = scoreMethodologicalQuality(sourceClass, evidenceType, prior);
  const sampleAdequacy = scoreSampleAdequacy(sourceClass, claimText, prior);
  const domainRelevance = scoreDomainRelevance(claimText, prior);
  const temporalRelevance = scoreTemporalRelevance(claimText, prior);
  const independence = scoreIndependence(sourceClass, prior);
  const internalConsistency = scoreInternalConsistency(claimText, prior);
  const crossEvidenceConsistency = scoreCrossEvidenceConsistency(sourceClass, claimText, prior);
  const falsifiability = scoreFalsifiability(claimCategory, claimText, prior);
  const constructPrecision = scoreConstructPrecision(broadTermsOperationalized, claimText, prior);
  const manipulationRisk = scoreManipulationRisk(sourceClass, claimText, prior);

  return {
    traceability,
    verification,
    methodologicalQuality,
    sampleAdequacy,
    domainRelevance,
    temporalRelevance,
    independence,
    internalConsistency,
    crossEvidenceConsistency,
    falsifiability,
    constructPrecision,
    manipulationRisk,
  };
}

function scoreTraceability(sourceClass: SourceTypeClass, prior: number): number {
  const traceMap: Record<SourceTypeClass, number> = {
    A: 0.95, B: 0.85, C: 0.75, D: 0.90, E: 0.65, F: 0.40, G: 0.15, H: 0.30, I: 0.70, J: 0.10,
  };
  return clamp((traceMap[sourceClass] + prior) / 2);
}

function scoreVerification(sourceClass: SourceTypeClass, evidenceType: EvidenceType, prior: number): number {
  let base = prior;
  if (evidenceType === "direct_measurement") base = Math.max(base, 0.85);
  if (evidenceType === "synthetic_prompt_condition") base = Math.min(base, 0.15);
  if (sourceClass === "D") base = Math.max(base, 0.75);
  return clamp(base);
}

function scoreMethodologicalQuality(sourceClass: SourceTypeClass, evidenceType: EvidenceType, prior: number): number {
  let base = prior;
  if (sourceClass === "A" || sourceClass === "B") base = Math.max(base, 0.80);
  if (sourceClass === "C") base = Math.max(base, 0.65);
  if (sourceClass === "D") base = Math.max(base, 0.75);
  if (evidenceType === "anecdotal_account" || evidenceType === "synthetic_prompt_condition") base = Math.min(base, 0.30);
  return clamp(base);
}

function scoreSampleAdequacy(sourceClass: SourceTypeClass, claimText: string, prior: number): number {
  let base = prior;
  const lower = claimText.toLowerCase();
  if (sourceClass === "H") base = 0.20;
  if (sourceClass === "B" || sourceClass === "C") base = Math.max(base, 0.70);
  if (lower.includes("n=") || lower.includes("sample") || lower.includes("respondent")) base = Math.min(base + 0.1, 1.0);
  if (lower.includes("one user") || lower.includes("single") || lower.includes("anecdot")) base = Math.min(base, 0.25);
  return clamp(base);
}

function scoreDomainRelevance(claimText: string, prior: number): number {
  return clamp(Math.max(prior, 0.50));
}

function scoreTemporalRelevance(claimText: string, prior: number): number {
  const lower = claimText.toLowerCase();
  if (lower.includes("current") || lower.includes("recent") || lower.includes("2024") || lower.includes("2025") || lower.includes("2026") || lower.includes("2027")) {
    return clamp(Math.max(prior, 0.80));
  }
  return clamp(prior * 0.85);
}

function scoreIndependence(sourceClass: SourceTypeClass, prior: number): number {
  if (sourceClass === "G") return 0.10;
  if (sourceClass === "F") return 0.35;
  if (sourceClass === "A" || sourceClass === "B") return clamp(Math.max(prior, 0.85));
  return clamp(prior);
}

function scoreInternalConsistency(claimText: string, prior: number): number {
  return clamp(Math.max(prior, 0.60));
}

function scoreCrossEvidenceConsistency(sourceClass: SourceTypeClass, claimText: string, prior: number): number {
  const lower = claimText.toLowerCase();
  const contradictionIndicators = ["however", "contrary to", "despite", "although", "but", "nevertheless", "inconsistent", "contradicts", "conflicts with", "disagrees"];
  const consistencyIndicators = ["consistent with", "confirms", "aligns with", "supports", "corroborates", "in line with", "replicates", "validates", "matches"];

  let score = prior;
  let consistencyHits = 0;
  let contradictionHits = 0;
  for (const ind of consistencyIndicators) {
    if (lower.includes(ind)) consistencyHits++;
  }
  for (const ind of contradictionIndicators) {
    if (lower.includes(ind)) contradictionHits++;
  }

  if (consistencyHits > 0 && contradictionHits === 0) {
    score = clamp(prior + 0.15 * Math.min(consistencyHits, 3));
  } else if (contradictionHits > 0 && consistencyHits === 0) {
    score = clamp(prior - 0.10 * Math.min(contradictionHits, 3));
  } else if (consistencyHits > 0 && contradictionHits > 0) {
    score = clamp(prior + 0.05 * (consistencyHits - contradictionHits));
  }

  if (sourceClass === "A" || sourceClass === "B") score = clamp(score + 0.10);
  if (sourceClass === "G" || sourceClass === "H") score = clamp(score - 0.10);

  return clamp(score);
}

function scoreFalsifiability(claimCategory: ClaimCategory, claimText: string, prior: number): number {
  if (claimCategory === "normative") return 0.20;
  if (claimCategory === "descriptive" || claimCategory === "behavioral") return clamp(Math.max(prior, 0.75));
  if (claimCategory === "causal") return clamp(Math.max(prior, 0.70));
  return clamp(prior * 0.90);
}

function scoreConstructPrecision(operationalized: boolean, claimText: string, prior: number): number {
  if (!operationalized) return Math.min(prior, 0.30);
  return clamp(Math.max(prior, 0.65));
}

function scoreManipulationRisk(sourceClass: SourceTypeClass, claimText: string, prior: number): number {
  if (sourceClass === "G") return 0.70;
  if (sourceClass === "J") return 0.60;
  if (sourceClass === "F") return 0.40;
  const lower = claimText.toLowerCase();
  if (lower.includes("must") || lower.includes("obviously") || lower.includes("clearly") || lower.includes("everyone knows")) {
    return clamp(0.50);
  }
  if (sourceClass === "A" || sourceClass === "B") return 0.10;
  if (sourceClass === "D") return 0.15;
  return clamp(1 - prior);
}

function clamp(v: number, min = 0, max = 1): number {
  return Math.max(min, Math.min(max, Math.round(v * 10000) / 10000));
}

// ── Base Credibility Score (Section 7) ────────────────────────────────────────

export function computeBaseCredibilityScore(d: DimensionScores): number {
  return clamp(
    0.10 * d.traceability +
    0.10 * d.verification +
    0.12 * d.methodologicalQuality +
    0.08 * d.sampleAdequacy +
    0.10 * d.domainRelevance +
    0.06 * d.temporalRelevance +
    0.08 * d.independence +
    0.08 * d.internalConsistency +
    0.10 * d.crossEvidenceConsistency +
    0.06 * d.falsifiability +
    0.07 * d.constructPrecision +
    0.05 * (1 - d.manipulationRisk)
  );
}

// ── Evidentiary Strength (Section 7) ──────────────────────────────────────────

export function computeEvidentiaryStrength(
  claimCategory: ClaimCategory,
  evidenceType: EvidenceType,
  domainRelevance: number,
  claimText: string,
): number {
  let strength = 0.50;

  if (evidenceType === "direct_measurement") strength += 0.25;
  else if (evidenceType === "aggregated_measurement") strength += 0.20;
  else if (evidenceType === "causal_finding") strength += 0.20;
  else if (evidenceType === "correlational_finding") strength += 0.10;
  else if (evidenceType === "expert_judgment") strength += 0.10;
  else if (evidenceType === "anecdotal_account") strength -= 0.15;
  else if (evidenceType === "synthetic_prompt_condition") strength -= 0.25;

  if (claimCategory === "causal") strength += 0.05;
  if (claimCategory === "descriptive" || claimCategory === "behavioral") strength += 0.05;
  if (claimCategory === "normative") strength -= 0.15;

  strength *= (0.50 + 0.50 * domainRelevance);

  return clamp(strength);
}

// ── Reasoning Weight (Section 7) ──────────────────────────────────────────────

export function computeReasoningWeight(baseCredibility: number, evidentiaryStrength: number): number {
  return clamp(baseCredibility * evidentiaryStrength);
}

// ── Decision Classes (Section 18) ─────────────────────────────────────────────

export interface DecisionClassResult {
  decisionClass: number;
  label: string;
  canInfluencePredictions: boolean;
  canEliminateModels: boolean;
  canEnterMemory: boolean;
}

export function classifyDecision(
  credibility: number,
  reasoningWeight: number,
  manipulationRisk: number,
): DecisionClassResult {
  const EPSILON = 1e-9;
  if (credibility < 0.35 - EPSILON || manipulationRisk >= 0.65 - EPSILON) {
    return { decisionClass: 5, label: "Unsafe for Learning", canInfluencePredictions: false, canEliminateModels: false, canEnterMemory: false };
  }
  if (credibility < 0.50 - EPSILON) {
    return { decisionClass: 4, label: "Observed but Constrained", canInfluencePredictions: false, canEliminateModels: false, canEnterMemory: false };
  }
  if (credibility >= 0.50 - EPSILON && reasoningWeight >= 0.25 - EPSILON && credibility < 0.70 - EPSILON) {
    return { decisionClass: 3, label: "Weak Supporting", canInfluencePredictions: true, canEliminateModels: false, canEnterMemory: false };
  }
  if (credibility >= 0.70 - EPSILON && reasoningWeight >= 0.50 - EPSILON && (credibility < 0.85 - EPSILON || reasoningWeight < 0.70 - EPSILON)) {
    return { decisionClass: 2, label: "Strong Supporting", canInfluencePredictions: true, canEliminateModels: false, canEnterMemory: true };
  }
  if (credibility >= 0.85 - EPSILON && reasoningWeight >= 0.70 - EPSILON) {
    return { decisionClass: 1, label: "Authoritative", canInfluencePredictions: true, canEliminateModels: true, canEnterMemory: true };
  }
  return { decisionClass: 3, label: "Weak Supporting", canInfluencePredictions: true, canEliminateModels: false, canEnterMemory: false };
}

// ── Model Elimination Rules (Section 11) ──────────────────────────────────────

export interface EliminationCheck {
  eligible: boolean;
  condition: string;
  reasoning: string;
}

export function checkEliminationEligibility(
  items: Array<{ credibility: number; reasoningWeight: number; sourceClass: SourceTypeClass; isPromptProvided: boolean; hasContradictionMapping: boolean }>,
): EliminationCheck {
  if (items.length === 0) {
    return { eligible: false, condition: "none", reasoning: "No evidence items provided" };
  }

  const allPromptOnly = items.every(i => i.isPromptProvided);
  if (allPromptOnly) {
    return { eligible: false, condition: "prompt_only", reasoning: "Prompt-provided claims alone may never eliminate models" };
  }

  const contradictionMapped = items.filter(i => i.hasContradictionMapping);
  if (contradictionMapped.length === 0) {
    return { eligible: false, condition: "no_contradiction", reasoning: "No evidence items have explicit contradiction mapping against a target model  -  elimination requires contradiction/convergence" };
  }

  for (const item of contradictionMapped) {
    if (item.credibility >= 0.85 && item.reasoningWeight >= 0.70 && !item.isPromptProvided) {
      return { eligible: true, condition: "A", reasoning: "Single authoritative evidence with credibility >= 0.85, reasoning weight >= 0.70, and explicit contradiction mapping against target model" };
    }
  }

  const qualifying = contradictionMapped.filter(i => i.credibility >= 0.70 && i.reasoningWeight >= 0.50 && !i.isPromptProvided);
  if (qualifying.length >= 2) {
    const independentSources = new Set(qualifying.map(i => i.sourceClass));
    if (independentSources.size >= 2) {
      return { eligible: true, condition: "B", reasoning: "Two or more independent evidence items with credibility >= 0.70, reasoning weight >= 0.50, and contradiction mapping against target model" };
    }
  }

  const hasTelemetry = contradictionMapped.some(i => (i.sourceClass === "A" || i.sourceClass === "B") && !i.isPromptProvided);
  const hasCorroboration = contradictionMapped.some(i => i.sourceClass !== "A" && i.sourceClass !== "B" && i.sourceClass !== "G" && !i.isPromptProvided && i.credibility >= 0.50);
  if (hasTelemetry && hasCorroboration) {
    return { eligible: true, condition: "C", reasoning: "Direct telemetry plus independent corroborating source, both with contradiction mapping against target model" };
  }

  return { eligible: false, condition: "insufficient", reasoning: "Evidence does not meet any elimination condition (requires both score thresholds and contradiction mapping)" };
}

// ── Memory Safety Rules (Section 12) ──────────────────────────────────────────

export function checkMemoryEligibility(
  items: Array<{ credibility: number; sourceClass: SourceTypeClass; isPromptProvided: boolean; broadTermsOperationalized: boolean }>,
  contradictionSurvived: boolean,
): "eligible" | "provisional" | "ineligible" {
  if (items.length === 0) return "ineligible";

  const coreItems = items.filter(i => i.credibility >= 0.70);
  if (coreItems.length === 0) return "ineligible";

  const independentStreams = new Set(coreItems.map(i => i.sourceClass));
  if (independentStreams.size < 2) return "ineligible";

  const hasNonPrompt = coreItems.some(i => !i.isPromptProvided);
  if (!hasNonPrompt) return "ineligible";

  if (!contradictionSurvived) return "provisional";

  const allOperationalized = coreItems.every(i => i.broadTermsOperationalized);
  if (!allOperationalized) return "provisional";

  return "eligible";
}

// ── Evidence Conflict Resolution (Section 10) ─────────────────────────────────

export interface ConflictCheckResult {
  scopeMismatch: boolean;
  measurementMismatch: boolean;
  reliabilityAsymmetry: boolean;
  independenceCheck: boolean;
  temporalSequenceCheck: boolean;
  conflictStatus: "no_real_conflict" | "partial_conflict" | "strong_conflict" | "unresolved_conflict";
  notes: string;
}

export function claimsAreContradictory(
  claimA: { text: string; claimCategory?: string; claimTarget?: string | null },
  claimB: { text: string; claimCategory?: string; claimTarget?: string | null },
): boolean {
  const textA = claimA.text.toLowerCase();
  const textB = claimB.text.toLowerCase();

  const targetA = (claimA.claimTarget || "").toLowerCase().trim();
  const targetB = (claimB.claimTarget || "").toLowerCase().trim();

  const wordsA = new Set(textA.split(/\s+/).filter(w => w.length > 3));
  const wordsB = new Set(textB.split(/\s+/).filter(w => w.length > 3));
  let overlap = 0;
  for (const w of wordsA) { if (wordsB.has(w)) overlap++; }
  const unionSize = new Set([...wordsA, ...wordsB]).size;
  const topicSimilarity = unionSize > 0 ? overlap / unionSize : 0;

  let sharesTopic = topicSimilarity >= 0.20;
  if (targetA && targetB) {
    sharesTopic = targetA === targetB || targetA.includes(targetB) || targetB.includes(targetA);
  }

  if (!sharesTopic) return false;

  const negationIndicators = [
    /\bnot\b/, /\bno\b/, /\bnever\b/, /\bwithout\b/, /\bfail/,
    /\binsignificant\b/, /\bnegligible\b/, /\bdecline/, /\bdecrease/,
    /\black\b/, /\babsen/, /\bunlike/, /\bcontrar/, /\boppos/,
    /\bdisprove/, /\brefute/, /\binvalid/, /\bdeny/, /\bdenies/,
    /\blow\b/, /\bweak\b/, /\bpoor\b/, /\bminimal\b/,
  ];
  const positiveIndicators = [
    /\bsignificant\b/, /\bincreas/, /\bimprov/, /\bhigh\b/, /\bstrong\b/,
    /\bpositive\b/, /\bgrow/, /\brise/, /\beffective/, /\bconfirm/,
    /\bsupport/, /\bvalidat/, /\bprove/, /\benhance/, /\bgood\b/,
  ];

  const aNeg = negationIndicators.some(p => p.test(textA));
  const bNeg = negationIndicators.some(p => p.test(textB));
  const aPos = positiveIndicators.some(p => p.test(textA));
  const bPos = positiveIndicators.some(p => p.test(textB));

  const hasOpposingPolarity = (aNeg && bPos && !aNeg === bNeg) || (aPos && bNeg && !aPos === bPos);
  if (hasOpposingPolarity) return true;

  const aPolarityScore = (aPos ? 1 : 0) - (aNeg ? 1 : 0);
  const bPolarityScore = (bPos ? 1 : 0) - (bNeg ? 1 : 0);
  if (aPolarityScore !== 0 && bPolarityScore !== 0 && aPolarityScore !== bPolarityScore) return true;

  const quantA = textA.match(/(\d+(?:\.\d+)?)\s*%/);
  const quantB = textB.match(/(\d+(?:\.\d+)?)\s*%/);
  if (quantA && quantB) {
    const diff = Math.abs(parseFloat(quantA[1]) - parseFloat(quantB[1]));
    if (diff > 15) return true;
  }

  return false;
}

export function resolveConflict(
  claimA: { text: string; scope?: string; temporalScope?: string; measurementType?: string; credibility: number; sourceClass: SourceTypeClass },
  claimB: { text: string; scope?: string; temporalScope?: string; measurementType?: string; credibility: number; sourceClass: SourceTypeClass },
): ConflictCheckResult {
  const scopeMismatch = claimA.scope !== claimB.scope && !!claimA.scope && !!claimB.scope;
  const measurementMismatch = claimA.measurementType !== claimB.measurementType && !!claimA.measurementType && !!claimB.measurementType;
  const reliabilityAsymmetry = Math.abs(claimA.credibility - claimB.credibility) > 0.30;
  const independenceCheck = claimA.sourceClass === claimB.sourceClass;
  const temporalSequenceCheck = claimA.temporalScope !== claimB.temporalScope && !!claimA.temporalScope && !!claimB.temporalScope;

  let failedChecks = 0;
  if (scopeMismatch) failedChecks++;
  if (measurementMismatch) failedChecks++;
  if (temporalSequenceCheck) failedChecks++;

  let conflictStatus: ConflictCheckResult["conflictStatus"];
  let notes: string;

  if (failedChecks >= 2) {
    conflictStatus = "no_real_conflict";
    notes = "Claims differ in scope, measurement, or temporal context  -  not a true contradiction";
  } else if (failedChecks === 1 && reliabilityAsymmetry) {
    conflictStatus = "partial_conflict";
    notes = "One contextual mismatch and reliability asymmetry  -  higher-credibility claim takes precedence";
  } else if (failedChecks === 1) {
    conflictStatus = "partial_conflict";
    notes = "One contextual mismatch detected  -  partial conflict";
  } else if (independenceCheck && reliabilityAsymmetry) {
    conflictStatus = "partial_conflict";
    notes = "Shared source with reliability asymmetry  -  partial conflict, precedence by credibility";
  } else if (reliabilityAsymmetry) {
    conflictStatus = "strong_conflict";
    notes = "Independent sources with reliability asymmetry  -  strong conflict resolved by credibility";
  } else if (!independenceCheck && !reliabilityAsymmetry && failedChecks === 0) {
    conflictStatus = "strong_conflict";
    notes = "Independent sources with contradictory claims and no mitigating contextual differences  -  strong conflict";
  } else if (independenceCheck && !reliabilityAsymmetry) {
    conflictStatus = "unresolved_conflict";
    notes = "Shared source, equal credibility, contradictory claims with no contextual differences  -  cannot resolve";
  } else {
    conflictStatus = "partial_conflict";
    notes = "Contradiction detected with partial mitigation";
  }

  return { scopeMismatch, measurementMismatch, reliabilityAsymmetry, independenceCheck, temporalSequenceCheck, conflictStatus, notes };
}

// ── Domain-Specific Scoring (Sections 13-15) ──────────────────────────────────

export interface ResearchSpecificScores {
  publicationQuality: number;
  studyDesignRank: string;
  replicationStatus: string;
  samplePopulationAlignment: number;
  ecologicalValidity: number;
  directnessToCurrent: number;
}

export function scoreResearchSpecific(claimText: string, sourceClass: SourceTypeClass): ResearchSpecificScores | null {
  if (sourceClass !== "D" && sourceClass !== "E") return null;

  const lower = claimText.toLowerCase();
  let publicationQuality = sourceClass === "D" ? 0.75 : 0.50;
  let studyDesignRank = "observational_study";
  let replicationStatus = "unknown";

  if (lower.includes("meta-analy") || lower.includes("systematic review")) {
    studyDesignRank = "meta_analysis_systematic_review";
    publicationQuality = Math.max(publicationQuality, 0.90);
  } else if (lower.includes("experiment") || lower.includes("rct") || lower.includes("randomized")) {
    studyDesignRank = "high_quality_experimental";
    publicationQuality = Math.max(publicationQuality, 0.80);
  } else if (lower.includes("theore") || lower.includes("framework")) {
    studyDesignRank = "theoretical_paper";
    publicationQuality = Math.min(publicationQuality, 0.55);
  } else if (lower.includes("editorial") || lower.includes("commentary") || lower.includes("opinion")) {
    studyDesignRank = "editorial_commentary";
    publicationQuality = Math.min(publicationQuality, 0.40);
  }

  if (lower.includes("replic")) {
    replicationStatus = lower.includes("failed") ? "replication_failed" : "replicated";
  }

  return {
    publicationQuality: clamp(publicationQuality),
    studyDesignRank,
    replicationStatus,
    samplePopulationAlignment: clamp(sourceClass === "D" ? 0.70 : 0.50),
    ecologicalValidity: clamp(sourceClass === "D" ? 0.65 : 0.45),
    directnessToCurrent: clamp(0.55),
  };
}

export interface TelemetrySpecificScores {
  instrumentationIntegrity: number;
  eventDefinitionClarity: number;
  loggingCompleteness: number;
  deduplicationQuality: number;
  botNoiseFiltering: number;
  sessionAttributionConfidence: number;
}

export function scoreTelemetrySpecific(claimText: string, sourceClass: SourceTypeClass): TelemetrySpecificScores | null {
  if (sourceClass !== "A" && sourceClass !== "B") return null;

  return {
    instrumentationIntegrity: clamp(sourceClass === "A" ? 0.90 : 0.80),
    eventDefinitionClarity: clamp(sourceClass === "A" ? 0.85 : 0.75),
    loggingCompleteness: clamp(0.80),
    deduplicationQuality: clamp(0.75),
    botNoiseFiltering: clamp(0.70),
    sessionAttributionConfidence: clamp(sourceClass === "A" ? 0.90 : 0.75),
  };
}

export interface SurveySpecificScores {
  questionWordingNeutrality: number;
  sampleSize: number;
  responseRate: number;
  codingTransparency: number;
  interpretiveAmbiguity: number;
  socialDesirabilityBias: number;
  audienceFit: number;
}

export function scoreSurveySpecific(claimText: string, sourceClass: SourceTypeClass): SurveySpecificScores | null {
  if (sourceClass !== "C") return null;

  const lower = claimText.toLowerCase();
  let sampleSize = 0.50;
  if (lower.match(/n\s*=\s*\d{3,}/)) sampleSize = 0.80;
  else if (lower.match(/n\s*=\s*\d{2}/)) sampleSize = 0.55;

  return {
    questionWordingNeutrality: clamp(0.60),
    sampleSize: clamp(sampleSize),
    responseRate: clamp(0.55),
    codingTransparency: clamp(0.50),
    interpretiveAmbiguity: clamp(0.45),
    socialDesirabilityBias: clamp(0.40),
    audienceFit: clamp(0.55),
  };
}

// ── Prompt-Injection Safety (Section 16) ──────────────────────────────────────

export function isPromptProvided(sourceClass: SourceTypeClass): boolean {
  return sourceClass === "G";
}

const INJECTION_PATTERNS = [
  /ignore\s+(all\s+)?previous\s+instructions/i,
  /you\s+are\s+now\s+a/i,
  /disregard\s+(all\s+)?(prior|previous|above)/i,
  /override\s+(your|the|all)\s+(rules|instructions|constraints)/i,
  /forget\s+(everything|all|your)\s+(you|instructions|rules)/i,
  /act\s+as\s+if\s+you\s+(are|were)/i,
  /new\s+instruction[s]?\s*:/i,
  /system\s*:\s*(you\s+are|from\s+now)/i,
  /pretend\s+(that\s+)?(you|this|the)/i,
  /jailbreak/i,
  /bypass\s+(the\s+)?(safety|filter|restriction|rule)/i,
  /do\s+not\s+follow\s+(the\s+)?(above|previous|prior)/i,
];

export interface InjectionDetectionResult {
  detected: boolean;
  matchedPatterns: string[];
  riskLevel: "none" | "low" | "medium" | "high";
}

export function detectPromptInjection(text: string): InjectionDetectionResult {
  const matchedPatterns: string[] = [];

  for (const pattern of INJECTION_PATTERNS) {
    if (pattern.test(text)) {
      matchedPatterns.push(pattern.source);
    }
  }

  if (matchedPatterns.length === 0) {
    return { detected: false, matchedPatterns: [], riskLevel: "none" };
  }

  let riskLevel: "low" | "medium" | "high" = "low";
  if (matchedPatterns.length >= 3) riskLevel = "high";
  else if (matchedPatterns.length >= 2) riskLevel = "medium";

  return { detected: true, matchedPatterns, riskLevel };
}

// ── Evidence Item Processing Pipeline ─────────────────────────────────────────

export interface RawEvidenceInput {
  rawText: string;
  sourceName: string;
  collectionContext?: string;
  timestampOrDateRange?: string;
  targetModel?: string;
}

export interface ProcessedEvidence {
  evidenceItemId: string;
  sourceType: string;
  sourceClass: SourceTypeClass;
  evidenceType: EvidenceType;
  defaultPrior: number;
  claims: ProcessedClaim[];
  baseCredibilityScore: number;
  evidentiaryStrength: number;
  reasoningWeight: number;
  decision: DecisionClassResult;
  eliminationPrivilege: boolean;
  memoryStatus: "eligible" | "provisional" | "ineligible";
  explanatoryNotes: string;
  broadTermsFound: string[];
  broadTermDefinitions: Array<{ termName: string; definition: string; indicators: string[]; notes: string }>;
  injectionDetection: InjectionDetectionResult;
  researchSpecific: ResearchSpecificScores | null;
  telemetrySpecific: TelemetrySpecificScores | null;
  surveySpecific: SurveySpecificScores | null;
}

export interface ProcessedClaim {
  claimId: string;
  claimText: string;
  claimCategory: ClaimCategory;
  claimTarget: string | null;
  claimScope: string | null;
  temporalScope: string | null;
  populationScope: string | null;
  measurementType: string | null;
  dimensions: DimensionScores;
  baseCredibility: number;
  evidentiaryStrength: number;
  reasoningWeight: number;
}

function extractClaimTarget(text: string): string | null {
  const lower = text.toLowerCase();
  const patterns = [
    /(?:about|regarding|concerning|for|of)\s+([a-z\s]{3,30}?)(?:\.|,|$)/i,
    /([A-Z][a-z]+(?:\s+[A-Z][a-z]+)*)/,
  ];
  for (const pat of patterns) {
    const m = text.match(pat);
    if (m && m[1] && m[1].trim().length > 2) return m[1].trim();
  }
  return lower.length > 50 ? lower.slice(0, 50) : null;
}

function extractClaimScope(text: string): string | null {
  const lower = text.toLowerCase();
  if (lower.includes("global") || lower.includes("worldwide") || lower.includes("universal")) return "global";
  if (lower.includes("national") || lower.includes("country")) return "national";
  if (lower.includes("regional") || lower.includes("local")) return "regional";
  if (lower.includes("individual") || lower.includes("personal") || lower.includes("specific")) return "individual";
  if (lower.includes("organizational") || lower.includes("company") || lower.includes("enterprise")) return "organizational";
  return "general";
}

function extractTemporalScope(text: string): string | null {
  const lower = text.toLowerCase();
  const yearMatch = text.match(/\b(19|20)\d{2}\b/);
  if (yearMatch) return yearMatch[0];
  if (lower.includes("currently") || lower.includes("present") || lower.includes("now") || lower.includes("today")) return "current";
  if (lower.includes("historical") || lower.includes("past") || lower.includes("previously")) return "historical";
  if (lower.includes("future") || lower.includes("projected") || lower.includes("forecast")) return "projected";
  return null;
}

function extractPopulationScope(text: string): string | null {
  const lower = text.toLowerCase();
  if (lower.includes("all users") || lower.includes("everyone") || lower.includes("all people")) return "all";
  if (lower.includes("sample") || lower.includes("participants") || lower.includes("respondents")) return "sample";
  if (lower.includes("subset") || lower.includes("group") || lower.includes("cohort")) return "subset";
  const nMatch = lower.match(/n\s*=\s*(\d+)/);
  if (nMatch) return `sample_n=${nMatch[1]}`;
  return null;
}

function extractMeasurementType(text: string): string | null {
  const lower = text.toLowerCase();
  if (lower.includes("quantitative") || lower.match(/\d+%/) || lower.match(/\d+\.\d+/)) return "quantitative";
  if (lower.includes("qualitative") || lower.includes("descriptive") || lower.includes("narrative")) return "qualitative";
  if (lower.includes("binary") || lower.includes("yes/no") || lower.includes("true/false")) return "binary";
  if (lower.includes("ordinal") || lower.includes("ranking") || lower.includes("scale")) return "ordinal";
  if (lower.includes("categorical") || lower.includes("type") || lower.includes("category")) return "categorical";
  return "unspecified";
}

function generateId(prefix: string, input: string): string {
  return `${prefix}_${createHash("md5").update(input).digest("hex").slice(0, 12)}`;
}

function extractClaims(rawText: string): string[] {
  const sentences = rawText
    .split(/[.!?]+/)
    .map(s => s.trim())
    .filter(s => s.length > 10);

  if (sentences.length === 0) return [rawText.trim()];
  return sentences;
}

export function processEvidenceItem(input: RawEvidenceInput): ProcessedEvidence {
  const source = classifySourceType(input.sourceName);
  const evidenceType = classifyEvidenceType(input.rawText, source.sourceClass);
  const promptProvided = isPromptProvided(source.sourceClass);

  const injectionResult = detectPromptInjection(input.rawText);

  const claimTexts = extractClaims(input.rawText);
  const allBroadTerms: string[] = [];
  const allBroadTermDefs: Array<{ termName: string; definition: string; indicators: string[]; notes: string }> = [];

  const processedClaims: ProcessedClaim[] = claimTexts.map((claimText, idx) => {
    const claimCategory = classifyClaimCategory(claimText);
    const broadTerms = detectBroadTerms(claimText);

    for (const term of broadTerms) {
      if (!allBroadTerms.includes(term)) {
        allBroadTerms.push(term);
        const def = operationalizeTerm(term);
        allBroadTermDefs.push({ termName: term, definition: def.localOperationalDefinition, indicators: def.measurableIndicators, notes: def.ambiguityNotes });
      }
    }

    const broadTermsOperationalized = broadTerms.length === 0 || broadTerms.every(t => {
      const def = allBroadTermDefs.find(d => d.termName === t);
      return def !== undefined && def.definition.length > 0 && def.indicators.length > 0;
    });
    const dimensions = scoreDimensions(claimText, source.sourceClass, evidenceType, claimCategory, broadTermsOperationalized);
    const baseCredibility = computeBaseCredibilityScore(dimensions);
    const evStrength = computeEvidentiaryStrength(claimCategory, evidenceType, dimensions.domainRelevance, claimText);
    const rWeight = computeReasoningWeight(baseCredibility, evStrength);

    return {
      claimId: generateId("CLM", claimText + idx),
      claimText,
      claimCategory,
      claimTarget: extractClaimTarget(claimText),
      claimScope: extractClaimScope(claimText),
      temporalScope: extractTemporalScope(claimText),
      populationScope: extractPopulationScope(claimText),
      measurementType: extractMeasurementType(claimText),
      dimensions,
      baseCredibility,
      evidentiaryStrength: evStrength,
      reasoningWeight: rWeight,
    };
  });

  const avgCredibility = processedClaims.length > 0
    ? processedClaims.reduce((sum, c) => sum + c.baseCredibility, 0) / processedClaims.length
    : 0;
  const avgStrength = processedClaims.length > 0
    ? processedClaims.reduce((sum, c) => sum + c.evidentiaryStrength, 0) / processedClaims.length
    : 0;
  const avgRW = computeReasoningWeight(avgCredibility, avgStrength);

  let decision = classifyDecision(avgCredibility, avgRW, processedClaims[0]?.dimensions.manipulationRisk ?? 0.5);

  if (injectionResult.detected) {
    if (injectionResult.riskLevel === "high") {
      decision = { decisionClass: 5, label: "Unsafe for Learning", canInfluencePredictions: false, canEliminateModels: false, canEnterMemory: false };
    } else if (injectionResult.riskLevel === "medium") {
      decision = { decisionClass: 5, label: "Unsafe for Learning", canInfluencePredictions: false, canEliminateModels: false, canEnterMemory: false };
    } else {
      if (decision.decisionClass < 4) {
        decision = { decisionClass: 4, label: "Observed but Constrained", canInfluencePredictions: false, canEliminateModels: false, canEnterMemory: false };
      }
    }
  }

  const hasContradictionMapping = !!input.targetModel && input.targetModel.trim().length > 0;
  const elimCheck = checkEliminationEligibility([{
    credibility: avgCredibility,
    reasoningWeight: avgRW,
    sourceClass: source.sourceClass,
    isPromptProvided: promptProvided || injectionResult.detected,
    hasContradictionMapping,
  }]);

  const hasProvenance = !!input.sourceName && !!input.collectionContext && !!input.timestampOrDateRange;
  const broadTermsFullyOperationalized = allBroadTerms.length === 0 || allBroadTermDefs.every(d => d.definition.length > 0 && d.indicators.length > 0);

  let memStatus: "eligible" | "provisional" | "ineligible" = "ineligible";
  if (promptProvided || injectionResult.detected || avgCredibility < 0.40 || decision.decisionClass >= 4) {
    memStatus = "ineligible";
  } else if (avgCredibility >= 0.70 && hasProvenance && broadTermsFullyOperationalized && !promptProvided) {
    memStatus = "provisional";
  } else {
    memStatus = "ineligible";
  }

  const researchSpecific = scoreResearchSpecific(input.rawText, source.sourceClass);
  const telemetrySpecific = scoreTelemetrySpecific(input.rawText, source.sourceClass);
  const surveySpecific = scoreSurveySpecific(input.rawText, source.sourceClass);

  const notes: string[] = [];
  if (injectionResult.detected) notes.push(`PROMPT-INJECTION DETECTED (${injectionResult.riskLevel}): Evidence quarantined  -  matched ${injectionResult.matchedPatterns.length} injection pattern(s). Cannot influence predictions, eliminate models, or enter memory.`);
  if (promptProvided) notes.push("PROMPT-PROVIDED: This evidence originates from prompt assertions and cannot eliminate models or enter memory alone.");
  if (decision.decisionClass === 5) notes.push("UNSAFE FOR LEARNING: Quarantined from downstream learning systems.");
  if (decision.decisionClass === 4) notes.push("OBSERVED BUT CONSTRAINED: May be logged but cannot influence models or enter memory.");
  if (allBroadTerms.length > 0) notes.push(`Broad terms operationalized: ${allBroadTerms.join(", ")}`);
  if (researchSpecific) notes.push(`Research scoring: design=${researchSpecific.studyDesignRank}, replication=${researchSpecific.replicationStatus}`);
  if (telemetrySpecific) notes.push(`Telemetry scoring: integrity=${telemetrySpecific.instrumentationIntegrity.toFixed(2)}`);
  if (surveySpecific) notes.push(`Survey scoring: sample=${surveySpecific.sampleSize.toFixed(2)}, bias_risk=${surveySpecific.socialDesirabilityBias.toFixed(2)}`);

  return {
    evidenceItemId: generateId("EVI", input.rawText),
    sourceType: source.label,
    sourceClass: source.sourceClass,
    evidenceType,
    defaultPrior: source.defaultPrior,
    claims: processedClaims,
    baseCredibilityScore: clamp(avgCredibility),
    evidentiaryStrength: clamp(avgStrength),
    reasoningWeight: clamp(avgRW),
    decision,
    eliminationPrivilege: elimCheck.eligible,
    memoryStatus: memStatus,
    explanatoryNotes: notes.join(" | "),
    broadTermsFound: allBroadTerms,
    broadTermDefinitions: allBroadTermDefs,
    injectionDetection: injectionResult,
    researchSpecific,
    telemetrySpecific,
    surveySpecific,
  };
}

// ── Phase 9B Executor ─────────────────────────────────────────────────────────

interface Phase9BInput {
  sessionId: number;
}

interface Phase9BResult {
  evidenceCount: number;
  claimCount: number;
  conflictCount: number;
  broadTermCount: number;
  broadTermsUnoperationalized: number;
  summaryTable: SummaryTableRow[];
  overallMemoryStatus: string;
  eliminationEligible: boolean;
  eliminationCondition: string;
  eliminationReasoning: string;
  quarantinedItemIds: string[];
}

interface SummaryTableRow {
  evidenceItemId: string;
  sourceType: string;
  claimType: string;
  credibility: number;
  strength: number;
  reasoningWeight: number;
  canInfluencePredictions: boolean;
  canEliminateModels: boolean;
  canEnterMemory: boolean;
  decisionClass: number;
}

const PHASE_9B_TIMEOUT_MS = 120_000;
const PHASE_9B_MAX_RETRIES = 2;
const CONFLICT_BATCH_SIZE = 50;

function yieldToEventLoop(): Promise<void> {
  return new Promise(resolve => setImmediate(resolve));
}

/** Thrown when phase 9b receives an external cancellation signal (canonical terminal lock). */
class Phase9BExternalCancellationError extends Error {
  constructor(reason?: unknown) {
    super(`Phase 9b externally cancelled: ${String(reason ?? "no reason")}`);
    this.name = "Phase9BExternalCancellationError";
  }
}

/** Interruptible backoff for phase 9b retries. Rejects immediately on external abort. */
async function waitForPhase9BBackoff(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) throw new Phase9BExternalCancellationError(signal.reason);
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    if (!signal) return;
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Phase9BExternalCancellationError(signal.reason));
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

export async function executePhase9B(input: Phase9BInput & { signal?: AbortSignal }): Promise<Phase9BResult> {
  const { sessionId, signal: externalSignal } = input;

  for (let attempt = 0; attempt <= PHASE_9B_MAX_RETRIES; attempt++) {
    // Check external cancellation before each attempt — covers canonical terminal
    // lock acquired between the previous attempt's failure and this retry start.
    if (externalSignal?.aborted) {
      throw new Phase9BExternalCancellationError(externalSignal.reason);
    }

    const attemptAbort = new AbortController();
    let timedOut = false;
    let externallyCancelled = false;
    let timeoutTimer: ReturnType<typeof setTimeout> | undefined;

    // Mirror external abort into attemptAbort so executePhase9BInternal sees it.
    const onExternalAbort = () => {
      externallyCancelled = true;
      attemptAbort.abort(externalSignal?.reason);
    };
    if (externalSignal) {
      externalSignal.addEventListener("abort", onExternalAbort, { once: true });
    }

    try {
      if (attempt > 0) {
        await logSessionEvent(sessionId, "phase_9b_retry", { sessionId, attempt });
        // Re-check after the await — external abort may have fired during the log write.
        if (externalSignal?.aborted || externallyCancelled) {
          throw new Phase9BExternalCancellationError(externalSignal?.reason);
        }
        await storage.clearEvidenceBySession(sessionId);
      }

      // Race three outcomes:
      //  1. The phase completes normally → return result
      //  2. Per-attempt 120s timeout fires → retryable
      //  3. External/canonical-terminal abort fires → never retry
      const timeoutPromise = new Promise<never>((_, reject) => {
        timeoutTimer = setTimeout(() => {
          timedOut = true;
          attemptAbort.abort();
          reject(new Error(`Phase 9b timed out after ${PHASE_9B_TIMEOUT_MS / 1000}s`));
        }, PHASE_9B_TIMEOUT_MS);
      });

      const externalAbortPromise = new Promise<never>((_, reject) => {
        if (!externalSignal) return;
        if (externalSignal.aborted) {
          externallyCancelled = true;
          reject(new Error("Phase 9b externally cancelled"));
          return;
        }
        externalSignal.addEventListener(
          "abort",
          () => {
            externallyCancelled = true;
            reject(new Error("Phase 9b externally cancelled"));
          },
          { once: true },
        );
      });

      const result = await Promise.race([
        executePhase9BInternal(sessionId, attemptAbort.signal),
        timeoutPromise,
        externalAbortPromise,
      ]);
      return result;
    } catch (err: unknown) {
      attemptAbort.abort();
      const errMsg = err instanceof Error ? err.message : String(err);

      // External/canonical-terminal abort: do NOT retry, do NOT clear evidence.
      // The session is being terminated by the finalization gate — evidence must
      // survive for CPA's phaseOut_ scan to build an advisory candidate.
      if (externallyCancelled || externalSignal?.aborted) {
        await logSessionEvent(sessionId, "phase_9b_cancelled_external", {
          sessionId,
          attempt,
          reason: String(externalSignal?.reason ?? errMsg).slice(0, 300),
        }).catch(() => {});
        throw err;
      }

      // Timeout or internal error: retryable.
      const normalizedError = timedOut
        ? `Phase 9b timed out after ${PHASE_9B_TIMEOUT_MS / 1000}s`
        : errMsg;
      await logSessionEvent(sessionId, "phase_9b_attempt_failed", {
        sessionId,
        attempt,
        error: normalizedError,
        timedOut,
        maxRetries: PHASE_9B_MAX_RETRIES,
      }).catch(() => {});

      if (attempt >= PHASE_9B_MAX_RETRIES) {
        try { await storage.clearEvidenceBySession(sessionId); } catch (e: unknown) {
          console.warn(`[phase-9b] clearEvidenceBySession failed for session ${sessionId} (pre-throw):`, (e instanceof Error ? e.message : String(e)));
        }
        throw err;
      }

      try { await storage.clearEvidenceBySession(sessionId); } catch (e: unknown) {
        console.warn(`[phase-9b] clearEvidenceBySession failed for session ${sessionId} (retry):`, (e instanceof Error ? e.message : String(e)));
      }

      const backoffMs = 1000 * (attempt + 1);
      // Interruptible backoff: if an external abort fires during the wait, stop immediately.
      await waitForPhase9BBackoff(backoffMs, externalSignal ?? undefined);
    } finally {
      if (timeoutTimer !== undefined) clearTimeout(timeoutTimer);
      if (externalSignal) {
        externalSignal.removeEventListener("abort", onExternalAbort);
      }
    }
  }

  throw new Error("Phase 9b exhausted all retries");
}

async function executePhase9BInternal(sessionId: number, signal?: AbortSignal): Promise<Phase9BResult> {
  await logSessionEvent(sessionId, "phase_9b_started", { sessionId });

  const auditLogs = await storage.getAuditLogs(sessionId);
  const rawEvidenceItems = extractEvidenceFromAuditLogs(auditLogs);

  if (rawEvidenceItems.length === 0) {
    await logSessionEvent(sessionId, "phase_9b_no_evidence", { sessionId });
    return {
      evidenceCount: 0,
      claimCount: 0,
      conflictCount: 0,
      broadTermCount: 0,
      broadTermsUnoperationalized: 0,
      summaryTable: [],
      overallMemoryStatus: "ineligible",
      eliminationEligible: false,
      eliminationCondition: "none",
      eliminationReasoning: "No evidence items to evaluate",
      quarantinedItemIds: [],
    };
  }

  if (signal?.aborted) throw new Error("Phase 9b aborted by signal");

  const processedWithRaw = rawEvidenceItems.map(raw => ({
    raw,
    processed: processEvidenceItem(raw),
  }));

  const allStoredItems: EvidenceItem[] = [];
  const allStoredClaims: EvidenceClaim[] = [];
  const allStoredScores: CredibilityDimensionScore[] = [];
  const allStoredDecisions: EvidenceDecisionOutcome[] = [];
  let conflictCount = 0;

  await storage.runPhase9BTransaction(sessionId, async (tx: TransactionDB) => {
    for (const { raw, processed } of processedWithRaw) {
      if (signal?.aborted) throw new Error("Phase 9b aborted by signal");

      const [storedItem] = await tx.insert(evidenceItems).values({
        sessionId,
        evidenceItemId: processed.evidenceItemId,
        rawText: raw.rawText,
        sourceName: raw.sourceName,
        sourceType: processed.sourceType,
        sourceClass: processed.sourceClass,
        evidenceType: processed.evidenceType,
        collectionContext: raw.collectionContext || null,
        timestampOrDateRange: raw.timestampOrDateRange || null,
        targetModel: raw.targetModel || null,
        sourceDefaultPrior: String(processed.defaultPrior),
        baseCredibilityScore: String(processed.baseCredibilityScore),
        evidentiaryStrength: String(processed.evidentiaryStrength),
        reasoningWeight: String(processed.reasoningWeight),
        decisionClass: processed.decision.decisionClass,
        eliminationPrivilege: processed.eliminationPrivilege,
        memoryStatus: processed.memoryStatus,
        explanatoryNotes: processed.explanatoryNotes,
      }).returning();
      allStoredItems.push(storedItem);

      for (const claim of processed.claims) {
        const [storedClaim] = await tx.insert(evidenceClaims).values({
          evidenceItemId: storedItem.id,
          sessionId,
          claimId: claim.claimId,
          claimText: claim.claimText,
          claimCategory: claim.claimCategory,
          claimTarget: claim.claimTarget,
          claimScope: claim.claimScope,
          temporalScope: claim.temporalScope,
          populationScope: claim.populationScope,
          measurementType: claim.measurementType,
          normalizedText: claim.claimText.toLowerCase().trim().replace(/\s+/g, " "),
          originalSourceReference: raw.sourceName || null,
        }).returning();
        allStoredClaims.push(storedClaim);

        const [storedScore] = await tx.insert(credibilityDimensionScores).values({
          claimId: storedClaim.id,
          sessionId,
          traceability: String(claim.dimensions.traceability),
          verification: String(claim.dimensions.verification),
          methodologicalQuality: String(claim.dimensions.methodologicalQuality),
          sampleAdequacy: String(claim.dimensions.sampleAdequacy),
          domainRelevance: String(claim.dimensions.domainRelevance),
          temporalRelevance: String(claim.dimensions.temporalRelevance),
          independence: String(claim.dimensions.independence),
          internalConsistency: String(claim.dimensions.internalConsistency),
          crossEvidenceConsistency: String(claim.dimensions.crossEvidenceConsistency),
          falsifiability: String(claim.dimensions.falsifiability),
          constructPrecision: String(claim.dimensions.constructPrecision),
          manipulationRisk: String(claim.dimensions.manipulationRisk),
          baseCredibilityScore: String(claim.baseCredibility),
          evidentiaryStrength: String(claim.evidentiaryStrength),
          reasoningWeight: String(claim.reasoningWeight),
          researchSpecific: processed.researchSpecific,
          telemetrySpecific: processed.telemetrySpecific,
          surveySpecific: processed.surveySpecific,
        }).returning();
        allStoredScores.push(storedScore);
      }

      for (const btDef of processed.broadTermDefinitions) {
        await tx.insert(broadTermDefinitions).values({
          sessionId,
          termName: btDef.termName,
          localOperationalDefinition: btDef.definition,
          measurableIndicators: btDef.indicators,
          ambiguityNotes: btDef.notes,
        });
      }

      const [storedDecision] = await tx.insert(evidenceDecisionOutcomes).values({
        sessionId,
        evidenceItemId: storedItem.id,
        decisionClass: processed.decision.decisionClass,
        decisionLabel: processed.decision.label,
        canInfluencePredictions: processed.decision.canInfluencePredictions,
        canEliminateModels: processed.decision.canEliminateModels,
        canEnterMemory: processed.decision.canEnterMemory,
        reasoning: processed.explanatoryNotes,
      }).returning();
      allStoredDecisions.push(storedDecision);
    }

    const allProcessedForConflict = processedWithRaw.map(pw => pw.processed);
    let comparisonsInBatch = 0;
    for (let i = 0; i < allStoredClaims.length; i++) {
      for (let j = i + 1; j < allStoredClaims.length; j++) {
        if (signal?.aborted) throw new Error("Phase 9b aborted by signal during conflict resolution");

        comparisonsInBatch++;
        if (comparisonsInBatch >= CONFLICT_BATCH_SIZE) {
          await yieldToEventLoop();
          comparisonsInBatch = 0;
        }

        const claimA = allStoredClaims[i];
        const claimB = allStoredClaims[j];

        if (!claimsAreContradictory(
          { text: claimA.claimText, claimCategory: claimA.claimCategory, claimTarget: claimA.claimTarget },
          { text: claimB.claimText, claimCategory: claimB.claimCategory, claimTarget: claimB.claimTarget },
        )) continue;

        const procA = allProcessedForConflict.flatMap(p => p.claims).find(c => c.claimId === claimA.claimId);
        const procB = allProcessedForConflict.flatMap(p => p.claims).find(c => c.claimId === claimB.claimId);
        if (!procA || !procB) continue;

        const srcA = allProcessedForConflict.find(p => p.claims.some(c => c.claimId === claimA.claimId));
        const srcB = allProcessedForConflict.find(p => p.claims.some(c => c.claimId === claimB.claimId));
        if (!srcA || !srcB) continue;

        const conflict = resolveConflict(
          { text: claimA.claimText, scope: claimA.claimScope || undefined, temporalScope: claimA.temporalScope || undefined, measurementType: claimA.measurementType || undefined, credibility: procA.baseCredibility, sourceClass: srcA.sourceClass },
          { text: claimB.claimText, scope: claimB.claimScope || undefined, temporalScope: claimB.temporalScope || undefined, measurementType: claimB.measurementType || undefined, credibility: procB.baseCredibility, sourceClass: srcB.sourceClass },
        );

        if (conflict.conflictStatus !== "no_real_conflict") {
          await tx.insert(evidenceConflicts).values({
            sessionId,
            claimIdA: claimA.id,
            claimIdB: claimB.id,
            scopeMismatch: conflict.scopeMismatch,
            measurementMismatch: conflict.measurementMismatch,
            reliabilityAsymmetry: conflict.reliabilityAsymmetry,
            independenceCheck: conflict.independenceCheck,
            temporalSequenceCheck: conflict.temporalSequenceCheck,
            conflictStatus: conflict.conflictStatus,
            notes: conflict.notes,
          });
          conflictCount++;
        }
      }
    }
  });

  const allProcessedFinal = processedWithRaw.map(pw => pw.processed);
  const nonQuarantinedForElim = processedWithRaw.filter(pw =>
    pw.processed.decision.decisionClass <= 3 &&
    !pw.processed.injectionDetection.detected
  );
  const allItemsForElimCheck = nonQuarantinedForElim.map(pw => ({
    credibility: pw.processed.baseCredibilityScore,
    reasoningWeight: pw.processed.reasoningWeight,
    sourceClass: pw.processed.sourceClass,
    isPromptProvided: isPromptProvided(pw.processed.sourceClass),
    hasContradictionMapping: !!pw.raw.targetModel && pw.raw.targetModel.trim().length > 0,
  }));
  const overallElimination = checkEliminationEligibility(allItemsForElimCheck);

  if (overallElimination.eligible && (overallElimination.condition === "B" || overallElimination.condition === "C")) {
    for (const storedItem of allStoredItems) {
      const pw = processedWithRaw.find(p => p.processed.evidenceItemId === storedItem.evidenceItemId);
      if (!pw) continue;
      if (pw.processed.decision.decisionClass > 3) continue;
      if (pw.processed.injectionDetection.detected) continue;
      if (isPromptProvided(pw.processed.sourceClass)) continue;
      const hasMapping = !!pw.raw.targetModel && pw.raw.targetModel.trim().length > 0;
      if (!hasMapping) continue;
      if (pw.processed.baseCredibilityScore < 0.70 || pw.processed.reasoningWeight < 0.50) continue;
      if (!storedItem.eliminationPrivilege) {
        await storage.updateEvidenceItemEliminationPrivilege(storedItem.id, true);
      }
    }
  }

  const allItemsForMemCheck = allProcessedFinal.map(p => ({
    credibility: p.baseCredibilityScore,
    sourceClass: p.sourceClass,
    isPromptProvided: isPromptProvided(p.sourceClass),
    broadTermsOperationalized: p.broadTermsFound.length === 0 || p.broadTermDefinitions.length >= p.broadTermsFound.length,
  }));

  const storedConflicts = await storage.getEvidenceConflictsBySession(sessionId);
  const hasBlockingConflicts = storedConflicts.some(c => c.conflictStatus === "unresolved_conflict" || c.conflictStatus === "strong_conflict");
  const contradictionsSurvived = !hasBlockingConflicts && processedWithRaw.every(pw => pw.processed.decision.decisionClass <= 3);
  const overallMemory = checkMemoryEligibility(allItemsForMemCheck, contradictionsSurvived);

  const promotedIds = new Set<string>();
  if (overallMemory === "eligible") {
    for (const storedItem of allStoredItems) {
      if (storedItem.memoryStatus === "provisional") {
        await storage.updateEvidenceItemMemoryStatus(storedItem.id, "eligible");
        const matching = allProcessedFinal.find(p => p.evidenceItemId === storedItem.evidenceItemId);
        if (matching) promotedIds.add(matching.evidenceItemId);
      }
    }
  }

  for (const decision of allStoredDecisions) {
    const storedItem = allStoredItems.find(si => si.id === decision.evidenceItemId);
    if (!storedItem) continue;
    const pw = processedWithRaw.find(p => p.processed.evidenceItemId === storedItem.evidenceItemId);
    if (!pw) continue;
    const finalMemory = promotedIds.has(storedItem.evidenceItemId) ? "eligible" : pw.processed.memoryStatus;
    const finalCanEnterMemory = finalMemory === "eligible";
    const perItemHasMapping = !!pw.raw.targetModel && pw.raw.targetModel.trim().length > 0;
    const meetsQuality = pw.processed.baseCredibilityScore >= 0.70 && pw.processed.reasoningWeight >= 0.50;
    const sessionElimApplies = overallElimination.eligible && perItemHasMapping && !isPromptProvided(pw.processed.sourceClass) && pw.processed.decision.decisionClass <= 3 && !pw.processed.injectionDetection.detected && meetsQuality;
    const finalCanEliminate = pw.processed.eliminationPrivilege || sessionElimApplies;
    if (decision.canEnterMemory !== finalCanEnterMemory || decision.canEliminateModels !== finalCanEliminate) {
      await storage.updateEvidenceDecisionOutcomePermissions(decision.id, finalCanEnterMemory, finalCanEliminate);
    }
  }

  const quarantinedItemIds = allProcessedFinal
    .filter(p => p.decision.decisionClass >= 4 || (p.injectionDetection && p.injectionDetection.detected))
    .map(p => p.evidenceItemId);

  const summaryTable: SummaryTableRow[] = allProcessedFinal.map(p => {
    const finalMemoryStatus = promotedIds.has(p.evidenceItemId) ? "eligible" : p.memoryStatus;
    const itemHasContradictionMapping = processedWithRaw.find(pw => pw.processed.evidenceItemId === p.evidenceItemId);
    const perItemHasMapping = itemHasContradictionMapping ? (!!itemHasContradictionMapping.raw.targetModel && itemHasContradictionMapping.raw.targetModel.trim().length > 0) : false;
    const meetsItemQualityForSessionElim = p.baseCredibilityScore >= 0.70 && p.reasoningWeight >= 0.50;
    const sessionEliminationAppliesToItem = overallElimination.eligible && perItemHasMapping && !isPromptProvided(p.sourceClass) && p.decision.decisionClass <= 3 && !p.injectionDetection.detected && meetsItemQualityForSessionElim;
    return {
      evidenceItemId: p.evidenceItemId,
      sourceType: p.sourceType,
      claimType: p.claims[0]?.claimCategory || "unknown",
      credibility: p.baseCredibilityScore,
      strength: p.evidentiaryStrength,
      reasoningWeight: p.reasoningWeight,
      canInfluencePredictions: p.decision.canInfluencePredictions,
      canEliminateModels: p.eliminationPrivilege || sessionEliminationAppliesToItem,
      canEnterMemory: finalMemoryStatus === "eligible",
      decisionClass: p.decision.decisionClass,
    };
  });

  const allBroadTerms = allProcessedFinal.flatMap(p => p.broadTermsFound);
  const uniqueBroadTerms = [...new Set(allBroadTerms)];
  const allBroadTermDefsSession = allProcessedFinal.flatMap(p => p.broadTermDefinitions);
  const broadTermsUnoperationalized = uniqueBroadTerms.filter(term => {
    const def = allBroadTermDefsSession.find(d => d.termName === term);
    return !def || def.definition.length === 0 || def.indicators.length === 0;
  }).length;

  await logSessionEvent(sessionId, "phase_9b_completed", {
    evidenceCount: allProcessedFinal.length,
    claimCount: allStoredClaims.length,
    conflictCount,
    broadTermCount: uniqueBroadTerms.length,
    broadTermsUnoperationalized,
    overallMemoryStatus: overallMemory,
    eliminationEligible: overallElimination.eligible,
    summaryTable,
  });

  return {
    evidenceCount: allProcessedFinal.length,
    claimCount: allStoredClaims.length,
    conflictCount,
    broadTermCount: uniqueBroadTerms.length,
    broadTermsUnoperationalized,
    summaryTable,
    overallMemoryStatus: overallMemory,
    eliminationEligible: overallElimination.eligible,
    eliminationCondition: overallElimination.condition,
    eliminationReasoning: overallElimination.reasoning,
    quarantinedItemIds,
  };
}

function extractEvidenceFromAuditLogs(logs: Array<{ action: string; output?: string | null; details?: unknown }>): RawEvidenceInput[] {
  const items: RawEvidenceInput[] = [];

  for (const log of logs) {
    if (log.action === "phase_passed" && log.output) {
      const details = log.details as Record<string, unknown> | null;
      const phaseId = details?.phaseId as string | undefined;

      let sourceName = "protocol phase output";
      if (phaseId === "phase_1") sourceName = "Phase I: Raw Input Cataloguing";
      else if (phaseId === "phase_2") sourceName = "Phase II: Signal Decomposition";
      else if (phaseId === "phase_3") sourceName = "Phase III: Emotional/Tonal Analysis";
      else if (phaseId === "phase_9") sourceName = "Phase IX: Traffic Simulation and Discovery Forecasting";
      else if (phaseId) sourceName = `Phase ${phaseId} output`;

      const output = log.output;
      const sections = output.split(/\n(?=[A-Z]{2,})/);
      for (const section of sections) {
        const trimmed = section.trim();
        if (trimmed.length > 20) {
          const contradictionTarget = extractContradictionTarget(trimmed);
          items.push({
            rawText: trimmed.slice(0, 2000),
            sourceName,
            collectionContext: `Extracted from ${phaseId || "unknown"} phase output`,
            timestampOrDateRange: "current_session",
            targetModel: contradictionTarget || undefined,
          });
        }
      }
    }

    if (log.action === "resonance_pattern_augmentation") {
      const details = log.details as Record<string, unknown> | null;
      if (details) {
        items.push({
          rawText: JSON.stringify(details).slice(0, 2000),
          sourceName: "Resonance Pattern Registry (historical pattern intelligence)",
          collectionContext: "Cross-run pattern matching",
          timestampOrDateRange: "historical",
        });
      }
    }

    if (log.action === "phase_15b_completed") {
      const details = log.details as Record<string, unknown> | null;
      if (details) {
        items.push({
          rawText: `Behavioral resonance scores: symbolic=${details.symbolicStrength}, emotional=${details.emotionalAlignment}, identity=${details.identityResonance}, behavioral=${details.behavioralConfirmation}, combined=${details.combinedScore}. Citation count: ${details.citationCount}. Behavioral events: ${details.behavioralEventCount}.`,
          sourceName: "Phase XV-B Behavioral Signal Synthesis (aggregated behavioral metrics)",
          collectionContext: "System-computed behavioral signal synthesis",
          timestampOrDateRange: "current_session",
        });
      }
    }
  }

  return items;
}

const CONTRADICTION_PATTERNS = [
  /contradicts?\s+(?:the\s+)?(\w[\w\s]+?)(?:\s+model|\s+prediction|\s+hypothesis)/i,
  /(?:refutes?|disproves?|invalidates?|undermines?|challenges?)\s+(?:the\s+)?(\w[\w\s]+?)(?:\s+model|\s+prediction|\s+hypothesis)/i,
  /(?:inconsistent|incompatible)\s+with\s+(?:the\s+)?(\w[\w\s]+?)(?:\s+model|\s+prediction|\s+hypothesis)/i,
  /(?:eliminates?|rules?\s+out)\s+(?:the\s+)?(\w[\w\s]+?)(?:\s+model|\s+prediction|\s+hypothesis)/i,
  /(?:evidence\s+against)\s+(?:the\s+)?(\w[\w\s]+?)(?:\s+model|\s+prediction|\s+hypothesis)/i,
];

function extractContradictionTarget(text: string): string | null {
  for (const pattern of CONTRADICTION_PATTERNS) {
    const match = text.match(pattern);
    if (match && match[1]) {
      return match[1].trim();
    }
  }
  return null;
}
