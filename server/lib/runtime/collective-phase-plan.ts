import { ALL_PHASE_IDS } from "@shared/constants";
import { isLowDepthCandidate } from "../low-depth-classifier";
import { isProtectedCategory } from "../route-governance";
import {
  classifyDecisionInput,
  resolvePhaseFamily,
  type PhaseFamily,
} from "./decision-route-authority";
import { ETHICS_PHASE_SEQUENCE } from "./ethics-phase-graph";
import { isRequiredPhase } from "./phase-classification";
import { PSYCH_PHASE_SEQUENCE } from "./psych-phase-graph";
import {
  classifyRouteFamily,
  computeActiveCapabilitySet,
  type ActiveCapabilitySet,
  type RouteFamilyClassification,
  type RouteFamilyId,
} from "./route-families";

/**
 * Canonical collective-cognition planning contract.
 *
 * A route family is an emphasis/output-contract label. It is never permission
 * to remove a required reasoning perspective from a substantive request.
 *
 * The only minimal route is the strict atomic-answer exception. Every other
 * request receives every phase classified as REQUIRED_ENFORCEMENT_PHASE. The
 * three OPTIONAL_ENHANCEMENT_PHASE base phases are added only when a prompt-
 * derived material-value rule fires (or full protocol is explicitly selected).
 * Specialist ethics and music-psych graphs are additive overlays; they never
 * replace or narrow the shared base plan.
 */
export const COLLECTIVE_PHASE_PLAN_VERSION = "collective-phase-plan-v2" as const;

/** Truly atomic requests are the only requests allowed to use the two-phase path. */
export const COLLECTIVE_EXPRESS_PHASES = ["phase_1", "phase_24"] as const;

/** Canonical standard/base phase order, excluding specialist psych_* overlays. */
export const COLLECTIVE_STANDARD_PHASE_ORDER = ALL_PHASE_IDS.filter((id) => id.startsWith("phase_"));

/**
 * Every base phase already classified by the runtime as required. This is the
 * phase-membership source of truth for every non-simple request.
 */
export const COLLECTIVE_REQUIRED_BASE_PHASES = COLLECTIVE_STANDARD_PHASE_ORDER.filter((phaseId) =>
  isRequiredPhase(phaseId),
);

/** Backward-compatible alias used by structural contracts and existing callers. */
export const COLLECTIVE_COGNITIVE_SPINE = COLLECTIVE_REQUIRED_BASE_PHASES;

/**
 * The only optional standard phases in the canonical registry. If this list
 * ever changes, the contract test must force an explicit planner decision for
 * the newly optional phase instead of silently dropping it.
 */
export const COLLECTIVE_OPTIONAL_BASE_PHASES = COLLECTIVE_STANDARD_PHASE_ORDER.filter(
  (phaseId) => !isRequiredPhase(phaseId),
);

export type CollectivePhaseSource =
  | "express"
  | "collective_required"
  | "material_relevance"
  | "runtime_materiality"
  | "legacy_phase_route_recovery"
  | "decision_overlay"
  | "psychological_overlay"
  | "explicit_full_protocol";

export interface PhaseMaterialDecision {
  phaseId: string;
  included: boolean;
  source: CollectivePhaseSource | "not_material";
  reason: string;
  /**
   * Present only when a phase was added after initial planning through the
   * explicit runtime-materiality extension contract. Ordinary route
   * reconciliation is never allowed to synthesize this evidence.
   */
  extensionEvidence?: {
    requestId: string;
    sourceComponent: string;
    triggeringEvidence: string[];
    requestedAt: string;
  };
}

export interface CollectivePhasePlan {
  version: typeof COLLECTIVE_PHASE_PLAN_VERSION;
  phaseIds: string[];
  profile: "full" | "creative" | "analysis" | "psych" | "express";
  primaryRouteFamily: RouteFamilyId;
  routeClassification: RouteFamilyClassification;
  activeCapabilities: ActiveCapabilitySet;
  /** Phase families represented by the exact selected execution plan. */
  activePhaseFamilies: PhaseFamily[];
  /** Optional base phases selected because a material-value rule fired. */
  materialPhaseIds: string[];
  isExpress: boolean;
  decisionOverlayApplied: boolean;
  psychologicalOverlayApplied: boolean;
  /** Route metadata is never consulted for phase membership. */
  routeFamilyAffectsPhaseSelection: false;
  decisions: PhaseMaterialDecision[];
  rationale: string[];
}

export interface BuildCollectivePhasePlanInput {
  input: string;
  analysisType?: { categoryId?: string; typeId?: string } | null;
  /** True only after the caller's express/depth gates approve it. */
  expressApproved?: boolean;
  /** Explicit user-selected full-protocol execution. */
  forceFullProtocol?: boolean;
  /** Reuse the already-computed route classification as metadata only. */
  primaryClassification?: RouteFamilyClassification | null;
}

export interface RuntimeMaterialityDiscovery {
  /** Ordered specialist phases made material by passed-phase evidence. */
  phaseIds: string[];
  decisionOverlayDiscovered: boolean;
  psychologicalOverlayDiscovered: boolean;
  /** Stable, non-prose evidence codes suitable for the extension audit trail. */
  triggeringEvidence: string[];
  reason: string;
}

/** A phase-runtime-only, validated aggregate. It contains no generated prose. */
export interface RuntimeMaterialityAggregate {
  requests: Array<{
    dimension: "psychological" | "legal" | "safety" | "evidence" | "decision" | "confidence" | "contextual" | "deliverable";
    phaseIds: string[];
    evidenceIds: string[];
  }>;
}

/**
 * Converts already-validated phase assessments into non-prose extension
 * requests. Provenance is bounded to the phase/dimension/evidence index; raw
 * phase text and provider reasoning never participate in route membership.
 */
export function aggregateRuntimeMaterialityFromAssessments(
  assessments: ReadonlyArray<{
    phaseId: string;
    cognitiveAssessment?: import("./phase-applicability-contract").PhaseCognitiveAssessment;
  }>,
): RuntimeMaterialityAggregate {
  const requests: RuntimeMaterialityAggregate["requests"] = [];
  for (const phase of assessments) {
    const assessment = phase.cognitiveAssessment;
    if (assessment?.status !== "available") continue;
    for (const finding of assessment.dimensions) {
      if (
        finding.applicability !== "applicable" ||
        (finding.materiality !== "medium" && finding.materiality !== "high") ||
        finding.requestedPhaseIds.length === 0 ||
        finding.evidence.length === 0
      ) continue;
      requests.push({
        dimension: finding.dimension,
        phaseIds: [...finding.requestedPhaseIds],
        evidenceIds: finding.evidence.slice(0, 8).map((_, index) =>
          `${phase.phaseId}:${finding.dimension}:${index + 1}`,
        ),
      });
    }
  }
  return { requests };
}

const HIGH_STAKES_ATOMIC_BLOCKERS: readonly RegExp[] = [
  /\b(medical|medicine|medication|drug|dose|dosage|symptom|diagnos|pregnan|suicid|self[- ]?harm|overdose|bleeding|allerg|emergency)\b/i,
  /\b(legal|law|lawsuit|litigation|contract|liability|criminal|court|regulation|compliance|tax|investment|mortgage|debt|loan|insurance)\b/i,
  /\b(safety|danger|dangerous|risk|harm|fatal|toxic|side\s+effect|interaction)\b/i,
  /\b(should\s+i|should\s+we|recommend|advice|best\s+choice|which\s+option|decide|decision|trade[- ]?off)\b/i,
];

const MUSIC_CONTENT_SIGNALS: readonly RegExp[] = [
  /\b(song|songs|lyric|lyrics|album|albums|artist|artists|track|tracks|playlist|playlists|band|bands|concert|melody|rhythm|chord|genre|music)\b/i,
];

const MUSIC_PSYCH_INTENT_SIGNALS: readonly RegExp[] = [
  /\b(what\s+(does|do)\s+(this|these|my)\s+(song|songs|playlist|lyrics?|music)\s+(say|reveal)\s+about\s+me)\b/i,
  /\b(song|songs|playlist|album|lyrics?|music)\b.{0,140}\b(personality|psycholog|psychographic|emotional\s+profile|attachment|trauma|identity|subconscious|archetype)\b/i,
  /\b(personality|psycholog|psychographic|emotional\s+profile|attachment|trauma|identity|subconscious|archetype)\b.{0,140}\b(song|songs|playlist|album|lyrics?|music)\b/i,
];

const MUSIC_PSYCH_TYPE_IDS = new Set(["music-psych", "song-psych"]);

const MATERIAL_DECISION_SIGNALS: readonly RegExp[] = [
  /\b(should\s+(i|we|they)|ought\s+(i|we)|do\s+(i|we)\s+(accept|reject|choose|buy|sell|leave|stay|hire|fire|renew|sign|invest|proceed))\b/i,
  /\b(decide|decision|recommend|recommendation|choose|choice|option|trade[- ]?off|pros?\s+and\s+cons?|whether\s+to)\b/i,
  /\b(accept|reject|renew|terminate|sign)\b.{0,100}\b(contract|offer|agreement|vendor|deal)\b/i,
  /\b(contract|offer|agreement|vendor|deal)\b.{0,100}\b(accept|reject|renew|terminate|sign|choose)\b/i,
  /\b(vendor|supplier|partner|competitor|contract)\b.{0,140}\b(SLA|reliab|breach|cost|save|risk|layoff|safety|quality)\b/i,
  /\b(build\s+vs\.?\s+buy|buy\s+vs\.?\s+build|stay\s+or\s+leave|quit\s+or\s+stay)\b/i,
];

/**
 * Passed-phase findings use a deliberately narrower materiality vocabulary
 * than the original user prompt. A generated phase may mention a "report",
 * "platform", or "tone" while explaining its work; those words do not prove
 * that the user-facing task changed. Runtime prose may only open a specialist
 * overlay when it describes a newly discovered decision/ethics conflict or a
 * music-psychological interpretation need. Other runtime additions must arrive
 * through the explicit structured extension contract (for example Expo).
 */
const RUNTIME_DECISION_MATERIALITY_SIGNALS: readonly RegExp[] = [
  /\b(route_materiality|runtime_materiality)\s*:\s*(decision|decision_ethics_tradeoff|ethics)\b/i,
  /\b(findings?|analysis|evidence|constraint|risk|conflict|conclusion)\b.{0,180}\b(requires?|creates?|reveals?|surfaces?|depends\s+on)\b.{0,80}\b(decision|choice|trade[- ]?off|ethical|moral|fairness|justice|harm|rights?|values?)\b/i,
  /\b(ethical|moral|fairness|justice|harm|rights?|values?)\b.{0,180}\b(conflict|trade[- ]?off|choice|decision|tension|dilemma)\b/i,
  /\b(must|need(?:s)?\s+to|requires?\s+(?:us|the\s+user)\s+to)\s+(choose|decide|weigh|trade)\b/i,
];

const RUNTIME_PSYCHOLOGICAL_MATERIALITY_SIGNALS: readonly RegExp[] = [
  /\b(route_materiality|runtime_materiality)\s*:\s*(psych|psychological|music_psych)\b/i,
];

const OPTIONAL_BASE_RULES: Readonly<Record<string, {
  reason: string;
  test: (input: string, analysisType?: { categoryId?: string; typeId?: string } | null) => boolean;
}>> = Object.freeze({
  phase_7: {
    reason: "the request asks RESONANCE to construct a user-facing artifact, code, plan, draft, table, checklist, recommendation package, or other structured deliverable",
    test: (input, analysisType) =>
      ["creativity", "communication"].includes(analysisType?.categoryId ?? "") ||
      /\b(write|draft|create|generate|compose|rewrite|design|build|produce|format|outline|plan|checklist|table|report|proposal|email|message|post|caption|code|script|query|template|deliverable|artifact)\b/i.test(input),
  },
  phase_8: {
    reason: "platform, publication, moderation, distribution, audience, or channel constraints can materially change the answer",
    test: (input) =>
      /\b(platform|publish|publication|public[- ]?facing|social\s+media|instagram|tiktok|youtube|meta\s+ads?|etsy|shopify|wix|moderation|community\s+guidelines?|distribution|channel|storefront|marketplace)\b/i.test(input),
  },
  phase_12: {
    reason: "tone, voice, symbolic/creative interpretation, persuasion, brand, or communication quality can materially change the answer",
    test: (input, analysisType) =>
      ["creativity", "communication"].includes(analysisType?.categoryId ?? "") ||
      ["song-psych", "lyric-emotional", "audience-targeting", "persuasion-strategy"].includes(analysisType?.typeId ?? "") ||
      /\b(symbol|symbolic|symbolism|metaphor|archetype|creative|story|poem|poetry|song|lyric|album|art|painting|film|aesthetic|tone|voice|brand|copywriting|description|title|narrative|persuad|message|communication)\b/i.test(input),
  },
});

function matchesAny(input: string, patterns: readonly RegExp[]): boolean {
  return patterns.some((pattern) => pattern.test(input));
}

function isStrictAtomicAnswer(
  input: string,
  analysisType: BuildCollectivePhasePlanInput["analysisType"],
  expressApproved: boolean,
  routeFamily: RouteFamilyId,
): boolean {
  if (!expressApproved) return false;
  if (isProtectedCategory(input, analysisType?.typeId, analysisType?.categoryId)) return false;
  if (matchesAny(input, HIGH_STAKES_ATOMIC_BLOCKERS)) return false;
  return isLowDepthCandidate(input, routeFamily);
}

function isMusicPsychOverlayMaterial(
  input: string,
  analysisType?: { categoryId?: string; typeId?: string } | null,
): boolean {
  if (!matchesAny(input, MUSIC_CONTENT_SIGNALS)) return false;
  return MUSIC_PSYCH_TYPE_IDS.has(analysisType?.typeId ?? "") ||
    matchesAny(input, MUSIC_PSYCH_INTENT_SIGNALS);
}

export function isPsychologicalOverlayMaterial(
  input: string,
  analysisType?: { categoryId?: string; typeId?: string } | null,
): boolean {
  return isMusicPsychOverlayMaterial(input, analysisType);
}

function isDecisionOverlayMaterial(input: string): boolean {
  return classifyDecisionInput(input).isDecision || matchesAny(input, MATERIAL_DECISION_SIGNALS);
}

/**
 * Derive additive specialist work from a successfully completed phase.
 *
 * This is intentionally separate from `buildCollectivePhasePlan`: prompt-time
 * optional deliverable rules must never be re-run over generated model prose.
 * Route-family classification is not an input because an output-contract label
 * has no authority over phase membership in either direction.
 */
export function discoverRuntimeMateriality(args: {
  aggregate: RuntimeMaterialityAggregate | null | undefined;
}): RuntimeMaterialityDiscovery {
  if (!args.aggregate || !Array.isArray(args.aggregate.requests)) {
    return {
      phaseIds: [],
      decisionOverlayDiscovered: false,
      psychologicalOverlayDiscovered: false,
      triggeringEvidence: [],
      reason: "No validated cognitive materiality aggregate was available",
    };
  }

  let phaseIds: string[] = [];
  const triggeringEvidence: string[] = [];
  let decisionOverlayDiscovered = false;
  let psychologicalOverlayDiscovered = false;
  for (const request of args.aggregate.requests) {
    // Fixed chain registry: a phase can only request the existing chain that
    // belongs to its cognitive dimension. Never trust phase prose or an
    // arbitrary model-supplied phase id to define membership.
    const allowed = request.dimension === "psychological"
      ? PSYCH_PHASE_SEQUENCE
      : request.dimension === "decision"
        ? ETHICS_PHASE_SEQUENCE
        : request.dimension === "evidence"
          ? ["phase_9b"]
          : request.dimension === "deliverable"
            ? ["phase_7", "phase_8", "phase_9", "phase_9b", "phase_13", "phase_14", "phase_15"]
            : [];
    const requested = request.phaseIds.filter((phaseId) => allowed.includes(phaseId));
    if (requested.length === 0 || request.evidenceIds.length === 0) continue;
    phaseIds = mergeCollectivePhaseOverlay(phaseIds, requested);
    triggeringEvidence.push(...request.evidenceIds);
    decisionOverlayDiscovered ||= request.dimension === "decision";
    psychologicalOverlayDiscovered ||= request.dimension === "psychological";
  }

  return {
    phaseIds,
    decisionOverlayDiscovered,
    psychologicalOverlayDiscovered,
    triggeringEvidence,
    reason: phaseIds.length > 0
      ? "Validated cognitive findings established additional materiality"
      : "Validated cognitive findings did not establish an allowlisted downstream need",
  };
}

/**
 * Stable overlay merge used at every route-construction boundary. Specialist
 * reasoning is inserted before final integrity/delivery phases and never
 * replaces the required collective base.
 */
export function mergeCollectivePhaseOverlay(
  currentPhaseIds: readonly string[],
  overlayPhaseIds: readonly string[],
): string[] {
  const present = new Set(currentPhaseIds);
  const additions = overlayPhaseIds.filter((id) => !present.has(id));
  if (additions.length === 0) return [...currentPhaseIds];
  const closingStart = currentPhaseIds.findIndex((id) =>
    ["phase_19", "phase_20", "phase_21", "phase_22", "phase_23", "phase_24"].includes(id),
  );
  const boundary = closingStart >= 0 ? closingStart : currentPhaseIds.length;
  return [
    ...currentPhaseIds.slice(0, boundary),
    ...additions,
    ...currentPhaseIds.slice(boundary),
  ];
}

function deriveSelectedPhaseFamilies(phaseIds: readonly string[]): PhaseFamily[] {
  const families = new Set<PhaseFamily>();
  for (const phaseId of phaseIds) {
    const family = resolvePhaseFamily(phaseId);
    if (family) families.add(family);
  }
  return [
    "decision",
    "literal_observation",
    "symbolic_interpretation",
    "media_analysis",
    "content_object",
    "packaging",
    "psychological",
  ].filter((family): family is PhaseFamily => families.has(family as PhaseFamily));
}

export function buildCollectivePhasePlan(args: BuildCollectivePhasePlanInput): CollectivePhasePlan {
  const input = args.input.trim();
  const classification = args.primaryClassification ?? classifyRouteFamily(input, args.analysisType ?? undefined);
  const activeCapabilities = computeActiveCapabilitySet(input, args.analysisType ?? undefined, classification);
  const full = args.forceFullProtocol === true;
  const expressApproved = isStrictAtomicAnswer(
    input,
    args.analysisType,
    args.expressApproved === true,
    classification.routeFamily,
  );

  if (expressApproved && !full) {
    return {
      version: COLLECTIVE_PHASE_PLAN_VERSION,
      phaseIds: [...COLLECTIVE_EXPRESS_PHASES],
      profile: "express",
      primaryRouteFamily: classification.routeFamily,
      routeClassification: classification,
      activeCapabilities,
      activePhaseFamilies: deriveSelectedPhaseFamilies(COLLECTIVE_EXPRESS_PHASES),
      materialPhaseIds: [],
      isExpress: true,
      decisionOverlayApplied: false,
      psychologicalOverlayApplied: false,
      routeFamilyAffectsPhaseSelection: false,
      decisions: COLLECTIVE_STANDARD_PHASE_ORDER.map((phaseId) => ({
        phaseId,
        included: COLLECTIVE_EXPRESS_PHASES.includes(phaseId as (typeof COLLECTIVE_EXPRESS_PHASES)[number]),
        source: COLLECTIVE_EXPRESS_PHASES.includes(phaseId as (typeof COLLECTIVE_EXPRESS_PHASES)[number]) ? "express" : "not_material",
        reason: COLLECTIVE_EXPRESS_PHASES.includes(phaseId as (typeof COLLECTIVE_EXPRESS_PHASES)[number])
          ? "strict atomic-answer path"
          : "strict atomic-answer path: this additional phase cannot materially improve the one-shot factual response",
      })),
      rationale: [
        `Collective planner ${COLLECTIVE_PHASE_PLAN_VERSION}: strict atomic-answer eligibility confirmed`,
        "Only phase_1 and phase_24 retained; no protected, consequential, analytical, ambiguous, or multi-step signal was present",
        `Route ${classification.routeFamily} is recorded as metadata only`,
      ],
    };
  }

  const decisions: PhaseMaterialDecision[] = [];
  const selected = new Set<string>();

  for (const phaseId of COLLECTIVE_STANDARD_PHASE_ORDER) {
    if (isRequiredPhase(phaseId)) {
      selected.add(phaseId);
      decisions.push({
        phaseId,
        included: true,
        source: full ? "explicit_full_protocol" : "collective_required",
        reason: full
          ? "explicit full protocol selected"
          : "canonical REQUIRED_ENFORCEMENT_PHASE: required for every substantive request regardless of route family",
      });
      continue;
    }

    const rule = OPTIONAL_BASE_RULES[phaseId];
    const included = full || rule?.test(input, args.analysisType) === true;
    if (included) selected.add(phaseId);
    decisions.push({
      phaseId,
      included,
      source: included ? (full ? "explicit_full_protocol" : "material_relevance") : "not_material",
      reason: included
        ? (full ? "explicit full protocol selected" : rule?.reason ?? "optional phase has a prompt-derived material-value signal")
        : `optional phase omitted only because no material-value signal fired: ${rule?.reason ?? "no registered material-value rule"}`,
    });
  }

  // Deterministic base order is preserved before specialist overlays are added.
  let phaseIds = COLLECTIVE_STANDARD_PHASE_ORDER.filter((id) => selected.has(id));
  const decisionOverlayApplied = full || isDecisionOverlayMaterial(input);
  const psychologicalOverlayApplied = full || isMusicPsychOverlayMaterial(input, args.analysisType);

  if (decisionOverlayApplied) {
    phaseIds = mergeCollectivePhaseOverlay(phaseIds, ETHICS_PHASE_SEQUENCE);
    for (const phaseId of ETHICS_PHASE_SEQUENCE) {
      decisions.push({
        phaseId,
        included: true,
        source: full ? "explicit_full_protocol" : "decision_overlay",
        reason: full ? "explicit full protocol selected" : "decision/tradeoff reasoning can materially change the answer",
      });
    }
  }

  if (psychologicalOverlayApplied) {
    phaseIds = mergeCollectivePhaseOverlay(phaseIds, PSYCH_PHASE_SEQUENCE);
    for (const phaseId of PSYCH_PHASE_SEQUENCE) {
      decisions.push({
        phaseId,
        included: true,
        source: full ? "explicit_full_protocol" : "psychological_overlay",
        reason: full
          ? "explicit full protocol selected"
          : "the dedicated psych_1..psych_10 music/playlist interpretation graph is materially relevant",
      });
    }
  }

  const profile: CollectivePhasePlan["profile"] = full
    ? "full"
    : psychologicalOverlayApplied
      ? "psych"
      : classification.routeFamily === "symbolic_creative_platform"
        ? "creative"
        : "analysis";

  return {
    version: COLLECTIVE_PHASE_PLAN_VERSION,
    phaseIds,
    profile,
    primaryRouteFamily: classification.routeFamily,
    routeClassification: classification,
    activeCapabilities,
    activePhaseFamilies: deriveSelectedPhaseFamilies(phaseIds),
    materialPhaseIds: decisions
      .filter((decision) => decision.included && decision.source === "material_relevance")
      .map((decision) => decision.phaseId),
    isExpress: false,
    decisionOverlayApplied,
    psychologicalOverlayApplied,
    routeFamilyAffectsPhaseSelection: false,
    decisions,
    rationale: [
      `Collective planner ${COLLECTIVE_PHASE_PLAN_VERSION}: route family controls emphasis/output contract, never required phase membership`,
      `Primary deterministic route=${classification.routeFamily} (metadata only)`,
      `Every canonical required base phase retained (${COLLECTIVE_REQUIRED_BASE_PHASES.length}/${COLLECTIVE_STANDARD_PHASE_ORDER.length} standard phases)`,
      `Optional base decisions: ${COLLECTIVE_OPTIONAL_BASE_PHASES.map((id) => `${id}=${phaseIds.includes(id) ? "included" : "omitted"}`).join(", ")}`,
      decisionOverlayApplied ? "Decision/ethics overlay retained additively" : "Decision/ethics overlay omitted: no material decision signal",
      psychologicalOverlayApplied
        ? "Music-psych overlay retained additively"
        : "Music-psych overlay omitted: generic emotional/psychological reasoning remains covered by required base phases",
      `Final collective phase count=${phaseIds.length}`,
    ],
  };
}
