export interface PublicDecisionDTO {
  decision: string;
  primaryRisk: string;
  why: string;
  reversalCondition: string;
  nextAction: string;
  confidence: string;
}

export interface AdminDecisionTrace {
  selectionTrace: unknown;
  candidateConstraints: unknown[];
  discardedConstraints: unknown[];
  eliminationRounds: unknown[];
  winningCriterion: unknown;
  validatorResults: unknown;
  regenerationAttempts: unknown[];
  collapseRisk: unknown;
  stabilityResult: unknown;
  routeAuthoritySource: unknown;
  auditLog: unknown[];
  privateOutput: string;
  rawPhaseOutput: string;
  repairLog: unknown[];
  phaseOutputs: unknown[];
  overrideAuditTrail: unknown[];
  metadata: unknown;
  authority: unknown;
  stability: unknown;
  pressure: unknown;
  execution: unknown;
  monitoring: unknown;
  constraintSelection: unknown;
  decisionState: unknown;
}

export const PUBLIC_DECISION_DTO_FIELDS: readonly string[] = [
  "decision",
  "primaryRisk",
  "why",
  "reversalCondition",
  "nextAction",
  "confidence",
] as const;

export const ADMIN_ONLY_FIELDS: readonly string[] = [
  "selectionTrace",
  "candidateConstraints",
  "discardedConstraints",
  "eliminationRounds",
  "winningCriterion",
  "validatorResults",
  "regenerationAttempts",
  "collapseRisk",
  "stabilityResult",
  "routeAuthoritySource",
  "auditLogger",
  "privateOutput",
  "rawPhaseOutput",
  "repairLog",
  "phaseOutputs",
  "overrideAuditTrail",
  "metadata",
  "authority",
  "stability",
  "pressure",
  "execution",
  "monitoring",
  "constraintSelection",
  "decisionState",
  "decisionStateAudit",
  "scoringDetails",
  "engagementScore",
  "resonanceRating",
  "executionPath",
  "runtimeLayers",
  "phaseRoute",
  "internalExecutionDepth",
  "adaptiveIntelligence",
  "rawProtocolOutput",
  "objectiveScores",
  "tokenSummary",
  "structureBlocks",
  "comparisonGroupId",
  "scaffoldContent",
  "adminAuditData",
  "fullSynthesizedOutput",
  "compressionAudit",
  "selfCorrectionDetails",
  "hardlockDiagnostics",
  "auditTrail",
  "monitoringSignal",
  "mergedCapabilityDocument",
] as const;

export const ADMIN_LEAK_PATTERNS: readonly RegExp[] = [
  /["']selectionTrace["']\s*:/gi,
  /["']candidateConstraints["']\s*:/gi,
  /["']discardedConstraints["']\s*:/gi,
  /["']eliminationRounds["']\s*:/gi,
  /["']winningCriterion["']\s*:/gi,
  /["']validatorResults["']\s*:/gi,
  /["']regenerationAttempts["']\s*:/gi,
  /["']collapseRisk["']\s*:/gi,
  /["']stabilityResult["']\s*:/gi,
  /["']routeAuthoritySource["']\s*:/gi,
  /["']auditLogger["']\s*:/gi,
  /["']privateOutput["']\s*:/gi,
  /["']rawPhaseOutput["']\s*:/gi,
  /["']repairLog["']\s*:/gi,
  /["']phaseOutputs["']\s*:/gi,
  /["']overrideAuditTrail["']\s*:/gi,
  /["']decisionState["']\s*:/gi,
  /["']constraintSelection["']\s*:/gi,
  /["']decisionStateAudit["']\s*:/gi,
  /["']adminAuditData["']\s*:/gi,
  /["']fullSynthesizedOutput["']\s*:/gi,
  /["']selfCorrectionDetails["']\s*:/gi,
  /["']hardlockDiagnostics["']\s*:/gi,
  /["']compressionAudit["']\s*:/gi,
  /["']scoringDetails["']\s*:/gi,
  /["']monitoringSignal["']\s*:/gi,
  /["']adaptiveIntelligence["']\s*:/gi,
  /["']rawProtocolOutput["']\s*:/gi,
  /["']objectiveScores["']\s*:/gi,
  /["']mergedCapabilityDocument["']\s*:/gi,
  /FINAL_OUTPUT_VALIDATION_FAILED/gi,
];

export const SAFE_MONITORING_SIGNAL_VALUES = new Set([
  "stable",
  "monitoring",
  "review_recommended",
  "no_action_needed",
  "check_back_later",
  "conditions_may_change",
]);

export function isMonitoringSignalSafe(signal: string): boolean {
  return SAFE_MONITORING_SIGNAL_VALUES.has(signal.toLowerCase().trim());
}
