// ═══════════════════════════════════════════════════════════════════════════
// ADES CONTAINMENT — Task #607
//
// Defines explicit ADES internal containment states, contradiction scan,
// decision-space repair, artifact-class gating, withhold path, and output
// overwrite guard.
//
// ADES states (runtime-only — NEVER user-facing):
//   ades_ok
//   ades_warning_recoverable
//   ades_contradiction_repairable
//   ades_contradiction_unresolved
//   ades_blocking_withhold_required
//
// Artifact classes (every candidate output must carry one):
//   user_final_answer         — deliverable
//   internal_enforcement_diagnostic — NON-deliverable
//   audit_note                — NON-deliverable
//   quality_gate_note         — NON-deliverable
//   phase_intermediate        — NON-deliverable
//   withhold_message          — deliverable (withhold path only)
//
// Delivery gate: only user_final_answer or withhold_message may be committed.
// All other classes are non-deliverable by class before any text-pattern checks.
// ═══════════════════════════════════════════════════════════════════════════

import type { ArtifactClass, ArtifactSource, RouteFamilyId } from "./route-families";
import { DELIVERABLE_ARTIFACT_CLASSES, isDeliverableForRouteFamily } from "./route-families";
import { INTERNAL_TERMINAL_STATE_LEAK_PATTERNS } from "@shared/governance-contract";
export type { ArtifactSource };

export type AdesContainmentState =
  | "ades_ok"
  | "ades_warning_recoverable"
  | "ades_contradiction_repairable"
  | "ades_contradiction_unresolved"
  | "ades_blocking_withhold_required";

export const ADES_INTERNAL_STATE_STRINGS: string[] = [
  "ades_ok",
  "ades_warning_recoverable",
  "ades_contradiction_repairable",
  "ades_contradiction_unresolved",
  "ades_blocking_withhold_required",
];

export const ADES_DIAGNOSTIC_LEAK_PATTERNS: RegExp[] = [
  /ades_ok/gi,
  /ades_warning_recoverable/gi,
  /ades_contradiction_repairable/gi,
  /ades_contradiction_unresolved/gi,
  /ades_blocking_withhold_required/gi,
  /\[ades\]/gi,
  /ades\s+state/gi,
  /enforcement\s+state/gi,
  /decision\s+space\s+contradiction/gi,
  /contradiction\s+scan/gi,
  /decision_space_repair_attempted/gi,
  /route_contamination_detected/gi,
  /internal_enforcement_diagnostic/gi,
  // Task #887: extend with InternalTerminalState identifiers from the
  // canonical governance contract. Adding a new internal terminal state
  // automatically extends this leak scanner — single source of truth.
  ...INTERNAL_TERMINAL_STATE_LEAK_PATTERNS,
];

export interface TaggedArtifact {
  content: string;
  artifactClass: ArtifactClass;
  source: ArtifactSource;
  createdAt: number;
}

export function tagArtifact(content: string, artifactClass: ArtifactClass, source: ArtifactSource): TaggedArtifact {
  return {
    content,
    artifactClass,
    source,
    createdAt: Date.now(),
  };
}

export function isDeliverableArtifact(artifact: TaggedArtifact): boolean {
  return DELIVERABLE_ARTIFACT_CLASSES.has(artifact.artifactClass);
}

export interface DeliveryGateArtifactResult {
  approved: boolean;
  selectedArtifact: TaggedArtifact | null;
  rejectedArtifacts: Array<{ artifact: TaggedArtifact; reason: string }>;
  overwritePrevented: boolean;
  overwritePreventedCount: number;
  auditLog: string[];
}

// Task #887: route-family-aware delivery gate. A thin wrapper around
// runArtifactDeliveryGate that admits the conditionally-deliverable
// `user_partial_answer` class when the active family's fallbackPolicy
// permits. Existing callers may keep using runArtifactDeliveryGate; new
// callers that need partial-answer support pass the routeFamily here.
export function runRouteFamilyAwareDeliveryGate(
  candidates: TaggedArtifact[],
  routeFamily: RouteFamilyId,
): DeliveryGateArtifactResult {
  const rejectedArtifacts: Array<{ artifact: TaggedArtifact; reason: string }> = [];
  const approvedArtifacts: TaggedArtifact[] = [];
  const auditLog: string[] = [];

  for (const artifact of candidates) {
    if (!isDeliverableForRouteFamily(artifact.artifactClass, routeFamily)) {
      rejectedArtifacts.push({
        artifact,
        reason: `Artifact class '${artifact.artifactClass}' not deliverable under route family '${routeFamily}' fallback policy`,
      });
      auditLog.push(
        `BLOCKED [${artifact.artifactClass}] from source '${artifact.source}' — route-family policy rejects class`,
      );
      continue;
    }
    const leakCheck = checkAdesDiagnosticLeak(artifact.content);
    if (leakCheck.hasLeak) {
      rejectedArtifacts.push({
        artifact,
        reason: `Artifact contains ADES diagnostic text leak: ${leakCheck.leakedPatterns.join(", ")}`,
      });
      auditLog.push(
        `BLOCKED [${artifact.artifactClass}] from source '${artifact.source}' — ADES diagnostic leak detected`,
      );
      continue;
    }
    approvedArtifacts.push(artifact);
    auditLog.push(`APPROVED [${artifact.artifactClass}] from source '${artifact.source}' (route=${routeFamily})`);
  }

  const overwritePrevented = rejectedArtifacts.length > 0;
  const selectedArtifact = approvedArtifacts.length > 0 ? approvedArtifacts[0] : null;
  if (overwritePrevented && approvedArtifacts.length === 0) {
    auditLog.push(
      "final_output_overwrite_prevented: all candidates rejected — no deliverable artifact available for route family",
    );
  }

  return {
    approved: approvedArtifacts.length > 0,
    selectedArtifact,
    rejectedArtifacts,
    overwritePrevented,
    overwritePreventedCount: rejectedArtifacts.length,
    auditLog,
  };
}

export function runArtifactDeliveryGate(candidates: TaggedArtifact[]): DeliveryGateArtifactResult {
  const rejectedArtifacts: Array<{ artifact: TaggedArtifact; reason: string }> = [];
  const approvedArtifacts: TaggedArtifact[] = [];
  const auditLog: string[] = [];

  for (const artifact of candidates) {
    if (!isDeliverableArtifact(artifact)) {
      rejectedArtifacts.push({
        artifact,
        reason: `Artifact class '${artifact.artifactClass}' is non-deliverable by class — blocked before text-pattern checks`,
      });
      auditLog.push(`BLOCKED [${artifact.artifactClass}] from source '${artifact.source}' — non-deliverable class`);
    } else {
      const leakCheck = checkAdesDiagnosticLeak(artifact.content);
      if (leakCheck.hasLeak) {
        rejectedArtifacts.push({
          artifact,
          reason: `Artifact contains ADES diagnostic text leak: ${leakCheck.leakedPatterns.join(", ")}`,
        });
        auditLog.push(`BLOCKED [${artifact.artifactClass}] from source '${artifact.source}' — ADES diagnostic leak detected`);
      } else {
        approvedArtifacts.push(artifact);
        auditLog.push(`APPROVED [${artifact.artifactClass}] from source '${artifact.source}'`);
      }
    }
  }

  const overwritePrevented = rejectedArtifacts.length > 0;
  const selectedArtifact = approvedArtifacts.length > 0 ? approvedArtifacts[0] : null;

  if (overwritePrevented && approvedArtifacts.length === 0) {
    auditLog.push("final_output_overwrite_prevented: all candidates rejected — no deliverable artifact available");
  }

  return {
    approved: approvedArtifacts.length > 0,
    selectedArtifact,
    rejectedArtifacts,
    overwritePrevented,
    overwritePreventedCount: rejectedArtifacts.length,
    auditLog,
  };
}

export interface AdesDiagnosticLeakResult {
  hasLeak: boolean;
  leakedPatterns: string[];
}

export function checkAdesDiagnosticLeak(text: string): AdesDiagnosticLeakResult {
  const leakedPatterns: string[] = [];

  for (const pattern of ADES_DIAGNOSTIC_LEAK_PATTERNS) {
    pattern.lastIndex = 0;
    if (pattern.test(text)) {
      leakedPatterns.push(pattern.source);
    }
  }

  return {
    hasLeak: leakedPatterns.length > 0,
    leakedPatterns,
  };
}

export interface DecisionSpaceContradiction {
  type:
    | "overlap_available_prohibited"
    | "empty_available_set"
    | "malformed_object"
    | "mutually_exclusive_committed"
    | "closed_choice_all_prohibited";
  description: string;
  severity: "blocking" | "repairable";
}

export interface ContradictionScanResult {
  hasContradiction: boolean;
  contradictions: DecisionSpaceContradiction[];
  containmentState: AdesContainmentState;
}

export function scanDecisionSpaceContradictions(decisionSpace: {
  availableOptions?: string[];
  explicitlyProhibitedMoves?: string[];
  implicitlyProhibitedMoves?: string[];
  normalizedAvailableActions?: string[];
  normalizedExplicitlyProhibitedActions?: string[];
  normalizedImplicitlyProhibitedActions?: string[];
  decisionScopeType?: string;
} | null | undefined): ContradictionScanResult {
  if (!decisionSpace || typeof decisionSpace !== "object") {
    return {
      hasContradiction: true,
      contradictions: [{ type: "malformed_object", description: "Decision space is null or malformed", severity: "repairable" }],
      containmentState: "ades_contradiction_repairable",
    };
  }

  const contradictions: DecisionSpaceContradiction[] = [];
  const available = decisionSpace.normalizedAvailableActions || [];
  const prohibited = [
    ...(decisionSpace.normalizedExplicitlyProhibitedActions || []),
    ...(decisionSpace.normalizedImplicitlyProhibitedActions || []),
  ];

  if (available.length === 0) {
    contradictions.push({
      type: "empty_available_set",
      description: "Available actions set is empty — no valid options to enforce",
      severity: "repairable",
    });
  }

  const overlap = available.filter(a => prohibited.includes(a));
  if (overlap.length > 0) {
    contradictions.push({
      type: "overlap_available_prohibited",
      description: `Actions appear in both available and prohibited sets: ${overlap.join(", ")}`,
      severity: "repairable",
    });
  }

  if (
    decisionSpace.decisionScopeType === "closed_forced_choice" &&
    available.length > 0 &&
    available.every(a => prohibited.includes(a))
  ) {
    contradictions.push({
      type: "closed_choice_all_prohibited",
      description: "Closed forced-choice but all available actions are also prohibited — contradiction is blocking",
      severity: "blocking",
    });
  }

  const hasBlockingContradiction = contradictions.some(c => c.severity === "blocking");
  const hasRepairableContradiction = contradictions.some(c => c.severity === "repairable");

  let containmentState: AdesContainmentState;
  if (!contradictions.length) {
    containmentState = "ades_ok";
  } else if (hasBlockingContradiction) {
    containmentState = "ades_contradiction_unresolved";
  } else if (hasRepairableContradiction) {
    containmentState = "ades_contradiction_repairable";
  } else {
    containmentState = "ades_warning_recoverable";
  }

  return {
    hasContradiction: contradictions.length > 0,
    contradictions,
    containmentState,
  };
}

export interface DecisionSpaceRepairResult {
  repaired: boolean;
  repairedDecisionSpace: {
    availableOptions: string[];
    explicitlyProhibitedMoves: string[];
    implicitlyProhibitedMoves: string[];
    normalizedAvailableActions: string[];
    normalizedExplicitlyProhibitedActions: string[];
    normalizedImplicitlyProhibitedActions: string[];
    decisionScopeType: string;
  } | null;
  repairLog: string[];
  containmentState: AdesContainmentState;
}

export function repairDecisionSpace(
  originalSpace: {
    availableOptions?: string[];
    explicitlyProhibitedMoves?: string[];
    implicitlyProhibitedMoves?: string[];
    normalizedAvailableActions?: string[];
    normalizedExplicitlyProhibitedActions?: string[];
    normalizedImplicitlyProhibitedActions?: string[];
    decisionScopeType?: string;
    scopeDescription?: string;
  } | null | undefined,
  _promptText: string,
): DecisionSpaceRepairResult {
  const repairLog: string[] = [];

  if (!originalSpace) {
    repairLog.push("decision_space_repair_attempted: originalSpace is null — cannot repair");
    return {
      repaired: false,
      repairedDecisionSpace: null,
      repairLog,
      containmentState: "ades_contradiction_unresolved",
    };
  }

  const available = [...(originalSpace.normalizedAvailableActions || [])];
  const explicitProhibited = [...(originalSpace.normalizedExplicitlyProhibitedActions || [])];
  const implicitProhibited = [...(originalSpace.normalizedImplicitlyProhibitedActions || [])];

  const dedupedAvailable = [...new Set(available)];
  const overlap = dedupedAvailable.filter(a => explicitProhibited.includes(a));

  const repairedAvailable = dedupedAvailable.filter(a => !explicitProhibited.includes(a));

  if (overlap.length > 0) {
    repairLog.push(`decision_space_repair_attempted: removed ${overlap.length} overlapping actions from available set`);
    repairLog.push(`Removed overlapping actions: ${overlap.join(", ")}`);
  }

  const repairedImplicitProhibited = implicitProhibited.filter(a => !repairedAvailable.includes(a));

  if (repairedAvailable.length === 0) {
    repairLog.push("decision_space_repair_attempted: repair failed — no available actions remain after deduplication");
    return {
      repaired: false,
      repairedDecisionSpace: null,
      repairLog,
      containmentState: "ades_contradiction_unresolved",
    };
  }

  const repairedSpace = {
    availableOptions: originalSpace.availableOptions || repairedAvailable.map(a => String(a)),
    explicitlyProhibitedMoves: originalSpace.explicitlyProhibitedMoves || explicitProhibited.map(a => String(a)),
    implicitlyProhibitedMoves: originalSpace.implicitlyProhibitedMoves || implicitProhibited.map(a => String(a)),
    normalizedAvailableActions: repairedAvailable,
    normalizedExplicitlyProhibitedActions: explicitProhibited,
    normalizedImplicitlyProhibitedActions: repairedImplicitProhibited,
    decisionScopeType: originalSpace.decisionScopeType || "open_choice",
  };

  repairLog.push(`decision_space_repair_attempted: success — ${repairedAvailable.length} available actions after repair`);

  return {
    repaired: true,
    repairedDecisionSpace: repairedSpace,
    repairLog,
    containmentState: "ades_ok",
  };
}

export interface FallbackNonAdesEligibilityResult {
  eligible: boolean;
  reasons: string[];
}

export function checkFallbackNonAdesEligibility(params: {
  userQuestion: string;
  requiresCoherentDecisionEnvelope: boolean;
  hasProhibitedMoves: boolean;
  hasMutuallyExclusiveCommittedDecisions: boolean;
  canFrameConditionally: boolean;
  missingClarityCanBeUncertainty: boolean;
}): FallbackNonAdesEligibilityResult {
  const reasons: string[] = [];

  if (params.requiresCoherentDecisionEnvelope) {
    reasons.push("Question requires coherent enforced decision envelope — fallback non-ADES not permitted");
  }
  if (params.hasProhibitedMoves) {
    reasons.push("Prohibited or mutually exclusive committed decisions must be enforced — fallback not safe");
  }
  if (params.hasMutuallyExclusiveCommittedDecisions) {
    reasons.push("Mutually exclusive committed decisions present — fallback not safe");
  }
  if (!params.canFrameConditionally) {
    reasons.push("Answer cannot be framed conditionally — fallback not safe");
  }
  if (!params.missingClarityCanBeUncertainty) {
    reasons.push("Missing decision-space clarity cannot be safely represented as uncertainty — fallback not safe");
  }

  return {
    eligible: reasons.length === 0,
    reasons,
  };
}

export const PLAIN_LANGUAGE_WITHHOLD_MESSAGE = `This question involves considerations that cannot be fully resolved with the available information. Providing a confident answer here would require certainty that is not currently achievable. To give you something useful, I would need clearer information about the specific constraints and context. Please clarify the key constraints or decision boundaries and try again.`;

// WITHHOLD_REASON values constrained to fixed enum — no free-text user data may appear in logs.
// This prevents any user input content from leaking through the withhold internal reason path.
export const WITHHOLD_REASON_ENUM = [
  "delivery_gate_rejection",
  "ades_blocking_state",
  "contamination_detected",
  "certification_forbidden",
  "output_class_gate",
  "ethics_contract_failure",
  "quality_gate_failure",
  "missing_required_phases",
] as const;
export type WithholdReason = typeof WITHHOLD_REASON_ENUM[number];

// buildWithholdArtifact: always emits strictly plain-language content.
// The internalReason is constrained to a fixed enum — no free-text or user data may be passed.
// This prevents sensitive user input from appearing in logs through the withhold path.
export function buildWithholdArtifact(internalReason?: WithholdReason): TaggedArtifact {
  if (internalReason) {
    // Log fixed enum value only — never appended to user-facing content, no user data
    console.log(`[ADES-WITHHOLD] Withhold reason (internal): ${internalReason}`);
  }
  return tagArtifact(PLAIN_LANGUAGE_WITHHOLD_MESSAGE, "withhold_message", "ades_withhold_path");
}

export interface FinalAnswerSourceHierarchyResult {
  selectedArtifact: TaggedArtifact | null;
  selectedSource: "validated_synthesis" | "fallback_synthesis" | "withheld" | "none";
  rejectedSources: string[];
  overwritePrevented: boolean;
  auditLog: string[];
}

export function selectFinalAnswerBySourceHierarchy(params: {
  validatedSynthesisArtifact: TaggedArtifact | null;
  fallbackSynthesisArtifact: TaggedArtifact | null;
  withheldArtifact: TaggedArtifact | null;
  diagnosticArtifacts: TaggedArtifact[];
  /**
   * Optional route family. When provided, the route-family-aware
   * deliverability rule is used instead of the bare class check, so
   * `user_partial_answer` artifacts that the upstream route-family delivery
   * gate has already approved survive into hierarchy selection. Without
   * this, partial artifacts would be silently dropped here.
   */
  routeFamily?: import("./route-families").RouteFamilyId | null;
}): FinalAnswerSourceHierarchyResult {
  const auditLog: string[] = [];
  const rejectedSources: string[] = [];
  let overwritePrevented = false;
  const isDeliverableHere = (a: TaggedArtifact): boolean => {
    if (isDeliverableArtifact(a)) return true;
    if (params.routeFamily) {
      const { isDeliverableForRouteFamily } = require("./route-families") as
        typeof import("./route-families");
      return isDeliverableForRouteFamily(a.artifactClass, params.routeFamily);
    }
    return false;
  };

  if (params.diagnosticArtifacts.length > 0) {
    for (const d of params.diagnosticArtifacts) {
      rejectedSources.push(`${d.artifactClass}:${d.source}`);
      overwritePrevented = true;
    }
    auditLog.push(`final_output_overwrite_prevented: ${params.diagnosticArtifacts.length} diagnostic/non-deliverable artifacts rejected`);
  }

  if (params.validatedSynthesisArtifact && isDeliverableHere(params.validatedSynthesisArtifact)) {
    const leakCheck = checkAdesDiagnosticLeak(params.validatedSynthesisArtifact.content);
    if (!leakCheck.hasLeak) {
      auditLog.push("Selected: validated_synthesis_artifact");
      return {
        selectedArtifact: params.validatedSynthesisArtifact,
        selectedSource: "validated_synthesis",
        rejectedSources,
        overwritePrevented,
        auditLog,
      };
    } else {
      rejectedSources.push("validated_synthesis — ADES diagnostic leak");
      overwritePrevented = true;
      auditLog.push("REJECTED validated_synthesis — contains ADES diagnostic leak");
    }
  }

  if (params.fallbackSynthesisArtifact && isDeliverableArtifact(params.fallbackSynthesisArtifact)) {
    const leakCheck = checkAdesDiagnosticLeak(params.fallbackSynthesisArtifact.content);
    if (!leakCheck.hasLeak) {
      auditLog.push("Selected: fallback_synthesis_artifact");
      return {
        selectedArtifact: params.fallbackSynthesisArtifact,
        selectedSource: "fallback_synthesis",
        rejectedSources,
        overwritePrevented,
        auditLog,
      };
    } else {
      rejectedSources.push("fallback_synthesis — ADES diagnostic leak");
      overwritePrevented = true;
      auditLog.push("REJECTED fallback_synthesis — contains ADES diagnostic leak");
    }
  }

  if (params.withheldArtifact) {
    auditLog.push("Selected: withheld_artifact (safe withhold path)");
    return {
      selectedArtifact: params.withheldArtifact,
      selectedSource: "withheld",
      rejectedSources,
      overwritePrevented,
      auditLog,
    };
  }

  auditLog.push("No deliverable artifact available — returning none");
  return {
    selectedArtifact: null,
    selectedSource: "none",
    rejectedSources,
    overwritePrevented,
    auditLog,
  };
}
