import type { PhaseFamily } from "./decision-route-authority";
import {
  INEVITABILITY_FORBIDDEN_FAMILIES,
  DECISION_OVERRIDE_ALLOWED_FAMILIES,
  DECISION_OVERRIDE_ROUTE_PROFILE,
  DECISION_OVERRIDE_MAX_PHASES,
  buildDecisionOverrideRoute,
} from "./inevitability-evaluator";

export interface InevitableDecisionExemption {
  id: string;
  description: string;
  rationale: string;
  affectedSubsystem: string;
  standardBehavior: string;
  inevitableBehavior: string;
}

export const INEVITABLE_MODE_EXEMPTIONS: readonly InevitableDecisionExemption[] = Object.freeze([
  {
    id: "confidence_cap_skip",
    description: "Constraint selection confidence cap is skipped",
    rationale: "When the decision is structurally inevitable, constraint selection ambiguity signals (cross-validation failure, tie-break, high ambiguity ratio) are artifacts of the extraction process rather than genuine uncertainty. Capping confidence would produce false low-confidence outputs for objectively clear decisions.",
    affectedSubsystem: "decision-state/post-synthesis-enforcement",
    standardBehavior: "Confidence is capped to Low when cross-validation fails, tie-break is used, or ambiguity ratio exceeds 0.5",
    inevitableBehavior: "Confidence cap is skipped entirely; the evaluated confidence score is preserved as-is",
  },
  {
    id: "terminal_state_inevitable_fail_hard",
    description: "Low confidence produces INVALID_CONFIDENCE_FOR_INEVITABLE_DECISION instead of INSUFFICIENT_CONFIDENCE",
    rationale: "An inevitable decision that still evaluates to Low confidence indicates a system failure — the inevitability gate determined the outcome is structurally determined, so low confidence is contradictory. The system must fail hard rather than emit equivocal output.",
    affectedSubsystem: "decision-state/terminal-state-resolution",
    standardBehavior: "Low confidence maps to INSUFFICIENT_CONFIDENCE with structured_low_confidence output",
    inevitableBehavior: "Low confidence maps to INVALID_CONFIDENCE_FOR_INEVITABLE_DECISION with blocked output and FINAL_OUTPUT_VALIDATION_FAILED signal",
  },
  {
    id: "blocking_validator_downgrade",
    description: "Blocking validator recompute exhaustion is downgraded from hard-fail to warning",
    rationale: "Under inevitability, the decision outcome is already determined. If blocking validators cannot converge after max recompute attempts, failing the session would discard a valid inevitable decision. The system proceeds to terminal convergence instead, letting the terminal state resolution handle final validation.",
    affectedSubsystem: "phase-controller/post-synthesis",
    standardBehavior: "Blocking validator recompute exhaustion causes hard-fail — session is marked failed",
    inevitableBehavior: "Blocking validator recompute exhaustion is logged as warning — session proceeds to terminal convergence",
  },
  {
    id: "candidate_minimum_reduction",
    description: "Minimum constraint candidates reduced from 3 to 1",
    rationale: "Inevitable decisions are characterized by a single dominant constraint that determines the outcome. Requiring 3+ candidates would force the extraction engine to manufacture artificial alternatives, degrading the quality of the constraint model.",
    affectedSubsystem: "decision-validators/constraint-candidate-integrity, constraint-selection-engine/gate",
    standardBehavior: "Minimum 3 constraint candidates required by extraction contract",
    inevitableBehavior: "Minimum 1 constraint candidate required",
  },
  {
    id: "candidate_3component_integrity_downgrade",
    description: "Missing 3-component integrity fields (affectedSystem, failureMode, consequencePath) on constraint candidates are downgraded from errors to warnings",
    rationale: "When there is only one dominant constraint (inevitable case), the 3-component integrity fields are less critical for disambiguation. Erroring on missing fields would reject valid single-candidate extractions where the system impact, failure mode, and consequence path are implicit from the dominant constraint.",
    affectedSubsystem: "decision-validators/constraint-candidate-integrity",
    standardBehavior: "Missing affectedSystem, failureMode, or consequencePath on a candidate is a hard error (3-component integrity violation)",
    inevitableBehavior: "Missing affectedSystem, failureMode, or consequencePath on a candidate is a warning (downgraded under inevitable decision mode)",
  },
] as const);

export interface InevitableDecisionModeState {
  active: boolean;
  activatedAt: number | null;
  inevitabilityReason: string | null;
  ambiguityReason: string | null;
  criteria: {
    dominantConstraintIdentifiable: boolean;
    nonRecoverableDownside: boolean;
    timeSensitive: boolean;
    noCompetingFactorOutranks: boolean;
    isDecisionRequest: boolean;
  } | null;
  executionOverrideApplied: boolean;
  originalRouteDiscarded: boolean;
  routeProfile: string | null;
  forbiddenFamilies: readonly PhaseFamily[];
  allowedFamilies: readonly PhaseFamily[];
  minimalRoute: readonly string[];
  maxPhases: number;
}

export function createInactiveMode(): InevitableDecisionModeState {
  return {
    active: false,
    activatedAt: null,
    inevitabilityReason: null,
    ambiguityReason: null,
    criteria: null,
    executionOverrideApplied: false,
    originalRouteDiscarded: false,
    routeProfile: null,
    forbiddenFamilies: [...INEVITABILITY_FORBIDDEN_FAMILIES],
    allowedFamilies: [...DECISION_OVERRIDE_ALLOWED_FAMILIES],
    minimalRoute: buildDecisionOverrideRoute(),
    maxPhases: DECISION_OVERRIDE_MAX_PHASES,
  };
}

export function createActiveModeFromAI(
  adaptiveIntelligence: Record<string, unknown>,
): InevitableDecisionModeState {
  const ai = adaptiveIntelligence;
  const isActive =
    ai.executionOverrideApplied === true || ai.decisionInevitable === true;

  if (!isActive) {
    return createInactiveMode();
  }

  return {
    active: true,
    activatedAt: typeof ai.inevitabilityActivatedAt === "number" ? ai.inevitabilityActivatedAt : Date.now(),
    inevitabilityReason: (ai.inevitabilityReason as string) ?? null,
    ambiguityReason: (ai.ambiguityReason as string) ?? null,
    criteria: ai.inevitabilityCriteria as InevitableDecisionModeState["criteria"] ?? null,
    executionOverrideApplied: ai.executionOverrideApplied === true,
    originalRouteDiscarded: ai.originalRouteDiscarded === true,
    routeProfile: (ai.overrideRouteProfile as string) ?? DECISION_OVERRIDE_ROUTE_PROFILE,
    forbiddenFamilies: [...INEVITABILITY_FORBIDDEN_FAMILIES],
    allowedFamilies: [...DECISION_OVERRIDE_ALLOWED_FAMILIES],
    minimalRoute: buildDecisionOverrideRoute(),
    maxPhases: DECISION_OVERRIDE_MAX_PHASES,
  };
}

export function shouldSkipConfidenceCap(mode: InevitableDecisionModeState): boolean {
  return mode.active;
}

export function shouldFailHardOnLowConfidence(mode: InevitableDecisionModeState): boolean {
  return mode.active;
}

export function shouldDowngradeBlockingValidatorExhaustion(mode: InevitableDecisionModeState): boolean {
  return mode.active;
}

export function getMinimumCandidateCount(mode: InevitableDecisionModeState): number {
  return 1;
}

export function shouldDowngradeCandidateIntegrityFields(mode: InevitableDecisionModeState): boolean {
  return mode.active;
}

export function shouldDowngradeMissingAffectedSystem(mode: InevitableDecisionModeState): boolean {
  return shouldDowngradeCandidateIntegrityFields(mode);
}

export function shouldSkipGoalValidation(_mode: InevitableDecisionModeState): boolean {
  return false;
}

export function shouldSkipEcpe(_mode: InevitableDecisionModeState): boolean {
  return false;
}

export function shouldSkipEcpeIntake(_mode: InevitableDecisionModeState): boolean {
  return false;
}

export function shouldSkipSpineExtraction(_mode: InevitableDecisionModeState): boolean {
  return false;
}

export function shouldSkipRouteAdaptation(_mode: InevitableDecisionModeState): boolean {
  return false;
}

export function shouldSkipInvariantStructure(_mode: InevitableDecisionModeState): boolean {
  return false;
}

export function shouldSkipPreExecutionTransforms(_mode: InevitableDecisionModeState): boolean {
  return false;
}

export function shouldEnforceForbiddenFamilies(_mode: InevitableDecisionModeState): boolean {
  return false;
}

export function isDecisionInevitableFlag(mode: InevitableDecisionModeState): boolean {
  return mode.active;
}

export interface InevitableModeAuditEntry {
  sessionId: number;
  modeActive: boolean;
  activatedAt: number | null;
  inevitabilityReason: string | null;
  criteria: InevitableDecisionModeState["criteria"];
  executionOverrideApplied: boolean;
  originalRouteDiscarded: boolean;
  routeProfile: string | null;
  activeExemptions: Array<{
    id: string;
    description: string;
    standardBehavior: string;
    inevitableBehavior: string;
  }>;
  enforcementGates: Array<{
    id: string;
    description: string;
  }>;
}

export function buildAuditEntry(
  sessionId: number,
  mode: InevitableDecisionModeState,
): InevitableModeAuditEntry {
  const activeExemptions = mode.active
    ? INEVITABLE_MODE_EXEMPTIONS.map(e => ({
        id: e.id,
        description: e.description,
        rationale: e.rationale,
        standardBehavior: e.standardBehavior,
        inevitableBehavior: e.inevitableBehavior,
      }))
    : [];

  // Collective cognition forbids no phase families and has no route-replacement
  // enforcement gate. Inevitable mode only changes decision emphasis/quality policy.
  const enforcementGates: InevitableModeAuditEntry["enforcementGates"] = [];

  return {
    sessionId,
    modeActive: mode.active,
    activatedAt: mode.activatedAt,
    inevitabilityReason: mode.inevitabilityReason,
    criteria: mode.criteria,
    executionOverrideApplied: mode.executionOverrideApplied,
    originalRouteDiscarded: mode.originalRouteDiscarded,
    routeProfile: mode.routeProfile,
    activeExemptions,
    enforcementGates,
  };
}
