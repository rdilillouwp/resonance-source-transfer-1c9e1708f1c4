// ═══════════════════════════════════════════════════════════════════════════
// GOVERNOR HELPER — route-governance (static data, Task #759 consolidation)
//
// NOT a routing authority despite the filename. This file contains only
// static data and pure helper functions: complexity-tier types, protected
// category signal tables, route phase mappings, scoring profiles,
// integrity-score and certification-label utilities.
//
// The sole routing authority is server/lib/runtime/execution-governor.ts.
// "Governance" in the filename is legacy naming retained for backward
// compatibility (depth-calibration.ts and routes.ts still import from
// this path). Do not add routing-decision logic here.
//
// FILENAME DEPRECATED — RENAME TARGET: 2026-07-01 (tracked by
// follow-up #815). Will become route-static-config.ts.
// ═══════════════════════════════════════════════════════════════════════════

export type ComplexityTier = "express" | "low-depth" | "standard" | "deep";
export type RouteProfile = "full" | "creative" | "analysis" | "psych" | "express";

export const COMPLEXITY_TIERS: readonly ComplexityTier[] = ["express", "low-depth", "standard", "deep"] as const;

export const PROTECTED_CATEGORIES: readonly string[] = [
  "identity-analysis",
  "trauma-related",
  "symbolic-interpretation",
  "emotional-contradiction",
  "belief-contradiction",
  "self-concept-contradiction",
  "legal-analysis",
  "medical-analysis",
  "financial-analysis",
  "psych-heavy",
  "introspective",
  "multi-voice-contradiction",
] as const;

export const PROTECTED_CATEGORY_SIGNALS: readonly RegExp[] = [
  /\b(identity\s+(conflict|crisis|fragmentation|pattern|tension|shift|loss|confusion|struggle|contradiction)|self[- ]?concept|who\s+am\s+i|sense\s+of\s+self)\b/i,
  /\b(trauma|ptsd|abuse|assault|neglect|grief|loss|death\s+of)\b/i,
  /\b(symbolic|symbol|archetype|archetypal|myth|mytholog|metaphor|allegory)\s+(meaning|interpretation|analysis|resonance|layer)\b/i,
  /\b(emotional\s+contradiction|conflicting\s+emotions?|mixed\s+feelings?|emotional\s+tension)\b/i,
  /\b(belief\s+contradiction|conflicting\s+beliefs?|cognitive\s+dissonance|belief\s+conflict)\b/i,
  /\b(self[- ]?concept\s+tension|identity\s+crisis|role\s+confusion|identity\s+conflict)\b/i,
  /\b(legal\s+(risk|analysis|liability|compliance|review)|lawsuit|litigation|regulatory)\b/i,
  /\b(medical\s+(analysis|review|assessment|diagnosis)|clinical\s+evaluation|health\s+assessment)\b/i,
  /\b(financial\s+(analysis|risk|assessment|review)|investment\s+analysis|portfolio\s+review|tax\s+implications?)\b/i,
  /\b(psych|psychological|mental\s+health|therapy|therapist|counseling|psychiatr)/i,
  /\b(introspect|self[- ]?reflect|journal\s+entry|diary|inner\s+voice|self[- ]?examination)\b/i,
  /\b(multiple\s+voices?|contradictory\s+(perspectives?|viewpoints?|narratives?)|conflicting\s+(accounts?|stories|perspectives?))\b/i,
];

export const PROTECTED_TYPE_IDS = new Set([
  "emotional-state", "trauma-pattern", "defense-mechanism", "identity-conflict",
  "journal-analysis", "emotional-growth", "self-narrative", "psych-pattern",
  "dream-interpretation", "personality-profile", "music-psych",
  "symbolic-meaning", "symbolic-resonance",
]);

export const PROTECTED_CATEGORY_IDS = new Set([
  "psychology", "self-reflection", "relationships",
]);

export const EXPLICIT_DEEP_SIGNALS: readonly RegExp[] = [
  /\b(deep\s+analysis|full\s+protocol|comprehensive\s+analysis|thorough\s+examination)\b/i,
  /\b(analyze\s+the\s+symbolic|analyze\s+the\s+emotional|analyze\s+the\s+structural)\b/i,
  /\b(contradictions?\s+in|tensions?\s+between|conflicts?\s+between)\b/i,
  /\b(map\s+contradictions?|rank\s+contradictions?|trace\s+contradictions?)\b/i,
  /\b(self[- ]?concept\s+fracture|identity\s+contradiction|symbolic\s+pattern|emotional\s+contradiction)\b/i,
  /\b(structural\s+meaning|symbolic\s+meaning|layered\s+analysis)\b/i,
  /\b(multi[- ]?layer)\b/i,
];

export function isProtectedCategory(
  input: string,
  typeId?: string,
  categoryId?: string,
): boolean {
  if (typeId && PROTECTED_TYPE_IDS.has(typeId)) return true;
  if (categoryId && PROTECTED_CATEGORY_IDS.has(categoryId)) return true;
  return PROTECTED_CATEGORY_SIGNALS.some(rx => rx.test(input));
}

export function getProtectedCategoryFloor(
  input: string,
  typeId?: string,
  categoryId?: string,
): ComplexityTier {
  if (!isProtectedCategory(input, typeId, categoryId)) return "express";

  if (EXPLICIT_DEEP_SIGNALS.some(rx => rx.test(input))) return "deep";

  const deepTypeIds = new Set([
    "trauma-pattern", "identity-conflict", "defense-mechanism",
    "dream-interpretation", "music-psych", "symbolic-resonance",
  ]);
  if (typeId && deepTypeIds.has(typeId)) return "deep";

  return "standard";
}

export const LOW_DEPTH_ROUTE = ["phase_1", "phase_24"] as const;

export const ROUTE_PHASE_MAPPINGS = {
  express: {
    phases: ["phase_1", "phase_24"],
    closingSequence: ["phase_24"],
  },
  "low-depth": {
    phases: [...LOW_DEPTH_ROUTE],
    closingSequence: ["phase_24"],
  },
  standard: {
    universalPhases: ["phase_1", "phase_2", "phase_3", "phase_5", "phase_6"],
    closingSequence: ["phase_23", "phase_24"],
    contentSignalPhaseCount: { min: 2, max: 3 },
  },
  deep: {
    closingSequence: ["phase_19", "phase_20", "phase_21", "phase_22", "phase_23", "phase_24"],
  },
} as const;

export const PUBLIC_ROUTE_LABELS: Record<string, string> = {
  express: "Express Analysis",
  "low-depth": "Quick Response",
  standard: "Standard Analysis",
  deep: "Deep Analysis",
} as const;

export const PUBLIC_ROUTE_PROFILE_LABELS: Record<string, string> = {
  express: "Express Analysis",
  "low-depth": "Quick Response",
  analysis: "Standard Analysis",
  creative: "Deep Analysis",
  psych: "Deep Analysis",
  full: "Deep Analysis",
} as const;

export function getPublicRouteLabel(tier: ComplexityTier | string): string {
  return PUBLIC_ROUTE_LABELS[tier] || "Analysis";
}

export function getPublicProfileLabel(profile: string): string {
  return PUBLIC_ROUTE_PROFILE_LABELS[profile] || "Analysis";
}

export interface ScoringExpectations {
  minExpectedPhases: number;
  maxRetryPenaltyMultiplier: number;
  baselineCompletionThreshold: number;
  expectedDepthLevel: "shallow" | "moderate" | "full";
}

export const SCORING_PROFILES: Record<ComplexityTier, ScoringExpectations> = {
  express: {
    minExpectedPhases: 2,
    maxRetryPenaltyMultiplier: 0.5,
    baselineCompletionThreshold: 1.0,
    expectedDepthLevel: "shallow",
  },
  "low-depth": {
    minExpectedPhases: 2,
    maxRetryPenaltyMultiplier: 0.5,
    baselineCompletionThreshold: 1.0,
    expectedDepthLevel: "shallow",
  },
  standard: {
    minExpectedPhases: 7,
    maxRetryPenaltyMultiplier: 0.75,
    baselineCompletionThreshold: 0.85,
    expectedDepthLevel: "moderate",
  },
  deep: {
    minExpectedPhases: 18,
    maxRetryPenaltyMultiplier: 1.0,
    baselineCompletionThreshold: 0.8,
    expectedDepthLevel: "full",
  },
} as const;

export const ESCALATION_CONSTANTS = {
  minSignalsForStandardEscalation: 2,
  minSignalsForDeepEscalation: 3,
  escalationCooldownMs: 0,
  maxEscalationsPerSession: 2,
} as const;

/**
 * Depth calibration fires the express→standard upgrade when this many or
 * more signals fire. Value is "2-of-6": any 2 of the 6 depthCalibrationSignal
 * dimensions are sufficient to override the express tier.
 * Exported so tests can lock this constant and catch unintended drift.
 */
export const DEPTH_CALIBRATION_OVERRIDE_THRESHOLD = 2;

export const ESCALATION_SIGNALS: readonly RegExp[] = [
  /\b(requires?\s+deeper|warrants?\s+further|needs?\s+additional|complex\s+interplay|multi-?faceted|layered\s+analysis)\b/i,
  /\b(multiple\s+dimensions?|conflicting\s+signals?|contradictory|nuanced|ambiguous\s+intent)\b/i,
  /\b(psychological|emotional\s+depth|identity|trauma|defense\s+mechanism|subconscious)\b/i,
  /\b(strategic|market\s+analysis|competitive\s+landscape|revenue\s+model)\b/i,
  /\b(legal\s+risk|copyright|trademark|intellectual\s+property)\b/i,
];

export type CalibrationMetricKey =
  | "express_should_have_escalated"
  | "standard_should_have_been_deep"
  | "deep_was_unnecessary"
  | "route_escalated_successfully"
  | "initial_classification_matched_final_complexity"
  | "protected_category_blocked_express"
  | "goal_validation_prevented_fast_track"
  | "fallback_route_used";

export const CALIBRATION_METRIC_KEYS: readonly CalibrationMetricKey[] = [
  "express_should_have_escalated",
  "standard_should_have_been_deep",
  "deep_was_unnecessary",
  "route_escalated_successfully",
  "initial_classification_matched_final_complexity",
  "protected_category_blocked_express",
  "goal_validation_prevented_fast_track",
  "fallback_route_used",
] as const;

export interface DepthCalibrationLogEntry {
  overrideToFullProtocol: boolean;
  evaluations: {
    multiInterpretation: { fired: boolean; reason: string };
    abstractDomainAmbiguous: { fired: boolean; reason: string };
    hiddenDepthRisk: { fired: boolean; reason: string };
    contextSensitivity: { fired: boolean; reason: string };
    compressionRisk: { fired: boolean; reason: string };
    lowConfidence: { fired: boolean; reason: string };
  };
  firedReasons: string[];
}

export interface RouteMutationLog {
  initialTier: ComplexityTier;
  initialPhases: string[];
  selectionReason: string;
  protectedCategoryMatch: boolean;
  protectedCategorySignal: string | null;
  goalValidationState: string | null;
  fallbackUsed: boolean;
  escalationTriggered: boolean;
  escalationTrigger: string | null;
  phasesInjected: string[];
  finalExecutedRoute: string[];
  finalPhaseCount: number;
  finalTier: ComplexityTier;
  calibrationFlags: CalibrationMetricKey[];
  lowDepthEntry?: boolean;
  depthCalibration: DepthCalibrationLogEntry | null;
  [key: string]: unknown;
}

/**
 * Task #1915 — Routing decision audit trace.
 * Persisted to `adaptive_intelligence.routingDecisionTrace` for all sessions.
 * Written in up to three atomic JSONB merges: initial detection, mid-run
 * escalation (when fired), and finalization (traceComplete: true + timestamp).
 * Zero routing behaviour change — purely observational.
 */
export interface RoutingDecisionTrace {
  traceVersion: 1;
  traceComplete: boolean;
  initialRoute: string;
  depthCalibrationSignals: {
    multiInterpretation: boolean;
    abstractDomainAmbiguous: boolean;
    hiddenDepthRisk: boolean;
    contextSensitivity: boolean;
    compressionRisk: boolean;
    lowConfidence: boolean;
  };
  /** Number of depth-calibration signals that fired (0–6). Override threshold: ≥ 2. */
  depthCalibrationScore: number;
  depthOverrideApplied: boolean;
  protectedCategoryApplied: boolean;
  midRunEscalationApplied: boolean;
  escalationReason: string | null;
  finalRoute: string;
  timestamp: string | null;
}

export function createInitialMutationLog(
  tier: ComplexityTier,
  phases: string[],
  reason: string,
): RouteMutationLog {
  return {
    initialTier: tier,
    initialPhases: [...phases],
    selectionReason: reason,
    protectedCategoryMatch: false,
    protectedCategorySignal: null,
    goalValidationState: null,
    fallbackUsed: false,
    escalationTriggered: false,
    escalationTrigger: null,
    phasesInjected: [],
    finalExecutedRoute: [...phases],
    finalPhaseCount: phases.length,
    finalTier: tier,
    calibrationFlags: [],
    depthCalibration: null,
  };
}

export function inferTierFromPhaseCount(phaseCount: number): ComplexityTier {
  if (phaseCount <= 3) return "express";
  if (phaseCount <= 12) return "standard";
  return "deep";
}

export interface AdminRouteTelemetry {
  phraseClass: string;
  complexityTier: ComplexityTier;
  protectedCategoryMatch: boolean;
  protectedCategorySignal: string | null;
  goalValidationState: string | null;
  initialRoute: string;
  initialPhaseCount: number;
  selectionReason: string;
  fallbackUsed: boolean;
  escalationHappened: boolean;
  escalationTrigger: string | null;
  escalationReason: string | null;
  phasesInjected: string[];
  finalRoute: string;
  finalPhaseCount: number;
  finalTier: ComplexityTier;
  lowDepthEntry: boolean;
  depthCalibration: DepthCalibrationLogEntry | null;
}

export function buildAdminTelemetry(log: RouteMutationLog, phraseClass: string): AdminRouteTelemetry {
  return {
    phraseClass,
    complexityTier: log.initialTier,
    protectedCategoryMatch: log.protectedCategoryMatch,
    protectedCategorySignal: log.protectedCategorySignal,
    goalValidationState: log.goalValidationState,
    initialRoute: log.initialTier,
    initialPhaseCount: log.initialPhases.length,
    selectionReason: log.selectionReason,
    fallbackUsed: log.fallbackUsed,
    escalationHappened: log.escalationTriggered,
    escalationTrigger: log.escalationTrigger,
    escalationReason: log.escalationTrigger,
    phasesInjected: log.phasesInjected,
    finalRoute: log.finalTier,
    finalPhaseCount: log.finalPhaseCount,
    finalTier: log.finalTier,
    lowDepthEntry: log.lowDepthEntry === true,
    depthCalibration: log.depthCalibration,
  };
}

export function computeRouteAwareIntegrityScore(
  status: "running" | "completed" | "hardlocked",
  totalRetries: number,
  completedCount: number,
  routePhaseCount: number,
  externalConstraintRetries: number,
  tier: ComplexityTier,
  infrastructureRetries: number = 0,
): number {
  const profile = SCORING_PROFILES[tier];
  const totalPhases = routePhaseCount > 0 ? routePhaseCount : 1;

  if (status === "hardlocked") return 0;
  if (status === "running") return Math.floor((completedCount / totalPhases) * 70);

  const completionRatio = totalPhases > 0 ? completedCount / totalPhases : 0;
  const baseScore = Math.round(completionRatio * 100);

  const penalizedRetries = Math.max(0, totalRetries - externalConstraintRetries - infrastructureRetries);
  const retryMultiplier = profile.maxRetryPenaltyMultiplier;

  let retryPenalty = 0;
  if (penalizedRetries <= 0) retryPenalty = 0;
  else if (penalizedRetries === 1) retryPenalty = Math.round(6 * retryMultiplier);
  else if (penalizedRetries === 2) retryPenalty = Math.round(12 * retryMultiplier);
  else if (penalizedRetries <= 4) retryPenalty = Math.round(20 * retryMultiplier);
  else retryPenalty = Math.round(Math.min(30, penalizedRetries * 4) * retryMultiplier);

  return Math.max(0, baseScore - retryPenalty);
}

export function getRouteAwareCertificationLabel(
  tier: ComplexityTier,
  status: "completed" | "hardlocked" | string,
  autoCorrected: boolean,
  integrityScore?: number,
  answerQuality?: "pass" | "provisional" | "fail",
): string {
  if (status === "hardlocked") return "NEEDS REVIEW";
  if (status !== "completed") return "IN PROGRESS";

  const depthLabel = PUBLIC_ROUTE_LABELS[tier] || "Analysis";
  const score = integrityScore ?? 100;

  // Truth rule: "Validated" must not appear when answer quality fails
  if (answerQuality === "fail") return `NEEDS REVIEW - ${depthLabel}`;

  if (score < 50) return `NEEDS REVIEW - ${depthLabel}`;
  if (score < 75) return `PROVISIONAL - ${depthLabel}`;
  // Quality provisional → cap at PROVISIONAL even if score is high
  if (answerQuality === "provisional") return `PROVISIONAL - ${depthLabel}`;
  if (autoCorrected) return `Validated — ${depthLabel} (Auto-Corrected)`;
  return `Validated — ${depthLabel}`;
}

/**
 * Returns a structurally complete RoutingDecisionTrace base object with all
 * required v1 fields set to safe defaults. Used by the finalization merge to
 * ensure the stored trace is never partial when the initial trace write was
 * skipped (e.g. low-depth branch failure or session predating this feature).
 */
export function buildMissingTraceSeed(): Omit<RoutingDecisionTrace, "traceComplete" | "timestamp"> {
  return {
    traceVersion: 1,
    initialRoute: "unknown",
    depthCalibrationSignals: {
      multiInterpretation: false,
      abstractDomainAmbiguous: false,
      hiddenDepthRisk: false,
      contextSensitivity: false,
      compressionRisk: false,
      lowConfidence: false,
    },
    depthCalibrationScore: 0,
    depthOverrideApplied: false,
    protectedCategoryApplied: false,
    midRunEscalationApplied: false,
    escalationReason: null,
    finalRoute: "unknown",
  };
}

export type CertificationTier = "certified" | "provisional" | "review_required";

export function getCertificationTier(status: string, integrityScore: number, qualityGatePassed?: boolean): CertificationTier {
  if (status === "hardlocked" || status === "knowledge_gap") return "review_required";
  if (status !== "completed") return "review_required";
  if (integrityScore < 50) return "review_required";
  if (integrityScore < 75) return "provisional";
  if (qualityGatePassed === false) return "provisional";
  return "certified";
}
