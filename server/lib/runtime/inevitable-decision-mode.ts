import type { PhaseFamily } from "./decision-route-authority";
import {
  INEVITABILITY_FORBIDDEN_FAMILIES,
  DECISION_OVERRIDE_ALLOWED_FAMILIES,
  DECISION_OVERRIDE_ROUTE_PROFILE,
  DECISION_OVERRIDE_MAX_PHASES,
  DECISION_OVERRIDE_MINIMAL_ROUTE,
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
  {
    id: "goal_validation_bypass",
    description: "Phase-0 goal validation is skipped",
    rationale: "Goal validation may mutate or refine the user input, which could alter the constraint landscape. For inevitable decisions, the input's dominant constraint has already been identified by the inevitability gate. Goal mutation risks introducing ambiguity into a structurally clear situation.",
    affectedSubsystem: "phase-controller/advance-session",
    standardBehavior: "Phase 0 runs goal validation which may mutate/refine user input",
    inevitableBehavior: "Phase 0 goal validation is entirely skipped",
  },
  {
    id: "ecpe_session_bypass",
    description: "ECPE session summary generation is skipped at finalization",
    rationale: "ECPE (Evidence Credibility Pipeline Engine) generates credibility reports from phase outputs. Under the decision override route, analytical/decomposition phases are not executed, so there is no evidence to assess. Running ECPE would produce empty or misleading reports.",
    affectedSubsystem: "phase-controller/finalize-session",
    standardBehavior: "ECPE credibility reports are generated from all phase outputs",
    inevitableBehavior: "ECPE credibility report generation is skipped",
  },
  {
    id: "ecpe_intake_bypass",
    description: "ECPE evidence intake during phase execution is skipped",
    rationale: "Under the decision override route, the minimal phase set does not include analytical phases that produce evidence. ECPE intake would either find nothing or attempt to process decision-phase outputs that are not structured as evidence items.",
    affectedSubsystem: "phase-controller/advance-session",
    standardBehavior: "ECPE intake runs after each core phase (phases 1-8) to extract evidence",
    inevitableBehavior: "ECPE intake is skipped for all phases",
  },
  {
    id: "spine_extraction_bypass",
    description: "Spine extraction from phase outputs is skipped",
    rationale: "Spine extraction distills structural claims from analytical phase outputs. Under the decision override route, the phases executed are decision/packaging phases, not analytical ones. Spine extraction on these outputs would not produce meaningful structural spines.",
    affectedSubsystem: "phase-controller/advance-session",
    standardBehavior: "Spine extraction runs after each passed phase to build structural claims",
    inevitableBehavior: "Spine extraction is skipped for all phases",
  },
  {
    id: "route_adaptation_bypass",
    description: "Governor route adaptation is frozen during execution",
    rationale: "The decision override route is a minimal, fixed route selected by the inevitability gate. Allowing the governor to adapt the route during execution would potentially inject analytical phases that were deliberately excluded, violating the override contract.",
    affectedSubsystem: "routes/sequential-loop",
    standardBehavior: "Governor may adapt the route (add/remove phases) based on intermediate outputs",
    inevitableBehavior: "Route adaptation is completely frozen — the override route executes as-is",
  },
  {
    id: "invariant_structure_bypass",
    description: "Invariant structure extraction is skipped during execution",
    rationale: "Invariant structure extraction analyzes phase outputs for structural patterns. Under the decision override, the output structure is predetermined by the decision/packaging pipeline, making invariant extraction unnecessary and potentially misleading.",
    affectedSubsystem: "routes/sequential-loop",
    standardBehavior: "Invariant structure is extracted after each phase output",
    inevitableBehavior: "Invariant structure extraction is skipped",
  },
  {
    id: "self_correction_bypass",
    description: "Self-correction, goal-validation, and simulated-memory detection are skipped pre-execution",
    rationale: "These pre-execution transformations may alter the input or route in ways that conflict with the inevitability determination. The inevitability gate has already assessed the raw input and determined the dominant constraint. Allowing post-gate input transformations could invalidate that assessment.",
    affectedSubsystem: "routes/session-setup",
    standardBehavior: "Self-correction, goal validation, and simulated-memory detection run before execution",
    inevitableBehavior: "All pre-execution input transformations are skipped; route is frozen by decision override",
  },
  {
    id: "forbidden_family_enforcement",
    description: "Phases from forbidden families are hard-blocked during execution",
    rationale: "The inevitability contract guarantees that analytical/decomposition phases will not execute. This is an enforcement gate, not an exemption — it ensures the override route integrity is maintained at runtime by aborting if a forbidden family phase reaches execution.",
    affectedSubsystem: "routes/sequential-loop, decision-validators",
    standardBehavior: "All phase families may execute according to the selected route",
    inevitableBehavior: "Only decision and packaging phase families may execute; forbidden families cause DECISION_EXECUTION_OVERRIDE_BREACH hard-fail",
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
    minimalRoute: DECISION_OVERRIDE_MINIMAL_ROUTE,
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
    minimalRoute: DECISION_OVERRIDE_MINIMAL_ROUTE,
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
  return mode.active ? 1 : 3;
}

export function shouldDowngradeCandidateIntegrityFields(mode: InevitableDecisionModeState): boolean {
  return mode.active;
}

export function shouldDowngradeMissingAffectedSystem(mode: InevitableDecisionModeState): boolean {
  return shouldDowngradeCandidateIntegrityFields(mode);
}

export function shouldSkipGoalValidation(mode: InevitableDecisionModeState): boolean {
  return mode.active;
}

export function shouldSkipEcpe(mode: InevitableDecisionModeState): boolean {
  return mode.active;
}

export function shouldSkipEcpeIntake(mode: InevitableDecisionModeState): boolean {
  return mode.active;
}

export function shouldSkipSpineExtraction(mode: InevitableDecisionModeState): boolean {
  return mode.active;
}

export function shouldSkipRouteAdaptation(mode: InevitableDecisionModeState): boolean {
  return mode.active;
}

export function shouldSkipInvariantStructure(mode: InevitableDecisionModeState): boolean {
  return mode.active;
}

export function shouldSkipPreExecutionTransforms(mode: InevitableDecisionModeState): boolean {
  return mode.active;
}

export function shouldEnforceForbiddenFamilies(mode: InevitableDecisionModeState): boolean {
  return mode.active;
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
    ? INEVITABLE_MODE_EXEMPTIONS
        .filter(e => e.id !== "forbidden_family_enforcement")
        .map(e => ({
          id: e.id,
          description: e.description,
          rationale: e.rationale,
          standardBehavior: e.standardBehavior,
          inevitableBehavior: e.inevitableBehavior,
        }))
    : [];

  const enforcementGates = mode.active
    ? INEVITABLE_MODE_EXEMPTIONS
        .filter(e => e.id === "forbidden_family_enforcement")
        .map(e => ({
          id: e.id,
          description: e.description,
        }))
    : [];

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
