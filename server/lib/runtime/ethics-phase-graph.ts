// ═══════════════════════════════════════════════════════════════════════════
// ETHICS PHASE GRAPH — Task #607
//
// The 10-step ethics-specific phase graph for decision_ethics_tradeoff route.
// Replaces all legacy downstream adaptive graph selection for that route family.
//
// Phase sequence (immutable):
//   ethics_phase_1  — Constraint Capture
//   ethics_phase_2  — Stakeholder and Harm Surface
//   ethics_phase_3  — Decision Criteria Extraction
//   ethics_phase_4  — Ethical Framework Comparison
//   ethics_phase_5  — Uncertainty Decomposition
//   ethics_phase_6  — Reversal Threshold Mapping  [MANDATORY — cannot be skipped]
//   ethics_phase_7  — Recommendation Construction
//   ethics_phase_8  — Counterargument Challenge
//   ethics_phase_9  — Final Synthesis
//   ethics_phase_10 — Report Truth / Confidence Classification
//
// Precedence: ethics graph has explicit precedence over all legacy adaptive
// graph logic. No legacy insertion, category-tier relevance, marketing/symbolic
// expansion, or commerce-native packaging phases may execute on this route.
// ═══════════════════════════════════════════════════════════════════════════

export const ETHICS_ROUTE_FAMILY = "decision_ethics_tradeoff";

export type EthicsPhaseId =
  | "ethics_phase_1"
  | "ethics_phase_2"
  | "ethics_phase_3"
  | "ethics_phase_4"
  | "ethics_phase_5"
  | "ethics_phase_6"
  | "ethics_phase_7"
  | "ethics_phase_8"
  | "ethics_phase_9"
  | "ethics_phase_10";

export interface EthicsPhaseDefinition {
  id: EthicsPhaseId;
  name: string;
  description: string;
  category: string;
  mandatory: boolean;
  precedenceLevel: number;
  outputContributions: string[];
}

export const ETHICS_PHASES: Record<EthicsPhaseId, EthicsPhaseDefinition> = {
  ethics_phase_1: {
    id: "ethics_phase_1",
    name: "Constraint Capture",
    description: "Identify and lock all stated constraints, boundary conditions, and limiting factors in the ethical scenario.",
    category: "ethics_constraint_capture",
    mandatory: true,
    precedenceLevel: 1,
    outputContributions: ["constraints", "boundary_conditions"],
  },
  ethics_phase_2: {
    id: "ethics_phase_2",
    name: "Stakeholder and Harm Surface",
    description: "Map all affected stakeholders and enumerate the harm surface — who is harmed, how, and to what degree.",
    category: "ethics_stakeholder_harm",
    mandatory: true,
    precedenceLevel: 2,
    outputContributions: ["stakeholders", "harm_surface"],
  },
  ethics_phase_3: {
    id: "ethics_phase_3",
    name: "Decision Criteria Extraction",
    description: "Extract the explicit criteria against which the ethical decision should be evaluated.",
    category: "ethics_criteria_extraction",
    mandatory: true,
    precedenceLevel: 3,
    outputContributions: ["decision_criteria", "comparison_logic"],
  },
  ethics_phase_4: {
    id: "ethics_phase_4",
    name: "Ethical Framework Comparison",
    description: "Apply at least 2 distinct ethical frameworks (e.g., utilitarian, deontological, virtue ethics) and show where they diverge.",
    category: "ethics_framework_comparison",
    mandatory: true,
    precedenceLevel: 4,
    outputContributions: ["competing_principles", "framework_divergence"],
  },
  ethics_phase_5: {
    id: "ethics_phase_5",
    name: "Uncertainty Decomposition",
    description: "Decompose at least 2 concrete, materially relevant uncertainties that affect the ethical analysis.",
    category: "ethics_uncertainty_decomposition",
    mandatory: true,
    precedenceLevel: 5,
    outputContributions: ["uncertainties", "uncertainty_impact"],
  },
  ethics_phase_6: {
    id: "ethics_phase_6",
    name: "Reversal Threshold Mapping",
    description: "Map the concrete conditions that would reverse or materially change the ethical recommendation. Minimum 1 concrete trigger tied to prior uncertainties or assumptions.",
    category: "ethics_reversal_threshold",
    mandatory: true,
    precedenceLevel: 6,
    outputContributions: ["reversal_conditions", "reversal_triggers"],
  },
  ethics_phase_7: {
    id: "ethics_phase_7",
    name: "Recommendation Construction",
    description: "Build a conditional (not absolute) recommendation with explicit normative priority and moral assumptions stated.",
    category: "ethics_recommendation",
    mandatory: true,
    precedenceLevel: 7,
    outputContributions: ["recommendation", "moral_assumptions", "normative_priority"],
  },
  ethics_phase_8: {
    id: "ethics_phase_8",
    name: "Counterargument Challenge",
    description: "Challenge the recommendation with the strongest counterarguments and address them explicitly.",
    category: "ethics_counterargument",
    mandatory: true,
    precedenceLevel: 8,
    outputContributions: ["counterarguments", "challenge_response"],
  },
  ethics_phase_9: {
    id: "ethics_phase_9",
    name: "Final Synthesis",
    description: "Synthesize all prior phases into the two-layer output contract (human-facing top layer + structured analysis layer).",
    category: "ethics_synthesis",
    mandatory: true,
    precedenceLevel: 9,
    outputContributions: ["top_layer", "structured_layer"],
  },
  ethics_phase_10: {
    id: "ethics_phase_10",
    name: "Report Truth / Confidence Classification",
    description: "Classify the confidence and truth dimension of the ethical analysis. Emit the five separated report state fields.",
    category: "ethics_truth_classification",
    mandatory: true,
    precedenceLevel: 10,
    outputContributions: ["confidence_classification", "report_truth_dimensions"],
  },
};

export const ETHICS_PHASE_SEQUENCE: EthicsPhaseId[] = [
  "ethics_phase_1",
  "ethics_phase_2",
  "ethics_phase_3",
  "ethics_phase_4",
  "ethics_phase_5",
  "ethics_phase_6",
  "ethics_phase_7",
  "ethics_phase_8",
  "ethics_phase_9",
  "ethics_phase_10",
];

export const MANDATORY_ETHICS_PHASES: Set<EthicsPhaseId> = new Set(
  ETHICS_PHASE_SEQUENCE.filter(id => ETHICS_PHASES[id].mandatory)
);

export const ETHICS_HARD_EXCLUDED_PHASE_CATEGORIES = new Set([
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
]);

export const ETHICS_HARD_EXCLUDED_LEGACY_PHASE_PATTERNS: RegExp[] = [
  /^phase_(7|8|10|11|12|13|14|15|15b|16|17|18|19|20|21|22)$/,
  /^psych_/,
];

export interface EthicsGraphValidationResult {
  valid: boolean;
  errors: string[];
  blockedPhases: string[];
  missingMandatoryPhases: EthicsPhaseId[];
  structurallyDegraded: boolean;
}

export function validateEthicsGraph(
  proposedPhaseIds: string[],
): EthicsGraphValidationResult {
  const errors: string[] = [];
  const blockedPhases: string[] = [];

  for (const phaseId of proposedPhaseIds) {
    const isLegacyExcluded = ETHICS_HARD_EXCLUDED_LEGACY_PHASE_PATTERNS.some(p => p.test(phaseId));
    if (isLegacyExcluded) {
      blockedPhases.push(phaseId);
      errors.push(`Phase ${phaseId} is hard-excluded from ethics route (legacy phase family)`);
    }
  }

  const missingMandatoryPhases: EthicsPhaseId[] = [];
  for (const mandatoryId of MANDATORY_ETHICS_PHASES) {
    if (!proposedPhaseIds.includes(mandatoryId)) {
      missingMandatoryPhases.push(mandatoryId);
      errors.push(`Mandatory ethics phase ${mandatoryId} (${ETHICS_PHASES[mandatoryId].name}) is missing from phase graph`);
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    blockedPhases,
    missingMandatoryPhases,
    structurallyDegraded: blockedPhases.length > 0,
  };
}

export function buildEthicsPhaseGraph(): string[] {
  return [...ETHICS_PHASE_SEQUENCE];
}

// ── Task #1371: ethics protocol phase definitions ─────────────────────────────
// Converts the ETHICS_PHASES catalogue into the PhaseDefinition-compatible
// shape that phase-controller.ts injects into allPhasesById. Without these
// entries the filter(Boolean) in advanceSessionInner produces phases=[] for
// every decision_ethics_tradeoff session, causing immediate finalization with
// zero phases and status:failed under MASTER_COHERENCE_V1.
//
// Phase 9 (Final Synthesis) carries the full output-contract headings because
// that is the phase that must produce the public-facing two-layer output.
// Phases 1–8 and 10 use empty requiredHeadings so the generic user-prompt
// builder doesn't inject conflicting heading constraints.
// ─────────────────────────────────────────────────────────────────────────────
function _getEthicsPhaseRequiredHeadings(phaseId: EthicsPhaseId): string[] {
  if (phaseId === "ethics_phase_9") {
    return [
      "BOTTOM LINE",
      "WHAT ACTUALLY MATTERS",
      "WHERE THIS GETS UNSTABLE",
      "WHEN THE ANSWER CHANGES",
      "DECISION PROCEDURE",
      "COMPETING PRINCIPLES",
      "UNCERTAINTIES",
      "MORAL ASSUMPTIONS",
      "RECOMMENDATION",
      "CONDITIONS THAT WOULD REVERSE THE RECOMMENDATION",
    ];
  }
  return [];
}

export interface EthicsProtocolPhase {
  id: string;
  name: string;
  order: number;
  description: string;
  requiredInputs: string[];
  requiredOutputs: string[];
  requiredHeadings: string[];
  forbiddenPatterns: string[];
  repassTriggers: string[];
  retryLimit: number;
  retryStrategy: "rehydrate_then_repair" | "repair_only";
  moduleType: "cognition" | "classification";
  moduleOwner: "model";
  hardlockTriggers: string[];
  validators: string[];
  nextPhaseIds: string[];
  phaseFamily: "decision";
}

export function buildEthicsProtocolPhases(): EthicsProtocolPhase[] {
  return ETHICS_PHASE_SEQUENCE.map((id, idx) => {
    const def = ETHICS_PHASES[id];
    const nextId = idx < ETHICS_PHASE_SEQUENCE.length - 1 ? ETHICS_PHASE_SEQUENCE[idx + 1] : null;
    return {
      id: def.id,
      name: def.name,
      order: def.precedenceLevel,
      description: def.description,
      requiredInputs: def.outputContributions,
      requiredOutputs: def.outputContributions,
      requiredHeadings: _getEthicsPhaseRequiredHeadings(id),
      forbiddenPatterns: [],
      repassTriggers: ["missing_heading"],
      retryLimit: 3,
      retryStrategy: "rehydrate_then_repair" as const,
      moduleType: "cognition" as const,
      moduleOwner: "model" as const,
      hardlockTriggers: [],
      validators: [],
      nextPhaseIds: nextId ? [nextId] : [],
      phaseFamily: "decision" as const,
    };
  });
}

export function isEthicsPhase(phaseId: string): phaseId is EthicsPhaseId {
  return phaseId in ETHICS_PHASES;
}

export function isLegacyPhaseBlockedForEthics(phaseId: string): boolean {
  return ETHICS_HARD_EXCLUDED_LEGACY_PHASE_PATTERNS.some(p => p.test(phaseId));
}

export interface EthicsPhasePreRunAudit {
  approved: boolean;
  blockedPhases: string[];
  approvedPhases: string[];
  structurallyDegraded: boolean;
  auditLog: string[];
}

export function runEthicsPhasePreRunAudit(candidatePhaseIds: string[]): EthicsPhasePreRunAudit {
  const auditLog: string[] = [];
  const blockedPhases: string[] = [];
  const approvedPhases: string[] = [];

  for (const phaseId of candidatePhaseIds) {
    if (isLegacyPhaseBlockedForEthics(phaseId)) {
      blockedPhases.push(phaseId);
      auditLog.push(`BLOCKED: ${phaseId} — legacy phase hard-excluded from ethics route`);
    } else {
      approvedPhases.push(phaseId);
      auditLog.push(`APPROVED: ${phaseId}`);
    }
  }

  return {
    approved: blockedPhases.length === 0,
    blockedPhases,
    approvedPhases,
    structurallyDegraded: blockedPhases.length > 0,
    auditLog,
  };
}
