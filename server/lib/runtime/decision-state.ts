import type { InevitableDecisionModeState } from "./inevitable-decision-mode";
import { shouldFailHardOnLowConfidence, shouldSkipConfidenceCap, createInactiveMode } from "./inevitable-decision-mode";
import { OPENAI_MINI_MODEL } from "./providers/model-defaults";

export enum DecisionTerminalState {
  VALID_DECISION = "VALID_DECISION",
  INSUFFICIENT_CONFIDENCE = "INSUFFICIENT_CONFIDENCE",
  CONSTRAINT_CONFLICT = "CONSTRAINT_CONFLICT",
  CORRUPTED_EXECUTION = "CORRUPTED_EXECUTION",
  INCOMPLETE_STATE = "INCOMPLETE_STATE",
  SHARPENING_VALIDATION_EXHAUSTED = "SHARPENING_VALIDATION_EXHAUSTED",
  INVALID_CONFIDENCE_FOR_INEVITABLE_DECISION = "INVALID_CONFIDENCE_FOR_INEVITABLE_DECISION",
  DECISION_OUTPUT_INVALID = "DECISION_OUTPUT_INVALID",
}

export const REQUIRED_OUTPUT_FIELDS = [
  "decision",
  "primary_risk",
  "why",
  "reversal_condition",
  "next_action",
  "confidence",
] as const;

export type RequiredOutputField = typeof REQUIRED_OUTPUT_FIELDS[number];

export interface TerminalStateResolution {
  terminalState: DecisionTerminalState;
  reason: string;
  blocksOutput: boolean;
  outputBehavior: "full_output" | "structured_low_confidence" | "conflict_notice" | "validation_failed";
  contractSignal?: "FINAL_OUTPUT_VALIDATION_FAILED" | null;
}

export function resolveTerminalState(
  state: DecisionState,
  integrity?: { unrecoverableCorruption: boolean; corruptionDetected: boolean; recoverySucceeded: boolean },
  inevitableMode?: InevitableDecisionModeState,
): TerminalStateResolution {
  if (integrity?.unrecoverableCorruption) {
    return {
      terminalState: DecisionTerminalState.CORRUPTED_EXECUTION,
      reason: "Unrecoverable corruption detected during execution",
      blocksOutput: true,
      outputBehavior: "validation_failed",
      contractSignal: "FINAL_OUTPUT_VALIDATION_FAILED",
    };
  }

  if (integrity?.corruptionDetected && !integrity?.recoverySucceeded) {
    return {
      terminalState: DecisionTerminalState.CORRUPTED_EXECUTION,
      reason: "Corruption detected and recovery failed",
      blocksOutput: true,
      outputBehavior: "validation_failed",
      contractSignal: "FINAL_OUTPUT_VALIDATION_FAILED",
    };
  }

  const hasConflictingConstraints = state.activeConstraints.length >= 2
    && !state.dominantConstraint
    && !state.finalDecision;
  if (hasConflictingConstraints) {
    return {
      terminalState: DecisionTerminalState.CONSTRAINT_CONFLICT,
      reason: "Multiple active constraints with no dominant constraint resolved and no decision produced",
      blocksOutput: true,
      outputBehavior: "conflict_notice",
    };
  }

  const missingFields: string[] = [];
  if (!state.finalDecision?.trim()) missingFields.push("decision");
  if (!state.primaryRisk?.trim()) missingFields.push("primary_risk");
  if (!state.why?.trim()) missingFields.push("why");
  if (!state.stability.reversalThreshold?.trim() && !state.pressure.breakpoint?.trim() && !state.pressure.criticalFailureMode?.trim()) missingFields.push("reversal_condition");
  if (!state.execution.doThisNow?.trim() && !state.execution.doThisNext?.trim() && state.execution.criticalActions.length === 0) missingFields.push("next_action");
  if (state.stability.confidenceScore === null) missingFields.push("confidence");

  if (missingFields.length > 0) {
    return {
      terminalState: DecisionTerminalState.INCOMPLETE_STATE,
      reason: `Missing required fields: ${missingFields.join(", ")}`,
      blocksOutput: true,
      outputBehavior: "validation_failed",
      contractSignal: "FINAL_OUTPUT_VALIDATION_FAILED",
    };
  }

  const confidenceScore = state.stability.confidenceScore!;
  const confidenceLabel = mapConfidenceScore(confidenceScore);
  if (confidenceLabel === "Low") {
    if (inevitableMode && shouldFailHardOnLowConfidence(inevitableMode)) {
      return {
        terminalState: DecisionTerminalState.INVALID_CONFIDENCE_FOR_INEVITABLE_DECISION,
        reason: `Confidence score ${confidenceScore ?? "null"} maps to Low but inevitable decision mode active — inevitable decisions must produce a valid decision or fail hard, never low-confidence equivocation`,
        blocksOutput: true,
        outputBehavior: "validation_failed",
        contractSignal: "FINAL_OUTPUT_VALIDATION_FAILED",
      };
    }
    return {
      terminalState: DecisionTerminalState.INSUFFICIENT_CONFIDENCE,
      reason: `Confidence score ${confidenceScore ?? "null"} maps to Low`,
      blocksOutput: false,
      outputBehavior: "structured_low_confidence",
    };
  }

  return {
    terminalState: DecisionTerminalState.VALID_DECISION,
    reason: "All fields present, confidence sufficient, no corruption",
    blocksOutput: false,
    outputBehavior: "full_output",
  };
}

export function mapConfidenceScore(score: number | null): "Low" | "Medium" | "High" {
  if (score === null) {
    console.warn("[CONFIDENCE] mapConfidenceScore called with null — returning Low (contract violation: score should be set before mapping)");
    return "Low";
  }
  if (score <= 40) return "Low";
  if (score <= 70) return "Medium";
  return "High";
}

export function confidenceLabelToScore(label: string): number {
  const normalized = label.trim();
  if (normalized === "High") return 85;
  if (normalized === "Low") return 25;
  return 55;
}

export interface UserInstructionFlags {
  noOptions: boolean;
  noHedging: boolean;
  directOnly: boolean;
  shortAnswerPreferred: boolean;
  hiddenCognitionRequired: boolean;
}

export type ConstraintCategory = "survival" | "dependency" | "time" | "irreversibility" | "structural" | "opportunity";

export const CONSTRAINT_CATEGORY_RANK: Record<ConstraintCategory, number> = {
  survival: 6,
  dependency: 5,
  time: 4,
  irreversibility: 3,
  structural: 2,
  opportunity: 1,
};

export type ExtractionSourcePriority = "explicit_user_input" | "decision_state_fact" | "phase_output" | "psych_interpretation" | "derived_from_prompt";

export const EXTRACTION_SOURCE_PRIORITY_RANK: Record<ExtractionSourcePriority, number> = {
  explicit_user_input: 4,
  decision_state_fact: 3,
  phase_output: 2,
  psych_interpretation: 1,
  // Task #1436 Fix C: fallback candidates derived directly from the user's prompt
  // (not from phase outputs) carry the lowest possible rank — they never out-compete
  // any genuine extracted candidate during deduplication / tie-breaking.
  derived_from_prompt: 0,
};

export type WinningCriterion = "non_recoverability" | "time_sensitivity" | "dependency_impact" | "systemic_cascade" | "financial_impact" | "protected_system_override" | "category_rank" | "tie_break";

export const PAIRWISE_CRITERIA_ORDER: WinningCriterion[] = [
  "non_recoverability",
  "time_sensitivity",
  "dependency_impact",
  "systemic_cascade",
  "financial_impact",
];

export const PROTECTED_SYSTEM_OVERRIDE_TARGETS = [
  "career growth",
  "identity fulfillment",
  "financial optimization",
  "upside opportunity",
  "preference satisfaction",
  "status",
  "prestige",
  "emotional relief",
] as const;

export interface ConstraintSelectionCandidate {
  constraint: string;
  category: ConstraintCategory;
  source: "extracted" | "profile";
  extractionSource: ExtractionSourcePriority;
  affectedSystem: string | null;
  failureMode: string | null;
  consequencePath: string | null;
  canonicalLabel?: string;
  description?: string;
  sourceEvidence?: string;
  clusterId?: string;
  /** Task #1904: true when the constraint text echoes an adversarially-flagged
   *  signal from the user input. Adversarially-flagged candidates are treated
   *  as rank 0 (below derived_from_prompt) during normalisation so they cannot
   *  win a cluster over a clean constraint of equal or lower extraction rank. */
  adversarialSignal?: boolean;
  /** Supplementary derived context produced by PROXY_EXPANSION_MAP. The user's
   *  literal stated term (in `constraint`) remains the primary anchor for all
   *  constraint resolution; this field is additional context only and must never
   *  override or replace the literal term. */
  derivedContext?: string;
}

export interface ConstraintEliminationRound {
  round: number;
  winner: string;
  loser: string;
  reason: string;
  winningCriterion: WinningCriterion;
}

export interface ConstraintSecondaryScores {
  nonAuthoritative: true;
  ambiguityRatio: number;
  tieBreakDepth: number;
  categorySpread: number;
}

export type SelectionStrictMode = "strict" | "fallback";

export interface ConstraintSelectionTrace {
  normalizedCandidates: ConstraintSelectionCandidate[];
  allComparisons: ConstraintEliminationRound[];
  eliminationSequence: string[];
  finalDominant: string;
  selectionReason: string;
  collapseRisk: boolean;
  stabilityResult: {
    passed: boolean;
    candidateSetIdentical: boolean;
    winnerIdentical: boolean;
    runs: number;
  };
  routeAuthoritySource: string | null;
  selectionRunCount: number;
  globalRecomputeCount: number;
  strictOrFallbackMode: SelectionStrictMode;
  protectedSystemOverrideFired: boolean;
  protectedSystemOverrideDetails: string[];
  discardedClusters: Array<{
    canonicalLabel: string;
    synonyms: string[];
    constraints: string[];
  }>;
}

export interface ConstraintSelection {
  candidates: ConstraintSelectionCandidate[];
  eliminations: ConstraintEliminationRound[];
  dominant: string;
  selectionReason: string;
  discarded: string[];
  tieBreakUsed: boolean;
  crossValidationPassed: boolean;
  reselectionTriggered: boolean;
  reselectionReason: string | null;
  originalDominant: string | null;
  newDominant: string | null;
  secondaryScores?: ConstraintSecondaryScores;
  selectionTrace?: ConstraintSelectionTrace;
}

export interface Assumption {
  id: string;
  text: string;
  type: "financial" | "behavioral" | "market" | "operational" | "psychological" | "legal" | "time";
  confidence: "high" | "medium" | "low";
  status: "holding" | "degrading" | "broken";
  critical: boolean;
}

export type ConstraintReversibility = "reversible" | "hard" | "irreversible";
export type ConstraintTimeSensitivity = "low" | "medium" | "high" | "critical";
export type ConstraintDependencyLevel = "none" | "self" | "dependent";

export interface DominantConstraintLock {
  id: string;
  name: string;
  source: string;
  failureConsequence: string;
  reversibility: ConstraintReversibility;
  timeSensitivity: ConstraintTimeSensitivity;
  dependencyLevel: ConstraintDependencyLevel;
  whyItDominates: string;
}

export type ValidationFailureCode =
  | "MISSING_DOMINANT_CONSTRAINT"
  | "MULTIPLE_CONSTRAINTS"
  | "MISSING_CONSTRAINT_FIELDS"
  | "ANSWER_CONSTRAINT_MISMATCH"
  | "WHY_UNGROUNDED"
  | "WHY_GENERIC"
  | "REVERSAL_CONSTRAINT_MISMATCH"
  | "ACTION_NOT_DECISIONAL"
  | "CROSS_FIELD_INCONSISTENCY";

export interface ValidationFailure {
  code: ValidationFailureCode;
  message: string;
}

export interface ConstraintValidationResult {
  isValid: boolean;
  failures: ValidationFailure[];
  degradedDelivery: boolean;
}

export interface DecisionState {
  sessionId: number;
  inputType: "decision" | "factual" | "symbolic" | "psych" | "mixed";
  decisionMode: "binary" | "advisory" | "exploratory";
  userInstructionFlags: UserInstructionFlags;

  finalDecision: string | null;
  rejectedAlternative: string | null;
  dominantConstraint: string | null;
  dominantConstraintCanonical: string | null;
  lockedDominantConstraint?: DominantConstraintLock | null;
  synthesisAttemptCount?: number;
  validationResult?: ConstraintValidationResult | null;
  deliveryStatus?: "ready" | "degraded_validity";
  activeConstraints: string[];
  resolvedConstraints: string[];
  primaryRisk: string | null;
  why: string | null;
  constraintSelection: ConstraintSelection | null;
  baselineContrastLine: string | null;

  assumptionStatus: {
    assumptions: Assumption[];
  };

  stability: {
    confidenceScore: number | null;
    stabilityVerdict: "stable" | "conditional" | "unstable" | null;
    volatilityLevel: "low" | "medium" | "high" | null;
    reversalThreshold: string | null;
    contradictionCount: number;
  };

  pressure: {
    pressureVerdict: "resilient" | "strained" | "fragile" | null;
    resilienceScore: number | null;
    criticalFailureMode: string | null;
    breakpoint: string | null;
  };

  execution: {
    executionObjective: string | null;
    criticalActions: string[];
    commitmentVerdict: "executable" | "conditional" | "non_executable" | null;
    executionReadinessScore: number | null;
    doThisNow: string | null;
    doThisNext: string | null;
    doNotDo: string | null;
    checkpoint: string | null;
  };

  monitoring: {
    decisionStatus: "valid" | "degraded" | "invalid" | null;
    requiredAction: "continue" | "adjust" | "re_evaluate" | null;
    timeSensitivity: "low" | "medium" | "high" | null;
    systemState: "stable" | "drifting" | "critical" | null;
    liveSignals: string[];
    alertConditions: string[];
    nextCheckpoint: string | null;
  };

  authority: {
    decisionLocked: boolean;
    lockPhase: string | null;
    overrideTriggered: boolean;
    overrideReason: string | null;
    overrideSourcePhase: string | null;
  };

  metadata: {
    routeProfile: string | null;
    phasesExecuted: number;
    phasesBlocked: number;
    repairsApplied: string[];
    hiddenCognitionStored: boolean;
    publicDeliveryGenerated: boolean;
    finalizationBlocked?: boolean;
    missingRequiredFields?: string[];
    fieldsGeneratedInRun?: boolean;
    fieldsGeneratedCount?: number;
    userInput?: string;
  };

  overrideAuditTrail: OverrideAuditEntry[];
}

export interface OverrideAuditEntry {
  previousDecision: string;
  newDecision: string;
  sourcePhase: string;
  reason: string;
  triggeringCondition: string;
  timestamp: string;
}

export type AuthorityTier = 1 | 2 | 3;

const TIER_1_FIELDS: (keyof DecisionState)[] = [
  "finalDecision", "primaryRisk", "dominantConstraint",
];

const TIER_1_NESTED_FIELDS = [
  "stability.reversalThreshold",
  "execution.commitmentVerdict",
  "monitoring.requiredAction",
] as const;

export function getAuthorityTier(phaseId: string): AuthorityTier {
  const tier1Phases = [
    "phase_1", "phase_2", "phase_3", "phase_4", "phase_5",
    "phase_6", "phase_7", "phase_8", "phase_9", "phase_10",
    "phase_11", "phase_12", "phase_13", "phase_14", "phase_15", "phase_16",
  ];
  const tier2Phases = [
    "phase_17", "phase_18", "phase_19", "phase_20",
  ];
  if (tier1Phases.includes(phaseId)) return 1;
  if (tier2Phases.includes(phaseId)) return 2;
  return 3;
}

export function isGoverningField(field: string): boolean {
  const governing = [
    "finalDecision", "primaryRisk", "dominantConstraint",
    "stability.reversalThreshold", "execution.commitmentVerdict",
    "monitoring.requiredAction",
  ];
  return governing.includes(field);
}

export function extractInstructionFlags(userInput: string): UserInstructionFlags {
  const lower = userInput.toLowerCase();
  return {
    noOptions: /\bno\s+options\b|\bdon['']?t\s+(give|show|list)\s+(me\s+)?options\b|\bone\s+answer\b|\bsingle\s+answer\b/i.test(lower),
    noHedging: /\bno\s+hedging\b|\bdon['']?t\s+hedge\b|\bno\s+"it\s+depends"\b|\bstop\s+hedging\b|\bno\s+waffling\b/i.test(lower),
    directOnly: /\bbe\s+direct\b|\bdirect\s+only\b|\bstraight\s+answer\b|\bjust\s+tell\s+me\b|\bjust\s+answer\b|\bblunt\b/i.test(lower),
    shortAnswerPreferred: /\bshort\s+answer\b|\bbrief\b|\bconcise\b|\bkeep\s+it\s+short\b/i.test(lower),
    hiddenCognitionRequired: /\bdo\s+not\s+show\s+reasoning\b|\bhide\s+reasoning\b|\bdon['']?t\s+show\s+reasoning\b|\bdon['']?t\s+show\s+(your\s+)?work\b|\bno\s+reasoning\b/i.test(lower),
  };
}

export function createInitialDecisionState(sessionId: number, userInput: string, routeProfile: string): DecisionState {
  const flags = extractInstructionFlags(userInput);
  const inputType = classifyInputType(userInput);
  const decisionMode = classifyDecisionMode(userInput);

  return {
    sessionId,
    inputType,
    decisionMode,
    userInstructionFlags: flags,
    finalDecision: null,
    rejectedAlternative: null,
    dominantConstraint: null,
    dominantConstraintCanonical: null,
    activeConstraints: [],
    resolvedConstraints: [],
    primaryRisk: null,
    why: null,
    constraintSelection: null,
    baselineContrastLine: null,
    assumptionStatus: { assumptions: [] },
    stability: {
      confidenceScore: null,
      stabilityVerdict: null,
      volatilityLevel: null,
      reversalThreshold: null,
      contradictionCount: 0,
    },
    pressure: {
      pressureVerdict: null,
      resilienceScore: null,
      criticalFailureMode: null,
      breakpoint: null,
    },
    execution: {
      executionObjective: null,
      criticalActions: [],
      commitmentVerdict: null,
      executionReadinessScore: null,
      doThisNow: null,
      doThisNext: null,
      doNotDo: null,
      checkpoint: null,
    },
    monitoring: {
      decisionStatus: null,
      requiredAction: null,
      timeSensitivity: null,
      systemState: null,
      liveSignals: [],
      alertConditions: [],
      nextCheckpoint: null,
    },
    authority: {
      decisionLocked: false,
      lockPhase: null,
      overrideTriggered: false,
      overrideReason: null,
      overrideSourcePhase: null,
    },
    metadata: {
      routeProfile,
      phasesExecuted: 0,
      phasesBlocked: 0,
      repairsApplied: [],
      hiddenCognitionStored: true,
      publicDeliveryGenerated: false,
      userInput,
    },
    overrideAuditTrail: [],
  };
}

export function mergeStateDelta(
  state: DecisionState,
  delta: Partial<DecisionState>,
  sourcePhase: string
): { state: DecisionState; rejected: string[] } {
  const tier = getAuthorityTier(sourcePhase);
  const rejected: string[] = [];
  const merged = { ...state };

  const explicitlyHandledFields = new Set(["finalDecision", "primaryRisk", "dominantConstraint"]);
  if (tier === 3) {
    for (const field of TIER_1_FIELDS) {
      if (explicitlyHandledFields.has(field)) continue;
      if (field in delta && delta[field] !== undefined && delta[field] !== state[field]) {
        rejected.push(`${sourcePhase} (tier 3) attempted to modify governing field: ${field}`);
      }
    }
  }

  if (delta.finalDecision !== undefined && delta.finalDecision !== state.finalDecision) {
    const canSetDecision = tier <= 1 || (!state.authority.decisionLocked && tier <= 2);

    if (!canSetDecision) {
      rejected.push(`${sourcePhase} (tier ${tier}) attempted to modify finalDecision`);
      merged.overrideAuditTrail = [
        ...state.overrideAuditTrail,
        {
          previousDecision: state.finalDecision || "",
          newDecision: delta.finalDecision || "",
          sourcePhase,
          reason: `tier_${tier}_rejected`,
          triggeringCondition: state.authority.decisionLocked ? "authority_block" : "tier_restriction",
          timestamp: new Date().toISOString(),
        },
      ];
    } else {
      if (state.finalDecision) {
        merged.overrideAuditTrail = [
          ...state.overrideAuditTrail,
          {
            previousDecision: state.finalDecision,
            newDecision: delta.finalDecision || "",
            sourcePhase,
            reason: state.authority.decisionLocked ? "tier_1_override" : "progressive_update",
            triggeringCondition: state.authority.decisionLocked ? "governing_phase_update" : "progressive_phase_completion",
            timestamp: new Date().toISOString(),
          },
        ];
        if (state.authority.decisionLocked) {
          merged.authority = {
            ...merged.authority,
            overrideTriggered: true,
            overrideReason: "governing_phase_update",
            overrideSourcePhase: sourcePhase,
          };
        }
      }
      merged.finalDecision = delta.finalDecision;
      if (!state.authority.decisionLocked && tier <= 1) {
        merged.authority = {
          ...merged.authority,
          decisionLocked: true,
          lockPhase: sourcePhase,
        };
      }
    }
  }

  if (delta.primaryRisk !== undefined && tier <= 2) {
    merged.primaryRisk = delta.primaryRisk;
  } else if (delta.primaryRisk !== undefined && tier === 3) {
    rejected.push(`${sourcePhase} (tier 3) attempted to set primaryRisk`);
  }

  if (delta.dominantConstraint !== undefined && tier <= 1) {
    merged.dominantConstraint = delta.dominantConstraint;
  } else if (delta.dominantConstraint !== undefined && tier > 1) {
    rejected.push(`${sourcePhase} (tier ${tier}) attempted to set dominantConstraint`);
  }

  if (delta.rejectedAlternative !== undefined) {
    merged.rejectedAlternative = delta.rejectedAlternative;
  }

  if (delta.activeConstraints) {
    merged.activeConstraints = [...new Set([...state.activeConstraints, ...delta.activeConstraints])];
  }
  if (delta.resolvedConstraints) {
    merged.resolvedConstraints = [...new Set([...state.resolvedConstraints, ...delta.resolvedConstraints])];
  }

  if (delta.assumptionStatus?.assumptions) {
    merged.assumptionStatus = {
      assumptions: [...state.assumptionStatus.assumptions, ...delta.assumptionStatus.assumptions],
    };
  }

  if (delta.stability) {
    merged.stability = { ...state.stability, ...delta.stability };
  }
  if (delta.pressure) {
    merged.pressure = { ...state.pressure, ...delta.pressure };
  }

  if (delta.execution) {
    if (tier <= 2) {
      merged.execution = { ...state.execution, ...delta.execution };
      if (delta.execution.criticalActions) {
        merged.execution.criticalActions = [...new Set([
          ...state.execution.criticalActions,
          ...delta.execution.criticalActions,
        ])];
      }
    } else if (delta.execution.commitmentVerdict !== undefined) {
      rejected.push(`${sourcePhase} (tier 3) attempted to modify commitmentVerdict`);
    }
  }

  if (delta.monitoring) {
    if (tier <= 2) {
      merged.monitoring = { ...state.monitoring, ...delta.monitoring };
      if (delta.monitoring.liveSignals) {
        merged.monitoring.liveSignals = [...new Set([
          ...state.monitoring.liveSignals,
          ...delta.monitoring.liveSignals,
        ])];
      }
      if (delta.monitoring.alertConditions) {
        merged.monitoring.alertConditions = [...new Set([
          ...state.monitoring.alertConditions,
          ...delta.monitoring.alertConditions,
        ])];
      }
    } else if (delta.monitoring.requiredAction !== undefined) {
      rejected.push(`${sourcePhase} (tier 3) attempted to modify requiredAction`);
    }
  }

  merged.metadata = {
    ...state.metadata,
    ...(delta.metadata || {}),
    phasesExecuted: (state.metadata.phasesExecuted || 0) + 1,
  };

  return { state: merged, rejected };
}

export function attemptDecisionOverride(
  state: DecisionState,
  newDecision: string,
  sourcePhase: string,
  reason: string,
  triggeringCondition: string
): { state: DecisionState; accepted: boolean; rejectionReason: string | null } {
  if (!state.authority.decisionLocked) {
    const updated = { ...state };
    updated.finalDecision = newDecision;
    updated.authority = {
      ...updated.authority,
      decisionLocked: true,
      lockPhase: sourcePhase,
    };
    return { state: updated, accepted: true, rejectionReason: null };
  }

  const tier = getAuthorityTier(sourcePhase);
  if (tier > 1) {
    const validOverrideConditions = [
      "dominant_constraint_changed",
      "critical_assumption_broke",
      "pressure_test_invalidated",
      "execution_non_executable",
      "monitoring_threshold_breached",
      "contradiction_threshold_exceeded",
      "user_instruction_violation",
    ];
    if (!validOverrideConditions.includes(triggeringCondition)) {
      return {
        state,
        accepted: false,
        rejectionReason: `Phase ${sourcePhase} (tier ${tier}) cannot override locked decision without valid trigger condition`,
      };
    }
  }

  const previousDecision = state.finalDecision || "";
  const updated = { ...state };
  updated.finalDecision = newDecision;
  updated.authority = {
    ...updated.authority,
    overrideTriggered: true,
    overrideReason: reason,
    overrideSourcePhase: sourcePhase,
  };
  updated.overrideAuditTrail = [
    ...state.overrideAuditTrail,
    {
      previousDecision,
      newDecision,
      sourcePhase,
      reason,
      triggeringCondition,
      timestamp: new Date().toISOString(),
    },
  ];

  return { state: updated, accepted: true, rejectionReason: null };
}

export interface PostSynthesisEnforcementResult {
  finalState: DecisionState;
  terminalResolution: TerminalStateResolution;
  riskRegenerated: boolean;
  confidenceEvaluated: boolean;
}

export async function enforcePostSynthesisContract(
  state: DecisionState,
  synthesizedOutput: string,
  userInput: string,
  integrity?: { unrecoverableCorruption: boolean; corruptionDetected: boolean; recoverySucceeded: boolean },
  inevitableMode?: InevitableDecisionModeState,
): Promise<PostSynthesisEnforcementResult> {
  let current = await generatePublicOutputFields(state, synthesizedOutput, userInput);

  const { validatePrimaryRiskAlignment, derivePrimaryRiskFromConstraint } = await import("./decision-validators");
  let riskRegenerated = false;
  const riskAlignment = validatePrimaryRiskAlignment(current);
  if (!riskAlignment.valid && current.dominantConstraint) {
    console.warn(`[POST-SYNTH-ENFORCE] Session ${current.sessionId}: Primary risk alignment failed — regenerating`);
    const regeneratedRisk = derivePrimaryRiskFromConstraint(current);
    if (regeneratedRisk) {
      current = { ...current, primaryRisk: regeneratedRisk };
      riskRegenerated = true;
      console.log(`[POST-SYNTH-ENFORCE] Session ${current.sessionId}: Primary risk regenerated successfully`);
    }
  }

  let confidenceEvaluated = false;
  try {
    const { evaluateConfidence } = await import("./confidence-evaluator");
    const confResult = await evaluateConfidence(synthesizedOutput, userInput);
    if (confResult) {
      // Task #2228 (WS3): only a completed evaluation is a real measurement. When the
      // evaluator returns its no-measurement fallback, do not manufacture a
      // measured-looking Medium (55) score from the coarse label — fail toward caution (Low).
      const confScore = confResult.measured
        ? confidenceLabelToScore(confResult.level)
        : confidenceLabelToScore("Low");
      current = {
        ...current,
        stability: { ...current.stability, confidenceScore: confScore },
      };
      confidenceEvaluated = true;
    }
  } catch (confErr: unknown) {
    const confMsg = confErr instanceof Error ? confErr.message : String(confErr);
    console.warn(`[POST-SYNTH-ENFORCE] Session ${current.sessionId}: Confidence evaluation failed: ${confMsg}`);
  }

  const postSynthMode = inevitableMode ?? createInactiveMode();

  if (current.constraintSelection && !shouldSkipConfidenceCap(postSynthMode)) {
    const cs = current.constraintSelection;
    const ambiguityTriggered = cs.secondaryScores && cs.secondaryScores.ambiguityRatio > 0.5;
    if (!cs.crossValidationPassed || cs.tieBreakUsed || ambiguityTriggered) {
      const capScore = confidenceLabelToScore("Low");
      const currentScore = current.stability.confidenceScore ?? 100;
      if (currentScore > capScore) {
        const reason = !cs.crossValidationPassed ? "cross-validation failed"
          : cs.tieBreakUsed ? "tie-break used"
          : "high ambiguity ratio";
        console.log(`[POST-SYNTH-ENFORCE] Session ${current.sessionId}: Constraint selection confidence cap applied — ${reason} — capping confidence from ${currentScore} to ${capScore}`);
        current = {
          ...current,
          stability: { ...current.stability, confidenceScore: capScore },
        };
      }
    }
  } else if (current.constraintSelection && shouldSkipConfidenceCap(postSynthMode)) {
    console.log(`[POST-SYNTH-ENFORCE] Session ${current.sessionId}: Confidence cap SKIPPED — inevitable decision mode active (single-candidate cross-validation exemption)`);
  }

  const finalState = finalizeDecisionState(current);
  const terminalResolution = resolveTerminalState(finalState, integrity, postSynthMode);

  return { finalState, terminalResolution, riskRegenerated, confidenceEvaluated };
}

export function finalizeDecisionState(state: DecisionState): DecisionState {
  const finalized = { ...state };

  const finalMissing: string[] = [];
  if (!finalized.finalDecision?.trim()) finalMissing.push("decision");
  if (!finalized.primaryRisk?.trim()) finalMissing.push("primary_risk");
  if (!finalized.why?.trim()) finalMissing.push("why");
  if (!finalized.stability.reversalThreshold?.trim() && !finalized.pressure.breakpoint?.trim() && !finalized.pressure.criticalFailureMode?.trim()) finalMissing.push("reversal_condition");
  if (!finalized.execution.doThisNow?.trim() && !finalized.execution.doThisNext?.trim() && finalized.execution.criticalActions.length === 0) finalMissing.push("next_action");
  if (finalized.stability.confidenceScore === null) finalMissing.push("confidence");

  if (finalMissing.length > 0) {
    console.error(`[FINALIZE] HARD BLOCK — missing required fields: ${finalMissing.join(", ")}`);
    finalized.metadata = {
      ...finalized.metadata,
      finalizationBlocked: true,
      missingRequiredFields: finalMissing,
    };
  }

  if (finalized.finalDecision && !finalized.authority.decisionLocked) {
    finalized.authority = {
      ...finalized.authority,
      decisionLocked: true,
      lockPhase: "finalization",
    };
  }
  finalized.metadata = {
    ...finalized.metadata,
    hiddenCognitionStored: true,
    publicDeliveryGenerated: true,
  };
  return Object.freeze(finalized) as DecisionState;
}

export function reconcileWithProgressiveState(
  progressiveState: DecisionState,
  synthesisState: DecisionState
): DecisionState {
  const reconciled = { ...progressiveState };

  if (!reconciled.finalDecision && synthesisState.finalDecision) {
    reconciled.finalDecision = synthesisState.finalDecision;
  }
  if (!reconciled.primaryRisk && synthesisState.primaryRisk) {
    reconciled.primaryRisk = synthesisState.primaryRisk;
  }
  if (!reconciled.dominantConstraint && synthesisState.dominantConstraint) {
    reconciled.dominantConstraint = synthesisState.dominantConstraint;
  }
  if (!reconciled.rejectedAlternative && synthesisState.rejectedAlternative) {
    reconciled.rejectedAlternative = synthesisState.rejectedAlternative;
  }
  if (!reconciled.constraintSelection && synthesisState.constraintSelection) {
    reconciled.constraintSelection = synthesisState.constraintSelection;
  }

  if (synthesisState.activeConstraints.length > 0) {
    reconciled.activeConstraints = [...new Set([...reconciled.activeConstraints, ...synthesisState.activeConstraints])];
  }
  if (synthesisState.resolvedConstraints.length > 0) {
    reconciled.resolvedConstraints = [...new Set([...reconciled.resolvedConstraints, ...synthesisState.resolvedConstraints])];
  }

  if (!reconciled.stability.confidenceScore && synthesisState.stability.confidenceScore) {
    reconciled.stability = { ...reconciled.stability, confidenceScore: synthesisState.stability.confidenceScore };
  }
  if (!reconciled.stability.stabilityVerdict && synthesisState.stability.stabilityVerdict) {
    reconciled.stability = { ...reconciled.stability, stabilityVerdict: synthesisState.stability.stabilityVerdict };
  }
  if (!reconciled.stability.reversalThreshold && synthesisState.stability.reversalThreshold) {
    reconciled.stability = { ...reconciled.stability, reversalThreshold: synthesisState.stability.reversalThreshold };
  }
  if (!reconciled.stability.volatilityLevel && synthesisState.stability.volatilityLevel) {
    reconciled.stability = { ...reconciled.stability, volatilityLevel: synthesisState.stability.volatilityLevel };
  }

  if (!reconciled.pressure.pressureVerdict && synthesisState.pressure.pressureVerdict) {
    reconciled.pressure = { ...reconciled.pressure, pressureVerdict: synthesisState.pressure.pressureVerdict };
  }
  if (reconciled.pressure.resilienceScore === null && synthesisState.pressure.resilienceScore !== null) {
    reconciled.pressure = { ...reconciled.pressure, resilienceScore: synthesisState.pressure.resilienceScore };
  }
  if (!reconciled.pressure.criticalFailureMode && synthesisState.pressure.criticalFailureMode) {
    reconciled.pressure = { ...reconciled.pressure, criticalFailureMode: synthesisState.pressure.criticalFailureMode };
  }
  if (!reconciled.pressure.breakpoint && synthesisState.pressure.breakpoint) {
    reconciled.pressure = { ...reconciled.pressure, breakpoint: synthesisState.pressure.breakpoint };
  }

  if (!reconciled.execution.doThisNow && synthesisState.execution.doThisNow) {
    reconciled.execution = { ...reconciled.execution, doThisNow: synthesisState.execution.doThisNow };
  }
  if (!reconciled.execution.doThisNext && synthesisState.execution.doThisNext) {
    reconciled.execution = { ...reconciled.execution, doThisNext: synthesisState.execution.doThisNext };
  }
  if (reconciled.execution.criticalActions.length === 0 && synthesisState.execution.criticalActions.length > 0) {
    reconciled.execution = { ...reconciled.execution, criticalActions: synthesisState.execution.criticalActions };
  }
  if (!reconciled.execution.executionObjective && synthesisState.execution.executionObjective) {
    reconciled.execution = { ...reconciled.execution, executionObjective: synthesisState.execution.executionObjective };
  }
  if (!reconciled.execution.commitmentVerdict && synthesisState.execution.commitmentVerdict) {
    reconciled.execution = { ...reconciled.execution, commitmentVerdict: synthesisState.execution.commitmentVerdict };
  }
  if (reconciled.execution.executionReadinessScore === null && synthesisState.execution.executionReadinessScore !== null) {
    reconciled.execution = { ...reconciled.execution, executionReadinessScore: synthesisState.execution.executionReadinessScore };
  }
  if (!reconciled.execution.doNotDo && synthesisState.execution.doNotDo) {
    reconciled.execution = { ...reconciled.execution, doNotDo: synthesisState.execution.doNotDo };
  }
  if (!reconciled.execution.checkpoint && synthesisState.execution.checkpoint) {
    reconciled.execution = { ...reconciled.execution, checkpoint: synthesisState.execution.checkpoint };
  }

  if (reconciled.monitoring.liveSignals.length === 0 && synthesisState.monitoring.liveSignals.length > 0) {
    reconciled.monitoring = { ...reconciled.monitoring, liveSignals: synthesisState.monitoring.liveSignals };
  }
  if (!reconciled.monitoring.nextCheckpoint && synthesisState.monitoring.nextCheckpoint) {
    reconciled.monitoring = { ...reconciled.monitoring, nextCheckpoint: synthesisState.monitoring.nextCheckpoint };
  }
  if (!reconciled.monitoring.decisionStatus && synthesisState.monitoring.decisionStatus) {
    reconciled.monitoring = { ...reconciled.monitoring, decisionStatus: synthesisState.monitoring.decisionStatus };
  }
  if (!reconciled.monitoring.requiredAction && synthesisState.monitoring.requiredAction) {
    reconciled.monitoring = { ...reconciled.monitoring, requiredAction: synthesisState.monitoring.requiredAction };
  }
  if (!reconciled.monitoring.timeSensitivity && synthesisState.monitoring.timeSensitivity) {
    reconciled.monitoring = { ...reconciled.monitoring, timeSensitivity: synthesisState.monitoring.timeSensitivity };
  }
  if (!reconciled.monitoring.systemState && synthesisState.monitoring.systemState) {
    reconciled.monitoring = { ...reconciled.monitoring, systemState: synthesisState.monitoring.systemState };
  }
  if (reconciled.monitoring.alertConditions.length === 0 && synthesisState.monitoring.alertConditions.length > 0) {
    reconciled.monitoring = { ...reconciled.monitoring, alertConditions: synthesisState.monitoring.alertConditions };
  }

  if (reconciled.assumptionStatus.assumptions.length === 0 && synthesisState.assumptionStatus.assumptions.length > 0) {
    reconciled.assumptionStatus = synthesisState.assumptionStatus;
  }

  reconciled.metadata = {
    ...reconciled.metadata,
    phasesExecuted: Math.max(reconciled.metadata.phasesExecuted, synthesisState.metadata.phasesExecuted),
    reconciliationSource: "progressive+synthesis",
  } as DecisionState["metadata"];

  reconciled.overrideAuditTrail = [
    ...reconciled.overrideAuditTrail,
    ...synthesisState.overrideAuditTrail.filter(
      t => !reconciled.overrideAuditTrail.some(e => e.timestamp === t.timestamp)
    ),
  ];

  return reconciled;
}

export function extractDecisionStateFromSynthesis(
  synthesizedOutput: string,
  sessionId: number,
  userInput: string,
  routeProfile: string,
  phasesExecuted: number,
  confidenceLevel?: string,
  adaptiveIntelligence?: Record<string, unknown>
): DecisionState {
  const state = createInitialDecisionState(sessionId, userInput, routeProfile);
  state.metadata.phasesExecuted = phasesExecuted;

  if (adaptiveIntelligence) {
    const existingDS = adaptiveIntelligence.decisionState as Record<string, any> | undefined;
    if (existingDS?.constraintSelection) {
      state.constraintSelection = existingDS.constraintSelection;
    }
  }

  // Dominant constraint from the Constraint Selection Engine (CSE) is the reliable,
  // deterministic primary source for the direction-lock anchor. Regex header extraction
  // (DECISION sections) is an unreliable fallback because phases do not reliably emit
  // those headers. CSE wins; regex fires only when CSE has no dominant.
  const _cseDecisionAnchor = state.constraintSelection?.dominant ?? null;
  const _regexDecision = _cseDecisionAnchor
    ? null
    : (extractSection(synthesizedOutput, "DECISION") || null);
  if (!_cseDecisionAnchor && _regexDecision) {
    console.warn(
      `[DECISION-LOCK] Session ${sessionId}: finalDecision populated via regex fallback ` +
      `(dominantConstraint absent from constraintSelection) — direction-lock anchor is weaker`,
    );
  }
  state.finalDecision = _cseDecisionAnchor || _regexDecision;
  state.primaryRisk = extractSection(synthesizedOutput, "PRIMARY RISK") ||
    extractSection(synthesizedOutput, "PRIMARY FAILURE CONDITION") ||
    extractSection(synthesizedOutput, "SINGLE POINT OF FAILURE");
  state.rejectedAlternative = extractSection(synthesizedOutput, "DO NOT");
  const synthesisDominant = extractSection(synthesizedOutput, "DOMINANT CONSTRAINT") ||
    extractBulletAfter(synthesizedOutput, "RATIONALE");
  if (!state.constraintSelection?.dominant) {
    state.dominantConstraint = synthesisDominant;
  } else {
    state.dominantConstraint = state.constraintSelection.dominant;
  }

  const reversalThreshold = extractSection(synthesizedOutput, "DECISION REVERSAL CONDITION") ||
    extractSection(synthesizedOutput, "WHAT WOULD MAKE THIS DECISION WRONG TOMORROW") ||
    extractSection(synthesizedOutput, "WHAT WOULD MAKE THIS WRONG");

  const stabilityVerdict = extractLabeledValue(synthesizedOutput, "STABILITY VERDICT") as DecisionState["stability"]["stabilityVerdict"];
  const volatilityLevel = extractLabeledValue(synthesizedOutput, "VOLATILITY LEVEL") as DecisionState["stability"]["volatilityLevel"];
  const confidenceScore = extractNumericValue(synthesizedOutput, "CONFIDENCE SCORE");

  // Task #2228 (WS3) — a coarse label is not a live measurement. When no numeric
  // CONFIDENCE SCORE was extracted from the synthesized output, do NOT
  // manufacture a measured-looking score from the label; leave it null. A real
  // measurement (an extracted numeric score, or a completed evaluateConfidence in
  // enforcePostSynthesisContract) fills it downstream; if none ever does,
  // resolveTerminalState treats null confidence as a missing field and fails closed
  // (INCOMPLETE_STATE) — never a fabricated score. The `confidenceLevel` parameter
  // is retained on the signature for callers.
  const seededScore = confidenceScore ?? null;
  state.stability = {
    confidenceScore: seededScore,
    stabilityVerdict: stabilityVerdict || null,
    volatilityLevel: volatilityLevel || null,
    reversalThreshold: reversalThreshold || null,
    contradictionCount: countMatches(synthesizedOutput, /CONTRADICTION/gi),
  };

  const pressureVerdict = extractLabeledValue(synthesizedOutput, "PRESSURE VERDICT") as DecisionState["pressure"]["pressureVerdict"];
  const resilienceScore = extractNumericValue(synthesizedOutput, "RESILIENCE SCORE");
  const criticalFailureMode = extractSection(synthesizedOutput, "CRITICAL FAILURE MODE");
  const breakpoint = extractSection(synthesizedOutput, "BREAKPOINT");

  state.pressure = {
    pressureVerdict: pressureVerdict || null,
    resilienceScore: resilienceScore ?? null,
    criticalFailureMode: criticalFailureMode || null,
    breakpoint: breakpoint || null,
  };

  const executionObjective = extractSection(synthesizedOutput, "EXECUTION OBJECTIVE");
  const commitmentVerdict = extractLabeledValue(synthesizedOutput, "COMMITMENT VERDICT") as DecisionState["execution"]["commitmentVerdict"];
  const doThisNow = extractFirstNumberedItem(synthesizedOutput, "NEXT 3 ACTIONS") ||
    extractFirstNumberedItem(synthesizedOutput, "CRITICAL ACTIONS") ||
    extractSection(synthesizedOutput, "DO THIS NOW");
  const doThisNext = extractNthNumberedItem(synthesizedOutput, "NEXT 3 ACTIONS", 2) ||
    extractSection(synthesizedOutput, "DO THIS NEXT");
  const doNotDo = extractSection(synthesizedOutput, "DO NOT DO") ||
    extractSection(synthesizedOutput, "DO NOT");
  const checkpoint = extractSection(synthesizedOutput, "CHECKPOINT");
  const criticalActions = extractNumberedList(synthesizedOutput, "CRITICAL ACTIONS") ||
    extractNumberedList(synthesizedOutput, "NEXT 3 ACTIONS") || [];

  state.execution = {
    executionObjective: executionObjective || null,
    criticalActions,
    commitmentVerdict: commitmentVerdict || null,
    executionReadinessScore: extractNumericValue(synthesizedOutput, "EXECUTION READINESS") ?? null,
    doThisNow: doThisNow || null,
    doThisNext: doThisNext || null,
    doNotDo: doNotDo || null,
    checkpoint: checkpoint || null,
  };

  const monitoringInterval = extractSection(synthesizedOutput, "MONITORING INTERVAL");
  const whatToMonitor = extractNumberedList(synthesizedOutput, "WHAT TO MONITOR WEEKLY") || [];

  state.monitoring = {
    decisionStatus: state.finalDecision ? "valid" : null,
    requiredAction: "continue",
    timeSensitivity: monitoringInterval?.toLowerCase().includes("daily") ? "high" :
      monitoringInterval?.toLowerCase().includes("weekly") ? "medium" : "low",
    systemState: "stable",
    liveSignals: whatToMonitor,
    alertConditions: [],
    nextCheckpoint: checkpoint || null,
  };

  const assumptions = extractAssumptions(synthesizedOutput);
  if (assumptions.length > 0) {
    state.assumptionStatus.assumptions = assumptions;
  }

  state.authority = {
    decisionLocked: !!state.finalDecision,
    lockPhase: state.finalDecision ? "synthesis" : null,
    overrideTriggered: false,
    overrideReason: null,
    overrideSourcePhase: null,
  };

  state.baselineContrastLine = extractBaselineContrastLine(synthesizedOutput, userInput);

  return state;
}

function classifyInputType(userInput: string): DecisionState["inputType"] {
  const lower = userInput.toLowerCase();
  if (/should\s+i|ought\s+i|do\s+i|would\s+it\s+be\s+(wise|smart|better)|quit|leave|stay|start|stop|invest|buy|sell|hire|fire|accept|reject|choose|join|switch|take\s+the\s+(job|offer|deal)|walk\s+away|go\s+for\s+it/i.test(lower)) return "decision";
  if (/what\s+is|who\s+is|how\s+does|define|explain|when\s+was/i.test(lower)) return "factual";
  if (/symbol|archetype|metaphor|meaning|represents/i.test(lower)) return "symbolic";
  if (/feel|emotion|anxiety|fear|stress|relationship|therapy|coping/i.test(lower)) return "psych";
  return "mixed";
}

function classifyDecisionMode(userInput: string): DecisionState["decisionMode"] {
  const lower = userInput.toLowerCase();
  if (/should\s+i|ought\s+i|do\s+i|yes\s+or\s+no|quit\s+or\s+stay|go\s+or\s+not|stay\s+or\s+(go|leave)|keep\s+or|join\s+or|take\s+it\s+or|accept\s+or|give\s+me\s+(one|a)\s+direct/i.test(lower)) return "binary";
  if (/what\s+would\s+you\s+recommend|what\s+do\s+you\s+suggest|advice|suggest|guide|recommend/i.test(lower)) return "advisory";
  if (/should\s+i|ought\s+i|do\s+i|is\s+it\s+worth|would\s+it\s+be\s+(wise|smart|better)/i.test(lower)) return "binary";
  return "exploratory";
}

const GENERIC_BASELINE_PATTERNS = [
  /^a standard ai would (?:suggest|recommend|tell you to) (?:consider|weigh|think about|evaluate|look at|assess|review) (?:your options|the pros and cons|both sides|all factors|the situation|things|it|this|everything|carefully)\.?$/i,
  /^a standard ai would (?:hedge|be vague|give you|provide) (?:a generic|a balanced|both sides|multiple options|no clear)\.?$/i,
  /^a standard ai would (?:not commit|avoid|refuse to)\.?$/i,
];

function isBaselineGeneric(sentence: string): boolean {
  for (const p of GENERIC_BASELINE_PATTERNS) {
    if (p.test(sentence.trim())) return true;
  }
  const lower = sentence.toLowerCase();
  const genericPhrases = [
    "weigh the pros and cons", "consider your options", "think about it carefully",
    "evaluate all factors", "it depends on your situation", "every situation is different",
    "there are pros and cons", "you should consider", "take some time to think",
  ];
  let genericCount = 0;
  for (const phrase of genericPhrases) {
    if (lower.includes(phrase)) genericCount++;
  }
  if (genericCount >= 2) return true;

  const words = sentence.split(/\s+/);
  if (words.length < 6) return true;

  return false;
}

function extractBaselineContrastLine(synthesizedOutput: string, userInput: string): string | null {
  const whatNormalAI = extractSection(synthesizedOutput, "WHAT NORMAL AI WOULD DO");
  if (whatNormalAI && whatNormalAI.trim().length > 10) {
    let baseline = whatNormalAI.split(/(?<=[.!?])\s+/)[0].trim();
    if (!baseline.toLowerCase().startsWith("a standard ai would")) {
      baseline = "A standard AI would " + baseline.charAt(0).toLowerCase() + baseline.slice(1);
    }
    if (!baseline.endsWith(".")) baseline += ".";
    if (!isBaselineGeneric(baseline)) return baseline;
  }

  const gptFailureIdx = synthesizedOutput.indexOf("GPT FAILURE:");
  if (gptFailureIdx < 0) return null;

  const afterGptFailure = synthesizedOutput.slice(gptFailureIdx + "GPT FAILURE:".length);
  const sectionBoundary = /\n\s*(?:[A-Z][A-Z ]{3,}:\s|#{1,4}\s+|════|---)/;
  const boundaryMatch = sectionBoundary.exec(afterGptFailure);
  const gptFailureSection = boundaryMatch ? afterGptFailure.slice(0, boundaryMatch.index) : afterGptFailure;
  const bulletLines = gptFailureSection.split("\n")
    .map(l => l.trim())
    .filter(l => l.startsWith("- "))
    .map(l => l.replace(/^-\s+/, "").trim())
    .slice(0, 3);

  if (bulletLines.length === 0) return null;

  let best: string | null = null;
  let bestScore = 0;
  const inputWords = new Set(userInput.toLowerCase().split(/\s+/).filter(w => w.length > 4));

  for (const bullet of bulletLines) {
    const bulletWords = bullet.toLowerCase().split(/\s+/).filter(w => w.length > 4);
    const overlap = bulletWords.filter(w => inputWords.has(w)).length;
    const specificity = bulletWords.length;
    const score = overlap * 3 + specificity;
    if (score > bestScore) {
      bestScore = score;
      best = bullet;
    }
  }

  if (!best) best = bulletLines[0];

  let contrastLine = best;
  contrastLine = contrastLine.replace(/^(?:Does not|Doesn'?t)\s+/i, (m) => {
    return "A standard AI would not ";
  });
  contrastLine = contrastLine.replace(/^(?:Fails to|Failed to)\s+/i, "A standard AI would fail to ");
  contrastLine = contrastLine.replace(/^(?:Presents?)\s+/i, "A standard AI would present ");
  contrastLine = contrastLine.replace(/^(?:Treats?)\s+/i, "A standard AI would treat ");
  contrastLine = contrastLine.replace(/^(?:Assumes?)\s+/i, "A standard AI would assume ");
  contrastLine = contrastLine.replace(/^(?:Ignores?)\s+/i, "A standard AI would ignore ");
  contrastLine = contrastLine.replace(/^(?:Lists?|Gives?|Provides?|Offers?)\s+/i, "A standard AI would give ");
  contrastLine = contrastLine.replace(/^(?:Misses?)\s+/i, "A standard AI would miss ");

  if (!contrastLine.toLowerCase().startsWith("a standard ai would")) {
    contrastLine = "A standard AI would tell you to " + contrastLine.charAt(0).toLowerCase() + contrastLine.slice(1);
  }

  contrastLine = contrastLine.replace(/\s*—[^.]*$/, "");
  const sentences = contrastLine.split(/(?<=[.!?])\s+/);
  contrastLine = sentences[0].trim();
  if (!contrastLine.endsWith(".")) contrastLine += ".";

  if (isBaselineGeneric(contrastLine)) return null;

  return contrastLine;
}

function extractSection(text: string, header: string): string | null {
  const escapedHeader = header.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const sectionTerminator = `\\n\\s*(?:[A-Z][A-Z ]{3,}:\\s|#{1,4}\\s+(?:SECTION|[A-Z])|════)`;
  const exactHeader = `(?:^|\\n)\\s*${escapedHeader}(?:\\s*:)\\s*\\n?`;
  const pattern = new RegExp(`${exactHeader}([^\\n](?:[\\s\\S]*?)?)(?=${sectionTerminator}|$)`);
  const match = pattern.exec(text);
  if (!match) return null;
  let result = match[1].trim();
  if (result.length < 3) return null;
  result = result.replace(/^[\[（\(]/, "").replace(/[\]）\)]$/, "").trim();
  const maxLen = 500;
  if (result.length > maxLen) {
    const cutPoint = result.lastIndexOf(".", maxLen);
    result = cutPoint > 100 ? result.slice(0, cutPoint + 1) : result.slice(0, maxLen);
  }
  return result;
}

function extractBulletAfter(text: string, header: string): string | null {
  const escapedHeader = header.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`${escapedHeader}[:\\s]*\\n((?:[-•]\\s+[^\\n]+\\n?)+)`, "i");
  const match = pattern.exec(text);
  if (!match) return null;
  const bullets = match[1].split("\n").filter(l => l.trim().startsWith("-") || l.trim().startsWith("•"));
  return bullets[0]?.replace(/^[-•]\s+/, "").trim() || null;
}

function extractLabeledValue(text: string, label: string): string | null {
  const escapedLabel = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`${escapedLabel}[:\\s]+([A-Za-z_]+)`, "i");
  const match = pattern.exec(text);
  return match ? match[1].toLowerCase() : null;
}

function extractNumericValue(text: string, label: string): number | null {
  const escapedLabel = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`${escapedLabel}[:\\s]+\\[?(\\d+)`, "i");
  const match = pattern.exec(text);
  return match ? parseInt(match[1], 10) : null;
}

function extractFirstNumberedItem(text: string, header: string): string | null {
  const items = extractNumberedList(text, header);
  return items && items.length > 0 ? items[0] : null;
}

function extractNthNumberedItem(text: string, header: string, n: number): string | null {
  const items = extractNumberedList(text, header);
  return items && items.length >= n ? items[n - 1] : null;
}

function extractNumberedList(text: string, header: string): string[] | null {
  const escapedHeader = header.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`${escapedHeader}[:\\s]*\\n((?:\\s*\\d+[.)\\s]+[^\\n]+\\n?)+)`, "i");
  const match = pattern.exec(text);
  if (!match) return null;
  return match[1]
    .split("\n")
    .filter(l => /^\s*\d+[.)\s]/.test(l))
    .map(l => l.replace(/^\s*\d+[.)\s]+/, "").trim())
    .filter(l => l.length > 0);
}

function extractAssumptions(text: string): Assumption[] {
  const pattern = /CORE ASSUMPTIONS:\s*\n((?:\d+\.?\s+[\s\S]*?)(?=\n\s*[A-Z]{3,}|\n\s*$))/i;
  const match = pattern.exec(text);
  if (!match) return [];
  const block = match[1];
  const items = block.split(/\n\s*\d+\.?\s+/).filter(s => s.trim());
  return items.slice(0, 7).map((item, idx) => {
    const typeMatch = /Type:\s*(\w+)/i.exec(item);
    const confMatch = /Confidence:\s*(\w+)/i.exec(item);
    const mainText = item.split("\n")[0].replace(/^\[|\]$/g, "").trim();
    return {
      id: `assumption_${idx + 1}`,
      text: mainText || `Assumption ${idx + 1}`,
      type: (typeMatch?.[1]?.toLowerCase() || "operational") as Assumption["type"],
      confidence: (confMatch?.[1]?.toLowerCase() || "medium") as Assumption["confidence"],
      status: "holding" as const,
      critical: idx === 0,
    };
  });
}

function countMatches(text: string, pattern: RegExp): number {
  const matches = text.match(pattern);
  return matches ? matches.length : 0;
}

export function extractStateDeltaFromPhaseOutput(
  phaseId: string,
  phaseOutput: string
): Partial<DecisionState> {
  const delta: Partial<DecisionState> = {};

  // DOMINANT CONSTRAINT is primary: phases emit it reliably. DECISION/FINAL DECISION/
  // RECOMMENDATION are rarely emitted and act as fallbacks only.
  const decision = extractSection(phaseOutput, "DOMINANT CONSTRAINT") ||
    extractSection(phaseOutput, "DECISION") ||
    extractSection(phaseOutput, "FINAL DECISION") ||
    extractSection(phaseOutput, "RECOMMENDATION");
  if (decision) {
    delta.finalDecision = decision;
  }

  const primaryRisk = extractSection(phaseOutput, "PRIMARY RISK") ||
    extractSection(phaseOutput, "PRIMARY FAILURE CONDITION") ||
    extractSection(phaseOutput, "SINGLE POINT OF FAILURE");
  if (primaryRisk) {
    delta.primaryRisk = primaryRisk;
  }

  const dominantConstraint = extractSection(phaseOutput, "DOMINANT CONSTRAINT") ||
    extractBulletAfter(phaseOutput, "RATIONALE");
  if (dominantConstraint) {
    delta.dominantConstraint = dominantConstraint;
  }

  const rejectedAlt = extractSection(phaseOutput, "DO NOT") ||
    extractSection(phaseOutput, "REJECTED ALTERNATIVE");
  if (rejectedAlt) {
    delta.rejectedAlternative = rejectedAlt;
  }

  const activeConstraintBullets = extractNumberedList(phaseOutput, "ACTIVE CONSTRAINTS") ||
    extractNumberedList(phaseOutput, "CONSTRAINTS");
  if (activeConstraintBullets && activeConstraintBullets.length > 0) {
    delta.activeConstraints = activeConstraintBullets;
  }

  const resolvedConstraintBullets = extractNumberedList(phaseOutput, "RESOLVED CONSTRAINTS");
  if (resolvedConstraintBullets && resolvedConstraintBullets.length > 0) {
    delta.resolvedConstraints = resolvedConstraintBullets;
  }

  const stabilityDelta: Partial<DecisionState["stability"]> = {};
  const stabilityVerdict = extractLabeledValue(phaseOutput, "STABILITY VERDICT") as DecisionState["stability"]["stabilityVerdict"];
  const volatilityLevel = extractLabeledValue(phaseOutput, "VOLATILITY LEVEL") as DecisionState["stability"]["volatilityLevel"];
  const confidenceScore = extractNumericValue(phaseOutput, "CONFIDENCE SCORE");
  const reversalThreshold = extractSection(phaseOutput, "DECISION REVERSAL CONDITION") ||
    extractSection(phaseOutput, "WHAT WOULD MAKE THIS DECISION WRONG TOMORROW") ||
    extractSection(phaseOutput, "WHAT WOULD MAKE THIS WRONG");

  if (stabilityVerdict) stabilityDelta.stabilityVerdict = stabilityVerdict;
  if (volatilityLevel) stabilityDelta.volatilityLevel = volatilityLevel;
  if (confidenceScore !== null) stabilityDelta.confidenceScore = confidenceScore;
  if (reversalThreshold) stabilityDelta.reversalThreshold = reversalThreshold;
  const contradictions = countMatches(phaseOutput, /CONTRADICTION/gi);
  if (contradictions > 0) stabilityDelta.contradictionCount = contradictions;
  if (Object.keys(stabilityDelta).length > 0) {
    delta.stability = stabilityDelta as DecisionState["stability"];
  }

  const pressureDelta: Partial<DecisionState["pressure"]> = {};
  const pressureVerdict = extractLabeledValue(phaseOutput, "PRESSURE VERDICT") as DecisionState["pressure"]["pressureVerdict"];
  const resilienceScore = extractNumericValue(phaseOutput, "RESILIENCE SCORE");
  const criticalFailureMode = extractSection(phaseOutput, "CRITICAL FAILURE MODE");
  const breakpoint = extractSection(phaseOutput, "BREAKPOINT");

  if (pressureVerdict) pressureDelta.pressureVerdict = pressureVerdict;
  if (resilienceScore !== null) pressureDelta.resilienceScore = resilienceScore;
  if (criticalFailureMode) pressureDelta.criticalFailureMode = criticalFailureMode;
  if (breakpoint) pressureDelta.breakpoint = breakpoint;
  if (Object.keys(pressureDelta).length > 0) {
    delta.pressure = pressureDelta as DecisionState["pressure"];
  }

  const executionDelta: Partial<DecisionState["execution"]> = {};
  const executionObjective = extractSection(phaseOutput, "EXECUTION OBJECTIVE");
  const commitmentVerdict = extractLabeledValue(phaseOutput, "COMMITMENT VERDICT") as DecisionState["execution"]["commitmentVerdict"];
  const doThisNow = extractFirstNumberedItem(phaseOutput, "NEXT 3 ACTIONS") ||
    extractFirstNumberedItem(phaseOutput, "CRITICAL ACTIONS") ||
    extractSection(phaseOutput, "DO THIS NOW");
  const doThisNext = extractNthNumberedItem(phaseOutput, "NEXT 3 ACTIONS", 2) ||
    extractSection(phaseOutput, "DO THIS NEXT");
  const criticalActions = extractNumberedList(phaseOutput, "CRITICAL ACTIONS") ||
    extractNumberedList(phaseOutput, "NEXT 3 ACTIONS");
  const executionReadiness = extractNumericValue(phaseOutput, "EXECUTION READINESS");
  const doNotDo = extractSection(phaseOutput, "DO NOT DO");
  const checkpoint = extractSection(phaseOutput, "CHECKPOINT");

  if (executionObjective) executionDelta.executionObjective = executionObjective;
  if (commitmentVerdict) executionDelta.commitmentVerdict = commitmentVerdict;
  if (doThisNow) executionDelta.doThisNow = doThisNow;
  if (doThisNext) executionDelta.doThisNext = doThisNext;
  if (criticalActions && criticalActions.length > 0) executionDelta.criticalActions = criticalActions;
  if (executionReadiness !== null) executionDelta.executionReadinessScore = executionReadiness;
  if (doNotDo) executionDelta.doNotDo = doNotDo;
  if (checkpoint) executionDelta.checkpoint = checkpoint;
  if (Object.keys(executionDelta).length > 0) {
    delta.execution = executionDelta as DecisionState["execution"];
  }

  const monitoringDelta: Partial<DecisionState["monitoring"]> = {};
  const whatToMonitor = extractNumberedList(phaseOutput, "WHAT TO MONITOR WEEKLY");
  const monitoringInterval = extractSection(phaseOutput, "MONITORING INTERVAL");
  const monitorCheckpoint = extractSection(phaseOutput, "CHECKPOINT");

  if (whatToMonitor && whatToMonitor.length > 0) monitoringDelta.liveSignals = whatToMonitor;
  if (monitoringInterval) {
    monitoringDelta.timeSensitivity = monitoringInterval.toLowerCase().includes("daily") ? "high" :
      monitoringInterval.toLowerCase().includes("weekly") ? "medium" : "low";
  }
  if (monitorCheckpoint) monitoringDelta.nextCheckpoint = monitorCheckpoint;
  if (Object.keys(monitoringDelta).length > 0) {
    delta.monitoring = monitoringDelta as DecisionState["monitoring"];
  }

  const assumptions = extractAssumptions(phaseOutput);
  if (assumptions.length > 0) {
    delta.assumptionStatus = { assumptions };
  }

  return delta;
}

export interface MissingFieldSpec {
  field: string;
  stateKey: string;
}

function isMissingValue(val: string | null | undefined): boolean {
  if (!val) return true;
  const trimmed = val.trim().toLowerCase();
  if (trimmed.length === 0) return true;
  const placeholders = ["-", "n/a", "na", "none", "unknown", "not set", "not available", "tbd", "null", "undefined", "empty"];
  return placeholders.includes(trimmed);
}

export function identifyMissingRequiredFields(state: DecisionState): MissingFieldSpec[] {
  const missing: MissingFieldSpec[] = [];
  if (isMissingValue(state.finalDecision)) missing.push({ field: "decision", stateKey: "finalDecision" });
  if (isMissingValue(state.primaryRisk)) missing.push({ field: "primary_risk", stateKey: "primaryRisk" });
  if (isMissingValue(state.why)) missing.push({ field: "why", stateKey: "why" });
  if (isMissingValue(state.stability.reversalThreshold)) missing.push({ field: "what_would_make_this_wrong", stateKey: "stability.reversalThreshold" });
  if (isMissingValue(state.execution.doThisNext) && isMissingValue(state.execution.doThisNow)) missing.push({ field: "do_this_next", stateKey: "execution.doThisNext" });
  if (state.stability.confidenceScore === null) missing.push({ field: "confidence", stateKey: "stability.confidenceScore" });
  return missing;
}

export async function generatePublicOutputFields(
  state: DecisionState,
  synthesizedOutput: string,
  userInput: string,
): Promise<DecisionState> {
  const { callModel } = await import("./providers");

  const dominantConstraint = state.dominantConstraint || null;
  const rejectedAlt = state.rejectedAlternative || null;

  const prompt = `You are producing the final 6 public output fields for a completed decision analysis.
You have the user's question, the dominant constraint, and the full synthesis. Generate all 6 fields directly.

USER'S ORIGINAL QUESTION:
${userInput.slice(0, 1500)}

DOMINANT CONSTRAINT: ${dominantConstraint || "Not identified"}
REJECTED ALTERNATIVE: ${rejectedAlt || "Not identified"}

SYNTHESIS (full analysis context):
${synthesizedOutput.slice(0, 6000)}

Generate these 6 fields as JSON:

{
  "decision": "A single clear directive. No hedging, no 'if', no 'but'. One sentence. Example: 'Keep your job and run a 3-month side test of the business.'",
  "primary_risk": "The single biggest threat to this decision succeeding. MUST be causally connected to the DOMINANT CONSTRAINT above. One sentence. Example: 'Loss of stable income impacts dependents before startup revenue is validated.'",
  "why": "2-3 sentences. Causal chain: [constraint] forces [action] because [consequence]. Third sentence explains why the rejected alternative fails.",
  "reversal_condition": "A specific, measurable threshold or binary event that would make this decision wrong. Must contain a number, date, or yes/no condition. Example: 'Startup fails to reach $5K MRR within 6 months of part-time operation.'",
  "action": "One concrete action starting with an imperative verb. Include a timeframe. Must be executable within 72 hours. Example: 'Block 15 hours this week for business development outreach.'",
  "confidence": "Exactly one of: High, Medium, or Low. High = specific input with verifiable facts. Medium = subjective/interpersonal where reasonable people could disagree. Low = ambiguous, vague, or missing essential context."
}

CRITICAL RULES:
- primary_risk MUST reflect the dominant constraint. If dominant constraint is about family/financial dependency, the risk must be about losing income or financial exposure — NOT about execution complexity, scaling, or market timing.
- why MUST reference the dominant constraint as the driving force.
- reversal_condition must be measurable (number, date, binary event) — no vague words like "significant" or "meaningful".
- action must produce a tangible outcome, not "evaluate" or "consider".
- confidence: Most decisions with personal/financial stakes = Medium. Only use High if the input has hard data and the conclusion is near-certain. Use Low if the input is vague or contradictory.
- Each field is a single string, no line breaks within a field.`;

  try {
    const result = await callModel({
      provider: "openai",
      model: OPENAI_MINI_MODEL,
      messages: [
        { role: "system", content: "You produce the 6 public output fields for a decision analysis. Respond only in valid JSON. Every field must be specific, concrete, and grounded in the analysis provided. The primary_risk MUST be causally linked to the dominant constraint." },
        { role: "user", content: prompt },
      ],
      maxTokens: 800,
      skipInspection: true,
    });

    let parsed: Record<string, string>;
    try {
      parsed = JSON.parse(result.output.replace(/```json\n?|```/g, "").trim());
    } catch (e) {
      console.warn(`[FIELD-GEN] Session ${state.sessionId}: Failed to parse field-first generation response`);
      return state;
    }

    const patched = {
      ...state,
      stability: { ...state.stability },
      execution: { ...state.execution },
    };
    let fieldsSet = 0;

    if (parsed.decision) {
      patched.finalDecision = parsed.decision;
      fieldsSet++;
    }
    if (parsed.primary_risk) {
      patched.primaryRisk = parsed.primary_risk;
      fieldsSet++;
    }
    if (parsed.reversal_condition) {
      patched.stability.reversalThreshold = parsed.reversal_condition;
      fieldsSet++;
    }
    if (parsed.action) {
      patched.execution.doThisNext = parsed.action;
      fieldsSet++;
    }
    if (parsed.confidence) {
      // Task #2228 (WS3): field-first generation is a degraded rescue path, not a live
      // confidence measurement. A coarse generated label must not manufacture a
      // Medium/High measured-looking score — cap the backfill at the cautious floor (Low).
      patched.stability.confidenceScore = Math.min(
        confidenceLabelToScore(parsed.confidence),
        confidenceLabelToScore("Low"),
      );
      fieldsSet++;
    }
    if (parsed.why) {
      patched.why = parsed.why;
      if (!patched.dominantConstraint) {
        const constraintMatch = parsed.why.match(/^([^.]+(?:forces|requires|demands|prevents|limits|constrains)[^.]*\.)/i);
        if (constraintMatch) {
          patched.dominantConstraint = constraintMatch[1].trim();
        }
      }
      fieldsSet++;
    }

    patched.metadata = {
      ...patched.metadata,
      fieldsGeneratedInRun: fieldsSet >= 6,
      fieldsGeneratedCount: fieldsSet,
    };
    console.log(`[FIELD-GEN] Session ${state.sessionId}: Field-first generation set ${fieldsSet}/6 public fields (dominant_constraint=${dominantConstraint?.slice(0, 50) || "none"})`);
    return patched;
  } catch (err: unknown) {
    console.error(`[FIELD-GEN] Session ${state.sessionId}: Field-first generation failed: ${err instanceof Error ? err.message : String(err)}`);
    return state;
  }
}

export async function generateMissingFields(
  state: DecisionState,
  synthesizedOutput: string,
  userInput: string,
): Promise<DecisionState> {
  return generatePublicOutputFields(state, synthesizedOutput, userInput);
}

export interface StateTransitionRecord {
  phaseId: string;
  field: string;
  rejected: boolean;
  reason?: string;
  previousValue?: string;
  newValue?: string;
}
