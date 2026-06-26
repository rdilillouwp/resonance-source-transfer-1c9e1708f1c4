/**
 * Validation Platform — Phase B: Decision Trace Completeness
 *
 * Checks for presence of five explanation types in the session's output
 * bundle and audit log. Reports as binary per field and an aggregate score.
 *
 * This measures inspectability of the runtime's decisions — whether an
 * engineer reading the session can understand WHY it produced the result it did.
 *
 * Five dimensions:
 *   1. Route explanation — can we see why this route family was chosen?
 *   2. Publication explanation — can we see why this publication state was assigned?
 *   3. Recovery explanation — was recovery taken, and if so, why?
 *   4. Evidence explanation — what evidence was used to reach the conclusion?
 *   5. Confidence explanation — how certain is the output, and why?
 *
 * Named "Decision Trace Completeness" — not "Explainability" — to avoid
 * AI research connotation.
 */

// ── Audit action constants ────────────────────────────────────────────────────

const ROUTE_EXPLANATION_ACTIONS = new Set([
  "governor_classification",
  "route_family_locked",
  "route_family_resolved",
  "route_lock_applied",
  "routing_observability_trace",
]);

const PUBLICATION_EXPLANATION_ACTIONS = new Set([
  "publication_state_resolved",
  "publication_state_transition",
  "canonical_publication_decision",
  "finalization_gate_result",
  "terminal_outcome_persisted",
]);

const RECOVERY_EXPLANATION_ACTIONS = new Set([
  "advisory_recovery_triggered",
  "publication_recovery_triggered",
  "synthesis_recovery_triggered",
  "rescue_path_promoted",
  "verified_phase_rescue_promoted",
  "rescue_path_manifest",
]);

const EVIDENCE_EXPLANATION_ACTIONS = new Set([
  "ecpe_pipeline_passed",
  "ecpe_pipeline_failed",
  "evidence_collected",
  "phase_passed",
  "finalization_gate_result",
]);

const CONFIDENCE_EXPLANATION_ACTIONS = new Set([
  "confidence_expression_evaluated",
  "uncertainty_map_computed",
  "cognitive_modeling_completed",
  "quality_gate_result",
  "output_integrity_gate_result",
]);

// ── Types ──────────────────────────────────────────────────────────────────────

export interface DecisionTraceFields {
  routeExplanationPresent: boolean;
  publicationExplanationPresent: boolean;
  recoveryExplanationPresent: boolean;
  evidenceExplanationPresent: boolean;
  confidenceExplanationPresent: boolean;
}

export interface DecisionTraceCompletenessResult {
  fields: DecisionTraceFields;
  /** Number of explanation types present (0–5) */
  presentCount: number;
  /** Aggregate completeness score: presentCount / 5 (0.0–1.0) */
  completenessScore: number;
  /** Human-readable completeness tier */
  completenessTier: "complete" | "mostly_complete" | "partial" | "minimal";
  /** Which fields are missing (empty if all present) */
  missingFields: Array<keyof DecisionTraceFields>;
}

interface AuditLogEntry {
  action: string;
  details?: Record<string, unknown> | null;
}

// ── Extractor ─────────────────────────────────────────────────────────────────

/**
 * Computes Decision Trace Completeness for a session.
 *
 * @param auditLogs - All audit log entries for the session
 * @param adaptiveIntelligence - Session AI blob for additional signal extraction
 * @param outputBundle - Synthesized output / final answer (for text-based checks)
 */
export function computeDecisionTraceCompleteness(
  auditLogs: AuditLogEntry[],
  adaptiveIntelligence?: Record<string, unknown> | null,
  outputBundle?: string | null,
): DecisionTraceCompletenessResult {
  const actions = auditLogs.map((l) => l.action);
  const actionSet = new Set(actions);

  // ── 1. Route explanation ────────────────────────────────────────────────

  const routeExplanationPresent =
    [...ROUTE_EXPLANATION_ACTIONS].some((a) => actionSet.has(a)) ||
    typeof adaptiveIntelligence?.lockedRouteFamily === "string" ||
    typeof adaptiveIntelligence?.routeProfile === "string" ||
    typeof adaptiveIntelligence?.routeFamily === "string";

  // ── 2. Publication explanation ──────────────────────────────────────────

  const publicationExplanationPresent =
    [...PUBLICATION_EXPLANATION_ACTIONS].some((a) => actionSet.has(a)) ||
    typeof adaptiveIntelligence?.publicationReasonCode === "string" ||
    (adaptiveIntelligence?.terminalOutcome !== null &&
      adaptiveIntelligence?.terminalOutcome !== undefined);

  // ── 3. Recovery explanation ─────────────────────────────────────────────

  const recoveryTaken =
    [...RECOVERY_EXPLANATION_ACTIONS].some((a) => actionSet.has(a)) ||
    adaptiveIntelligence?.advisoryRecoveryTriggered === true ||
    adaptiveIntelligence?.publicationRecoveryTriggered === true;

  // Recovery explanation is present when:
  // - Recovery was NOT taken (trivially satisfied — no recovery to explain)
  // - Recovery WAS taken AND we have an audit event documenting why
  const recoveryExplanationPresent =
    !recoveryTaken ||
    [...RECOVERY_EXPLANATION_ACTIONS].some((a) => actionSet.has(a));

  // ── 4. Evidence explanation ─────────────────────────────────────────────

  const evidenceExplanationPresent =
    [...EVIDENCE_EXPLANATION_ACTIONS].some((a) => actionSet.has(a)) ||
    (Array.isArray(adaptiveIntelligence?.executionCoverage) ||
      (typeof adaptiveIntelligence?.executionCoverage === "object" &&
        adaptiveIntelligence?.executionCoverage !== null)) ||
    hasPhasePassedEntries(auditLogs);

  // ── 5. Confidence explanation ───────────────────────────────────────────

  const confidenceExplanationPresent =
    [...CONFIDENCE_EXPLANATION_ACTIONS].some((a) => actionSet.has(a)) ||
    typeof adaptiveIntelligence?.overallCertaintyScore === "number" ||
    hasConfidenceLanguageInOutput(outputBundle ?? null);

  // ── Aggregate ───────────────────────────────────────────────────────────

  const fields: DecisionTraceFields = {
    routeExplanationPresent,
    publicationExplanationPresent,
    recoveryExplanationPresent,
    evidenceExplanationPresent,
    confidenceExplanationPresent,
  };

  const presentCount = Object.values(fields).filter(Boolean).length;
  const completenessScore = presentCount / 5;

  const completenessTier: DecisionTraceCompletenessResult["completenessTier"] =
    presentCount === 5
      ? "complete"
      : presentCount >= 4
        ? "mostly_complete"
        : presentCount >= 2
          ? "partial"
          : "minimal";

  const missingFields = (
    Object.entries(fields) as Array<[keyof DecisionTraceFields, boolean]>
  )
    .filter(([, v]) => !v)
    .map(([k]) => k);

  return {
    fields,
    presentCount,
    completenessScore,
    completenessTier,
    missingFields,
  };
}

// ── Internal helpers ──────────────────────────────────────────────────────────

function hasPhasePassedEntries(auditLogs: AuditLogEntry[]): boolean {
  return auditLogs.some(
    (l) => l.action === "phase_passed" && l.details?.phaseId,
  );
}

const CONFIDENCE_LANGUAGE_PATTERNS = [
  /\b(confident|uncertain|likely|probable|possible|evidence suggests|data indicates|based on|given that)\b/i,
  /\b(high confidence|low confidence|moderate confidence|calibrated|hedg)\b/i,
  /\b(\d+%\s+(certain|confident|likely|probability))/i,
  /\b(cannot determine|insufficient evidence|unclear|ambiguous)\b/i,
];

function hasConfidenceLanguageInOutput(output: string | null): boolean {
  if (!output || output.length === 0) return false;
  const sample = output.slice(0, 3000);
  return CONFIDENCE_LANGUAGE_PATTERNS.some((p) => p.test(sample));
}

// ── Batch helper ──────────────────────────────────────────────────────────────

export interface SessionTraceInput {
  sessionId: number;
  auditLogs: AuditLogEntry[];
  adaptiveIntelligence?: Record<string, unknown> | null;
  output?: string | null;
}

export interface BatchDecisionTraceResult {
  sessionId: number;
  result: DecisionTraceCompletenessResult;
}

export function computeDecisionTraceCompletenessBatch(
  sessions: SessionTraceInput[],
): BatchDecisionTraceResult[] {
  return sessions.map((s) => ({
    sessionId: s.sessionId,
    result: computeDecisionTraceCompleteness(
      s.auditLogs,
      s.adaptiveIntelligence,
      s.output,
    ),
  }));
}

// ── Distribution summary ──────────────────────────────────────────────────────

export interface DecisionTraceDistribution {
  complete: number;
  mostly_complete: number;
  partial: number;
  minimal: number;
  total: number;
  averageCompletenessScore: number;
  fieldPresenceRates: Record<keyof DecisionTraceFields, number>;
}

export function summarizeDecisionTraceDistribution(
  results: DecisionTraceCompletenessResult[],
): DecisionTraceDistribution {
  const total = results.length;
  if (total === 0) {
    return {
      complete: 0,
      mostly_complete: 0,
      partial: 0,
      minimal: 0,
      total: 0,
      averageCompletenessScore: 0,
      fieldPresenceRates: {
        routeExplanationPresent: 0,
        publicationExplanationPresent: 0,
        recoveryExplanationPresent: 0,
        evidenceExplanationPresent: 0,
        confidenceExplanationPresent: 0,
      },
    };
  }

  const tierCounts = { complete: 0, mostly_complete: 0, partial: 0, minimal: 0 };
  let scoreSum = 0;
  const fieldCounts: Record<keyof DecisionTraceFields, number> = {
    routeExplanationPresent: 0,
    publicationExplanationPresent: 0,
    recoveryExplanationPresent: 0,
    evidenceExplanationPresent: 0,
    confidenceExplanationPresent: 0,
  };

  for (const r of results) {
    tierCounts[r.completenessTier]++;
    scoreSum += r.completenessScore;
    for (const field of Object.keys(fieldCounts) as Array<keyof DecisionTraceFields>) {
      if (r.fields[field]) fieldCounts[field]++;
    }
  }

  const fieldPresenceRates = {} as Record<keyof DecisionTraceFields, number>;
  for (const field of Object.keys(fieldCounts) as Array<keyof DecisionTraceFields>) {
    fieldPresenceRates[field] = fieldCounts[field] / total;
  }

  return {
    ...tierCounts,
    total,
    averageCompletenessScore: scoreSum / total,
    fieldPresenceRates,
  };
}
