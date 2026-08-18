/**
 * Canonical evidence helpers for an exhausted synthesis that produced no
 * deliverable candidate.  These helpers are deliberately pure: terminal state
 * is still decided and persisted by the Canonical Publication Authority.
 */

export const NO_VIABLE_PHASE_CANDIDATES = "NO_VIABLE_PHASE_CANDIDATES" as const;
export const NO_VIABLE_TERMINALIZATION_VERSION = "1.0.0" as const;

export interface NoViableCandidateStamp {
  noUsableAnswerReason: {
    code: typeof NO_VIABLE_PHASE_CANDIDATES;
    source: string;
    recordedAt: string;
  };
  humanEvaluationRequired: true;
  humanEvaluationReason: typeof NO_VIABLE_PHASE_CANDIDATES;
  humanEvaluationRequestedAt: string;
  noViableCandidateTerminalizationVersion: typeof NO_VIABLE_TERMINALIZATION_VERSION;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" ? value as Record<string, unknown> : null;
}

export function buildNoViableCandidateStamp(
  source: string,
  nowIso = new Date().toISOString(),
): NoViableCandidateStamp {
  return {
    noUsableAnswerReason: {
      code: NO_VIABLE_PHASE_CANDIDATES,
      source,
      recordedAt: nowIso,
    },
    humanEvaluationRequired: true,
    humanEvaluationReason: NO_VIABLE_PHASE_CANDIDATES,
    humanEvaluationRequestedAt: nowIso,
    noViableCandidateTerminalizationVersion: NO_VIABLE_TERMINALIZATION_VERSION,
  };
}

export function isNoViableCandidateDeclared(aiValue: unknown): boolean {
  const ai = asRecord(aiValue) ?? {};
  const noUsable = asRecord(ai.noUsableAnswerReason);
  return (
    noUsable?.code === NO_VIABLE_PHASE_CANDIDATES ||
    ai.humanEvaluationReason === NO_VIABLE_PHASE_CANDIDATES ||
    ai.synthesisFailureClass === "no_viable_candidate" ||
    ai.noViableCandidateDeclared === true
  );
}

export function isNoViableSynthesisFailureMessage(message: string): boolean {
  const normalized = message.toLowerCase();
  return (
    normalized.includes("no viable") ||
    normalized.includes("no_viable_candidate") ||
    normalized.includes("no_viable_phase_candidates") ||
    normalized.includes("refusing to persist empty synthesizedoutput") ||
    normalized.includes("empty synthesizedoutput") ||
    normalized.includes("synth-write-noop") ||
    normalized.includes("produced no candidate") ||
    normalized.includes("candidate inventory is empty")
  );
}

export interface InferNoViableCandidateInput {
  ai: unknown;
  sessionStatus: string | null | undefined;
  synthesizedOutput: unknown;
  publicDecisionOutput: unknown;
  collectivePlanExecution: {
    status?: string | null;
    missingPhaseIds?: string[] | null;
  } | null | undefined;
  phaseExecutions: Array<{ phaseId?: string | null; status?: string | null }>;
  /**
   * Optional durable audit evidence.  Some legacy synthesis/arbitration paths
   * emitted the no-viable verdict before they persisted synthesisStatus or a
   * _synthesis execution row.  The finalization boundary may use those durable
   * audit records as a compatibility input; read-time diagnostics alone never
   * become terminal authority unless the collective ticket is fully disposed.
   */
  auditEvents?: Array<{ action?: string | null; details?: unknown }>;
}

export interface InferredNoViableCandidate {
  declared: boolean;
  inferred: boolean;
  reason: string | null;
}

/**
 * Infer the durable no-viable-candidate state only after the collective ticket
 * is fully terminally disposed and synthesis itself reached a terminal failure.
 * Total wall-clock age is intentionally irrelevant.
 */
export function inferNoViableCandidate(input: InferNoViableCandidateInput): InferredNoViableCandidate {
  const declared = isNoViableCandidateDeclared(input.ai);
  if (declared) return { declared: true, inferred: false, reason: "persisted_no_viable_candidate" };

  const ai = asRecord(input.ai) ?? {};
  const synth = typeof input.synthesizedOutput === "string" ? input.synthesizedOutput.trim() : "";
  const pdo = typeof input.publicDecisionOutput === "string" ? input.publicDecisionOutput.trim() : "";
  const hasPublicBody = synth.length >= 50 || pdo.length >= 50;
  if (hasPublicBody) return { declared: false, inferred: false, reason: null };

  const plan = input.collectivePlanExecution;
  const noMissing = Array.isArray(plan?.missingPhaseIds) && plan!.missingPhaseIds!.length === 0;
  const planTerminallyDisposed = noMissing && (
    plan?.status === "complete" ||
    plan?.status === "partial_phase_failure" ||
    plan?.status === "partial_infra_abort"
  );
  if (!planTerminallyDisposed) return { declared: false, inferred: false, reason: null };

  const auditNoViable = (input.auditEvents ?? []).some((event) => {
    const action = String(event.action ?? "");
    // Only server-side synthesis/finalization receipts are terminal evidence.
    // Read-time arbitration metadata is diagnostic and MUST
    // never become publication authority merely because clients poll.
    return (
      action === "synthesis_not_started_no_viable_candidates" ||
      action === "no_viable_candidate_declared" ||
      action === "no_viable_candidate_terminalization_failed" ||
      action === "no_viable_candidate_terminalized"
    );
  });
  const synthesisTerminalFailure =
    auditNoViable || ai.synthesisFailureClass === "no_viable_candidate";

  if (!synthesisTerminalFailure) return { declared: false, inferred: false, reason: null };
  if (!["in_progress", "finalizing", "completed_with_errors", "failed", "knowledge_gap"].includes(String(input.sessionStatus ?? ""))) {
    return { declared: false, inferred: false, reason: null };
  }

  return {
    declared: false,
    inferred: true,
    reason: auditNoViable
      ? "collective_plan_disposed_audit_declared_no_viable_candidate"
      : "collective_plan_disposed_synthesis_terminal_no_public_candidate",
  };
}
