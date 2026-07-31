/**
 * Validation Platform — Phase B: Evidence Strength Classification
 *
 * For each governance result (PASS or FAIL), classifies evidence strength
 * based on audit log events. Sourced entirely from existing audit signals —
 * no new instrumentation required.
 *
 * HIGH   — primary synthesis path, no recovery, all invariants satisfied
 * MODERATE — recovery invoked, or publication promoted during finalization
 * LOW    — emergency path, fallback body promoted, or feature flag changed behavior
 */

// ── Audit action constants ─────────────────────────────────────────────────────

const SYNTHESIS_PASS_ACTIONS = new Set([
  "synthesis_completed",
  "synthesis_passed",
  "sharpening_applied",
]);

const RECOVERY_ACTIONS = new Set([
  "advisory_recovery_triggered",
  "publication_recovery_triggered",
  "synthesis_recovery_triggered",
  "rescue_path_promoted",
  "verified_phase_rescue_promoted",
]);

const EMERGENCY_ACTIONS = new Set([
  "emergency_output_used",
  "fallback_body_promoted",
  "emergency_contract_triggered",
  "rescue_path_promoted",
]);

const INVARIANT_VIOLATION_ACTIONS = new Set([
  "terminal_state_invariant_violated",
  "certified_failed_combination_detected",
  "publication_state_invariant",
  "forbidden_state_violation",
]);

const FEATURE_FLAG_CHANGE_ACTIONS = new Set([
  "feature_flag_changed",
  "feature_flag_override",
  "benchmark_kill_switch_activated",
]);

const DEGRADED_PHASE_ACTIONS = new Set([
  "required_phase_skipped_trust_degraded",
  "phase_degraded",
  "phase_failed",
  "hardlock_triggered",
]);

// ── Types ──────────────────────────────────────────────────────────────────────

export type EvidenceStrengthLevel = "HIGH" | "MODERATE" | "LOW";

export interface EvidenceStrengthBasis {
  primarySynthesisCompleted: boolean;
  recoveryInvoked: boolean;
  emergencyPathTriggered: boolean;
  fallbackBodyPromoted: boolean;
  featureFlagChangedBehavior: boolean;
  invariantViolationDetected: boolean;
  phaseDegradationPresent: boolean;
}

export interface EvidenceStrengthResult {
  level: EvidenceStrengthLevel;
  basis: EvidenceStrengthBasis;
  basisList: string[];
}

interface AuditLogEntry {
  action: string;
  details?: Record<string, unknown> | null;
}

// ── Classifier ────────────────────────────────────────────────────────────────

/**
 * Classifies evidence strength for a governance result based on audit log events.
 *
 * @param auditLogs - All audit log entries for the session
 * @param adaptiveIntelligence - Session AI blob (optional enrichment)
 */
export function classifyEvidenceStrength(
  auditLogs: AuditLogEntry[],
  adaptiveIntelligence?: Record<string, unknown> | null,
): EvidenceStrengthResult {
  const actions = new Set(auditLogs.map((l) => l.action));

  // ── Signal extraction ────────────────────────────────────────────────────

  const primarySynthesisCompleted =
    [...SYNTHESIS_PASS_ACTIONS].some((a) => actions.has(a)) ||
    (typeof adaptiveIntelligence?.synthesisMs === "number" &&
      adaptiveIntelligence.synthesisMs > 0 &&
      (adaptiveIntelligence.synthesisStatus === "succeeded" ||
        adaptiveIntelligence.synthesisStatus === "completed"));

  const recoveryInvoked = [...RECOVERY_ACTIONS].some((a) => actions.has(a)) ||
    adaptiveIntelligence?.advisoryRecoveryTriggered === true ||
    adaptiveIntelligence?.publicationRecoveryTriggered === true;

  const emergencyPathTriggered = [...EMERGENCY_ACTIONS].some((a) => actions.has(a)) ||
    adaptiveIntelligence?.emergencyOutputUsed === true;

  const fallbackBodyPromoted =
    actions.has("fallback_body_promoted") ||
    actions.has("emergency_output_used") ||
    adaptiveIntelligence?.fallbackBodyPromoted === true;

  const featureFlagChangedBehavior =
    [...FEATURE_FLAG_CHANGE_ACTIONS].some((a) => actions.has(a));

  const invariantViolationDetected =
    [...INVARIANT_VIOLATION_ACTIONS].some((a) => actions.has(a));

  const phaseDegradationPresent =
    [...DEGRADED_PHASE_ACTIONS].some((a) => actions.has(a));

  const basis: EvidenceStrengthBasis = {
    primarySynthesisCompleted,
    recoveryInvoked,
    emergencyPathTriggered,
    fallbackBodyPromoted,
    featureFlagChangedBehavior,
    invariantViolationDetected,
    phaseDegradationPresent,
  };

  // ── Classification ───────────────────────────────────────────────────────

  let level: EvidenceStrengthLevel;
  const basisList: string[] = [];

  if (
    emergencyPathTriggered ||
    fallbackBodyPromoted ||
    featureFlagChangedBehavior
  ) {
    level = "LOW";
    if (emergencyPathTriggered) basisList.push("emergency contract triggered or rescue path promoted");
    if (fallbackBodyPromoted) basisList.push("fallback body promoted instead of primary synthesis output");
    if (featureFlagChangedBehavior) basisList.push("feature flag or kill switch changed runtime behavior");
  } else if (
    recoveryInvoked ||
    invariantViolationDetected ||
    phaseDegradationPresent
  ) {
    level = "MODERATE";
    if (recoveryInvoked) basisList.push("recovery path invoked (advisory or publication recovery)");
    if (invariantViolationDetected) basisList.push("invariant violation detected during finalization");
    if (phaseDegradationPresent) basisList.push("one or more phases degraded or failed");
  } else if (primarySynthesisCompleted) {
    level = "HIGH";
    basisList.push("primary synthesis completed without recovery");
    basisList.push("no invariant violations detected");
    basisList.push("no emergency or fallback path triggered");
  } else {
    level = "MODERATE";
    basisList.push("synthesis completion signal absent (session may have terminated before synthesis)");
  }

  return { level, basis, basisList };
}

// ── Batch helper ─────────────────────────────────────────────────────────────

export interface SessionEvidenceInput {
  sessionId: number;
  auditLogs: AuditLogEntry[];
  adaptiveIntelligence?: Record<string, unknown> | null;
}

export interface BatchEvidenceStrengthResult {
  sessionId: number;
  result: EvidenceStrengthResult;
}

export function classifyEvidenceStrengthBatch(
  sessions: SessionEvidenceInput[],
): BatchEvidenceStrengthResult[] {
  return sessions.map((s) => ({
    sessionId: s.sessionId,
    result: classifyEvidenceStrength(s.auditLogs, s.adaptiveIntelligence),
  }));
}

// ── Distribution summary ──────────────────────────────────────────────────────

export interface EvidenceStrengthDistribution {
  high: number;
  moderate: number;
  low: number;
  total: number;
  highRate: number;
  moderateRate: number;
  lowRate: number;
}

export function summarizeEvidenceStrengthDistribution(
  results: EvidenceStrengthResult[],
): EvidenceStrengthDistribution {
  const total = results.length;
  const high = results.filter((r) => r.level === "HIGH").length;
  const moderate = results.filter((r) => r.level === "MODERATE").length;
  const low = results.filter((r) => r.level === "LOW").length;
  return {
    high,
    moderate,
    low,
    total,
    highRate: total > 0 ? high / total : 0,
    moderateRate: total > 0 ? moderate / total : 0,
    lowRate: total > 0 ? low / total : 0,
  };
}
