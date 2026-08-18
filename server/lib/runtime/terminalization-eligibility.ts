// ═══════════════════════════════════════════════════════════════════════════
// TERMINALIZATION ELIGIBILITY AUTHORITY — Task #2445
//
// Single shared gate that every terminal path must consult before committing
// a session to a final (failed/withheld) state. The gate prevents:
//
//   1. Premature termination when execution is unsettled (planned phases still
//      have no terminal disposition): phases that are queued or running must
//      resolve before the hard phase gate may fire.
//
//   2. Silent failure when synthesis was required but never attempted, despite
//      eligible artifacts being present. This is the car-02 class of bug:
//      17/18 phases passed, one phase still unsettled, synthesis never ran,
//      yet the session was written as failed:NO_APPLICABLE_PUBLICATION_PATH.
//
// CONTRACT
// ────────
//   • All terminal paths that would write failed/withheld MUST call
//     evaluateTerminalizationEligibility first.
//   • eligible=false, action="defer"             → wait; do not persist state.
//   • eligible=false, action="schedule_synthesis" → trigger synthesis first.
//   • eligible=false, action="invariant_failure"  → emit and investigate.
//   • eligible=true, action="proceed"             → may proceed to terminalize.
//
// INVARIANTS
// ──────────
//   I-1  A session MUST NOT be written to a terminal state while any planned
//        phase still has no terminal audit-log disposition.
//   I-2  A session MUST NOT be written to failed while synthesis is in progress
//        (synthesisState === "scheduled" | "running").
//   I-3  Eligible artifacts + synthesisRequired + synthesisState not_scheduled
//        MUST trigger synthesis before terminalizing as failed.
//   I-4  Legitimate blockers (user cancel, hard safety, provider exhausted,
//        synthesis irrecoverably failed/cancelled) may bypass I-1 through I-3.
// ═══════════════════════════════════════════════════════════════════════════

export const TERMINALIZATION_ELIGIBILITY_VERSION = "1.0.0";

export type DurablePhaseDisposition =
  | "passed"
  | "degraded"
  | "timed_out"
  | "failed"
  | "blocked"
  | "skipped"
  | "inapplicable"
  | "cancelled";

export interface PhaseDispositionEvidenceLike {
  id?: number;
  planId: string;
  planRevision: number;
  routeExecutionGeneration: number;
  phaseId: string;
  disposition: string;
  isCanonical?: boolean;
  attemptOrdinal?: number;
}

export interface PhaseSettlementScope {
  planId: string;
  planRevision: number;
  routeExecutionGeneration: number;
  plannedPhaseIds: readonly string[];
}

export interface PlannedPhaseInapplicabilityLike {
  phaseId: string;
  eligibility?: "required" | "optional" | "inapplicable" | string;
  prerequisitePhaseIds?: readonly string[];
}

export interface LegacyPhaseEvidenceScopeHint {
  planId?: unknown;
  planRevision?: unknown;
  routeExecutionGeneration?: unknown;
}

/**
 * Decide whether a pre-ledger phase receipt can be imported into a scoped
 * disposition ledger without laundering evidence from an older route run.
 *
 * Fully scoped evidence must match all three current coordinates exactly.
 * Unscoped or partially scoped legacy evidence is accepted only for the
 * original generation-zero, revision-one plan. Once either coordinate moves,
 * absence stays absence unless the evidence itself carries the exact scope.
 */
export function legacyPhaseEvidenceMatchesScope(
  current: Pick<PhaseSettlementScope, "planId" | "planRevision" | "routeExecutionGeneration">,
  hint: LegacyPhaseEvidenceScopeHint | null | undefined,
): boolean {
  const hintedPlanId = typeof hint?.planId === "string" && hint.planId.trim().length > 0
    ? hint.planId.trim()
    : null;
  const hintedPlanRevision = typeof hint?.planRevision === "number" && Number.isInteger(hint.planRevision)
    ? hint.planRevision
    : null;
  const hintedGeneration = typeof hint?.routeExecutionGeneration === "number" && Number.isInteger(hint.routeExecutionGeneration)
    ? hint.routeExecutionGeneration
    : null;

  if (hintedPlanId !== null && hintedPlanId !== current.planId) return false;
  if (hintedPlanRevision !== null && hintedPlanRevision !== current.planRevision) return false;
  if (hintedGeneration !== null && hintedGeneration !== current.routeExecutionGeneration) return false;

  if (hintedPlanId !== null && hintedPlanRevision !== null && hintedGeneration !== null) {
    return true;
  }
  return current.planRevision === 1 && current.routeExecutionGeneration === 0;
}

/**
 * Derive the complete inapplicable closure of a sealed execution plan.
 *
 * A directly inapplicable phase seeds the closure. A descendant joins only
 * when it declares at least one prerequisite and every declared prerequisite
 * is already in the closure. The loop runs to a fixed point so an arbitrarily
 * deep prerequisite chain is durably settled instead of leaving silent
 * descendants behind. Unknown/missing prerequisites remain conservatively
 * reachable and therefore cannot be converted from absence into a receipt.
 */
export function derivePlanInapplicablePhaseIds(
  plannedPhases: readonly PlannedPhaseInapplicabilityLike[],
): ReadonlySet<string> {
  const normalized = plannedPhases
    .map((phase) => ({
      ...phase,
      phaseId: phase.phaseId.trim(),
      prerequisitePhaseIds: (phase.prerequisitePhaseIds ?? [])
        .map((phaseId) => phaseId.trim())
        .filter(Boolean),
    }))
    .filter((phase) => phase.phaseId.length > 0);
  const inapplicablePhaseIds = new Set(
    normalized
      .filter((phase) => phase.eligibility === "inapplicable")
      .map((phase) => phase.phaseId),
  );

  let expanded = true;
  while (expanded) {
    expanded = false;
    for (const phase of normalized) {
      if (
        inapplicablePhaseIds.has(phase.phaseId) ||
        phase.prerequisitePhaseIds.length === 0 ||
        !phase.prerequisitePhaseIds.every((phaseId) => inapplicablePhaseIds.has(phaseId))
      ) {
        continue;
      }
      inapplicablePhaseIds.add(phase.phaseId);
      expanded = true;
    }
  }

  return inapplicablePhaseIds;
}

export type PhaseSettlementDecision =
  | {
      status: "READY";
      plannedPhaseCount: number;
      terminalPhaseCount: number;
      completedPhaseCount: number;
      terminalPhaseIds: string[];
      completedPhaseIds: string[];
      failedPhaseIds: string[];
      blockedPhaseIds: string[];
    }
  | {
      status: "DEFERRED";
      reason: "UNSETTLED_PHASES" | "CONFLICTING_CANONICAL_DISPOSITIONS";
      plannedPhaseCount: number;
      terminalPhaseCount: number;
      completedPhaseCount: number;
      terminalPhaseIds: string[];
      completedPhaseIds: string[];
      unsettledPhaseIds: string[];
      conflictingPhaseIds: string[];
      /** The live scheduler owns an ordinary retry while workers are active. */
      retryOwner: "phase_execution_scheduler";
      /** A durable sweep owns repair when the same fingerprint stops moving. */
      reconciliationOwner: "phase_disposition_reconciler";
      retryAfterMs: number;
    };

const DURABLE_PHASE_DISPOSITIONS: ReadonlySet<string> = new Set([
  "passed", "degraded", "timed_out", "failed", "blocked",
  "skipped", "inapplicable", "cancelled",
]);

const COMPLETED_PHASE_DISPOSITIONS: ReadonlySet<DurablePhaseDisposition> = new Set([
  "passed", "degraded", "timed_out", "skipped", "inapplicable",
]);

/**
 * Compute exact plan settlement from the durable ledger.
 *
 * Rows from a stale plan revision or route generation are ignored by design.
 * Absence is never inferred from audit logs, and a planned phase without one
 * canonical in-scope row remains explicitly unsettled.  This preserves the
 * truthful 24/33 denominator that the former latest-1000 audit window reduced
 * incorrectly to 24/24.
 */
export function derivePhaseSettlementDecision(
  scope: PhaseSettlementScope,
  rows: readonly PhaseDispositionEvidenceLike[],
): PhaseSettlementDecision {
  const plannedPhaseIds = [...new Set(scope.plannedPhaseIds.filter((id) => id && id !== "_synthesis"))];
  const plannedSet = new Set(plannedPhaseIds);
  const byPhase = new Map<string, PhaseDispositionEvidenceLike[]>();

  for (const row of rows) {
    if (
      row.planId !== scope.planId ||
      row.planRevision !== scope.planRevision ||
      row.routeExecutionGeneration !== scope.routeExecutionGeneration ||
      row.isCanonical === false ||
      !plannedSet.has(row.phaseId) ||
      !DURABLE_PHASE_DISPOSITIONS.has(row.disposition)
    ) {
      continue;
    }
    const existing = byPhase.get(row.phaseId);
    if (existing) existing.push(row);
    else byPhase.set(row.phaseId, [row]);
  }

  const terminalPhaseIds: string[] = [];
  const completedPhaseIds: string[] = [];
  const failedPhaseIds: string[] = [];
  const blockedPhaseIds: string[] = [];
  const unsettledPhaseIds: string[] = [];
  const conflictingPhaseIds: string[] = [];

  for (const phaseId of plannedPhaseIds) {
    const receipts = byPhase.get(phaseId) ?? [];
    if (receipts.length === 0) {
      unsettledPhaseIds.push(phaseId);
      continue;
    }
    if (receipts.length > 1) {
      conflictingPhaseIds.push(phaseId);
      continue;
    }
    const disposition = receipts[0].disposition as DurablePhaseDisposition;
    terminalPhaseIds.push(phaseId);
    if (COMPLETED_PHASE_DISPOSITIONS.has(disposition)) completedPhaseIds.push(phaseId);
    if (disposition === "failed" || disposition === "cancelled") failedPhaseIds.push(phaseId);
    if (disposition === "blocked") blockedPhaseIds.push(phaseId);
  }

  if (unsettledPhaseIds.length > 0 || conflictingPhaseIds.length > 0) {
    return {
      status: "DEFERRED",
      reason: conflictingPhaseIds.length > 0
        ? "CONFLICTING_CANONICAL_DISPOSITIONS"
        : "UNSETTLED_PHASES",
      plannedPhaseCount: plannedPhaseIds.length,
      terminalPhaseCount: terminalPhaseIds.length,
      completedPhaseCount: completedPhaseIds.length,
      terminalPhaseIds,
      completedPhaseIds,
      unsettledPhaseIds,
      conflictingPhaseIds,
      retryOwner: "phase_execution_scheduler",
      reconciliationOwner: "phase_disposition_reconciler",
      retryAfterMs: 1_000,
    };
  }

  return {
    status: "READY",
    plannedPhaseCount: plannedPhaseIds.length,
    terminalPhaseCount: terminalPhaseIds.length,
    completedPhaseCount: completedPhaseIds.length,
    terminalPhaseIds,
    completedPhaseIds,
    failedPhaseIds,
    blockedPhaseIds,
  };
}

/**
 * Hard age threshold after which a zero-eligible-artifact session may be
 * force-closed by the watchdog via the canonical persistence path.
 *
 * Matches the 3× multiplier used by finalizationStallSweep
 * (WATCHDOG_STUCK_THRESHOLD_MS * 3, default stuckThresholdMs = 240 s → 720 s).
 * Kept local so evaluateTerminalizationEligibility remains a pure, import-free
 * function with no server-config dependency.
 */
export const ZERO_ARTIFACT_HARD_CUTOFF_MS = 720_000; // 12 minutes

// ── Synthesis state ───────────────────────────────────────────────────────────

/**
 * Explicit synthesis state for the current execution run.
 * Must be stamped by the synthesis subsystem before CPA runs —
 * never inferred from candidate source strings or synthesized output presence.
 */
export type SynthesisState =
  | "not_required"   // route does not require synthesis (direct phase delivery)
  | "not_scheduled"  // route requires synthesis; synthesis has not been enqueued
  | "scheduled"      // synthesis task enqueued; not yet running
  | "running"        // synthesis LLM call in progress
  | "completed"      // synthesis call completed (output may have been discarded by gates)
  | "failed"         // synthesis call returned a non-recoverable error
  | "cancelled";     // synthesis was explicitly cancelled (e.g. user disconnect)

// ── Rejected artifact record ──────────────────────────────────────────────────

export interface RejectedArtifact {
  artifactId: string;
  phaseId: string;
  phaseAttemptId: string | null;
  reason: string;
}

// ── Evidence ──────────────────────────────────────────────────────────────────

/**
 * Evidence assembled by the terminal path before calling the eligibility gate.
 * All fields are required except executionRunId which is for audit correlation.
 */
export interface TerminalizationEligibilityEvidence {
  sessionId: number;
  /**
   * Opaque identifier for the current finalization invocation,
   * used for correlating eligibility evaluations in audit logs.
   */
  executionRunId?: string | null;
  /**
   * Phase IDs that the execution plan scheduled as reachable.
   * Derived from executionPlan.phaseEligibility.
   */
  reachablePlannedPhaseIds: string[];
  /**
   * Phase IDs that have a terminal audit-log disposition
   * (phase_passed, phase_failed, phase_skipped, phase_inapplicable, cascade_blocked).
   */
  terminalPhaseIds: string[];
  /**
   * Planned phases with no terminal disposition yet.
   * I-1 requires this to be empty before terminalizing.
   */
  unsettledPhaseIds: string[];
  /**
   * Artifact IDs from the candidate inventory that are delivery-eligible.
   * An empty list means no deliverable artifact exists for this session.
   */
  canonicalEligibleArtifactIds: string[];
  /**
   * All artifacts that were rejected, with reasons.
   * Used to distinguish "synthesis ran + output rejected" from "synthesis never ran".
   */
  rejectedArtifacts: RejectedArtifact[];
  /**
   * True when the session's route family requires synthesis to produce
   * a deliverable final answer (i.e., a direct phase output is not sufficient).
   */
  synthesisRequired: boolean;
  /**
   * Explicit synthesis state. Must be stamped by synthesizeFinalAnswer /
   * persist-terminal-outcome — NEVER inferred from candidate source strings.
   */
  synthesisState: SynthesisState;
  /** True when the primary AI provider could not be reached. */
  providerExhausted: boolean;
  /** True when the user explicitly cancelled the session. */
  userCancelled: boolean;
  /** True when a hard safety enforcement gate fired. */
  hardSafetyBlocked: boolean;
  /** Durable synthesis-arbitration verdict: no safe public candidate exists. */
  noViableCandidateDeclared?: boolean;
  /** Human review is required, but the execution session must still terminalize. */
  humanEvaluationRequired?: boolean;
  /** Machine-readable reason for the human-review terminal outcome. */
  humanEvaluationReason?: string | null;
  /**
   * True when the session has been conclusively identified as a genuine
   * knowledge gap (no information available to answer the query, not a
   * provider or synthesis failure). This is a legitimate terminal blocker
   * that permits immediate failed/knowledge_gap termalization.
   */
  knowledgeGapSession?: boolean;
  /**
   * When true, skip artifact-related steps (4, 5a, 5b, 5c) and return
   * eligible after steps 1–3 pass. Use from contexts where artifact
   * selection has not yet run (e.g. phase-controller barrier).
   * Default: false.
   */
  phaseSettlementOnly?: boolean;
  /**
   * Task #2505 — when provided, enables the hard-cutoff force-close path at
   * step 5c.  A session whose creation time is more than
   * ZERO_ARTIFACT_HARD_CUTOFF_MS ago and that has zero eligible artifacts
   * returns forceClose:true instead of the plain "defer" result, so the
   * watchdog can terminate it via the canonical path rather than looping
   * indefinitely.  Omit at call sites that do not have session age readily
   * available — they are not on the watchdog hot path and the plain defer
   * behavior is correct for them.
   */
  sessionCreatedAt?: Date;
}

// ── Result ────────────────────────────────────────────────────────────────────

export type TerminalizationAction =
  | "proceed"            // eligible: proceed to terminalize
  | "defer"              // not yet eligible: wait for execution to settle
  | "schedule_synthesis" // synthesis should be triggered before terminalizing
  | "invariant_failure"; // evidence is logically inconsistent; must not terminalize

export interface TerminalizationEligibilityResult {
  eligible: boolean;
  action: TerminalizationAction;
  reason: string;
  blockerType?: string;
  details?: Record<string, unknown>;
  /**
   * Task #2505 — when true, the session is past the hard watchdog cutoff and
   * has zero eligible artifacts with no explicit terminal blocker.  The caller
   * MUST terminate the session via the canonical persistence path
   * (publicationState=failed, status=failed) rather than deferring again.
   * Only set alongside eligible=false; never set for the eligible=true paths.
   */
  forceClose?: true;
}

// ── Eligibility predicate ─────────────────────────────────────────────────────

/**
 * Returns whether a session is eligible for termalization.
 *
 * This function is pure and synchronous. It does not read from the database
 * and does not emit audit events. Callers own audit emission.
 *
 * Decision order:
 *   1. Legitimate terminal blockers → proceed (I-4 override)
 *   2. Unsettled reachable phases → defer (I-1)
 *   3. Synthesis in progress → defer (I-2)
 *   4. Synthesis required + eligible artifacts + not scheduled → schedule_synthesis (I-3)
 *   5. Zero eligible artifacts without clear settled synthesis → defer
 *   6. Default: proceed
 */
export function evaluateTerminalizationEligibility(
  ev: TerminalizationEligibilityEvidence,
): TerminalizationEligibilityResult {
  // ── Step 1: Legitimate terminal blockers (I-4 override) ─────────────────
  // These conditions permit a terminal failed/withheld write without further
  // delay, regardless of the synthesis and phase-settlement state.

  if (ev.userCancelled) {
    return {
      eligible: true,
      action: "proceed",
      reason: "legitimate_blocker:user_cancelled",
      blockerType: "user_cancelled",
    };
  }

  if (ev.hardSafetyBlocked) {
    return {
      eligible: true,
      action: "proceed",
      reason: "legitimate_blocker:hard_safety_block",
      blockerType: "hard_safety_block",
    };
  }

  if (ev.knowledgeGapSession) {
    return {
      eligible: true,
      action: "proceed",
      reason: "legitimate_blocker:knowledge_gap_session",
      blockerType: "knowledge_gap_session",
    };
  }

  if (ev.providerExhausted) {
    return {
      eligible: true,
      action: "proceed",
      reason: "legitimate_blocker:provider_exhausted",
      blockerType: "provider_exhausted",
    };
  }

  const synthIrrecoverable =
    ev.synthesisState === "failed" || ev.synthesisState === "cancelled";
  if (synthIrrecoverable) {
    return {
      eligible: true,
      action: "proceed",
      reason: `legitimate_blocker:synthesis_${ev.synthesisState}`,
      blockerType: `synthesis_${ev.synthesisState as string}`,
    };
  }

  // ── Step 2: Unsettled reachable phases → defer (I-1) ─────────────────────
  if (ev.unsettledPhaseIds.length > 0) {
    return {
      eligible: false,
      action: "defer",
      reason: "unsettled_reachable_phases",
      details: {
        unsettledPhaseIds: ev.unsettledPhaseIds.slice(0, 10),
        count: ev.unsettledPhaseIds.length,
      },
    };
  }

  // ── Step 3: Synthesis in progress → defer (I-2) ──────────────────────────
  if (ev.synthesisState === "scheduled" || ev.synthesisState === "running") {
    return {
      eligible: false,
      action: "defer",
      reason: "synthesis_in_progress",
      details: { synthesisState: ev.synthesisState as string },
    };
  }

  // ── Phase-settlement-only shortcut (steps 1–3 passed) ────────────────────
  // Contexts without artifact-selection data (e.g. phase-controller barrier)
  // set phaseSettlementOnly=true to skip artifact steps. Steps 1–3 already
  // confirmed: no explicit blocker, no unsettled phases, synthesis not active.
  if (ev.phaseSettlementOnly) {
    return {
      eligible: true,
      action: "proceed",
      reason: "phase_settlement_only:steps_1_3_passed",
    };
  }

  // ── Step 4: Explicit no-viable / human-review outcome ───────────────────
  // A durable arbitration verdict is terminal evidence, not permission to keep
  // the execution session in_progress.  Human review happens outside the live
  // execution lifecycle.  This rule intentionally runs after phase settlement
  // and synthesis-in-progress checks so it cannot close active work early.
  if (
    ev.noViableCandidateDeclared ||
    (ev.humanEvaluationRequired && ev.humanEvaluationReason === "NO_VIABLE_PHASE_CANDIDATES")
  ) {
    return {
      eligible: true,
      action: "proceed",
      reason: "legitimate_blocker:no_viable_candidate_human_review",
      blockerType: "no_viable_candidate_human_review",
    };
  }

  // ── Step 4: Synthesis required + eligible artifacts + not scheduled (I-3) ─
  // All phases settled. Eligible artifacts exist. Synthesis was never scheduled.
  // This is the car-02 class: do not fail — schedule synthesis first.
  if (
    ev.synthesisRequired &&
    ev.canonicalEligibleArtifactIds.length > 0 &&
    (ev.synthesisState === "not_scheduled" || ev.synthesisState === "not_required")
  ) {
    return {
      eligible: false,
      action: "schedule_synthesis",
      reason: "synthesis_required_but_not_scheduled",
      details: {
        eligibleArtifactCount: ev.canonicalEligibleArtifactIds.length,
        synthesisState: ev.synthesisState as string,
      },
    };
  }

  // ── Step 5a: All artifacts invalid — synthesis completed, all rejected ────
  // Synthesis ran and produced artifacts, but every artifact was rejected by a
  // downstream gate. This is a legitimate terminal scenario: the session
  // genuinely produced no deliverable output despite completing synthesis.
  if (
    ev.synthesisState === "completed" &&
    ev.canonicalEligibleArtifactIds.length === 0 &&
    ev.rejectedArtifacts.length > 0
  ) {
    return {
      eligible: true,
      action: "proceed",
      reason: "legitimate_blocker:all_artifacts_rejected_post_synthesis",
      blockerType: "all_artifacts_invalid",
      details: {
        rejectedCount: ev.rejectedArtifacts.length,
        rejectionReasons: ev.rejectedArtifacts.slice(0, 5).map((a) => a.reason),
      },
    };
  }

  // ── Step 5b: Invariant failure — synthesis completed, zero artifacts ───────
  // Synthesis claims to have completed but produced neither eligible nor
  // rejected artifacts. This is logically inconsistent evidence: the synthesis
  // subsystem should always produce at least one artifact record.
  if (
    ev.synthesisState === "completed" &&
    ev.canonicalEligibleArtifactIds.length === 0 &&
    ev.rejectedArtifacts.length === 0
  ) {
    return {
      eligible: false,
      action: "invariant_failure",
      reason: "invariant_failure:synthesis_completed_with_no_artifacts",
      details: {
        synthesisState: ev.synthesisState as string,
        sessionId: ev.sessionId,
      },
    };
  }

  // ── Step 5c: Zero eligible artifacts without explicit terminal blocker ────
  // No legitimate terminal blocker fired (step 1), no unsettled phases (step 2),
  // synthesis not in progress (step 3), no eligible artifacts requiring synthesis
  // (step 4), synthesis did not complete with rejections (step 5a) or inconsistent
  // evidence (step 5b). Regardless of synthesisRequired, zero eligible artifacts
  // with no clear terminal authority is not a basis to terminalize as failed.
  // Defer rather than failing prematurely.
  //
  // Task #2505 — hard-cutoff force-close path:
  // When the caller provides sessionCreatedAt AND the session is older than
  // ZERO_ARTIFACT_HARD_CUTOFF_MS, return forceClose:true instead of plain defer
  // so the watchdog terminates the session via the canonical persistence path
  // (failed/failed) rather than looping indefinitely.  This path is intentionally
  // narrower than the existing defer: it only fires when the session is provably
  // past the hard cutoff and has survived all earlier steps without a clean exit.
  if (ev.canonicalEligibleArtifactIds.length === 0) {
    if (ev.sessionCreatedAt !== undefined) {
      const _ageMs = Date.now() - ev.sessionCreatedAt.getTime();
      if (_ageMs > ZERO_ARTIFACT_HARD_CUTOFF_MS) {
        return {
          eligible: false,
          forceClose: true,
          action: "defer",
          reason: "past_cutoff_zero_artifacts",
          details: {
            ageMs: _ageMs,
            synthesisState: ev.synthesisState as string,
            synthesisRequired: ev.synthesisRequired,
            rejectedCount: ev.rejectedArtifacts.length,
          },
        };
      }
    }
    return {
      eligible: false,
      action: "defer",
      reason: "zero_eligible_artifacts_no_explicit_terminal_blocker",
      details: {
        synthesisState: ev.synthesisState as string,
        synthesisRequired: ev.synthesisRequired,
        rejectedCount: ev.rejectedArtifacts.length,
      },
    };
  }

  // ── Step 6: Default: eligible to proceed ─────────────────────────────────
  // All phases settled, synthesis completed / not required, no unsettled blockers.
  return {
    eligible: true,
    action: "proceed",
    reason: "execution_settled_and_evidence_sufficient",
    details: {
      synthesisState: ev.synthesisState as string,
      eligibleArtifactCount: ev.canonicalEligibleArtifactIds.length,
    },
  };
}

// ── Builder helper ────────────────────────────────────────────────────────────

/**
 * Build a minimal TerminalizationEligibilityEvidence from raw session state.
 * Callers that have richer evidence (explicit unsettledPhaseIds from plan
 * analysis) should assemble the evidence directly rather than using this helper.
 */
export function buildTerminalizationEligibilityEvidenceFromAi(
  sessionId: number,
  ai: Record<string, unknown>,
  unsettledPhaseIds: string[],
  reachablePlannedPhaseIds: string[],
  terminalPhaseIds: string[],
  canonicalEligibleArtifactIds: string[],
): TerminalizationEligibilityEvidence {
  const rawSynthState = ai.synthesisStatus as string | undefined;
  let synthesisState: SynthesisState = "not_scheduled";
  if (rawSynthState === "completed") synthesisState = "completed";
  else if (rawSynthState === "failed") synthesisState = "failed";
  else if (rawSynthState === "cancelled") synthesisState = "cancelled";
  else if (rawSynthState === "running") synthesisState = "running";
  else if (rawSynthState === "scheduled") synthesisState = "scheduled";
  else if (ai.synthesisAttempted === true) synthesisState = "completed";

  const routeFamily = (ai.lockedRouteFamily as string | null) ?? (ai.domainRouteFamily as string | null) ?? null;
  const synthesisRequired = routeFamily !== null;

  return {
    sessionId,
    executionRunId: (ai.executionRunId as string | null) ?? null,
    reachablePlannedPhaseIds,
    terminalPhaseIds,
    unsettledPhaseIds,
    canonicalEligibleArtifactIds,
    rejectedArtifacts: [],
    synthesisRequired,
    synthesisState,
    providerExhausted: ai.primaryProviderUnavailable === true,
    userCancelled: ai.userCancelled === true,
    hardSafetyBlocked:
      ai.hardSafetyBlock === true ||
      ai.safetyHardBlock === true ||
      ai.safetyRefusal === true,
    noViableCandidateDeclared:
      (ai.noUsableAnswerReason as { code?: string } | null | undefined)?.code === "NO_VIABLE_PHASE_CANDIDATES" ||
      ai.humanEvaluationReason === "NO_VIABLE_PHASE_CANDIDATES" ||
      ai.noViableCandidateDeclared === true,
    humanEvaluationRequired: ai.humanEvaluationRequired === true,
    humanEvaluationReason:
      typeof ai.humanEvaluationReason === "string" ? ai.humanEvaluationReason : null,
  };
}
