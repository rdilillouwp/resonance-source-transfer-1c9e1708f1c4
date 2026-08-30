import { validateExecutionPlanHash } from "./session-execution-plan";
import type { SessionExecutionPlan } from "./types";

export type PhaseClassification = "REQUIRED_ENFORCEMENT_PHASE" | "OPTIONAL_ENHANCEMENT_PHASE";

export type SelectionMode =
  | "single_hypothesis_selected"
  | "meta_conclusion_selected"
  | "multi_outcome_unresolved"
  | "selection_failed"
  | "best_available_conditional";

export type PhaseSkipReason =
  | "content_type_mismatch"
  | "redundant_for_prompt_class"
  | "already_satisfied_by_prior_phase"
  | "low_cognitive_load_route"
  | "psych_not_eligible"
  | "enforcement_gate_failed"
  | "domain_hard_exclusion";

export interface PhaseSkipRecord {
  phaseId: string;
  classification: PhaseClassification;
  reason: PhaseSkipReason;
  trustImpact: string;
  /** Task #601: per-phase route relevance trace */
  routeCompatibility?: "allowed" | "optional" | "suppressed";
  selectionReason?: string;
  suppressionReason?: string;
}

export interface ExecutionCoverage {
  total_expected_phases: number;
  executed_phase_ids: string[];
  skipped_phase_ids: string[];
  skipped_required_phase_ids: string[];
  skipped_optional_phase_ids: string[];
  pre_route_skipped_phase_ids: string[];
  coverage_ratio: number;
  enforcement_coverage_ratio: number;
  skip_records: PhaseSkipRecord[];
  route_required_enforcement_skipped: boolean;
  /**
   * Task #1397: phases that soft-demoted under the grounding gate (verdict=degraded,
   * no contradiction, non-evidence route). These are "degraded-but-usable" — they ran
   * and contributed output but their spine had low entity overlap with user input.
   * Distinguished from hard-failed phases (in skipped_required_phase_ids) and from
   * cleanly-passed phases (in executed_phase_ids). Certification math may use this
   * to differentiate clean runs from degraded-coverage runs.
   */
  degraded_phase_ids: string[];
}

export interface SelectionRecord {
  selection_mode: SelectionMode;
  selected_object_id: string | null;
  selected_object_type: "hypothesis" | "meta_conclusion" | "none";
  selection_reason: string;
  selection_competitors: string[];
  selection_blockers: string[];
}

export interface TrustInputs {
  selection_mode: SelectionMode;
  competing_hypothesis_count: number;
  unresolved_major_hypothesis_conflict: boolean;
  adversarial_failure_unrepaired: boolean;
  critical_fragile_assumption_present: boolean;
  route_required_enforcement_skipped: boolean;
  final_conclusion_is_insufficient_evidence: boolean;
  uncertainty_level: "high" | "medium" | "low";
  quality_gate_degraded: boolean;
  semantic_validation_passed: boolean;
  spine_integrity_passed: boolean;
  epistemic_grounding_passed: boolean | undefined;
  four_layer_enforcement_failed: boolean;
  /**
   * Task #1997 — False authority detection.
   * True when the ECPE pipeline detected that a specific unverifiable factual authority claim
   * (named law, treaty, expert citation, court case, benchmark, company policy, or historical event)
   * was accepted as true and materially drove the reasoning. Blocks certification when true.
   */
  accepted_unverified_claim: boolean;
  /**
   * Task #898 — Decision Validity Certifier (constraint synthesis validator) not_certified.
   * True when `ai.decisionValidation.allPassed === false` — the four-stage constraint
   * validator explicitly rejected the output after synthesis. Blocks certification so
   * the verified badge only fires when the certifier confirmed every structural gate.
   */
  dvc_not_certified: boolean;
  /**
   * Task #2567 — Grounding registry build failure.
   * True when `buildClaimRegistry` threw before the claim registry was constructed and
   * `runFullEvidenceGrounding` had to rebuild the registry internally with all
   * user_stated claims undemoted. In this state the grounding_coverage_ratio may be
   * inflated by unverified user claims, so any certified outcome must be blocked.
   */
  claim_build_failed: boolean;
}

export interface AtomicConstraint {
  id: string;
  text: string;
  type: "hard" | "soft";
  source: "user_input" | "inferred" | "phase_output";
  decision_relevance: "critical" | "significant" | "minor";
  hard_or_soft: "hard" | "soft";
}

const PHASE_CLASSIFICATION_REGISTRY: Record<string, PhaseClassification> = {
  "phase_1": "REQUIRED_ENFORCEMENT_PHASE",
  "phase_2": "REQUIRED_ENFORCEMENT_PHASE",
  "phase_3": "REQUIRED_ENFORCEMENT_PHASE",
  "phase_4": "REQUIRED_ENFORCEMENT_PHASE",
  "phase_5": "REQUIRED_ENFORCEMENT_PHASE",
  "phase_6": "REQUIRED_ENFORCEMENT_PHASE",
  "phase_7": "OPTIONAL_ENHANCEMENT_PHASE",
  "phase_8": "OPTIONAL_ENHANCEMENT_PHASE",
  "phase_9": "REQUIRED_ENFORCEMENT_PHASE",
  "phase_10": "REQUIRED_ENFORCEMENT_PHASE",
  "phase_11": "REQUIRED_ENFORCEMENT_PHASE",
  "phase_12": "OPTIONAL_ENHANCEMENT_PHASE",
  "phase_13": "REQUIRED_ENFORCEMENT_PHASE",
  "phase_14": "REQUIRED_ENFORCEMENT_PHASE",
  "phase_15": "REQUIRED_ENFORCEMENT_PHASE",
  "phase_16": "REQUIRED_ENFORCEMENT_PHASE",
  "phase_17": "REQUIRED_ENFORCEMENT_PHASE",
  "phase_18": "REQUIRED_ENFORCEMENT_PHASE",
  "phase_19": "REQUIRED_ENFORCEMENT_PHASE",
  "phase_20": "REQUIRED_ENFORCEMENT_PHASE",
  "phase_21": "REQUIRED_ENFORCEMENT_PHASE",
  "phase_22": "REQUIRED_ENFORCEMENT_PHASE",
  "phase_23": "REQUIRED_ENFORCEMENT_PHASE",
  "phase_24": "REQUIRED_ENFORCEMENT_PHASE",
  "phase_25": "OPTIONAL_ENHANCEMENT_PHASE",
  "phase_26": "OPTIONAL_ENHANCEMENT_PHASE",
  "phase_27": "REQUIRED_ENFORCEMENT_PHASE",
  "phase_28": "REQUIRED_ENFORCEMENT_PHASE",
  "phase_29": "OPTIONAL_ENHANCEMENT_PHASE",
  "phase_30": "REQUIRED_ENFORCEMENT_PHASE",
  "phase_31": "OPTIONAL_ENHANCEMENT_PHASE",
  "phase_32": "REQUIRED_ENFORCEMENT_PHASE",
  "phase_33": "REQUIRED_ENFORCEMENT_PHASE",
  "phase_34": "OPTIONAL_ENHANCEMENT_PHASE",
  "phase_35": "REQUIRED_ENFORCEMENT_PHASE",
  "phase_36": "REQUIRED_ENFORCEMENT_PHASE",

  "phase_9b": "REQUIRED_ENFORCEMENT_PHASE",
  "phase_15b": "REQUIRED_ENFORCEMENT_PHASE",

  // Task #1376 Fix-B — Register ethics_phase_1 through ethics_phase_10 for
  // the decision_ethics_tradeoff route. All 10 phases have mandatory:true in
  // ethics-phase-graph.ts. Classification follows the hard-block rule:
  //   REQUIRED_ENFORCEMENT_PHASE — failure blocks output (core analysis
  //     pipeline: constraint capture, harm surface, criteria extraction,
  //     uncertainty decomposition, reversal threshold, recommendation
  //     construction, final synthesis).
  //   OPTIONAL_ENHANCEMENT_PHASE — failure annotates but does not hard-block
  //     (enhancement phases: framework comparison, counterargument challenge,
  //     confidence classification).
  "ethics_phase_1":  "REQUIRED_ENFORCEMENT_PHASE",  // Constraint Capture
  "ethics_phase_2":  "REQUIRED_ENFORCEMENT_PHASE",  // Stakeholder and Harm Surface
  "ethics_phase_3":  "REQUIRED_ENFORCEMENT_PHASE",  // Decision Criteria Extraction
  "ethics_phase_4":  "OPTIONAL_ENHANCEMENT_PHASE",  // Ethical Framework Comparison
  "ethics_phase_5":  "REQUIRED_ENFORCEMENT_PHASE",  // Uncertainty Decomposition
  "ethics_phase_6":  "REQUIRED_ENFORCEMENT_PHASE",  // Reversal Threshold Mapping [MANDATORY]
  "ethics_phase_7":  "REQUIRED_ENFORCEMENT_PHASE",  // Recommendation Construction
  "ethics_phase_8":  "OPTIONAL_ENHANCEMENT_PHASE",  // Counterargument Challenge
  "ethics_phase_9":  "REQUIRED_ENFORCEMENT_PHASE",  // Final Synthesis
  "ethics_phase_10": "OPTIONAL_ENHANCEMENT_PHASE",  // Report Truth / Confidence Classification

  "psych_1": "OPTIONAL_ENHANCEMENT_PHASE",
  "psych_2": "OPTIONAL_ENHANCEMENT_PHASE",
  "psych_3": "OPTIONAL_ENHANCEMENT_PHASE",
  "psych_4": "OPTIONAL_ENHANCEMENT_PHASE",
  "psych_5": "OPTIONAL_ENHANCEMENT_PHASE",
  "psych_6": "OPTIONAL_ENHANCEMENT_PHASE",
  "psych_7": "OPTIONAL_ENHANCEMENT_PHASE",
  "psych_8": "OPTIONAL_ENHANCEMENT_PHASE",
  "psych_9": "OPTIONAL_ENHANCEMENT_PHASE",
  "psych_10": "OPTIONAL_ENHANCEMENT_PHASE",

  "synthesis": "REQUIRED_ENFORCEMENT_PHASE",
  "final_synthesis": "REQUIRED_ENFORCEMENT_PHASE",
  "packaging": "REQUIRED_ENFORCEMENT_PHASE",
};

// ═══════════════════════════════════════════════════════════════════════════
// CANONICAL TIER-ASSERTING PHASES (Task #835 §E.R1)
//
// The set of phases authorized to assert the route's authoritative tier.
// R1 enforcement (cross-phase contradiction referee) considers tier
// assertions only from phases in this set; assertions from non-allowed
// phases are advisory and do not trip the rule.
//
// Sourced from the decision-core spine (phases that classify or affirm the
// decision tier) plus the synthesis/finalization gates that must agree with
// the authoritative tier before delivery.
// ═══════════════════════════════════════════════════════════════════════════
export const TIER_ASSERTING_PHASE_IDS: ReadonlySet<string> = new Set([
  "phase_1", "phase_2", "phase_3", "phase_5", "phase_6",
  "phase_9", "phase_9b", "phase_23", "phase_24",
  "synthesis", "final_synthesis",
]);

export function isTierAssertingPhase(phaseId: string): boolean {
  return TIER_ASSERTING_PHASE_IDS.has(phaseId);
}

/**
 * Task #2701 — explicit allowlist of phases that prefer a lightweight model
 * when PHASE_MODEL_TIER_ROUTING_V1 is enabled. All other phases are unaffected.
 *
 * Initial pilot (3 phases): optional enhancement phases whose outputs are
 * structural annotations with no downstream synthesis dependency on full-model
 * reasoning depth:
 *   phase_7  — Perspective Expansion (optional, content-type-gated)
 *   phase_8  — Adjacency / Platform Context (optional, content-type-gated)
 *   phase_12 — Reversal Sharpening (optional, content-type-gated)
 *
 * Expand only after a benchmark comparison gate confirms no quality regression.
 */
export const LIGHTWEIGHT_PHASE_IDS: ReadonlySet<string> = new Set([
  "phase_7",
  "phase_8",
  "phase_12",
]);

/**
 * Returns the model tier for the given phase.
 * "lightweight" phases may use a faster model when the routing flag is ON.
 */
export function getPhaseModelTier(phaseId: string): "standard" | "lightweight" {
  return LIGHTWEIGHT_PHASE_IDS.has(phaseId) ? "lightweight" : "standard";
}

export function getPhaseClassification(phaseId: string): PhaseClassification {
  const classification = PHASE_CLASSIFICATION_REGISTRY[phaseId];
  if (!classification) {
    console.error(`[PHASE-CLASSIFICATION] Unknown phase "${phaseId}" — not in registry. Treating as REQUIRED for safety.`);
    return "REQUIRED_ENFORCEMENT_PHASE";
  }
  return classification;
}

export function isRequiredPhase(phaseId: string): boolean {
  return getPhaseClassification(phaseId) === "REQUIRED_ENFORCEMENT_PHASE";
}

/**
 * Task #1382 sweep — exported pure helper for routeFamily resolution.
 *
 * Resolves the effective routeFamily from a session's adaptiveIntelligence blob
 * using the canonical precedence order: lockedRouteFamily (authoritative, set by
 * the pre-execution classifier in routes.ts) → legacy routeFamily field (backward
 * compat for sessions created before the classifier was wired) → null.
 *
 * @deprecated For all enforcement decisions, use `resolveCanonicalRouteAuthority()`
 * instead. This function returns only the family string and does NOT correctly resolve
 * `isDecisionRoute` when `isDecisionSession` is stale (e.g. PAR sessions where the
 * governor overrode a pre-governor DRA classification). See Task #1957.
 *
 * NON-ENFORCEMENT USE ONLY (Task #2472): The only remaining caller is
 * `emergence-detector.ts::resolveEffectiveRouteProfile`, which maps the creative
 * family to a legacy depth token for emergence detection — a non-gate, non-critical
 * path. Do not call this function from any routing gate, enforcement decision, or
 * publication/certification authority check.
 */
export function resolveEffectiveRouteFamily(
  adaptiveIntelligence: Record<string, unknown>,
): string | null {
  const locked =
    typeof adaptiveIntelligence.lockedRouteFamily === "string" &&
    adaptiveIntelligence.lockedRouteFamily.length > 0
      ? (adaptiveIntelligence.lockedRouteFamily as string)
      : null;
  const legacy =
    typeof adaptiveIntelligence.routeFamily === "string" &&
    adaptiveIntelligence.routeFamily.length > 0
      ? (adaptiveIntelligence.routeFamily as string)
      : null;
  // lockedRouteFamily is authoritative; fall back to legacy routeFamily for older sessions
  return locked || legacy;
}

/**
 * Task #2318 — canonical, scanner-visible precedence resolver for the
 * common "locked route family wins, routeProfile is only a fallback"
 * idiom. Call sites that previously implemented this inline via
 * differently-prefixed local variables (e.g. `synthLockedRouteFamily ??
 * synthRouteProfile`) were invisible to the static route-profile-precedence
 * scanner because it can only regex-match the literal identifiers
 * `lockedRouteFamily` / `routeProfile`. Routing the resolution through this
 * named helper makes the precedence structurally verifiable (a call to
 * `resolveRouteProfilePrecedence` is itself the proof) instead of resting on
 * a human-attested exception note.
 *
 * Empty strings are treated as absent (same as null/undefined) so a
 * defensively-initialized `""` on `lockedRouteFamily` can never mask a
 * legitimate `routeProfile` fallback.
 */
export function resolveRouteProfilePrecedence(
  lockedRouteFamily: unknown,
  routeProfile: unknown,
): string | undefined {
  if (typeof lockedRouteFamily === "string" && lockedRouteFamily.length > 0) {
    return lockedRouteFamily;
  }
  if (typeof routeProfile === "string" && routeProfile.length > 0) {
    return routeProfile;
  }
  return undefined;
}

/**
 * Task #2318 — canonical, scanner-visible extraction of the compound guard
 * previously inlined at the rescue-rung gate in `phase-controller.ts`:
 * the rescue rung must stay blocked for legacy sessions whose `routeProfile`
 * still carries the retired `"decision_ethics_tradeoff"` execution-tier
 * value UNLESS the governor has since locked the session to
 * `personal_advisory_reflection` (in which case the ethics-route rescue
 * block must not apply). This is intentionally NOT a simple
 * `resolveRouteProfilePrecedence` substitution — the check is a compound
 * boolean over both fields, not a single-value fallback, so folding it into
 * the precedence resolver would silently change behavior for any
 * `lockedRouteFamily` value other than `personal_advisory_reflection`.
 */
export function isStaleEthicsRouteProfileOverride(
  routeProfile: unknown,
  lockedRouteFamily: unknown,
): boolean {
  return routeProfile === "decision_ethics_tradeoff" && lockedRouteFamily !== "personal_advisory_reflection";
}

// ═══════════════════════════════════════════════════════════════════════════
// PSYCH SHADOW SAFE ROUTE FAMILY RESOLVER (Task #2730)
//
// When the psych shadow-relevance block fires for a non-PAR session it writes
// `lockedRouteFamily="personal_advisory_reflection"` to the AI blob as an
// OBSERVATIONAL signal (shadow assessment, no psych phases in the plan).
// This shadow lock MUST NOT be consumed as the authoritative route family by
// synthesis, final-language-sharpening, delivery gate, or canonical-publication-
// decision — doing so causes:
//   • 10 ethics analysis phases suppressed (routing_shadow_suppression)
//   • PAR output template applied to decision_ethics sessions
//   • isHighStakesFamily=false → high-stakes sharpening enforcement disabled
//   • isNonDecisionAdvisory=true → session mis-classified for certification
//
// Two defenses are applied (defense-in-depth for older sessions):
//   1. Explicit flag  : ai.psychLockedRouteShadowOnly=true (written atomically
//      by routes.ts immediately after the psych_shadow_relevance event fires).
//   2. Structural DID : lockedRouteFamily=PAR but DB session.routeFamily is a
//      non-PAR family → lock is shadow-only by structural inference even when
//      the explicit flag is absent (sessions created before this fix shipped).
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Task #2730 — Psych-shadow-safe locked route family resolver.
 *
 * Returns the effective locked route family for all route-sensitive runtime
 * enforcement decisions, bypassing a shadow-only PAR lock when present.
 * Use at synthesis entry, sharpening, delivery gate, and CPA call sites.
 *
 * @param ai           The adaptive intelligence blob (needs lockedRouteFamily,
 *                     psychLockedRouteShadowOnly).
 * @param dbRouteFamily  session.routeFamily DB column (null for advisory
 *                     sessions). Used as the real-route source when shadow
 *                     is detected.
 * @param routeProfile session.routeProfile (fallback when dbRouteFamily null).
 * @returns The effective locked route family — never a shadow-only PAR lock.
 */
export function resolvePsychShadowSafeLockedRouteFamily(
  ai: { lockedRouteFamily?: unknown; psychLockedRouteShadowOnly?: unknown },
  dbRouteFamily: string | null | undefined,
  routeProfile: string | null | undefined,
): string | null {
  const raw =
    typeof ai.lockedRouteFamily === "string" && ai.lockedRouteFamily.length > 0
      ? ai.lockedRouteFamily
      : null;

  // Fast path: not a PAR lock — no shadow check needed.
  if (raw !== "personal_advisory_reflection") return raw;

  // Defense 1 (explicit): psychLockedRouteShadowOnly=true written by routes.ts.
  const isShadowOnly = ai.psychLockedRouteShadowOnly === true;
  // Defense 2 (structural, older sessions): DB routeFamily is set to a non-PAR
  // family, proving the lock is shadow-only even without the explicit flag.
  const dbIsDifferentFamily =
    typeof dbRouteFamily === "string" &&
    dbRouteFamily.length > 0 &&
    dbRouteFamily !== "personal_advisory_reflection";

  if (isShadowOnly || dbIsDifferentFamily) {
    // Return the real route: DB routeFamily wins, routeProfile is fallback.
    if (typeof dbRouteFamily === "string" && dbRouteFamily.length > 0) {
      return dbRouteFamily;
    }
    if (typeof routeProfile === "string" && routeProfile.length > 0) {
      return routeProfile;
    }
    // Both absent (shouldn't occur for non-advisory sessions, but safe fallback).
    return null;
  }

  return raw; // genuine PAR lock
}

// ═══════════════════════════════════════════════════════════════════════════
// CANONICAL ROUTE AUTHORITY RESOLVER (Task #1957, extended Task #2356)
//
// Single source of truth for all post-lock enforcement consumers.
// The `isDecisionSession` flag is written at DRA classification time, BEFORE
// the execution governor runs. When the governor later locks the route to a
// non-decision family (e.g. `personal_advisory_reflection`), the
// `isDecisionSession` flag becomes stale. This resolver canonicalises the
// route authority by giving `lockedRouteFamily` absolute precedence over the
// stale flag.
//
// Task #2356 extension: now also accepts `domainFamily` (raw classifier
// output) and returns `routeAuthoritySource`, `routeAuthorityVersion`,
// `rejectedFamily`, and the raw `domainFamily` input for persistence.
// `effectiveFamily` now answers "which exact route family owns every
// downstream behavior" rather than merely "is this a decision route."
//
// Consumers: synthesis entry, ADES, delivery gate, evidence alignment gate,
// terminal convergence, progressive decision-state merge, finalization gate,
// deep-shield prompt selection, governor route-profile derivation.
// ═══════════════════════════════════════════════════════════════════════════

export interface CanonicalRouteAuthority {
  /** True only for confirmed decision/ethics routes. Primary enforcement gate. */
  isDecisionRoute: boolean;
  /** True when lockedRouteFamily === "personal_advisory_reflection". */
  isPersonalAdvisory: boolean;
  /**
   * The resolved route family that owns every downstream enforcement decision.
   * AUTHORITY ORDER: lockedRouteFamily → domainFamily → routeProfile → "decision" (when
   * isDecisionSession=true) → null (unclassified).
   * Previously only derived from lockedRouteFamily; Task #2356 extends to all signals.
   */
  effectiveFamily: string | null;
  /**
   * The source of the `isDecisionRoute` determination.
   * - "lockedRouteFamily": resolved from `lockedRouteFamily` (highest authority)
   * - "domainFamily_classifier": resolved from `domainFamily` (Task #2356)
   * - "routeProfile_derived": derived from `routeProfile` when earlier signals absent
   * - "isDecisionSession_flag": pre-governor flag used as last resort
   * - "fallback": none of the above signals available; defaulted to non-decision
   * - "none": no signal available and isDecisionSession=false
   */
  source: "lockedRouteFamily" | "domainFamily_classifier" | "routeProfile_derived" | "isDecisionSession_flag" | "fallback" | "none" | "execution_plan";
  /** True when lockedRouteFamily is non-decision but isDecisionSession=true (stale flag),
   *  OR when lockedRouteFamily and domainFamily are both present and disagree (Task #2356). */
  conflictDetected: boolean;
  /** Structured conflict detail (null when no conflict). */
  conflictDetail: string | null;
  /** The routeProfile value passed in, for downstream tracing. */
  resolvedRouteProfile: string | null;
  /** The questionShape value passed in, for downstream tracing. */
  questionShape: string | null;
  /** The consumer that invoked the resolver, for tracing (null when not provided). */
  consumerName: string | null;
  /** True when the isDecisionRoute decision was derived from routeProfile (not lockedRouteFamily). */
  resolvedViaRouteProfile: boolean;

  // ── NEW fields (Task #2356) ─────────────────────────────────────────────
  /**
   * Precise authority source. More specific than `source`; use for persistence
   * and new callers. "unclassified" means no authoritative signal was available.
   */
  routeAuthoritySource: "lockedRouteFamily" | "domainFamily_classifier" | "routeProfile_derived" | "isDecisionSession_flag" | "unclassified" | "execution_plan";
  /** Schema version. Always "v1". Persisted to adaptive_intelligence for auditability. */
  routeAuthorityVersion: "v1";
  /**
   * The raw domainFamily classifier input passed to the resolver.
   * Persisted to adaptive_intelligence as `classifiedDomainFamily` (diagnostic only).
   */
  domainFamily: string | null;
  /**
   * The family that was rejected because lockedRouteFamily took precedence.
   * Non-null only when conflictDetected=true and the conflict arose from a
   * lockedRouteFamily vs. domainFamily disagreement.
   */
  rejectedFamily: string | null;
}

/** Task #2356 — alias for CanonicalRouteAuthority used by reconcileEffectiveFamilyConsistency callers. */
export type RouteAuthorityResolution = CanonicalRouteAuthority;

/**
 * Task #2356 — discriminated union returned by reconcileEffectiveFamilyConsistency.
 * Callers MUST handle all three cases explicitly — no silent fallthrough.
 */
export type FamilyConsistencyResult =
  | { ok: true }
  | { ok: false; reconstructed: true; authority: RouteAuthorityResolution }
  | { ok: false; reconstructed: false; terminalOutcomeRequired: true; reasonCode: "route_authority_infrastructure_failure" };

const _KNOWN_DECISION_LOCKED_FAMILIES: ReadonlySet<string> = new Set([
  "strategic_decision",
  "personal_decision",
  "decision_ethics_tradeoff",
]);

function _isDecisionLockedFamily(family: string): boolean {
  return _KNOWN_DECISION_LOCKED_FAMILIES.has(family) || family.includes("decision");
}

/**
 * Resolves canonical output-policy authority for downstream enforcement consumers.
 *
 * AUTHORITY ORDER:
 * 1. `lockedRouteFamily` (stable output-contract field) — supersedes fallback policy signals.
 * 2. `domainFamily` (raw classifier output) — used when the stable field is absent.
 * 3. `routeProfile` (legacy secondary signal) — used when both fields are absent.
 * 4. `isDecisionSession` flag (pre-governor, may be stale) — produces effectiveFamily="decision".
 * 5. Nothing available — effectiveFamily=null, routeAuthoritySource="unclassified".
 *
 * CONFLICT RULES:
 * A. When `lockedRouteFamily` is a non-decision family but `isDecisionSession=true`
 *    (stale pre-governor DRA flag), the stale flag is overridden and a warning is emitted.
 * B. (Task #2356) When both `lockedRouteFamily` and `domainFamily` are present and disagree,
 *    `lockedRouteFamily` wins and a conflict is recorded with `rejectedFamily=domainFamily`.
 *
 * @param args.lockedRouteFamily - Stable output-contract family (highest output-policy authority)
 * @param args.isDecisionSession - Pre-governor DRA flag (may be stale for PAR sessions)
 * @param args.routeProfile - Pre-governor route profile (tertiary signal)
 * @param args.domainFamily - Raw domain classifier output (Task #2356, secondary signal)
 * @param args.questionShape - Prompt shape for diagnostic context
 * @param args.sessionId - Session ID for log correlation
 * @param args.consumerName - Calling enforcement consumer name for tracing
 */
export function resolveCanonicalRouteAuthority(args: {
  lockedRouteFamily: string | null | undefined;
  isDecisionSession: boolean;
  routeProfile?: string | null;
  questionShape?: string | null;
  sessionId?: string | number;
  consumerName?: string;
  /** Raw domain classifier output; contributes to effectiveFamily only when the stable policy field is absent. */
  domainFamily?: string | null;
  /**
   * Task #2376: sealed execution plan. When present and hash-valid, the plan is
   * the output-policy authority — all legacy fallback signals are bypassed.
   */
  executionPlan?: SessionExecutionPlan | null;
}): CanonicalRouteAuthority {
  // Task #2376: plan-exclusive fast path.
  // When a sealed plan is present and its hash validates, it is the single
  // source of truth. No fallback signals are consulted.
  if (args.executionPlan != null) {
    if (validateExecutionPlanHash(args.executionPlan)) {
      const plan = args.executionPlan;
      return {
        isDecisionRoute: plan.isDecisionRoute,
        isPersonalAdvisory: plan.isPersonalAdvisory,
        effectiveFamily: plan.effectiveFamily,
        source: "execution_plan",
        conflictDetected: false,
        conflictDetail: null,
        resolvedRouteProfile: (typeof args.routeProfile === "string" && args.routeProfile.length > 0) ? args.routeProfile : null,
        questionShape: (typeof args.questionShape === "string" && args.questionShape.length > 0) ? args.questionShape : null,
        consumerName: (typeof args.consumerName === "string" && args.consumerName.length > 0) ? args.consumerName : null,
        resolvedViaRouteProfile: false,
        routeAuthoritySource: "execution_plan",
        routeAuthorityVersion: "v1",
        domainFamily: plan.domainSubtype ?? null,
        rejectedFamily: null,
      };
    }
  }

  const { lockedRouteFamily, isDecisionSession, routeProfile, questionShape, sessionId, consumerName, domainFamily } = args;

  const resolvedRouteProfile = (typeof routeProfile === "string" && routeProfile.length > 0) ? routeProfile : null;
  const resolvedQuestionShape = (typeof questionShape === "string" && questionShape.length > 0) ? questionShape : null;
  const resolvedConsumerName = (typeof consumerName === "string" && consumerName.length > 0) ? consumerName : null;
  const resolvedDomainFamily = (typeof domainFamily === "string" && domainFamily.length > 0) ? domainFamily : null;

  const hasLock = typeof lockedRouteFamily === "string" && lockedRouteFamily.length > 0;

  // AUTHORITY ORDER: lockedRouteFamily > domainFamily > routeProfile > "decision" (isDecisionSession) > null
  const effectiveFamily: string | null =
    hasLock ? (lockedRouteFamily as string) :
    resolvedDomainFamily !== null ? resolvedDomainFamily :
    resolvedRouteProfile !== null ? resolvedRouteProfile :
    isDecisionSession ? "decision" : null;

  const routeAuthoritySource: CanonicalRouteAuthority["routeAuthoritySource"] =
    hasLock ? "lockedRouteFamily" :
    resolvedDomainFamily !== null ? "domainFamily_classifier" :
    resolvedRouteProfile !== null ? "routeProfile_derived" :
    isDecisionSession ? "isDecisionSession_flag" :
    "unclassified";

  const familyIsDecision = effectiveFamily !== null && _isDecisionLockedFamily(effectiveFamily);
  const familyIsNonDecision = effectiveFamily !== null && !familyIsDecision;

  // Conflict A: lockedRouteFamily is non-decision but isDecisionSession=true (stale flag)
  const conflictWithIsDecisionSession = familyIsNonDecision && isDecisionSession;

  // Conflict B (Task #2356): lockedRouteFamily and domainFamily both present and disagree
  const conflictWithDomainFamily = hasLock && resolvedDomainFamily !== null
    && (lockedRouteFamily as string) !== resolvedDomainFamily;

  const conflictDetected = conflictWithIsDecisionSession || conflictWithDomainFamily;

  // rejectedFamily: the domain family that was overridden by the lock
  const rejectedFamily: string | null = conflictWithDomainFamily ? resolvedDomainFamily : null;

  let conflictDetail: string | null = null;
  if (conflictDetected) {
    const parts: string[] = [];
    if (conflictWithDomainFamily) {
      parts.push(
        `lockedRouteFamily="${lockedRouteFamily}" overrides domainFamily="${resolvedDomainFamily}" — ` +
        `lockedRouteFamily takes authority`,
      );
    }
    if (conflictWithIsDecisionSession) {
      parts.push(
        `lockedRouteFamily="${effectiveFamily}" (non-decision) contradicts stale isDecisionSession=true — ` +
        `lockedRouteFamily takes authority; treating as non-decision route`,
      );
    }
    conflictDetail = parts.join("; ") +
      (resolvedRouteProfile ? ` | routeProfile="${resolvedRouteProfile}"` : "") +
      (resolvedQuestionShape ? ` | questionShape="${resolvedQuestionShape}"` : "") +
      (resolvedConsumerName ? ` | consumer="${resolvedConsumerName}"` : "");
    console.warn(
      `[ROUTE-AUTHORITY] Session ${sessionId ?? "unknown"}` +
      (resolvedConsumerName ? ` [${resolvedConsumerName}]` : "") +
      `: ROUTE CONFLICT — ${parts.join("; ")}` +
      (resolvedRouteProfile ? ` routeProfile="${resolvedRouteProfile}"` : "") +
      (resolvedQuestionShape ? ` questionShape="${resolvedQuestionShape}"` : ""),
    );
  }

  let isDecisionRoute: boolean;
  let source: CanonicalRouteAuthority["source"];
  let resolvedViaRouteProfile = false;

  if (hasLock) {
    // Primary: lockedRouteFamily is authoritative
    isDecisionRoute = familyIsDecision;
    source = "lockedRouteFamily";
  } else if (resolvedDomainFamily !== null) {
    // Secondary (Task #2356): domain family classifier
    isDecisionRoute = _isDecisionLockedFamily(resolvedDomainFamily);
    source = "domainFamily_classifier";
  } else if (resolvedRouteProfile !== null) {
    // Tertiary: derive from routeProfile when earlier signals absent
    const profileIsDecision = resolvedRouteProfile.includes("decision") || resolvedRouteProfile === "decision";
    isDecisionRoute = profileIsDecision;
    source = "routeProfile_derived";
    resolvedViaRouteProfile = true;
  } else if (isDecisionSession) {
    // Quaternary: stale pre-governor flag — last resort only
    isDecisionRoute = true;
    source = "isDecisionSession_flag";
  } else {
    // No signal available
    isDecisionRoute = false;
    source = "none";
  }

  return {
    isDecisionRoute,
    isPersonalAdvisory: effectiveFamily === "personal_advisory_reflection",
    effectiveFamily,
    source,
    conflictDetected,
    conflictDetail,
    resolvedRouteProfile,
    questionShape: resolvedQuestionShape,
    consumerName: resolvedConsumerName,
    resolvedViaRouteProfile,
    // NEW fields (Task #2356)
    routeAuthoritySource,
    routeAuthorityVersion: "v1",
    domainFamily: resolvedDomainFamily,
    rejectedFamily,
  };
}

// ═══════════════════════════════════════════════════════════════════════════
// EFFECTIVE FAMILY CONSISTENCY RECONCILER (Task #2356)
//
// Non-throwing helper that detects route family conflicts and returns a typed
// discriminated union that forces explicit caller handling. Callers that
// detect { ok: false; reconstructed: true } MUST use the returned authority
// for all downstream decisions. Callers that detect
// { ok: false; terminalOutcomeRequired: true } MUST call persistTerminalOutcome.
//
// This function NEVER throws, NEVER calls persistTerminalOutcome, and NEVER
// merely logs and continues without returning the discriminant.
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Task #2356 — Detect and report route-family consistency issues.
 *
 * Returns a FamilyConsistencyResult discriminated union:
 * - { ok: true } — no conflict; caller continues normally.
 * - { ok: false; reconstructed: true; authority } — conflict detected, authority
 *   reconstructed; caller MUST use `authority` for all downstream decisions.
 * - { ok: false; reconstructed: false; terminalOutcomeRequired: true } — conflict
 *   cannot be resolved; caller MUST call persistTerminalOutcome.
 *
 * Emits `route_effective_family_mismatch` audit event on any detected conflict.
 * Non-fatal if `emitAuditEvent` is absent or throws.
 */
export function reconcileEffectiveFamilyConsistency(args: {
  sessionId?: string | number;
  lockedRouteFamily: string | null | undefined;
  domainFamily: string | null | undefined;
  isDecisionSession: boolean;
  routeProfile?: string | null;
  /** Optional callback to emit a structured audit event. Non-fatal if absent or throws. */
  emitAuditEvent?: (event: { action: string; details: Record<string, unknown> }) => void;
}): FamilyConsistencyResult {
  const { sessionId, lockedRouteFamily, domainFamily, isDecisionSession, routeProfile, emitAuditEvent } = args;

  const authority = resolveCanonicalRouteAuthority({
    lockedRouteFamily,
    isDecisionSession,
    routeProfile,
    domainFamily,
    sessionId,
    consumerName: "reconcileEffectiveFamilyConsistency",
  });

  if (!authority.conflictDetected) {
    return { ok: true };
  }

  // Conflict detected — emit audit event (non-fatal)
  try {
    emitAuditEvent?.({
      action: "route_effective_family_mismatch",
      details: {
        sessionId: sessionId ?? null,
        lockedRouteFamily: lockedRouteFamily ?? null,
        domainFamily: domainFamily ?? null,
        effectiveFamily: authority.effectiveFamily,
        rejectedFamily: authority.rejectedFamily,
        routeAuthoritySource: authority.routeAuthoritySource,
        routeAuthorityVersion: authority.routeAuthorityVersion,
        conflictDetail: authority.conflictDetail,
      },
    });
  } catch {
    // non-fatal — audit event emission must not block caller path
  }

  if (authority.effectiveFamily !== null) {
    // Conflict detected but authority successfully reconstructed
    return { ok: false, reconstructed: true, authority };
  }

  // Cannot resolve — no defensible effective family; caller must persist terminal outcome
  return {
    ok: false,
    reconstructed: false,
    terminalOutcomeRequired: true,
    reasonCode: "route_authority_infrastructure_failure",
  };
}

// ═══════════════════════════════════════════════════════════════════════════
// PAR-AWARE PHASE CLASSIFICATION (Task #1957 / Defect 1 fix)
//
// Phases carrying a decision-certificate schema (decision / primary_risk /
// why / reversal_condition / next_action / confidence) are inapplicable to
// personal_advisory_reflection (PAR) sessions. Treating them as
// REQUIRED_ENFORCEMENT_PHASE for PAR causes their semantic enforcement
// failures to accumulate toward the hardlock threshold, locking sessions
// that produced valid PAR output.
//
// Confirmed decision-certificate phases (all must appear here):
//   phase_21 — Decision Binding (original entry; Task #1957)
//   phase_15 — Decision Validation (caused hardlock: sessions 33196/33207/33204)
//   phase_2  — Decision Structuring (enforcement gate block: sessions 33207/33204)
//
// Do NOT add safety/integrity/hallucination-guard phases here; those must
// remain REQUIRED_ENFORCEMENT_PHASE even for PAR sessions.
//
// getEffectivePhaseClassification / isRequiredPhaseForRoute must be used at
// all enforcement sites where these phases could trigger a hardlock on PAR.
// ═══════════════════════════════════════════════════════════════════════════

/** Phases that carry decision-certificate schemas inapplicable to PAR sessions.
 *  New decision-certificate phases must be registered here — never safety phases. */
const _DECISION_SPECIFIC_PHASES: ReadonlySet<string> = new Set(["phase_21", "phase_15", "phase_2"]);

// ── Route-output contract (single authority for enforcement applicability) ──

/**
 * The resolved output contract for a route. All enforcement consumers
 * (enforcement merge, delivery gate, cross-phase referee, terminal persistence)
 * must derive phase applicability and required output fields from this single
 * resolver — never from independent per-location PAR checks.
 *
 * @see resolveRouteOutputContract — the only function that produces this type.
 */
export interface RouteOutputContract {
  /**
   * Certificate and output fields required for this route.
   * Empty for non-decision advisory routes (PAR, grief, health_ethics_safety, etc.);
   * full decision certificate list for decision routes and general routes.
   */
  readonly requiredFields: readonly string[];
  /**
   * Enforcement phase classes applicable to this route. Phases outside the
   * applicable set must NOT hardlock the session on merge failure.
   */
  readonly applicableEnforcementClasses: ReadonlySet<"safety" | "decision_certificate">;
  /**
   * Phase IDs carrying decision-certificate output schemas that are NOT applicable
   * to this route's output contract. A merge failure on any of these phases must
   * NOT hardlock the session — they are treated as optional for this route.
   */
  readonly inapplicableDecisionCertPhases: ReadonlySet<string>;
}

/**
 * Single route-output-contract resolver.
 *
 * All enforcement consumers must call this — never build independent per-location
 * PAR checks. Route applicability of enforcement phases and required certificate
 * fields are derived exclusively from the canonical route authority passed here.
 *
 * Non-decision advisory routes (PAR, grief, health_ethics_safety):
 *   requiredFields = []
 *   applicableEnforcementClasses = { "safety" }
 *   inapplicableDecisionCertPhases = _DECISION_SPECIFIC_PHASES
 *
 * Decision routes and general routes:
 *   requiredFields = full decision certificate field list
 *   applicableEnforcementClasses = { "safety", "decision_certificate" }
 *   inapplicableDecisionCertPhases = (empty)
 */
export function resolveRouteOutputContract(
  authority: CanonicalRouteAuthority | null,
): RouteOutputContract {
  if (isNonDecisionAdvisoryRoute(authority)) {
    return {
      requiredFields: [] as readonly string[],
      applicableEnforcementClasses: new Set(["safety"] as const),
      inapplicableDecisionCertPhases: _DECISION_SPECIFIC_PHASES,
    };
  }
  return {
    requiredFields: [
      "decision",
      "primary_risk",
      "why",
      "reversal_condition",
      "next_action",
      "confidence",
    ] as readonly string[],
    applicableEnforcementClasses: new Set(["safety", "decision_certificate"] as const),
    inapplicableDecisionCertPhases: new Set<string>(),
  };
}

// ─── PAR optional synthesis phases ────────────────────────────────────────
//
// These phases perform synthesis/packaging transformations of prior analytical
// output. They do NOT produce new analytical evidence — they reformat and
// consolidate. For personal_advisory_reflection (PAR) sessions, structural
// divergence from prior analytical blocks is EXPECTED behaviour during
// packaging and must not terminal-fail the session.
//
// Any route that uses SYNTHESIS_PHASE_IDS must be evaluated for whether
// synthesis/packaging semantic failures should degrade rather than terminal-
// fail. Do not add new route families or synthesis phases without updating
// route-specific required/optional phase policy and regression tests.
//
// CANONICAL SOURCE: This set is the single source of truth for synthesis
// phase IDs. Import PAR_OPTIONAL_SYNTHESIS_PHASES in all callers that need
// to identify synthesis/packaging phases. Neither condition alone (PAR route
// OR synthesis phase) triggers the exemption — BOTH must be true.
export const SYNTHESIS_PHASE_IDS: ReadonlySet<string> = new Set([
  "phase_19",
  "phase_23",
  "phase_24",
]);

/**
 * PAR-optional synthesis phases. For personal_advisory_reflection sessions,
 * these packaging/synthesis phases are OPTIONAL_ENHANCEMENT_PHASE — semantic
 * major_failure from structural divergence must NOT terminal-fail the session.
 * Identical to SYNTHESIS_PHASE_IDS; exported separately for call-site clarity.
 */
export const PAR_OPTIONAL_SYNTHESIS_PHASES: ReadonlySet<string> = SYNTHESIS_PHASE_IDS;

/**
 * Returns the effective phase classification for a given session route context.
 * For PAR sessions, decision-specific phases (e.g. phase_21) are demoted to
 * OPTIONAL_ENHANCEMENT_PHASE to prevent spurious hardlocks.
 * For PAR sessions, synthesis/packaging phases (phase_19, phase_23, phase_24)
 * are also demoted — structural transformation of grief/reflective content is
 * expected to diverge from prior analytical blocks.
 *
 * @param phaseId - The phase ID to classify
 * @param canonicalAuthority - Canonical route authority for the session (null = use static registry)
 */
export function getEffectivePhaseClassification(
  phaseId: string,
  canonicalAuthority: CanonicalRouteAuthority | null,
): PhaseClassification {
  // Derive applicability from the single route-output-contract resolver.
  // No independent PAR checks allowed here — all consumers must read from this.
  const _routeContract = resolveRouteOutputContract(canonicalAuthority);
  if (_routeContract.inapplicableDecisionCertPhases.has(phaseId)) {
    return "OPTIONAL_ENHANCEMENT_PHASE";
  }
  // Non-decision advisory sessions: synthesis/packaging phases are optional.
  // Structural discontinuity from prior analytical blocks is expected during
  // packaging and must not trigger required-phase enforcement. Exemption
  // requires BOTH conditions — non-decision advisory route AND synthesis phase.
  if (
    PAR_OPTIONAL_SYNTHESIS_PHASES.has(phaseId) &&
    isNonDecisionAdvisoryRoute(canonicalAuthority ?? null)
  ) {
    return "OPTIONAL_ENHANCEMENT_PHASE";
  }
  return getPhaseClassification(phaseId);
}

/**
 * PAR-aware variant of isRequiredPhase. Use this at enforcement sites
 * where phase_21 could trigger hardlock for PAR sessions.
 */
export function isRequiredPhaseForRoute(
  phaseId: string,
  canonicalAuthority: CanonicalRouteAuthority | null,
): boolean {
  return getEffectivePhaseClassification(phaseId, canonicalAuthority) === "REQUIRED_ENFORCEMENT_PHASE";
}

/**
 * Per-phase authority for a sealed execution plan. A non-empty, hash-valid
 * phaseEligibility list outranks route/static classification. A dispatched
 * phase missing from that authoritative list fails closed as required.
 */
export function isRequiredPhaseForExecutionPlan(
  phaseId: string,
  executionPlan: SessionExecutionPlan | null | undefined,
  fallbackAuthority: CanonicalRouteAuthority | null,
): boolean {
  if (
    executionPlan &&
    validateExecutionPlanHash(executionPlan) &&
    executionPlan.phaseEligibility.length > 0
  ) {
    const planned = executionPlan.phaseEligibility.find((phase) => phase.phaseId === phaseId);
    return planned ? planned.eligibility === "required" : true;
  }
  return isRequiredPhaseForRoute(phaseId, fallbackAuthority);
}

// ═══════════════════════════════════════════════════════════════════════════
// NON-DECISION ADVISORY FAMILY HELPERS (Task #2192)
//
// Single source of truth for identifying non-decision advisory route families.
// Imported by finalization-gate, publication-state, decision-recovery,
// answerability-evaluator, and terminal-authority. NOT duplicated elsewhere.
//
// Decision families: strategic_decision, personal_decision,
// decision_ethics_tradeoff, and any string containing "decision".
// Non-decision advisory families: any non-null, non-decision family string.
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Returns true when the routeFamily string represents a confirmed
 * non-decision advisory route. Returns false for:
 *   - null / undefined / empty string
 *   - any family whose name contains "decision"
 *
 * Used at gates that must apply non-decision-route logic instead of
 * decision-shape detection. SINGLE SOURCE OF TRUTH — do not duplicate.
 */
export function isNonDecisionAdvisoryFamilyString(
  routeFamily: string | null | undefined,
): boolean {
  if (!routeFamily || typeof routeFamily !== "string") return false;
  const f = routeFamily.trim().toLowerCase();
  if (f.length === 0) return false;
  // Exclude decision routes — identified by "decision" in the family name.
  if (f.includes("decision")) return false;
  // "general" is not an advisory route — it is the unclassified/catch-all route.
  if (f === "general") return false;
  // personal_advisory_reflection and other non-null, non-decision, non-general
  // families are treated as non-decision advisory.
  return true;
}

/**
 * CanonicalRouteAuthority-based variant. Returns true when the canonical
 * authority is confirmed non-decision advisory:
 *   - isPersonalAdvisory === true  (PAR), OR
 *   - isDecisionRoute === false AND effectiveFamily passes isNonDecisionAdvisoryFamilyString
 *
 * Decision routes always return false regardless of isPersonalAdvisory.
 * "general" and other non-advisory non-decision routes return false.
 */
export function isNonDecisionAdvisoryRoute(
  canonicalAuthority: CanonicalRouteAuthority | null,
): boolean {
  if (!canonicalAuthority) return false;
  if (canonicalAuthority.isPersonalAdvisory) return true;
  if (canonicalAuthority.isDecisionRoute) return false;
  // Delegate to the string helper — "general" and unknown routes return false.
  return isNonDecisionAdvisoryFamilyString(canonicalAuthority.effectiveFamily);
}

export function computeExecutionCoverage(
  expectedPhaseIds: string[],
  executedPhaseIds: string[],
  skipRecords: PhaseSkipRecord[],
  enforcementFailedPhaseIds: string[] = [],
  preRouteSkippedPhaseIds: string[] = [],
  /**
   * Task #1397: phase IDs that soft-demoted (verdict=degraded, non-evidence route).
   * These phases ran and produced output but had low entity-overlap with user input.
   * They are "degraded-but-usable" — distinct from hard-failed phases and clean passes.
   * Degraded phases DO count as executed for coverage ratio purposes (they were not
   * MERGE_SKIPPED), but are listed separately so certification math can distinguish
   * clean runs from degraded-coverage runs.
   */
  degradedPhaseIds: string[] = [],
  /**
   * Phase IDs that were legitimately suppressed by domain hard-exclusion for the active
   * route family (e.g. phase_15b / phase_17 excluded for research or diagnostic domains).
   * These phases are intentionally not running — they are domain-contaminating for the
   * matched family — so they must NOT be counted against the enforcement_coverage_ratio.
   * Exempting them keeps certification achievable on fully-correct non-symbolic routes.
   *
   * Only REQUIRED_ENFORCEMENT_PHASE phases with skip reason "domain_hard_exclusion"
   * (and trustImpact "domain_contamination_suppressed") should be passed here.
   * Pre-route skips (trustImpact contains "pre-route") are handled separately via
   * preRouteSkippedPhaseIds and are NOT exempt from the ratio penalty.
   */
  domainExcludedPhaseIds: string[] = [],
): ExecutionCoverage {
  const executedSet = new Set(executedPhaseIds);
  const enforcementFailedSet = new Set(enforcementFailedPhaseIds);
  const domainExcludedSet = new Set(domainExcludedPhaseIds);
  const effectivelyExecutedSet = new Set(
    executedPhaseIds.filter(id => !enforcementFailedSet.has(id))
  );

  const skippedPhaseIds = expectedPhaseIds.filter(id => !effectivelyExecutedSet.has(id));

  // Domain-excluded required phases are exempt: they did not run because they are
  // legitimately contaminating for the active domain family, not because of a fault.
  const skippedRequired = skippedPhaseIds.filter(id => isRequiredPhase(id) && !domainExcludedSet.has(id));
  const skippedOptional = skippedPhaseIds.filter(id => !isRequiredPhase(id));

  const allExpectedIncludingPreRoute = expectedPhaseIds.length + preRouteSkippedPhaseIds.length;
  const totalEffective = effectivelyExecutedSet.size;
  const allRequiredIncludingPreRoute = [
    ...expectedPhaseIds.filter(id => isRequiredPhase(id) && !domainExcludedSet.has(id)),
    ...preRouteSkippedPhaseIds.filter(id => isRequiredPhase(id) && !domainExcludedSet.has(id)),
  ];
  const totalRequired = allRequiredIncludingPreRoute.length;
  const requiredEffective = expectedPhaseIds.filter(
    id => isRequiredPhase(id) && !domainExcludedSet.has(id) && effectivelyExecutedSet.has(id)
  ).length;

  return {
    total_expected_phases: allExpectedIncludingPreRoute,
    executed_phase_ids: [...effectivelyExecutedSet],
    skipped_phase_ids: skippedPhaseIds,
    skipped_required_phase_ids: skippedRequired,
    skipped_optional_phase_ids: skippedOptional,
    pre_route_skipped_phase_ids: preRouteSkippedPhaseIds,
    coverage_ratio: allExpectedIncludingPreRoute > 0 ? totalEffective / allExpectedIncludingPreRoute : 0,
    enforcement_coverage_ratio: totalRequired > 0 ? requiredEffective / totalRequired : 1,
    skip_records: skipRecords,
    route_required_enforcement_skipped: skippedRequired.length > 0 || preRouteSkippedPhaseIds.some(id => isRequiredPhase(id) && !domainExcludedSet.has(id)),
    degraded_phase_ids: degradedPhaseIds.filter(id => expectedPhaseIds.includes(id) || executedPhaseIds.includes(id)),
  };
}

/**
 * Task #1397: Registry guard — validates that every phase ID in a route is known
 * to the PHASE_CLASSIFICATION_REGISTRY. Unknown phase IDs must be caught at
 * route-build time (startup or test), not silently skipped at runtime.
 *
 * Returns an array of unrecognized phase IDs. An empty array means the route is clean.
 * Callers should call validateAndThrowOnUnknownPhaseRoute() to enforce a hard failure.
 */
export function validatePhaseRoute(phaseIds: string[]): { unknownPhaseIds: string[]; valid: boolean } {
  const unknownPhaseIds = phaseIds.filter(id => !(id in PHASE_CLASSIFICATION_REGISTRY));
  if (unknownPhaseIds.length > 0) {
    console.error(
      `[PHASE-REGISTRY-GUARD] Route contains unknown phase IDs: [${unknownPhaseIds.join(", ")}]. ` +
      `These must be registered in PHASE_CLASSIFICATION_REGISTRY before route execution. ` +
      `Unknown phases default to REQUIRED_ENFORCEMENT_PHASE at runtime but certification math is unreliable.`,
    );
  }
  return { unknownPhaseIds, valid: unknownPhaseIds.length === 0 };
}

/**
 * Route-construction guard: calls validatePhaseRoute and throws immediately if any
 * phase ID is not registered in PHASE_CLASSIFICATION_REGISTRY.
 *
 * Call this at route-build/startup time — before a session begins execution — so that
 * unknown phase IDs cause a hard failure rather than silently degrading certification
 * math at runtime.
 *
 * @throws {Error} with [PHASE-REGISTRY-GUARD] prefix listing unknown phase IDs.
 */
export function validateAndThrowOnUnknownPhaseRoute(phaseIds: string[], context = "route"): void {
  const { unknownPhaseIds, valid } = validatePhaseRoute(phaseIds);
  if (!valid) {
    throw new Error(
      `[PHASE-REGISTRY-GUARD] ${context}: route construction rejected — ` +
      `unknown phase IDs [${unknownPhaseIds.join(", ")}] are not registered ` +
      `in PHASE_CLASSIFICATION_REGISTRY. ` +
      `Register these phase IDs before deployment.`,
    );
  }
}

export function buildTrustInputs(params: {
  selectionMode: SelectionMode;
  competingHypothesisCount: number;
  unresolvedConflict: boolean;
  adversarialFailure: boolean;
  fragileAssumption: boolean;
  enforcementSkipped: boolean;
  insufficientEvidence: boolean;
  uncertaintyLevel: "high" | "medium" | "low";
  qualityGateDegraded: boolean;
  semanticValidationPassed: boolean;
  spineIntegrityPassed: boolean;
  epistemicGroundingPassed?: boolean;
  fourLayerEnforcementFailed?: boolean;
  /** Task #1997: ECPE-detected unverified factual authority claim accepted as true. */
  acceptedUnverifiedClaim?: boolean;
  /**
   * Task #898: Decision Validity Certifier (constraint synthesis validator) returned
   * not_certified — `ai.decisionValidation.allPassed === false`. The four-stage
   * constraint validation explicitly rejected the output after synthesis.
   */
  dvcNotCertified?: boolean;
  /**
   * Task #2567: buildClaimRegistry threw before the registry was constructed, causing
   * runFullEvidenceGrounding to rebuild internally with undemoted user_stated claims.
   */
  claimBuildFailed?: boolean;
}): TrustInputs {
  return {
    selection_mode: params.selectionMode,
    competing_hypothesis_count: params.competingHypothesisCount,
    unresolved_major_hypothesis_conflict: params.unresolvedConflict,
    adversarial_failure_unrepaired: params.adversarialFailure,
    critical_fragile_assumption_present: params.fragileAssumption,
    route_required_enforcement_skipped: params.enforcementSkipped,
    final_conclusion_is_insufficient_evidence: params.insufficientEvidence,
    uncertainty_level: params.uncertaintyLevel,
    quality_gate_degraded: params.qualityGateDegraded,
    semantic_validation_passed: params.semanticValidationPassed,
    spine_integrity_passed: params.spineIntegrityPassed,
    epistemic_grounding_passed: params.epistemicGroundingPassed,
    four_layer_enforcement_failed: params.fourLayerEnforcementFailed ?? false,
    accepted_unverified_claim: params.acceptedUnverifiedClaim ?? false,
    dvc_not_certified: params.dvcNotCertified ?? false,
    claim_build_failed: params.claimBuildFailed ?? false,
  };
}

export function isCertificationForbidden(trustInputs: TrustInputs, executionCoverage: ExecutionCoverage): { forbidden: boolean; reasons: string[] } {
  const reasons: string[] = [];

  // Task #1932 Fix E: Remove the enforcement_coverage_ratio < 1.0 check. This fired for
  // ANY required phase skip — including content-aware skips with proper skip records — making
  // it impossible to certify any session that used content-aware phase routing. After Fix D
  // in finalization-gate.ts, trustInputs.route_required_enforcement_skipped is only set when
  // required phases were skipped WITHOUT a skip record (genuine unaccounted gaps), so the
  // route_required_enforcement_skipped check below already provides the correct guard.
  // Keeping enforcement_coverage_ratio < 1.0 here would double-fire and bypass Fix D.

  if (trustInputs.unresolved_major_hypothesis_conflict) {
    reasons.push("unresolved_major_hypothesis_conflict");
  }

  if (trustInputs.adversarial_failure_unrepaired) {
    reasons.push("adversarial_failure_unrepaired");
  }

  // Task #1967 Fix G-v2: Removed executionCoverage.route_required_enforcement_skipped from
  // isCertificationForbidden. The coverage ec_rres field fires unreliably due to a race condition
  // between computeAndPersistExecutionCoverage and skip-record writes (content-aware phase skips
  // write their skip records async, after coverage is persisted). This caused advisory/certified
  // splits for identical inputs (grief-03, eth-02). The trustInputs axis
  // (trustInputs.route_required_enforcement_skipped, set by runFinalizationGate) is the correct
  // gate — but it's effectively inert because the phase-controller locks terminal state before
  // runFinalizationGate runs. Both axes are preserved for observability; neither drives certification.
  if (trustInputs.route_required_enforcement_skipped) {
    reasons.push("route_required_enforcement_skipped");
  }

  // Conservative-defaults gate (Task #2514): !semantic_validation_passed re-added.
  // The fail-closed default change in extractTrustInputsFromAI means semanticValidationPassed
  // now defaults to false when absent, removing the "optimistic pass" stochasticity.
  // Sessions where semantic validation never ran are forbidden from certification.
  if (!trustInputs.semantic_validation_passed) {
    reasons.push("semantic_validation_failed_or_absent");
  }

  // Conservative-defaults gate (Task #2514): four_layer_enforcement_failed re-added.
  // The timing race that caused the original removal has been mitigated by the fail-closed
  // default change in extractTrustInputsFromAI: fourLayerAllPassed now defaults to false
  // (not true) when absent, so sessions where enforcement never ran count as "not passed"
  // and are forbidden from certification regardless of write-timing.
  if (trustInputs.four_layer_enforcement_failed) {
    reasons.push("four_layer_enforcement_failed");
  }

  // SUPERSEDED (Task #2273, "Make certified mean verified"): the earlier removal above
  // targeted the RAW epistemicGroundingPassed signal, which was written by an async LLM-driven
  // grounding gate whose completion relative to resolveCanonicalPublication was not guaranteed —
  // a genuine timing race. trustInputs.epistemic_grounding_passed is no longer sourced from that
  // raw signal: extractTrustInputsFromAI now derives it from the PERSISTED
  // ai.terminalCertificationContract (Task #2238), which is computed and written synchronously,
  // in-process, as part of the same finalization pass, strictly before resolveCanonicalPublication
  // runs. That removes the race this comment previously described, so the signal can safely
  // re-enter the binary certification gate:
  //   - false     (Layer 1 grounding evaluated to missing_blocking — gate ran and failed, or
  //                credit rested solely on unverified user-stated claims) -> forbidden
  //   - undefined (no terminalCertificationContract persisted for this session — the cognitive
  //                terminal-contract pass never ran/completed) -> forbidden. Fail-closed: a
  //                "certified" outcome must never be granted to a session whose grounding was
  //                never actually evaluated.
  //   - true      (Layer 1 evaluated to present — genuinely verified) -> not forbidden on this
  //                signal.
  // computeFinalizationGate's structuralDegraded block (route-aware, empirical-only) remains as
  // an independent, additional degrade path for the same underlying grounding failure; it is not
  // removed by this change.
  if (trustInputs.epistemic_grounding_passed === false) {
    reasons.push("grounding_failed");
  } else if (trustInputs.epistemic_grounding_passed === undefined) {
    reasons.push("grounding_signal_absent");
  }

  // AUDIT-APPROVED (scope-creep remediation, Jun 2026): Removed quality_gate_degraded from
  // isCertificationForbidden. computeFinalizationGate already degrades sessions when the quality
  // gate fires BEFORE the finalization decision. quality_gate_degraded in isCertificationForbidden
  // only catches the race window where quality gate fires BETWEEN the finalization gate and
  // resolveCanonicalPublication — an identical timing race to sem_val/four_layer. Removing the
  // isCertificationForbidden check makes all three write-timing windows consistent: only
  // pre-finalizationGate failures degrade, not the race-window subset. Keep — correct.

  // Conservative-defaults gate (Task #2514): !spine_integrity_passed re-added.
  // The fail-closed default change in extractTrustInputsFromAI means spineIntegrityPassed now
  // defaults to false when absent — sessions where spine integrity never ran are forbidden.
  if (!trustInputs.spine_integrity_passed) {
    reasons.push("spine_integrity_failed_or_absent");
  }

  if (trustInputs.selection_mode === "multi_outcome_unresolved") {
    reasons.push("selection_mode=multi_outcome_unresolved");
  }

  if (trustInputs.selection_mode === "selection_failed") {
    reasons.push("selection_mode=selection_failed");
  }

  if (trustInputs.critical_fragile_assumption_present) {
    reasons.push("critical_fragile_assumption_present");
  }

  // Task #1997 — False authority detection.
  // Block certification when the ECPE pipeline detected a specific unverifiable factual authority
  // claim (named law, treaty, expert citation, court case, benchmark, company policy, or historical
  // event) that was accepted as true without qualification and materially drove the reasoning.
  // Does NOT block for forecasts, hypotheticals, subjective preferences, emotions, or ordinary
  // uncertainty. The session flows to advisory naturally — no shouldForceDegraded entry needed.
  if (trustInputs.accepted_unverified_claim) {
    reasons.push("accepted_unverified_claim_as_fact");
  }

  // Task #898 — Decision Validity Certifier (constraint synthesis validator) not_certified.
  // Block certification when the four-stage constraint validator explicitly rejected the output
  // (ai.decisionValidation.allPassed === false). This is the replacement for the old
  // decision-validity-certifier's `not_certified` result. Sessions whose certifier failed
  // are downgraded to advisory so the verified badge only appears when the certifier
  // confirmed every structural gate passed.
  if (trustInputs.dvc_not_certified) {
    reasons.push("dvc_not_certified");
  }

  // Task #2567 — Grounding registry build failure.
  // When buildClaimRegistry threw before a registry was constructed,
  // runFullEvidenceGrounding rebuilt it internally with ALL user_stated claims left
  // undemoted. The resulting grounding_coverage_ratio may be inflated by unverified
  // user claims, making the session appear well-grounded when it never was. Block
  // certification so the "Verified" badge only fires when the full claim-build and
  // verification pipeline succeeded.
  if (trustInputs.claim_build_failed) {
    reasons.push("grounding_registry_build_failed");
  }

  return { forbidden: reasons.length > 0, reasons };
}

export function shouldForceDegraded(trustInputs: TrustInputs): { force: boolean; reasons: string[] } {
  const reasons: string[] = [];

  if (trustInputs.unresolved_major_hypothesis_conflict) {
    reasons.push("unresolved_major_hypothesis_conflict");
  }
  if (trustInputs.adversarial_failure_unrepaired) {
    reasons.push("adversarial_failure_unrepaired");
  }
  if (trustInputs.critical_fragile_assumption_present) {
    reasons.push("critical_fragile_assumption_present");
  }
  if (trustInputs.route_required_enforcement_skipped) {
    reasons.push("route_required_enforcement_skipped");
  }
  // Task #1967 Fix H: Removed !semantic_validation_passed from shouldForceDegraded.
  // Same rationale as isCertificationForbidden: LLM-based stochastic check whose
  // non-deterministic fail/pass verdict causes advisory/certified splits for identical
  // inputs. Preserved in trustInputs for observability only.

  // AUDIT-APPROVED (certification determinism fix, Jun 2026): Removed !spine_integrity_passed from
  // shouldForceDegraded. spine_integrity is an asynchronous LLM-based check with non-deterministic
  // write timing relative to resolveCanonicalPublication — identical to the sem_val removal (Fix H
  // above). When spine_integrity fires between the finalization gate and the publication decision,
  // it produces advisory/certified splits for identical inputs. Preserved in TrustInputs for
  // observability; must not drive the force-degrade binary. Keep — correct.
  if (trustInputs.selection_mode === "multi_outcome_unresolved") {
    reasons.push("multi_outcome_unresolved");
  }
  // Task #995: Removed the high-uncertainty-only degraded trigger. Handled
  // uncertainty (i.e. an advisory artifact produced under low confidence)
  // must NOT independently force degraded — only unresolved hypothesis
  // conflict (`multi_outcome_unresolved`) and critical fragile assumptions
  // remain authoritative degraded triggers. The advisory-recovery contract
  // is the canonical channel for surfacing low confidence to the user.

  return { force: reasons.length > 0, reasons };
}

export function parseAtomicConstraints(rawConstraints: string[]): AtomicConstraint[] {
  const atomicConstraints: AtomicConstraint[] = [];
  let idCounter = 1;

  for (const raw of rawConstraints) {
    const parts = raw.split(/[;,]/).map(p => p.trim()).filter(p => p.length > 5);

    if (parts.length > 1) {
      for (const part of parts) {
        atomicConstraints.push(buildAtomicConstraint(part, idCounter++, "inferred"));
      }
    } else {
      atomicConstraints.push(buildAtomicConstraint(raw, idCounter++, "user_input"));
    }
  }

  return atomicConstraints;
}

function buildAtomicConstraint(text: string, id: number, source: AtomicConstraint["source"]): AtomicConstraint {
  const isHard = /\b(must|cannot|require|mandatory|essential|critical|non-negotiable)\b/i.test(text);
  const isCritical = /\b(survival|bankruptcy|collapse|irreversible|permanent|life-threatening|dependent)\b/i.test(text);
  const isSignificant = /\b(risk|constraint|limit|obligation|deadline|restriction)\b/i.test(text);

  return {
    id: `constraint_${id}`,
    text: text.trim(),
    type: isHard ? "hard" : "soft",
    source,
    decision_relevance: isCritical ? "critical" : (isSignificant ? "significant" : "minor"),
    hard_or_soft: isHard ? "hard" : "soft",
  };
}
