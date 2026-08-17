import type { NarrationEntry } from "./canonical-types";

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
  phase_1: "Input Cataloguing",
  phase_2: "Signal Decomposition",
  phase_3: "Sentiment Calibration",
  phase_4: "Compliance Assessment",
  phase_5: "Recursive Validation",
  phase_6: "Hierarchy Construction",
  phase_7: "Output Construction",
  phase_8: "Platform Verification",
  phase_9: "Consistency Review",
  phase_9b: "Evidence Credibility Check",
  phase_10: "Contextual Reference Mapping",
  phase_11: "In-Depth Analysis",
  phase_12: "Flow Tracing",
  phase_13: "Source Evaluation",
  phase_14: "Depth & Quality Assessment",
  phase_15: "Quality Benchmarking",
  phase_15b: "Signal Synthesis",
  phase_16: "Variant Validation",
  phase_17: "Constraint Boundary Review",
  phase_18: "Quality Assurance",
  phase_19: "Integrity Verification",
  phase_20: "Results Assembly",
  phase_21: "Final Quality Gate",
  phase_22: "Boundary Localization",
  phase_23: "Signal Extraction",
  phase_24: "Output Delivery",
  psych_1: "Input Cataloguing",
  psych_2: "Signal Decomposition",
  psych_3: "Sentiment Mapping",
  psych_4: "Causal Signal Detection",
  psych_5: "Hierarchy Layer Detection",
  psych_6: "Pattern Alignment Mapping",
  psych_7: "Actionability Assessment",
  psych_8: "Causal Sequence Analysis",
  psych_9: "Compatibility Mapping",
  psych_10: "Integration & Synthesis",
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

// Internal identifiers/markers that should never appear in user-facing summaries.
// We replace them with neutral phrasing so producer phrasing cannot accidentally
// leak run-IDs, internal phase codes, file paths, or stack frames.
const INTERNAL_LEAK_PATTERNS: Array<{ re: RegExp; replacement: string }> = [
  { re: /run[_-]?id\s*[:=]\s*[\w-]+/gi, replacement: "run id [redacted]" },
  { re: /session[_-]?id\s*[:=]\s*\d+/gi, replacement: "session [redacted]" },
  { re: /\b[a-f0-9]{32,}\b/gi, replacement: "[hash]" },
  { re: /\bP\d{2,}_[A-Z_]+\b/g, replacement: "internal phase" },
  { re: /(\/[\w.-]+){2,}\.[a-z]{1,4}/g, replacement: "[file]" },
  { re: /\bat\s+\w+\s+\([^)]+:\d+:\d+\)/g, replacement: "[stack]" },
];

function sanitizeSummary(s: string): string {
  let out = typeof s === "string" ? s : "";
  for (const { re, replacement } of INTERNAL_LEAK_PATTERNS) {
    out = out.replace(re, replacement);
  }
  out = out.replace(/\s+/g, " ").trim();
  if (out.length > 280) out = out.slice(0, 280) + "…";
  return out;
}

function sanitizeEvidence(items: string[] | null | undefined): string[] | null {
  if (!Array.isArray(items)) return null;
  const cleaned = items
    .filter((x): x is string => typeof x === "string")
    .map((x) => sanitizeSummary(x))
    .filter((x) => x.length > 0)
    .slice(0, 5);
  return cleaned.length > 0 ? cleaned : null;
}

export function sanitizeNarrationEntries(
  entries: NarrationEntry[] | null | undefined,
  sessionRouteProfile?: string | null,
): NarrationEntry[] {
  if (!Array.isArray(entries)) return [];
  return entries.map((e) => ({
    id: e.id,
    kind: e.kind,
    phase: e.phase ? sanitizePhaseId(e.phase, sessionRouteProfile || undefined) : null,
    summary: sanitizeSummary(e.summary),
    detail: null,
    timestamp: e.timestamp,
    evidence: sanitizeEvidence(e.evidence),
    count: typeof e.count === "number" && Number.isFinite(e.count) ? e.count : null,
  }));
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
    "mergedCapabilityDocument",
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

// Task #757 — public mapping for synthesis substeps. Step IDs used internally
// are mapped to user-safe display names and summary templates so that no
// internal layer/phase names ever leak via the live progress UI.
export interface SynthesisStepDescriptor {
  name: string;
  defaultSummary?: string;
  /** Generate a sanitized summary from a structured payload. */
  buildSummary?: (input: { count?: number; total?: number; verdict?: string; detail?: string }) => string;
}

const SYNTHESIS_STEP_MAPPINGS: Record<string, SynthesisStepDescriptor> = {
  // Synthesis ladder
  synth_primary: { name: "Compiling primary draft" },
  synth_retry: { name: "Retrying with alternate path" },
  synth_reduced: { name: "Trying reduced-context synthesis" },
  synth_fallback: { name: "Recovering from intermediate analyses" },
  synth_failsafe: { name: "Assembling failsafe answer" },
  // Intent guard substeps
  intent_check: { name: "Verifying intent coverage" },
  scan_layer: {
    name: "Scanning for contradictions and domain drift",
    buildSummary: ({ count, total }) =>
      typeof count === "number" && typeof total === "number"
        ? `Reviewed ${count} of ${total} checks`
        : "No issues detected",
  },
  quality_guards: { name: "Running quality guards" },
  canonical_check: { name: "Validating answer structure" },
  language_sharpening: { name: "Sharpening final language" },
  // Outer decision stack progress (parent of the four phase substeps)
  decision_stack: {
    name: "Evaluating decision integrity",
    buildSummary: ({ count, total }) =>
      typeof count === "number" && typeof total === "number"
        ? `${count} of ${total} decision checks complete`
        : "Decision checks complete",
  },
  // Decision-stack substeps
  decision_stability: {
    name: "Testing decision stability",
    buildSummary: ({ verdict }) => verdict ? `Stability verdict: ${verdict}` : "Stability check complete",
  },
  decision_pressure: {
    name: "Pressure-testing the decision",
    buildSummary: ({ verdict }) => verdict ? `Pressure verdict: ${verdict}` : "Pressure check complete",
  },
  decision_commitment: {
    name: "Binding decision to concrete actions",
    buildSummary: () => "Action plan ready",
  },
  decision_monitoring: {
    name: "Building monitoring plan",
    buildSummary: () => "Monitoring plan ready",
  },
};

/** Returns the public-safe display name for a synthesis step id. Falls back to a generic label. */
export function sanitizeSynthesisStepName(stepId: string): string {
  return SYNTHESIS_STEP_MAPPINGS[stepId]?.name ?? "Working on the answer";
}

/** Returns the descriptor for a step id (or undefined). */
export function getSynthesisStepDescriptor(stepId: string): SynthesisStepDescriptor | undefined {
  return SYNTHESIS_STEP_MAPPINGS[stepId];
}

/** Sanitize an arbitrary summary string: drop internal-looking tokens, cap length. */
export function sanitizeSynthesisStepSummary(input: string | undefined | null): string | undefined {
  if (!input) return undefined;
  let s = String(input);
  // Strip any token that looks like an internal layer/phase identifier
  s = s.replace(/\b(?:phase|layer|pipeline|protocol)\s*[:#]?\s*\w+/gi, "");
  s = s.replace(/\b[A-Z][A-Z0-9_]{3,}\b/g, "").trim();
  s = s.replace(/\s{2,}/g, " ").trim();
  return s.length > 0 ? s.slice(0, 200) : undefined;
}
