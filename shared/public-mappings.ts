export const ROUTE_PROFILE_LABELS: Record<string, string> = {
  full: "Comprehensive Analysis",
  analysis: "Analysis Route",
  creative: "Creative Analysis",
  psych: "Psychological Analysis",
  express: "Express Analysis",
  custom: "Custom Route",
  decision_override: "Decision Override",
};

export function sanitizeRouteProfile(raw: string | null | undefined): string {
  if (!raw) return "Standard Analysis";
  return ROUTE_PROFILE_LABELS[raw] ?? "Standard Analysis";
}

export const DISPLAY_MODE_LABELS: Record<string, string> = {
  STANDARD: "Standard",
  DEEP: "Deep View",
  EXECUTIVE: "Executive Summary",
  COMPRESSED: "Compressed",
};

export function sanitizeDisplayMode(raw: string | null | undefined): string {
  if (!raw) return "Standard";
  return DISPLAY_MODE_LABELS[raw] ?? "Standard";
}

export function sanitizeRecoveryReason(raw: string | null | undefined): string | null {
  if (!raw) return null;
  if (/scaffold/i.test(raw)) return "Structural correction applied";
  if (/missing.*element/i.test(raw)) return "Missing input elements were supplemented";
  if (/ambig/i.test(raw)) return "Input ambiguity was resolved";
  if (/empty|blank|insufficient/i.test(raw)) return "Input was supplemented for completeness";
  if (/reclassif|type.*change|task.*type/i.test(raw)) return "Task classification was refined";
  return "Automatic correction applied";
}

export const PHASE_PUBLIC_NAMES: Record<string, string> = {
  phase_1: "Initial Observation",
  phase_2: "Pattern Recognition",
  phase_3: "Emotional Tone Calibration",
  phase_4: "Emotional Tone Calibration",
  phase_5: "Deep Pattern Scan",
  phase_6: "Theme & Motif Matching",
  phase_7: "Perspective Analysis",
  phase_8: "Fact Cross-Check",
  phase_9: "Consistency Review",
  phase_9b: "Evidence Credibility Check",
  phase_10: "Contextual Reference Mapping",
  phase_11: "In-Depth Analysis",
  phase_12: "Idea Flow Tracing",
  phase_13: "Source Evaluation",
  phase_14: "Depth & Quality Assessment",
  phase_15: "Quality Benchmarking",
  phase_15b: "Signal Combination",
  phase_16: "Validation Checks",
  phase_17: "Review Pass",
  phase_18: "Quality Assurance",
  phase_19: "Integrity Verification",
  phase_20: "Results Assembly",
  phase_21: "Final Quality Gate",
  phase_22: "Weak Point Localization",
  phase_23: "Decision Synthesis",
  phase_24: "Decision Delivery",
  psych_1: "Observation Cataloguing",
  psych_2: "Symbolic Structure Parsing",
  psych_3: "Emotional Tone Mapping",
  psych_4: "Experiential Signal Detection",
  psych_5: "Identity Layer Detection",
  psych_6: "Resonance Mapping",
  psych_7: "Readiness Assessment",
  psych_8: "Experiential Sequence Analysis",
  psych_9: "Psychological Synthesis",
  psych_10: "Profile Compilation",
};

const PHASE_PUBLIC_NAMES_DECISION: Record<string, string> = {
  phase_1: "Constraint Identification",
  phase_2: "Tradeoff Mapping",
  phase_3: "Risk Assessment",
  phase_23: "Decision Synthesis",
  phase_24: "Decision Delivery",
  phase_19: "Decision Integrity Verification",
};

export function sanitizePhaseId(phaseId: string, routeProfile?: string): string {
  if (routeProfile === "decision_override" && PHASE_PUBLIC_NAMES_DECISION[phaseId]) {
    return PHASE_PUBLIC_NAMES_DECISION[phaseId];
  }
  return PHASE_PUBLIC_NAMES[phaseId] ?? `Step ${phaseId.replace(/^phase_/, "").replace(/^psych_/, "P")}`;
}

export interface SanitizedSelfCorrectionReport {
  autoCorrected: boolean;
  correctionApplied: string | null;
  correctionChangedOutcome: boolean;
}

export function sanitizeSelfCorrectionReport(report: {
  autoCorrected: boolean;
  recoveryReason: string | null;
  inferredTaskType?: { categoryId: string; typeId: string } | null;
  recoverabilityScore?: number | null;
  missingElements?: string[];
  scaffoldGenerated?: boolean;
  scaffoldContent?: string | null;
  originalInputPreserved?: string | null;
  correctionChangedOutcome: boolean;
  executionPath?: string | null;
} | null | undefined): SanitizedSelfCorrectionReport | null {
  if (!report || !report.autoCorrected) return null;
  return {
    autoCorrected: true,
    correctionApplied: sanitizeRecoveryReason(report.recoveryReason),
    correctionChangedOutcome: report.correctionChangedOutcome,
  };
}

export function sanitizeSessionForPublic<T extends Record<string, any>>(session: T): T {
  const sanitized: Record<string, unknown> = { ...session };

  if ("routeProfile" in sanitized) {
    sanitized.routeProfile = sanitizeRouteProfile(sanitized.routeProfile as string | null | undefined);
  }

  if ("displayMode" in sanitized) {
    sanitized.displayMode = sanitizeDisplayMode(sanitized.displayMode as string | null | undefined);
  }

  if ("selfCorrectionReport" in sanitized && sanitized.selfCorrectionReport) {
    sanitized.selfCorrectionReport = sanitizeSelfCorrectionReport(sanitized.selfCorrectionReport as Parameters<typeof sanitizeSelfCorrectionReport>[0]);
  }

  const fieldsToStrip = [
    "scaffoldContent",
    "executionPath",
    "runtimeLayers",
    "phaseRoute",
    "internalExecutionDepth",
    "adaptiveIntelligence",
    "rawProtocolOutput",
    "decisionStateAudit",
    "objectiveScores",
    "tokenSummary",
    "structureBlocks",
    "comparisonGroupId",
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
    "constraintSelection",
    "decisionState",
    "adminAuditData",
    "fullSynthesizedOutput",
    "selfCorrectionDetails",
    "hardlockDiagnostics",
    "auditTrail",
    "scoringDetails",
    "engagementScore",
    "resonanceRating",
  ];
  for (const field of fieldsToStrip) {
    if (field in sanitized) {
      delete sanitized[field];
    }
  }

  const sessionRouteProfile = (session as Record<string, unknown>).routeProfile as string | undefined;
  if ("executionTrace" in sanitized && Array.isArray(sanitized.executionTrace)) {
    sanitized.executionTrace = (sanitized.executionTrace as Array<Record<string, unknown>>).map((signal) => ({
      phase: signal.phase,
      phaseName: sanitizePhaseId(signal.phaseId as string, sessionRouteProfile) || `Step ${signal.phase}`,
      pipeline: signal.pipeline,
      status: signal.status,
      started: signal.started,
      finished: signal.finished,
    }));
  }

  return sanitized as T;
}
