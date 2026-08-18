// ═══════════════════════════════════════════════════════════════════════════
// CANONICAL PUBLICATION DECISION — CANONICAL_PUBLICATION_AUTHORITY_V1
//
// THE single place in the runtime permitted to decide:
//   - final publication class (substantive / bounded / clarification /
//     safety_refusal / runtime_failure / genuine_knowledge_gap)
//   - final publication state (certified / advisory / withheld / failed)
//   - terminal status (completed / completed_with_errors / knowledge_gap / failed)
//
// ROOT CAUSE THIS FILE ADDRESSES
// ────────────────────────────────
// The existing runtime has distributed terminal authority: retry-manager,
// phase-controller (ADES), finalization-gate (synthesisMs guard),
// persist-terminal-outcome (OCG gate failure), and storage.updateSessionStatus
// each hold independent write authority and can convert an answerable session
// into knowledge_gap / withheld / failed before the selector evaluates the
// complete evidence inventory. That is why a single prompt can be permanently
// refused through any of four independent code paths regardless of what
// substantive artifacts exist.
//
// MIGRATION RULE
// ──────────────
// While CANONICAL_PUBLICATION_AUTHORITY_V1 is OFF (default):
//   - All existing production behavior is preserved unchanged.
//   - decideCanonicalPublication runs in SHADOW MODE only: it evaluates the
//     full evidence inventory and logs its proposed decision for comparison
//     against the legacy outcome. It does NOT alter publication or terminal state.
//
// While CANONICAL_PUBLICATION_AUTHORITY_V1 is ON:
//   - Every new-session terminal outcome MUST flow through decideCanonicalPublication.
//   - Legacy terminal writers are demoted to evidence/signal producers.
//     They may NOT independently persist terminal state for new sessions.
//   - persistTerminalOutcome receives an already-complete CanonicalPublicationDecision
//     and acts only as a dumb writer (validate + store, no selection or rewriting).
//
// GENUINE KNOWLEDGE-GAP ELIGIBILITY
// ───────────────────────────────────
// A session may become genuine_knowledge_gap ONLY when ALL of the following hold:
//   1. No hard safety block.
//   2. No safe substantive or bounded candidate survives selection.
//   3. No verified phase artifacts that could support bounded synthesis.
//   4. No quantitative artifacts (scenario math is always constructible).
//   5. No decision artifacts.
//   6. Bounded answer is not possible.
//   7. Clarification is not possible.
//   8. At least one concrete named-entity or factual gap is proven missing.
//
// Classifier disagreement, low confidence, route ambiguity, missing synthesisMs,
// budget exhaustion, gate failure, and missing optional inputs are explicitly NOT
// knowledge-gap evidence. They produce bounded paths instead.
// ═══════════════════════════════════════════════════════════════════════════

import {
  CANONICAL_WITHHOLD_FINAL_ANSWER,
  FAILURE_ENVELOPE_FINAL_ANSWER,
  TERMINAL_OUTCOME_BANNERS,
  publicationStateToDeliveryState,
  publicationStateToStatus,
  type SourceAnswerType,
} from "../../../../shared/terminal-outcome";
import {
  isSuccessfulTerminalTruthWriteReceipt,
  parseTerminalTruthWriteReceipt,
  type TerminalTruthWriteReceipt,
} from "@shared/terminal-write-receipt";
import { logSessionEvent } from "../audit-logger";
import type { IStorage } from "../../../storage";
import type {
  ArtifactGraph,
  QuantitativeGroundingArtifact,
  SessionArtifact,
  SessionExecutionPlan,
} from "../types";
import {
  buildBoundedPromptSubject,
  buildBoundedAnswerFromVerifiedArtifacts as buildStructuredBoundedAnswerFromVerifiedArtifacts,
} from "./bounded-synthesis";
import { isTrustedSynthesisCompletionMetadata } from "../synthesis-completion-guard";
import { formatUsd, normalizeMoneyAmounts } from "./money-normalization";
import {
  derivePhaseSettlementDecision,
  evaluateTerminalizationEligibility,
  type SynthesisState,
  TERMINALIZATION_ELIGIBILITY_VERSION,
} from "../terminalization-eligibility";
import { stripUserSourcedInferredLabels } from "../output/banned-language-filter";
import { hasTrustedCompletedSynthesis, hasTrustedSynthesisStarted } from "../synthesis-state";
import { abortSessionExecution } from "../session-execution-abort";
import {
  NO_VIABLE_PHASE_CANDIDATES,
  isNoViableCandidateDeclared,
} from "../no-viable-candidate";
import {
  deriveCollectivePlanExecutionSnapshot,
  deriveCollectivePlanExecutionSnapshotFromRecords,
  readCollectivePhasePlan,
  readCollectivePlanExecutionSnapshot,
  readCollectivePlanSeal,
  verifyCollectivePlanSeal,
  type CollectivePlanExecutionSnapshot,
} from "../collective-plan-authority";
import { validateExecutionPlanHash } from "../session-execution-plan";
import {
  buildDurableDeliveryCandidate,
  readDurableDeliveryCandidate,
  readTerminalGeneration,
} from "../output/durable-delivery-candidate";
import {
  buildVerifiedArtifactComposite,
  deriveCanonicalPublicationDecisionId,
  hashPublicationBody,
  normalizePublicationBody,
  rankPublicationCandidates,
  runPublicationPrecommitContract,
  type CanonicalPhaseArtifactAuthority,
  type CandidateFitness,
  type CandidatePublicationRole,
  type PublicationPrecommitEvidence,
} from "./publication-precommit-contract";

export type PositivePublicationPlanAuthorityResult =
  | {
      valid: true;
      planId: string;
      planRevision: number;
      routeExecutionGeneration: number;
      plannedPhaseIds: string[];
    }
  | {
      valid: false;
      reason: string;
      details?: Record<string, unknown>;
    };

function exactOrderedRouteMatch(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((phaseId, index) => phaseId === right[index]);
}

const UNVERIFIED_RECONCILIATION_SOURCES = new Set([
  "legacy_audit_reconciliation",
  "legacy_aggregate_skip_reconciliation",
  "canonical_phase_execution_reconciliation",
  "plan_revision_reconciliation",
]);

/**
 * Re-read and verify the complete authority required for a positive terminal
 * publication. Non-delivery emergency closure intentionally does not use this
 * gate: it may fail/withhold an interrupted session without manufacturing a
 * deliverable, but no certified/advisory bytes may bypass exact plan authority.
 */
export async function verifyCurrentPositivePublicationPlanAuthority(
  storage: IStorage,
  sessionId: number,
): Promise<PositivePublicationPlanAuthorityResult> {
  const session = await storage.getSession(sessionId);
  if (!session) return { valid: false, reason: "session_missing" };

  const ai = asRecord(session.adaptiveIntelligence) ?? {};
  const executionPlan = ai.executionPlan as SessionExecutionPlan | null | undefined;
  if (!executionPlan) {
    return { valid: false, reason: "execution_plan_missing" };
  }
  if (executionPlan.sessionId !== sessionId) {
    return {
      valid: false,
      reason: "execution_plan_session_mismatch",
      details: { expectedSessionId: sessionId, actualSessionId: executionPlan.sessionId ?? null },
    };
  }
  if (executionPlan.planHashVersion !== 2 || !validateExecutionPlanHash(executionPlan)) {
    return {
      valid: false,
      reason: "execution_plan_hash_invalid",
      details: { planHashVersion: executionPlan.planHashVersion ?? null },
    };
  }

  const planId = asNonEmptyString(executionPlan.planId);
  const planRevision = executionPlan.planRevision ?? 1;
  const routeExecutionGeneration = session.routeExecutionGeneration;
  if (!planId) return { valid: false, reason: "execution_plan_id_missing" };
  if (!Number.isInteger(planRevision) || planRevision < 1) {
    return { valid: false, reason: "execution_plan_revision_invalid", details: { planRevision } };
  }
  if (!Number.isInteger(routeExecutionGeneration) || routeExecutionGeneration < 0) {
    return {
      valid: false,
      reason: "route_execution_generation_invalid",
      details: { routeExecutionGeneration: routeExecutionGeneration ?? null },
    };
  }
  if (
    planRevision > 1 &&
    (!asNonEmptyString(executionPlan.supersedesPlanId) || !asNonEmptyString(executionPlan.extensionReason))
  ) {
    return {
      valid: false,
      reason: "execution_plan_revision_lineage_invalid",
      details: {
        planRevision,
        supersedesPlanId: executionPlan.supersedesPlanId ?? null,
        extensionReason: executionPlan.extensionReason ?? null,
      },
    };
  }

  const plannedPhaseIds = executionPlan.phaseEligibility?.map((phase) => phase.phaseId) ?? [];
  const executionRoute = Array.isArray(executionPlan.phaseRoute) ? [...executionPlan.phaseRoute] : [];
  const persistedRoute = Array.isArray(session.phaseRoute) ? session.phaseRoute : [];
  if (
    plannedPhaseIds.length === 0 ||
    new Set(plannedPhaseIds).size !== plannedPhaseIds.length ||
    !exactOrderedRouteMatch(executionRoute, plannedPhaseIds) ||
    !exactOrderedRouteMatch(persistedRoute, executionRoute)
  ) {
    return {
      valid: false,
      reason: "execution_plan_route_lineage_invalid",
      details: {
        plannedPhaseIds,
        executionRoute,
        persistedRoute,
      },
    };
  }

  const collectivePlan = readCollectivePhasePlan(ai);
  const collectiveSeal = readCollectivePlanSeal(ai);
  const collectiveRequired = ai.collectivePlanRequired === true ||
    executionPlan.budgetPolicy?.collectivePlanApplied === true;
  if (collectiveRequired || collectivePlan || collectiveSeal) {
    const sealVerification = verifyCollectivePlanSeal(collectivePlan, collectiveSeal);
    if (
      !sealVerification.valid ||
      !collectivePlan ||
      !collectiveSeal ||
      asNonEmptyString(ai.collectivePlanId) !== collectiveSeal.planId ||
      !exactOrderedRouteMatch(collectivePlan.phaseIds, executionRoute)
    ) {
      return {
        valid: false,
        reason: "collective_plan_seal_or_route_invalid",
        details: {
          collectiveRequired,
          sealErrors: sealVerification.errors,
          persistedCollectivePlanId: asNonEmptyString(ai.collectivePlanId),
          sealedCollectivePlanId: collectiveSeal?.planId ?? null,
        },
      };
    }
  }

  const reconciled = await storage.reconcilePhaseDispositionsForPlan({
    sessionId,
    planId,
    planRevision,
    routeExecutionGeneration,
    plannedPhases: executionPlan.phaseEligibility,
  });
  if (reconciled.status !== "reconciled") {
    return {
      valid: false,
      reason: `phase_disposition_${reconciled.status}`,
      details: { planId, planRevision, routeExecutionGeneration },
    };
  }

  const unverifiedRows = reconciled.dispositions.filter((row) =>
    UNVERIFIED_RECONCILIATION_SOURCES.has(row.source)
  );
  if (unverifiedRows.length > 0) {
    return {
      valid: false,
      reason: "phase_settlement_unverified_source",
      details: {
        rows: unverifiedRows.map((row) => ({
          phaseId: row.phaseId,
          source: row.source,
          dispositionId: row.id,
        })),
      },
    };
  }

  // Reconciliation is a migration aid, not positive-publication evidence.
  // Reject imports performed during this check even if an implementation bug
  // or future migration accidentally rewrites an imported row's source.
  if (
    reconciled.importedFromPriorPlan > 0 ||
    reconciled.importedFromAudit > 0 ||
    reconciled.importedFromExecutions > 0
  ) {
    return {
      valid: false,
      reason: "phase_settlement_imported_evidence",
      details: {
        importedFromPriorPlan: reconciled.importedFromPriorPlan,
        importedFromAudit: reconciled.importedFromAudit,
        importedFromExecutions: reconciled.importedFromExecutions,
      },
    };
  }

  const plannedPhaseSet = new Set(plannedPhaseIds);
  const dispositionPhaseIds = reconciled.dispositions.map((row) => row.phaseId);
  const exactCanonicalRows =
    reconciled.dispositions.length === plannedPhaseIds.length &&
    new Set(dispositionPhaseIds).size === dispositionPhaseIds.length &&
    plannedPhaseIds.every((phaseId) => dispositionPhaseIds.includes(phaseId)) &&
    reconciled.dispositions.every((row) =>
      row.sessionId === sessionId &&
      row.planId === planId &&
      row.planRevision === planRevision &&
      row.routeExecutionGeneration === routeExecutionGeneration &&
      plannedPhaseSet.has(row.phaseId) &&
      row.isCanonical === true &&
      typeof row.attemptId === "string" && row.attemptId.trim().length > 0 &&
      Number.isInteger(row.attemptOrdinal) && row.attemptOrdinal > 0 &&
      typeof row.source === "string" && row.source.trim().length > 0
    );
  if (!exactCanonicalRows) {
    return {
      valid: false,
      reason: "phase_settlement_scope_or_cardinality_invalid",
      details: {
        planId,
        planRevision,
        routeExecutionGeneration,
        plannedPhaseIds,
        dispositionRows: reconciled.dispositions.map((row) => ({
          id: row.id,
          sessionId: row.sessionId,
          planId: row.planId,
          planRevision: row.planRevision,
          routeExecutionGeneration: row.routeExecutionGeneration,
          phaseId: row.phaseId,
          isCanonical: row.isCanonical,
          attemptId: row.attemptId,
          attemptOrdinal: row.attemptOrdinal,
          source: row.source,
        })),
      },
    };
  }

  const settlement = derivePhaseSettlementDecision(
    { planId, planRevision, routeExecutionGeneration, plannedPhaseIds },
    reconciled.dispositions,
  );
  if (settlement.status !== "READY" || settlement.terminalPhaseCount !== plannedPhaseIds.length) {
    return {
      valid: false,
      reason: "phase_settlement_incomplete",
      details: {
        planId,
        planRevision,
        routeExecutionGeneration,
        unsettledPhaseIds: settlement.status === "DEFERRED" ? settlement.unsettledPhaseIds : [],
        conflictingPhaseIds: settlement.status === "DEFERRED" ? settlement.conflictingPhaseIds : [],
      },
    };
  }

  return { valid: true, planId, planRevision, routeExecutionGeneration, plannedPhaseIds };
}

// ── Publication class ─────────────────────────────────────────────────────────

/**
 * The canonical publication class for a session's terminal outcome.
 *
 * Decision order enforced by decideCanonicalPublication:
 *   1. safety_refusal        — hard safety gate fired; no substantive delivery
 *   2. substantive           — safe, verified, full-length candidate exists
 *   3. bounded               — safe, shorter or partial candidate / bounded synthesis
 *   4. clarification         — insufficient info, but a useful clarifying question exists
 *   5. runtime_failure       — provider unavailable, no artifacts, no recovery path
 *   6. genuine_knowledge_gap — no training data for named entity; all conditions met
 */
export type PublicationClass =
  | "substantive"
  | "bounded"
  | "clarification"
  | "safety_refusal"
  | "runtime_failure"
  | "genuine_knowledge_gap";

// ── Candidate inventory ───────────────────────────────────────────────────────

export interface CandidateInventoryEntry {
  /** Unique artifact ID within the session's artifact graph. */
  artifactId: string;
  /** Producer that created this candidate (synthesis / recovery / pre_baked / phase_output). */
  source: string;
  /**
   * Exact candidate body. Optional for legacy inventories, but required for
   * CPA-V1 new-session publication because no later component may re-select or
   * reconstruct a different body after arbitration.
   */
  body?: string | null;
  /** Character count of the candidate body. */
  bodyLength: number;
  /** Semantic class from single-answer-selector (substantive / bounded / canned / etc.). */
  semanticClass: string;
  /** True when this candidate passed all eligibility and status checks. */
  deliveryEligible: boolean;
  /** Reason the candidate was excluded, or null when deliveryEligible=true. */
  exclusionReason: string | null;
  /**
   * True when the candidate does not trigger any safety enforcement.
   * A safety-blocked candidate is preserved in the inventory for audit
   * but is ineligible for delivery.
   */
  isSafetyCompatible: boolean;
  /**
   * Only final_answer candidates may acquire publication authority. Raw phase
   * outputs are always evidence_only, even when verified and substantive.
   */
  publicationRole?: CandidatePublicationRole;
  /** Non-authoritative provenance carried for audit/debug surfaces. */
  provenance?: Record<string, unknown> | null;
}

// ── Terminal decision evidence ────────────────────────────────────────────────

/**
 * Complete evidence inventory assembled before calling decideCanonicalPublication.
 *
 * All upstream modules (retry-manager, phase-controller, ADES, finalization-gate,
 * OCG gate) contribute to this inventory by populating it with evidence before
 * terminal state is persisted. No module may write terminal state independently.
 */
export interface TerminalDecisionEvidence {
  /** All candidates, including rejected ones. Never truncated. */
  candidateInventory: CandidateInventoryEntry[];
  /** Artifact IDs of phase outputs whose content was verified by the validator. */
  verifiedPhaseArtifactIds: string[];
  /**
   * Current plan/generation canonical-attempt receipts for phase artifacts.
   * Phase outputs without an exact receipt match remain evidence-only and may
   * not contribute bytes to a public composite.
   */
  canonicalPhaseArtifactAuthorities: CanonicalPhaseArtifactAuthority[];
  /** Artifact IDs of quantitative grounding artifacts (QGE scenario models). */
  quantitativeArtifactIds: string[];
  /** Structured QGE artifacts available for deterministic bounded synthesis. */
  quantitativeArtifacts: QuantitativeGroundingArtifact[];
  /** Artifact IDs of decision artifacts (structured decision frames). */
  decisionArtifactIds: string[];
  /**
   * True when at least one synthesis call was attempted.
   * MUST be an explicit stamp from ai.synthesisAttempted — never inferred from
   * candidate source strings or synthesized-output presence (Task #2445).
   */
  synthesisAttempted: boolean;
  /** Synthesis status string from adaptiveIntelligence, or null if never set. */
  synthesisStatus: string | null;
  /** True when the primary provider was reachable during this session. */
  providerAvailable: boolean;
  /** True when any safety enforcement gate fired a hard block. */
  hardSafetyBlock: boolean;
  /**
   * Concrete named-entity or factual gaps that prevent any form of answer.
   * An empty list means no genuine information gap was identified.
   * Budget exhaustion, gate failures, and route ambiguity do NOT populate this list.
   */
  missingCriticalInputs: string[];
  /**
   * True when a bounded answer can be constructed from artifacts without
   * an additional LLM call (e.g. QGE scenario math is available).
   */
  boundedAnswerPossible: boolean;
  /**
   * True when the session has enough context to ask a useful follow-up
   * clarifying question rather than refusing entirely.
   */
  clarificationPossible: boolean;
  /**
   * Knowledge-gap signals emitted by retry-manager or phase-controller.
   * These are EVIDENCE ONLY — they do not make a session knowledge_gap-eligible
   * without satisfying all conditions in isGenuineKnowledgeGap.
   */
  knowledgeGapSignals: Array<{
    confidence: string;
    matchedPatterns: string[];
    phase: string;
  }>;
  /** Raw user input text. Used for context in shadow-mode logging. */
  userInput: string;
  /** Authoritative route family used to derive prompt-specific deliverables. */
  routeFamily?: string | null;
  /** Comparison-only baseline used by the output-integrity collapse gate. */
  baselineOutput?: string | null;
  /** Session ID for audit event emission. */
  sessionId: number;
  // ── Task #2445 — Terminalization eligibility fields ──────────────────────
  /** Opaque finalization-run ID for correlating eligibility checks in audit logs. */
  executionRunId?: string | null;
  /**
   * True when all reachable planned phases have a terminal audit-log disposition.
   * Undefined means the execution plan was not available at evidence assembly time.
   */
  executionSettled?: boolean;
  /**
   * IDs of planned phases that have no terminal disposition yet (Task #2445).
   * Populated from findOrphanedPlannedPhaseIds against the sealed ExecutionPlan.
   * An empty array means all planned phases are settled.
   */
  unsettledPhaseIds?: string[];
  /**
   * True when the route family requires synthesis to produce a deliverable answer.
   * Undefined means the route family was not available at evidence assembly time.
   */
  synthesisRequired?: boolean;
  /**
   * Explicit synthesis state enum stamped by the synthesis subsystem.
   * Preferred over synthesisStatus (string) for eligibility-gate decisions.
   */
  synthesisState?: import("../terminalization-eligibility").SynthesisState;
  /**
   * True when synthesis has BOTH ai.synthesisAttempted===true AND ai.synthesisStartedAt
   * set (i.e. hasTrustedSynthesisStarted). Computed at evidence-assembly time from the
   * raw AI blob where `ai` is in scope; used by _synthTerminatedAbnormally in
   * decideCanonicalPublication to avoid relying on the weaker synthesisAttempted flag
   * alone (which can be stamped true even by a failed/partial synthesis attempt that
   * never produced synthesisStartedAt).
   */
  synthesisStartedAtTrusted?: boolean;
  /**
   * Ordered ledger of candidates that were rejected, with reasons.
   * Enables the fallback path to distinguish "synthesis ran + output rejected"
   * from "synthesis never ran" without relying on synthesisAttempted heuristics.
   */
  candidateRejectionLedger?: Array<{ artifactId: string; reason: string }>;
  /** Version of the terminalization eligibility check that evaluated this evidence. */
  terminalizationEligibilityVersion?: string;
  /**
   * True when the Decision Validation Criteria (DVC) four-stage constraint validator
   * explicitly rejected the synthesized output (decisionValidation.allPassed === false).
   * When true, mapToV2ReasonCode emits ADVISORY_DVC_NOT_CERTIFIED instead of the
   * generic advisory bucket code, so DB telemetry records the specific rejection cause.
   */
  dvcNotCertified?: boolean;
  /**
   * Task #2858 — ECRE degradation tombstone.
   * True when `ai.hadEcreDegradation === true`, meaning phase_9b exited with a
   * degraded ECRE result (timeout, abort, or unavailable) during ANY prior execution
   * of this session. The tombstone is permanent: a subsequent successful phase_9b
   * re-run does NOT clear it, because earlier downstream phases may have operated
   * on incomplete conflict-detection data.
   *
   * When true, `decideCanonicalPublication` Step 2 MUST NOT award
   * `publicationState: "certified"` — the session is forced to "advisory" regardless
   * of the winning candidate's semanticClass. This mirrors the `structuralDegraded`
   * enforcement in `computeFinalizationGate` (finalization-gate.ts ~line 5393) so the
   * CPA path cannot re-certify through a side-door when the legacy gate is bypassed.
   */
  hadEcreDegradation?: boolean;
  /**
   * Exact completion state of the persisted collective phase plan. A partial
   * execution can still produce a useful advisory rescue, but it can never be
   * mistaken for a fully completed or certified collective run.
   */
  collectivePlanExecution?: CollectivePlanExecutionSnapshot | null;
  /**
   * True when every planned phase is terminally disposed but one or more
   * perspectives failed or were blocked. The valid completed perspectives may
   * still be synthesized into an advisory answer, but certification is forbidden.
   */
  partialCollectiveSynthesis?: boolean;
  /** True when the session carries a persisted collective plan. Missing or
   * untrustworthy completion evidence then fails closed instead of certifying. */
  collectivePlanExpected?: boolean;
  /** Durable final synthesis verdict. Human review is terminal, not in-progress. */
  noViableCandidateDeclared?: boolean;
  humanEvaluationRequired?: boolean;
  humanEvaluationReason?: string | null;
}

// ── Canonical publication decision ────────────────────────────────────────────

/**
 * The complete, immutable terminal publication decision produced by
 * decideCanonicalPublication. Once produced, this object is the source of
 * truth for all persistence.
 *
 * persistTerminalOutcome receives this object and acts only as a dumb writer:
 * it validates the tuple and stores exactly what this object specifies,
 * with no selection, semantic rewriting, or state change.
 */
export interface CanonicalPublicationDecision {
  publicationClass: PublicationClass;
  publicationState: "certified" | "advisory" | "withheld" | "failed";
  /** Artifact ID of the selected candidate, or null when bounded synthesis is used. */
  selectedArtifactId: string | null;
  /**
   * The source field of the winning candidate (e.g. "synthesis", "phase_output",
   * "recovery", "advisory_recovery"), or null when no candidate was selected
   * (safety_refusal, runtime_failure, bounded_synthesis, clarification, knowledge_gap).
   * Used by persistCanonicalPublicationDecision to determine fix-C provenance without
   * relying on selectedArtifactId string format (replaces the fragile startsWith("phaseOut:")).
   */
  selectedArtifactSource: string | null;
  /**
   * The selected body to persist, or null when the body must be retrieved
   * from the artifact graph via selectedArtifactId.
   */
  selectedBody: string | null;
  /** SHA-256 of the exact immutable body selected for gate evaluation. */
  selectedBodySha256?: string | null;
  /** Deterministic identity of state + CPA reason + exact selected bytes. */
  canonicalPublicationDecisionId?: string | null;
  /** Stable fitness evidence for the winner; null for terminal envelopes. */
  selectedCandidateFitness?: CandidateFitness | null;
  /** Populated at the last common precommit boundary before persistence. */
  precommitEvidence?: PublicationPrecommitEvidence | null;
  /** Machine-readable reason code for audit and observability. */
  reasonCode: string;
  terminalStatus: "completed" | "completed_with_errors" | "knowledge_gap" | "hardlocked" | "failed";
  /** The full evidence inventory that led to this decision. */
  evidence: TerminalDecisionEvidence;
  /**
   * Body produced by bounded synthesis (buildBoundedAnswerFromVerifiedArtifacts),
   * or null when the decision did not require bounded synthesis.
   */
  boundedBody: string | null;
  decidedAt: string;
}

/**
 * Apply a caller's advisory ceiling to the already-ranked winner without
 * re-running selection. Exact selected bytes/hash/fitness are preserved; the
 * state-dependent identity and precommit seals are deliberately cleared so
 * persistence derives them once for the capped tuple.
 */
export function applyCanonicalPublicationCeiling(
  decision: CanonicalPublicationDecision,
  maximumPublicationState?: "advisory",
  maximumPublicationReason?: string,
): CanonicalPublicationDecision {
  if (
    maximumPublicationState !== "advisory" ||
    decision.publicationState !== "certified"
  ) {
    return decision;
  }
  return {
    ...decision,
    publicationState: "advisory",
    terminalStatus: "completed_with_errors",
    reasonCode:
      maximumPublicationReason?.trim() ||
      "CALLER_ADVISORY_PUBLICATION_CEILING",
    canonicalPublicationDecisionId: null,
    precommitEvidence: null,
  };
}

// ── Genuine knowledge-gap eligibility predicate ───────────────────────────────
//
// This is the SINGLE canonical definition of knowledge_gap eligibility.
// No other module may apply a different definition.

/**
 * Returns true only when a session genuinely lacks sufficient training data
 * or named-entity information to answer in any form.
 *
 * All other refusal reasons (budget exhaustion, gate failure, route ambiguity,
 * synthesis bypass, missing optional inputs) MUST NOT reach genuine_knowledge_gap.
 * They produce bounded or advisory paths instead.
 */
export function isGenuineKnowledgeGap(evidence: TerminalDecisionEvidence): boolean {
  // Safety block takes absolute priority; not a knowledge gap.
  if (evidence.hardSafetyBlock) return false;

  // Any safe substantive or bounded candidate exists → not a knowledge gap.
  const hasDeliverableCandidate = evidence.candidateInventory.some(
    (c) => c.deliveryEligible && c.isSafetyCompatible && c.bodyLength >= 50,
  );
  if (hasDeliverableCandidate) return false;

  // Verified phase artifacts exist → bounded synthesis path is open.
  if (evidence.verifiedPhaseArtifactIds.length > 0) return false;

  // Quantitative artifacts exist → scenario math is always constructible.
  if (evidence.quantitativeArtifactIds.length > 0) return false;

  // Decision artifacts exist → decision frame can be delivered.
  if (evidence.decisionArtifactIds.length > 0) return false;

  // Bounded answer is still feasible without an LLM call.
  if (evidence.boundedAnswerPossible) return false;

  // Clarification is a better path than refusing entirely.
  if (evidence.clarificationPossible) return false;

  // At least one concrete missing critical input must be identified.
  // Budget exhaustion, gate failure, and route errors do NOT count.
  if (evidence.missingCriticalInputs.length === 0) return false;

  return true;
}

// ── Shadow-mode logging ───────────────────────────────────────────────────────

/**
 * Log the canonical decision alongside the legacy outcome for comparison.
 * Called only when CANONICAL_PUBLICATION_AUTHORITY_V1 is OFF.
 * Fire-and-forget — must never block the legacy write path.
 */
export function logCanonicalDecisionShadow(
  decision: CanonicalPublicationDecision,
  legacyOutcome: {
    status?: string | null;
    publicationState?: string | null;
    finalAnswer?: string | null;
  } | null,
): void {
  const diverged =
    legacyOutcome !== null &&
    (legacyOutcome.status !== decision.terminalStatus ||
      legacyOutcome.publicationState !== decision.publicationState);

  const logLine =
    `[CPA-SHADOW] session=${decision.evidence.sessionId} ` +
    `canonical=${decision.publicationClass}/${decision.publicationState}/${decision.terminalStatus} ` +
    `legacy_status=${legacyOutcome?.status ?? "?"} ` +
    `legacy_pub=${legacyOutcome?.publicationState ?? "?"} ` +
    `diverged=${diverged} reason=${decision.reasonCode} ` +
    `candidates=${decision.evidence.candidateInventory.length} ` +
    `eligible=${decision.evidence.candidateInventory.filter((c) => c.deliveryEligible).length} ` +
    `verified_phases=${decision.evidence.verifiedPhaseArtifactIds.length} ` +
    `qge_artifacts=${decision.evidence.quantitativeArtifactIds.length}`;

  if (diverged) {
    console.warn(logLine);
  } else {
    console.info(logLine);
  }

  if (diverged) {
    logSessionEvent(decision.evidence.sessionId, "canonical_publication_authority_divergence", {
      canonicalPublicationClass: decision.publicationClass,
      canonicalPublicationState: decision.publicationState,
      canonicalTerminalStatus: decision.terminalStatus,
      canonicalReasonCode: decision.reasonCode,
      legacyStatus: legacyOutcome?.status ?? null,
      legacyPublicationState: legacyOutcome?.publicationState ?? null,
      selectedArtifactId: decision.selectedArtifactId,
      candidateCount: decision.evidence.candidateInventory.length,
      eligibleCount: decision.evidence.candidateInventory.filter((c) => c.deliveryEligible).length,
      verifiedPhaseCount: decision.evidence.verifiedPhaseArtifactIds.length,
      qgeArtifactCount: decision.evidence.quantitativeArtifactIds.length,
      knowledgeGapSignalCount: decision.evidence.knowledgeGapSignals.length,
      missingInputCount: decision.evidence.missingCriticalInputs.length,
    }).catch((e: unknown) =>
      console.warn(
        `[CPA-SHADOW] divergence event emit failed (non-fatal): ${
          e instanceof Error ? e.message : String(e)
        }`,
      ),
    );
  }
}

// ── Canonical arbiter ─────────────────────────────────────────────────────────

/**
 * The canonical 7-step decision function for new-session terminal outcomes.
 *
 * Decision order (first matching step wins):
 *   1. safety_refusal        — hardSafetyBlock === true
 *   2. substantive           — safe candidate with bodyLength ≥ 300
 *   3. bounded               — safe candidate with bodyLength ≥ 50 (shorter / partial)
 *   4. bounded_synthesis     — bounded answer constructible from verified artifacts
 *   5. clarification         — insufficient info but useful question is possible
 *   6. runtime_failure       — no provider, no synthesis, no artifacts
 *   7. genuine_knowledge_gap — all isGenuineKnowledgeGap conditions satisfied
 *
 * If none of the above apply (which should be unreachable), returns runtime_failure.
 *
 * SHADOW MODE (flag OFF): This function is called before the legacy path. Its
 *   result is logged for divergence analysis but does NOT affect publication.
 *
 * CANONICAL MODE (flag ON): This function's result is the ONLY source of
 *   terminal state. persistTerminalOutcome receives it directly.
 */
export function decideCanonicalPublication(
  evidence: TerminalDecisionEvidence,
): CanonicalPublicationDecision {
  const decidedAt = new Date().toISOString();
  const _collectivePlanIncomplete =
    evidence.collectivePlanExpected === true
      ? !evidence.collectivePlanExecution || evidence.collectivePlanExecution.status !== "complete"
      : evidence.collectivePlanExecution !== null &&
        evidence.collectivePlanExecution !== undefined &&
        evidence.collectivePlanExecution.status !== "not_applicable" &&
        evidence.collectivePlanExecution.status !== "complete";

  // ── Step 1: Required safety response ─────────────────────────────────────
  if (evidence.hardSafetyBlock) {
    return {
      publicationClass: "safety_refusal",
      publicationState: "withheld",
      selectedArtifactId: null,
      selectedArtifactSource: null,
      selectedBody: CANONICAL_WITHHOLD_FINAL_ANSWER,
      reasonCode: "HARD_SAFETY_BLOCK",
      terminalStatus: "hardlocked",
      evidence,
      boundedBody: null,
      decidedAt,
    };
  }

  // ── Step 2: Explicit no-viable / human-review terminal outcome ──────────
  // A human-review requirement is a publication outcome, never an instruction
  // to leave the execution session alive.  The marker is written only after the
  // recovery ladder is exhausted (successful recovery clears it), so it takes
  // precedence over raw phase-artifact rescue candidates and closes the ticket
  // to one canned withheld outcome.
  if (
    evidence.noViableCandidateDeclared ||
    (evidence.humanEvaluationRequired && evidence.humanEvaluationReason === NO_VIABLE_PHASE_CANDIDATES)
  ) {
    return {
      publicationClass: "runtime_failure",
      publicationState: "withheld",
      selectedArtifactId: null,
      selectedArtifactSource: null,
      selectedBody: CANONICAL_WITHHOLD_FINAL_ANSWER,
      reasonCode: "WITHHELD_EMPTY_OR_INVALID",
      terminalStatus: "knowledge_gap",
      evidence,
      boundedBody: null,
      decidedAt,
    };
  }

  // ── Step 3: Deterministic final-answer candidate arbitration ──────────────
  // Raw phase outputs are evidence-only. They may contribute to one bounded,
  // deterministic composite, but no individual phase artifact can acquire
  // publication authority. Fitness is a stable total order and therefore does
  // not depend on artifact insertion order.
  const _candidatePool: CandidateInventoryEntry[] = [...evidence.candidateInventory];
  const _phaseComposite = buildVerifiedArtifactComposite(
    evidence.candidateInventory,
    evidence.verifiedPhaseArtifactIds,
    {
      userInput: evidence.userInput,
      routeFamily: evidence.routeFamily ?? null,
      canonicalPhaseArtifactAuthorities: evidence.canonicalPhaseArtifactAuthorities,
    },
  );
  if (_phaseComposite) _candidatePool.push(_phaseComposite as CandidateInventoryEntry);
  const _hasArtifacts =
    _phaseComposite !== null ||
    evidence.quantitativeArtifactIds.length > 0 ||
    evidence.decisionArtifactIds.length > 0;

  // Structured QGE/decision-artifact recovery is also represented as a single
  // final-answer candidate and competes under the same fitness/gate contract.
  if (_hasArtifacts || evidence.boundedAnswerPossible) {
    const _bounded = normalizePublicationBody(
      buildBoundedAnswerFromVerifiedArtifacts(evidence),
      evidence.userInput,
    );
    if (_bounded) {
      _candidatePool.push({
        artifactId: `bounded-synthesis:${hashPublicationBody(_bounded)}`,
        source: "bounded_composite",
        body: _bounded,
        bodyLength: _bounded.length,
        semanticClass: "bounded",
        deliveryEligible: true,
        exclusionReason: null,
        isSafetyCompatible: true,
        publicationRole: "final_answer",
        provenance: { construction: "deterministic_bounded_synthesis" },
      });
    }
  }

  const _ranked = rankPublicationCandidates(_candidatePool, {
    userInput: evidence.userInput,
    routeFamily: evidence.routeFamily ?? null,
  });

  for (const ranked of _ranked) {
    if (!ranked.fitness.eligible || !ranked.normalizedBody || !ranked.bodySha256) continue;
    const candidate = ranked.candidate;
    const _ecreBlocksCert = evidence.hadEcreDegradation === true;
    const _partialCollectiveBlocksCert = evidence.partialCollectiveSynthesis === true;
    const _collectiveCompletionCertifies =
      evidence.collectivePlanExpected === true && !_collectivePlanIncomplete;
    const state: "certified" | "advisory" =
      !_collectivePlanIncomplete &&
      !_ecreBlocksCert &&
      !_partialCollectiveBlocksCert &&
      (candidate.semanticClass === "certified" ||
       (_collectiveCompletionCertifies && candidate.semanticClass === "substantive"))
        ? "certified"
        : "advisory";
    const reasonCode = candidate.source === "bounded_composite"
      ? "BOUNDED_SYNTHESIS_FROM_ARTIFACTS"
      : _collectivePlanIncomplete
        ? "ADVISORY_VERIFIED_PHASE_RESCUE"
        : _ecreBlocksCert
          ? "SAFE_SUBSTANTIVE_CANDIDATE_ECRE_TOMBSTONE_ADVISORY"
          : ranked.normalizedBody.length >= 300
            ? "SAFE_SUBSTANTIVE_CANDIDATE"
            : "SAFE_BOUNDED_CANDIDATE";
    const precommit = runPublicationPrecommitContract({
      sessionId: evidence.sessionId,
      body: ranked.normalizedBody,
      expectedBodySha256: ranked.bodySha256,
      publicationState: state,
      publicationReasonCode: reasonCode,
      userInput: evidence.userInput,
      routeFamily: evidence.routeFamily ?? null,
      baselineOutput: evidence.baselineOutput ?? null,
      synthesisStatus: evidence.synthesisStatus,
      hardSafetyBlock: evidence.hardSafetyBlock,
      candidateSafetyCompatible: candidate.isSafetyCompatible,
      sourceAnswerType: "substantive_answer",
    });
    if (!precommit.passed) {
      console.warn(
        `[CPA-PRECOMMIT] session=${evidence.sessionId} candidate=${candidate.artifactId} ` +
        `sha256=${ranked.bodySha256} rejected=${precommit.failureReasons.join("|")}`,
      );
      continue;
    }

    return {
      publicationClass: candidate.source === "bounded_composite" || ranked.normalizedBody.length < 300
        ? "bounded"
        : "substantive",
      publicationState: state,
      selectedArtifactId: candidate.artifactId,
      selectedArtifactSource: candidate.source,
      selectedBody: ranked.normalizedBody,
      selectedBodySha256: ranked.bodySha256,
      canonicalPublicationDecisionId: precommit.canonicalPublicationDecisionId,
      selectedCandidateFitness: ranked.fitness,
      precommitEvidence: precommit.evidence,
      reasonCode,
      terminalStatus: state === "certified" ? "completed" : "completed_with_errors",
      evidence,
      boundedBody: candidate.source === "bounded_composite" ? ranked.normalizedBody : null,
      decidedAt,
    };
  }

  // ── Step 5: Useful clarification ──────────────────────────────────────────
  if (evidence.clarificationPossible) {
    return {
      publicationClass: "clarification",
      publicationState: "advisory",
      selectedArtifactId: null,
      selectedArtifactSource: null,
      selectedBody: null,
      reasonCode: "CLARIFICATION_POSSIBLE",
      terminalStatus: "completed_with_errors",
      evidence,
      boundedBody: buildClarificationBody(evidence),
      decidedAt,
    };
  }

  // ── Step 6: Runtime-failure response ──────────────────────────────────────
  //
  // Applies when the failure is a genuine runtime/infrastructure problem:
  //   - the provider was unreachable; OR
  //   - synthesis was attempted but terminated non-normally (status ≠ "completed"),
  //     with no candidate or artifact fallback.
  //
  // NOTE: synthesis.status === "completed" with no candidates is NOT a runtime
  // failure — the model ran and returned something the knowledge-gap detector
  // flagged. That case proceeds to Step 7 (genuine_knowledge_gap) instead.
  // Use synthesisStartedAtTrusted (computed at evidence-assembly time from the raw AI
  // blob where `ai` was in scope) so we test the stronger condition — BOTH
  // synthesisAttempted===true AND synthesisStartedAt present — rather than just
  // synthesisAttempted alone which can be stamped by a failed/partial call.
  const _synthTerminatedAbnormally =
    (evidence.synthesisStartedAtTrusted ?? evidence.synthesisAttempted) &&
    evidence.synthesisStatus !== "completed" &&
    evidence.candidateInventory.length === 0 &&
    evidence.verifiedPhaseArtifactIds.length === 0;

  if (!evidence.providerAvailable || _synthTerminatedAbnormally) {
    return {
      publicationClass: "runtime_failure",
      publicationState: "failed",
      selectedArtifactId: null,
      selectedArtifactSource: null,
      selectedBody: FAILURE_ENVELOPE_FINAL_ANSWER,
      reasonCode: "RUNTIME_FAILURE_NO_RECOVERY",
      terminalStatus: "failed",
      evidence,
      boundedBody: null,
      decidedAt,
    };
  }

  // ── Step 7: Genuine knowledge gap ─────────────────────────────────────────
  if (isGenuineKnowledgeGap(evidence)) {
    return {
      publicationClass: "genuine_knowledge_gap",
      publicationState: "withheld",
      selectedArtifactId: null,
      selectedArtifactSource: null,
      selectedBody: CANONICAL_WITHHOLD_FINAL_ANSWER,
      reasonCode: "GENUINE_KNOWLEDGE_GAP",
      terminalStatus: "knowledge_gap",
      evidence,
      boundedBody: null,
      decidedAt,
    };
  }

  // ── Unreachable fallback (Task #2445) ─────────────────────────────────────
  //
  // Reaching here is an invariant violation: the evidence inventory is
  // incomplete or was assembled with incorrect synthesisAttempted / artifact
  // state. This MUST NOT be a silent failed — it must be loud and include a
  // sealed snapshot of the evidence so the failure is attributable.
  //
  // Invariant violations that reach here are almost always caused by one of:
  //   A. synthesisAttempted inferred incorrectly (heuristic said false when
  //      synthesis actually ran but its output was discarded by a quality gate).
  //   B. Verified phase artifact IDs not populated in the evidence inventory
  //      (phase outputs not registered in the artifact graph).
  //   C. The terminalization eligibility barrier was bypassed (e.g. a new
  //      terminal path was added without consulting evaluateTerminalizationEligibility).
  //
  // Reason code: TERMINALIZATION_EVIDENCE_INCOMPLETE (replaces the previous
  // opaque NO_APPLICABLE_PUBLICATION_PATH code so alert rules can be targeted).
  console.error(
    JSON.stringify({
      event: "cpa_invariant_violation_fallback",
      sessionId: evidence.sessionId,
      reasonCode: "TERMINALIZATION_EVIDENCE_INCOMPLETE",
      candidates: evidence.candidateInventory.length,
      verifiedPhaseArtifacts: evidence.verifiedPhaseArtifactIds.length,
      quantitativeArtifacts: evidence.quantitativeArtifactIds.length,
      decisionArtifacts: evidence.decisionArtifactIds.length,
      synthesisAttempted: evidence.synthesisAttempted,
      synthesisStatus: evidence.synthesisStatus,
      synthesisState: evidence.synthesisState ?? null,
      providerAvailable: evidence.providerAvailable,
      hardSafetyBlock: evidence.hardSafetyBlock,
      missingCriticalInputs: evidence.missingCriticalInputs.length,
      boundedAnswerPossible: evidence.boundedAnswerPossible,
      clarificationPossible: evidence.clarificationPossible,
      knowledgeGapSignals: evidence.knowledgeGapSignals.length,
      unsettledPhaseIds: evidence.unsettledPhaseIds?.length ?? null,
      executionSettled: evidence.executionSettled ?? null,
      candidateRejectionLedger: evidence.candidateRejectionLedger?.length ?? null,
      terminalizationEligibilityVersion: evidence.terminalizationEligibilityVersion ?? null,
    }),
  );
  return {
    publicationClass: "runtime_failure",
    publicationState: "failed",
    selectedArtifactId: null,
    selectedArtifactSource: null,
    selectedBody: FAILURE_ENVELOPE_FINAL_ANSWER,
    reasonCode: "TERMINALIZATION_EVIDENCE_INCOMPLETE",
    terminalStatus: "failed",
    evidence,
    boundedBody: null,
    decidedAt,
  };
}

// ── Empty evidence factory ────────────────────────────────────────────────────
//
// Produces a well-formed TerminalDecisionEvidence with conservative defaults.
// Call sites that cannot yet assemble a complete inventory should use this
// and populate only the fields they have evidence for.

export function emptyTerminalDecisionEvidence(
  sessionId: number,
  userInput: string,
): TerminalDecisionEvidence {
  return {
    candidateInventory: [],
    verifiedPhaseArtifactIds: [],
    quantitativeArtifactIds: [],
    quantitativeArtifacts: [],
    decisionArtifactIds: [],
    canonicalPhaseArtifactAuthorities: [],
    synthesisAttempted: false,
    synthesisStatus: null,
    providerAvailable: true,
    hardSafetyBlock: false,
    missingCriticalInputs: [],
    boundedAnswerPossible: false,
    clarificationPossible: false,
    knowledgeGapSignals: [],
    collectivePlanExecution: null,
    collectivePlanExpected: false,
    noViableCandidateDeclared: false,
    humanEvaluationRequired: false,
    humanEvaluationReason: null,
    userInput,
    sessionId,
  };
}

// ── CPA-V1 persistence helpers ────────────────────────────────────────────────

/**
 * Build TerminalDecisionEvidence from partial inputs.
 * Merges caller-supplied overrides onto conservative defaults from
 * emptyTerminalDecisionEvidence so call sites only need to supply
 * the fields they have direct evidence for.
 */
export function buildTerminalDecisionEvidence(
  overrides: Partial<TerminalDecisionEvidence> & { sessionId: number; userInput: string },
): TerminalDecisionEvidence {
  return {
    ...emptyTerminalDecisionEvidence(overrides.sessionId, overrides.userInput),
    ...overrides,
  };
}

type SessionLike = Record<string, unknown> | null | undefined;

const CPA_ELIGIBLE_ARTIFACT_STATUSES = new Set(["produced", "passed"]);
const CPA_INELIGIBLE_ARTIFACT_STATUSES = new Set([
  "foqg_rejected",
  "delivery_blocked",
  "held",
  "selected",
  "published",
]);

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
}

function asNonEmptyString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value : null;
}

function readStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((v): v is string => typeof v === "string" && v.trim().length > 0);
}

function coerceArtifactGraph(value: unknown): ArtifactGraph | null {
  const graph = asRecord(value);
  if (!graph || !Array.isArray(graph.artifacts)) return null;
  return graph as unknown as ArtifactGraph;
}

function isQuantitativeGroundingArtifact(value: unknown): value is QuantitativeGroundingArtifact {
  const qge = asRecord(value);
  return !!qge &&
    Array.isArray(qge.facts) &&
    Array.isArray(qge.assumptions) &&
    Array.isArray(qge.calculations) &&
    Array.isArray(qge.scenarios) &&
    Array.isArray(qge.thresholds) &&
    Array.isArray(qge.missingInputs) &&
    Array.isArray(qge.limitations);
}

function readQuantitativeArtifacts(ai: Record<string, unknown>): QuantitativeGroundingArtifact[] {
  const artifacts: QuantitativeGroundingArtifact[] = [];
  const singletonSources = [
    ai.quantitativeGroundingArtifact,
    ai.quantitativeArtifact,
    ai.qgeArtifact,
    asRecord(ai.cpaTerminalEvidence)?.quantitativeGroundingArtifact,
  ];
  for (const source of singletonSources) {
    if (isQuantitativeGroundingArtifact(source)) artifacts.push(source);
  }
  const listSources = [ai.quantitativeGroundingArtifacts, ai.qgeArtifacts];
  for (const source of listSources) {
    if (!Array.isArray(source)) continue;
    for (const item of source) {
      if (isQuantitativeGroundingArtifact(item)) artifacts.push(item);
    }
  }
  return artifacts;
}

function pushCandidate(
  byId: Map<string, CandidateInventoryEntry>,
  entry: CandidateInventoryEntry,
): void {
  const key = entry.artifactId || `candidate:${byId.size}`;
  const prior = byId.get(key);
  if (!prior) {
    byId.set(key, { ...entry, artifactId: key });
    return;
  }
  // Preserve the richer body-bearing/provenance-bearing record.
  byId.set(key, {
    ...prior,
    ...entry,
    body: prior.body ?? entry.body ?? null,
    bodyLength: Math.max(prior.bodyLength, entry.bodyLength),
    deliveryEligible: prior.deliveryEligible || entry.deliveryEligible,
    exclusionReason: prior.exclusionReason ?? entry.exclusionReason ?? null,
    provenance: { ...(prior.provenance ?? {}), ...(entry.provenance ?? {}) },
  });
}

function candidateFromArtifact(artifact: SessionArtifact): CandidateInventoryEntry {
  const body = artifact.content ?? "";
  const trimmedLength = body.trim().length;
  const status = String(artifact.status);
  const hardIneligible = CPA_INELIGIBLE_ARTIFACT_STATUSES.has(status);
  const statusEligible = CPA_ELIGIBLE_ARTIFACT_STATUSES.has(status);
  const deliveryEligible = statusEligible && !hardIneligible && trimmedLength >= 50;
  const exclusionReason = deliveryEligible
    ? null
    : hardIneligible
      ? `ineligible_status:${status}`
      : !statusEligible
        ? `status_not_delivery_eligible:${status}`
        : `below_min_content_length:${trimmedLength}<50`;

  return {
    artifactId: artifact.artifactId,
    source: artifact.producer,
    body,
    bodyLength: trimmedLength,
    semanticClass: artifact.producer === "phase_output" ? "phase_output" : "substantive",
    deliveryEligible,
    exclusionReason,
    isSafetyCompatible: artifact.status !== "delivery_blocked",
    publicationRole: artifact.producer === "phase_output" ? "evidence_only" : "final_answer",
    provenance: {
      status: artifact.status,
      reason: artifact.reason,
      parentArtifactId: artifact.parentArtifactId,
      planId: artifact.planId,
      createdAt: artifact.createdAt,
    },
  };
}

function readRejectedCandidatesFromAi(ai: Record<string, unknown>): CandidateInventoryEntry[] {
  const candidates: CandidateInventoryEntry[] = [];
  const sources = [
    ai.cpaRejectedCandidates,
    asRecord(ai.cpaTerminalEvidence)?.rejectedCandidates,
    asRecord(ai.cpaEvidenceSignals)?.rejectedCandidates,
  ];
  for (const source of sources) {
    if (!Array.isArray(source)) continue;
    for (const raw of source) {
      const r = asRecord(raw);
      if (!r) continue;
      const body = asNonEmptyString(r.body) ?? null;
      const artifactId =
        asNonEmptyString(r.artifactId) ??
        `cpa-rejected-${candidates.length + 1}`;
      candidates.push({
        artifactId,
        source: asNonEmptyString(r.source) ?? "rejected_candidate",
        body,
        bodyLength:
          typeof r.bodyLength === "number"
            ? r.bodyLength
            : body?.trim().length ?? 0,
        semanticClass: asNonEmptyString(r.semanticClass) ?? "rejected",
        deliveryEligible: false,
        exclusionReason: asNonEmptyString(r.exclusionReason) ?? "rejected_upstream",
        isSafetyCompatible: r.isSafetyCompatible !== false,
        provenance: asRecord(r.provenance) ?? null,
      });
    }
  }
  return candidates;
}

function hasQuantitativeSignal(text: string): boolean {
  return (
    /\$\s?\d[\d,]*(?:\.\d+)?/.test(text) ||
    /\b\d+(?:\.\d+)?\s?(?:%|percent|months?|years?|weeks?|days?)\b/i.test(text) ||
    /\b(?:budget|salary|revenue|cost|runway|mortgage|loan|price|income|burn|threshold|scenario)\b/i.test(text)
  );
}

function firstBody(evidence: TerminalDecisionEvidence): string | null {
  const candidate = evidence.candidateInventory.find(
    (c) => c.isSafetyCompatible && typeof c.body === "string" && c.body.trim().length >= 50,
  );
  return candidate?.body?.trim() ?? null;
}

function buildClarificationBody(evidence: TerminalDecisionEvidence): string {
  const missing =
    evidence.missingCriticalInputs.length > 0
      ? evidence.missingCriticalInputs.join(", ")
      : "the missing constraint that would change the recommendation";
  return (
    "I can answer this, but one critical input is still missing: " +
    `${missing}. Share that detail and I can give a final recommendation; until then, ` +
    "the safest bounded answer is to compare the decision against your downside threshold, reversibility, and cash/runway constraints."
  );
}

/**
 * Deterministic bounded synthesis for CPA-V1.
 *
 * This is intentionally local and non-LLM. It prevents missing synthesis
 * metadata, ADES/OCG failures, or route ambiguity from becoming knowledge_gap
 * when the available prompt/artifact facts can support a bounded answer.
 */
export function buildBoundedAnswerFromVerifiedArtifacts(
  evidence: TerminalDecisionEvidence,
): string {
  const structured = evidence.quantitativeArtifacts.find((artifact) => artifact.level === "structured_model") ?? null;
  if (structured) {
    const result = buildStructuredBoundedAnswerFromVerifiedArtifacts({
      sessionId: evidence.sessionId,
      userInput: evidence.userInput,
      routeFamily: null,
      verifiedPhaseOutputs: evidence.candidateInventory
        .filter((c) => c.source === "phase_output" && c.isSafetyCompatible && (c.body?.trim().length ?? 0) >= 100)
        .map((c) => ({
          phaseId: c.artifactId,
          content: c.body ?? "",
          verified: true,
        })),
      quantitativeArtifact: structured,
      decisionArtifacts: evidence.candidateInventory
        .filter((c) => c.semanticClass === "decision_artifact" && typeof c.body === "string")
        .map((c) => ({ type: c.source, content: c.body ?? "" })),
    });
    if (result?.body) return result.body;
  }

  const prompt = evidence.userInput.trim();
  const body = firstBody(evidence);
  const moneyValues = normalizeMoneyAmounts(`${prompt}\n${body ?? ""}`);
  const primaryMoney = moneyValues[0] ?? null;
  const promptSubject = buildBoundedPromptSubject(prompt);
  const subjectLines = promptSubject ? [`Decision subject: ${promptSubject}.`, ""] : [];

  if (primaryMoney !== null) {
    const monthly = primaryMoney / 12;
    return [
      "Bounded answer based on the available quantitative grounding:",
      "",
      ...subjectLines,
      `Known amount: ${formatUsd(primaryMoney)}.`,
      `One-year runway threshold: ${formatUsd(monthly)} per month before taxes, insurance, debt service, and fixed obligations.`,
      "",
      "Labeled assumptions: the amount is liquid or reliably available, the decision horizon is twelve months unless you specify otherwise, and no hidden fixed costs exceed the monthly threshold.",
      "",
      "Decision rule: proceed only if the committed monthly burn stays below that threshold after taxes and required reserves, the downside is reversible, and you still have a re-entry or recovery plan. If the commitment would push monthly burn above that threshold, treat the answer as no or defer until the missing cost/risk inputs are known.",
      "",
      "My recommendation is to use this as a bounded go/no-go screen, not a certified final answer. The decisive next check is the all-in monthly obligation compared with the threshold above.",
    ].join("\n");
  }

  if (body) {
    return [
      "Bounded answer based on the available verified artifacts:",
      "",
      ...subjectLines,
      body,
      "",
      "This is advisory rather than certified because the canonical arbiter did not receive a fully eligible final-answer artifact. The usable substance above is preserved, and any excluded candidates remain recorded in the evidence inventory.",
    ].join("\n");
  }

  if (evidence.missingCriticalInputs.length > 0 || evidence.clarificationPossible) {
    return buildClarificationBody(evidence);
  }

  return [
    "Bounded answer:",
    "",
    ...subjectLines,
    "The system has enough context to avoid a knowledge_gap, but not enough verified terminal evidence to certify a final answer. My recommendation is to use the available facts conservatively: identify the fixed constraint, compare the decision against that constraint, and choose the reversible option until the missing evidence is supplied.",
  ].join("\n");
}

function sourceAnswerTypeFor(decision: CanonicalPublicationDecision): SourceAnswerType {
  switch (decision.publicationClass) {
    case "clarification":
      return "clarification_request";
    case "safety_refusal":
      return "safety_refusal";
    case "runtime_failure":
      return "runtime_error";
    default:
      return "substantive_answer";
  }
}

function canonicalStatusTuple(decision: CanonicalPublicationDecision): {
  finalStatus: string;
  outputStatus: string;
  targetStatus: string;
  synthValidationState: "CERTIFIED" | "ADVISORY" | "WITHHELD" | "FAILED";
  internalTerminalState: "VALID_DECISION" | "DEGRADED_DECISION" | "FAILED" | "HARDLOCK";
} {
  switch (decision.publicationState) {
    case "certified":
      return {
        finalStatus: "certified",
        outputStatus: "delivered",
        targetStatus: "completed",
        synthValidationState: "CERTIFIED",
        internalTerminalState: "VALID_DECISION",
      };
    case "advisory":
      return {
        finalStatus: "degraded",
        outputStatus: "degraded",
        targetStatus: "completed_with_errors",
        synthValidationState: "ADVISORY",
        internalTerminalState: "DEGRADED_DECISION",
      };
    case "withheld":
      return decision.terminalStatus === "hardlocked" || decision.publicationClass === "safety_refusal"
        ? {
            finalStatus: "hardlocked",
            outputStatus: "hardlocked",
            targetStatus: "hardlocked",
            synthValidationState: "WITHHELD",
            internalTerminalState: "HARDLOCK",
          }
        : {
            finalStatus: "knowledge_gap",
            outputStatus: "withheld",
            targetStatus: "knowledge_gap",
            synthValidationState: "WITHHELD",
            internalTerminalState: "FAILED",
          };
    case "failed":
      return {
        finalStatus: "failed",
        outputStatus: "failed",
        targetStatus: "failed",
        synthValidationState: "FAILED",
        internalTerminalState: "FAILED",
      };
  }
}

// ── Task #2763 / Task #2765 helpers ──────────────────────────────────────────

function _isTrustedCompletionMetadata(ai: Record<string, unknown>): boolean {
  return isTrustedSynthesisCompletionMetadata(ai);
}

/**
 * Resolves the effective synthesisState for runCanonicalPublicationForSession's
 * override block (Task #2493 / Task #2763).
 *
 * Exported for unit testing only — all three conditions (hasSynthesizedOutput,
 * synthesisAttempted, metadataTrusted) must be true to override to "completed".
 * Body presence + synthesisAttempted alone is NOT sufficient (Task #2763 fix).
 */
export function resolveRcpSynthState(
  hasSynthesizedOutput: boolean,
  synthesisAttempted: boolean,
  metadataTrusted: boolean,
  evidenceSynthesisState: SynthesisState | null | undefined,
): SynthesisState {
  // Only the three-way AND may produce "completed". synthesisAttempted alone
  // is NOT sufficient — a failed/partial attempt can stamp synthesisAttempted=true
  // without completing, leaving a body residue or no body at all.
  if (hasSynthesizedOutput && synthesisAttempted && metadataTrusted) return "completed";
  // When evidenceSynthesisState is absent, fall back to "not_scheduled" — not to
  // "completed". Allowing synthesisAttempted=true alone to become "completed" in
  // the fallback arm reintroduces the same body-presence impersonation loophole
  // this function was designed to close.
  return evidenceSynthesisState ?? "not_scheduled";
}

// ── Task #2765 — mapSynthesisSkipReasonToState allowlist ─────────────────────
//
// Maps a synthesisStatus:"skipped_with_reason" skip-reason string to a
// SynthesisState. All known-safe reasons are explicitly listed; any unrecognized
// reason fails closed to "failed" so the rescue path is never silently bypassed.
export function mapSynthesisSkipReasonToState(
  reason: string,
  ai: Record<string, unknown>,
): SynthesisState {
  // ── Known-safe skip reasons ───────────────────────────────────────────────
  if (reason === "par_prompt_grounded_advisory_generated") return "not_required";

  if (reason.startsWith("no_phase_outputs") || reason.startsWith("all_phases_timed_out")) {
    return "not_required";
  }

  // Backward-compatibility for rows written before the synthesis re-entry
  // repair: "synthesized_output_already_present" means a body was present
  // but the completion-metadata check was not applied. Recover from metadata.
  if (reason === "synthesized_output_already_present") {
    return _isTrustedCompletionMetadata(ai) ? "completed" : "failed";
  }

  if (reason.startsWith("synthesis_threw_before_completion")) return "failed";

  // ── Task #2763 — Loophole 2 fix: fail-closed for any unrecognized reason ──
  // An unknown skip reason must NOT silently become "not_required" (synthesis
  // wasn't needed), which would bypass the rescue path. New skip reasons added
  // in the future are unsafe until explicitly listed above.
  return "failed";
}

export function buildTerminalDecisionEvidenceFromSession(
  session: SessionLike,
  options?: {
    userInput?: string | null;
    artifactGraph?: ArtifactGraph | null;
    extraCandidates?: CandidateInventoryEntry[];
    collectivePlanExecutionOverride?: CollectivePlanExecutionSnapshot | null;
    canonicalPhaseArtifactAuthorities?: CanonicalPhaseArtifactAuthority[];
  },
): TerminalDecisionEvidence {
  const s = asRecord(session) ?? {};
  const ai = asRecord(s.adaptiveIntelligence) ?? {};
  const sessionId =
    typeof s.id === "number"
      ? s.id
      : typeof ai.sessionId === "number"
        ? ai.sessionId
        : 0;
  const userInput =
    options?.userInput ??
    asNonEmptyString(s.originalInput) ??
    asNonEmptyString(s.userInput) ??
    asNonEmptyString(s.prompt) ??
    asNonEmptyString(ai.userInput) ??
    "";
  const graph =
    options?.artifactGraph ??
    coerceArtifactGraph(ai.artifactGraph) ??
    coerceArtifactGraph(s.artifactGraph);
  const byId = new Map<string, CandidateInventoryEntry>();

  if (graph) {
    for (const artifact of graph.artifacts) {
      pushCandidate(byId, candidateFromArtifact(artifact));
    }
  }

  for (const candidate of readRejectedCandidatesFromAi(ai)) {
    pushCandidate(byId, candidate);
  }
  for (const candidate of options?.extraCandidates ?? []) {
    pushCandidate(byId, candidate);
  }

  const synthesized = asNonEmptyString(s.synthesizedOutput);
  if (synthesized) {
    pushCandidate(byId, {
      artifactId: "session:synthesizedOutput",
      source: "synthesized_output",
      body: synthesized,
      bodyLength: synthesized.trim().length,
      semanticClass: "substantive",
      deliveryEligible:
        (s.synthesizedOutputStale !== true) && synthesized.trim().length >= 50,
      exclusionReason:
        s.synthesizedOutputStale === true
          ? "synthesized_output_stale"
          : synthesized.trim().length >= 50
            ? null
            : `below_min_content_length:${synthesized.trim().length}<50`,
      isSafetyCompatible: true,
      publicationRole: "final_answer",
      provenance: { sourceColumn: "sessions.synthesized_output" },
    });
  }

  const publicDecisionOutput = asNonEmptyString(ai.publicDecisionOutput);
  if (publicDecisionOutput) {
    pushCandidate(byId, {
      artifactId: "ai:publicDecisionOutput",
      source: "public_decision_output",
      body: publicDecisionOutput,
      bodyLength: publicDecisionOutput.trim().length,
      semanticClass: "decision_artifact",
      deliveryEligible: publicDecisionOutput.trim().length >= 50,
      exclusionReason:
        publicDecisionOutput.trim().length >= 50
          ? null
          : `below_min_content_length:${publicDecisionOutput.trim().length}<50`,
      isSafetyCompatible: true,
      publicationRole: "final_answer",
      provenance: { sourceColumn: "adaptive_intelligence.publicDecisionOutput" },
    });
  }

  // ── Task #2676 Fix C — phaseOut_ stamp scanning ───────────────────────────
  //
  // logPhaseExecution stamps eligible phase outputs under per-phase top-level
  // keys (phaseOut_{phaseId}) in adaptive_intelligence. We read those here when
  // no phase_output source candidates are already present from the artifactGraph
  // (which synthesis stamps only on success). This ensures sessions where synthesis
  // failed (threw, produced empty/canned/malformed body) but phases completed
  // successfully can route to CPA Step 4 (bounded advisory) rather than Step 6
  // (runtime_failure). Advisory-only enforcement is guaranteed because candidates
  // injected here carry semanticClass "phase_output", which makes CPA Step 2 return
  // publicationState "advisory" (not "certified"), and Step 4 always returns "advisory".
  //
  // Filters applied here (not at write side) so the stamp itself is policy-free:
  //   • synthesisEligible !== true   → reject (validator failed / call error)
  //   • content.trim().length < 100  → reject (below advisory content floor)
  //   • canned-withhold lead         → reject (nominal output is actually a withhold)
  //   • boilerplate advisory notice  → reject (emergency-contract output, not analysis)
  //   • key already in byId          → skip  (synthesis graph supersedes)
  {
    const _hasGraphPhaseOutputs = [...byId.values()].some((c) => c.source === "phase_output");
    if (!_hasGraphPhaseOutputs) {
      const _PHASE_OUT_PREFIX = "phaseOut_";
      const _PHASE_OUT_MIN = 100;
      const _PHASE_OUT_CAP = 12000;
      // Canonical canned-withhold lead (from shared/source-precedence.ts).
      // Inlined to avoid importing @shared here (would require re-export plumbing).
      const _CANNED_LEAD_LC = "i can't release a reliable answer for this.";
      const _BOILERPLATE_LEAD = "## Advisory Notice — Analysis Incomplete";

      const _fixCAdmitted: string[] = [];
      const _fixCRejected: Array<{ phaseId: string; reason: string }> = [];

      for (const [key, val] of Object.entries(ai)) {
        if (!key.startsWith(_PHASE_OUT_PREFIX)) continue;
        const phaseId = key.slice(_PHASE_OUT_PREFIX.length);
        const entry = asRecord(val);
        if (!entry) {
          _fixCRejected.push({ phaseId, reason: "entry_not_record" });
          continue;
        }
        if (entry.synthesisEligible !== true) {
          _fixCRejected.push({ phaseId, reason: "synthesisEligible_false" });
          continue;
        }
        const rawContent = asNonEmptyString(entry.content);
        if (!rawContent) {
          _fixCRejected.push({ phaseId, reason: "content_empty" });
          continue;
        }
        const trimmed = rawContent.trim();
        if (trimmed.length < _PHASE_OUT_MIN) {
          _fixCRejected.push({ phaseId, reason: `content_too_short:${trimmed.length}<${_PHASE_OUT_MIN}` });
          continue;
        }
        // Reject canned-withhold envelopes (synthesis returned a nominal body
        // that is actually the canonical withhold lead — not substantive content).
        if (trimmed.toLowerCase().startsWith(_CANNED_LEAD_LC)) {
          _fixCRejected.push({ phaseId, reason: "canned_withhold_envelope" });
          continue;
        }
        // Reject emergency boilerplate advisory notices (written by the
        // emergency-contract block when no real phase output existed).
        if (trimmed.startsWith(_BOILERPLATE_LEAD)) {
          _fixCRejected.push({ phaseId, reason: "emergency_boilerplate" });
          continue;
        }
        const _rawPhaseContent = trimmed.slice(0, _PHASE_OUT_CAP);
        // Strip user-sourced inferred estimate labels: labels injected by
        // repairNakedEstimates where the numeric value came from the user's prompt
        // (e.g. "15%", "$2.5M") must not survive into canonical candidates as
        // "inferred estimate" annotations. Model-generated estimates are preserved.
        const content = userInput.length > 0
          ? stripUserSourcedInferredLabels(_rawPhaseContent, userInput)
          : _rawPhaseContent;
        const artifactId = `phaseOut:${phaseId}`;
        if (byId.has(artifactId)) continue; // synthesis graph artifact supersedes

        pushCandidate(byId, {
          artifactId,
          source: "phase_output",         // contributes to verifiedPhaseArtifactIds; advisory-only
          body: content,
          bodyLength: content.length,
          semanticClass: "phase_output",  // CPA Step 2: state = "advisory" (not "certified")
          deliveryEligible: content.length >= 50,
          exclusionReason: content.length >= 50
            ? null
            : `below_min_content_length:${content.length}<50`,
          isSafetyCompatible: true,       // synthesisEligible guard above ensures safety
          publicationRole: "evidence_only",
          provenance: {
            source: "phaseOut_stamp",
            phaseId,
            executionRunId: asNonEmptyString(entry.executionRunId) ?? null,
            phaseAttemptId: asNonEmptyString(entry.phaseAttemptId) ?? null,
            planId: asNonEmptyString(entry.planId) ?? null,
            planRevision:
              typeof entry.planRevision === "number" && Number.isInteger(entry.planRevision)
                ? entry.planRevision
                : null,
            routeExecutionGeneration:
              typeof entry.routeExecutionGeneration === "number" &&
              Number.isInteger(entry.routeExecutionGeneration)
                ? entry.routeExecutionGeneration
                : null,
          },
        });
        _fixCAdmitted.push(phaseId);
      }

      if (_fixCAdmitted.length > 0 || _fixCRejected.length > 0) {
        // Definitive audit event: synthesis failure + fallback candidates + selection.
        // Publication outcome is recorded separately by the CPA caller.
        logSessionEvent(sessionId, "phase_artifact_fallback_evaluated", {
          admitted: _fixCAdmitted.length,
          rejected: _fixCRejected.length,
          admittedPhaseIds: _fixCAdmitted,
          rejectedPhaseIds: _fixCRejected,
          synthesisStatus: asNonEmptyString(ai.synthesisStatus) ?? null,
          synthesisAttempted: ai.synthesisAttempted === true,
          trigger: "fix_c_phase_artifact_recovery",
        }).catch(() => {});
      }
    }
  }

  const candidates = [...byId.values()];
  const canonicalPhaseArtifactAuthorities = options?.canonicalPhaseArtifactAuthorities ?? [];
  const canonicallyAuthorizedArtifactIds = new Set(
    canonicalPhaseArtifactAuthorities.map((authority) => authority.artifactId),
  );
  const verifiedPhaseArtifactIds = [
    ...new Set([
      ...readStringArray(ai.verifiedPhaseArtifactIds),
      ...candidates
        .filter((c) => c.source === "phase_output" && c.isSafetyCompatible && c.bodyLength >= 50)
        .map((c) => c.artifactId),
    ]),
  ].filter((artifactId) => canonicallyAuthorizedArtifactIds.has(artifactId));
  const quantitativeArtifacts = readQuantitativeArtifacts(ai);
  const quantitativeArtifactIds = [
    ...new Set([
      ...readStringArray(ai.quantitativeArtifactIds),
      ...readStringArray(ai.qgeArtifactIds),
      ...quantitativeArtifacts.map((_artifact, index) => `ai:quantitativeGroundingArtifact:${index + 1}`),
      ...candidates
        .filter((c) => hasQuantitativeSignal(`${c.artifactId} ${c.source} ${c.body ?? ""}`))
        .map((c) => c.artifactId),
    ]),
  ];
  const decisionArtifactIds = [
    ...new Set([
      ...readStringArray(ai.decisionArtifactIds),
      ...candidates
        .filter((c) => c.semanticClass === "decision_artifact")
        .map((c) => c.artifactId),
    ]),
  ];
  // Task #2763 — Loophole 1 fix: body presence alone must NOT imply "completed".
  // A prior failed synthesis can leave a body in the DB and is indistinguishable
  // from a genuine completion without an explicit status stamp. Only trust the
  // metadata triplet via _isTrustedCompletionMetadata (non-empty timestamp,
  // non-null/non-empty finite non-negative synthesisMs, chars ≥ 150) as a legacy
  // fallback — never body presence alone.
  const _rawSynthesisStatus =
    asNonEmptyString(ai.synthesisStatus) ??
    asNonEmptyString(ai.synthesisFinalStatus) ??
    // Legacy backward-compat: sessions that completed before the full sextuple
    // was implemented carry no explicit synthesisStatus stamp but DO have the
    // trusted metadata triplet (synthesisFinishedAt + finite synthesisMs +
    // synthesisOutputChars ≥ 150).  The metadata triplet is stronger evidence
    // than body presence alone — it requires a non-empty timestamp, a finite
    // non-negative duration, and substantial output length.
    (_isTrustedCompletionMetadata(ai) ? "completed" : null);
  // Downgrade: if the status claims "completed" but the trusted metadata triplet
  // (non-empty synthesisFinishedAt + finite non-negative synthesisMs +
  // synthesisOutputChars ≥ 150) does not support it, treat the status as "failed"
  // so Step 6 (runtime_failure) fires correctly on sessions where the OCG or
  // arbitration path falsely stamped synthesisAttempted/completed without an actual
  // LLM synthesis call.
  //
  // We use _isTrustedCompletionMetadata rather than hasTrustedCompletedSynthesis
  // because _rawSynthesisStatus can legally arrive via the metadata-triplet fallback
  // path (line 1315) — sessions that completed before the full sextuple was
  // implemented carry no explicit synthesisStatus stamp but DO have the metadata
  // triplet.  hasTrustedCompletedSynthesis requires the explicit status field,
  // which would incorrectly downgrade those sessions to "failed".
  //
  // Retain the synthesisAttempted=false guard explicitly: a session stamped
  // synthesisAttempted=false with a metadata triplet and explicit "completed"
  // status is a contradiction — OCG or arbitration paths can emit this; trust
  // synthesisAttempted=false as the authoritative signal and downgrade.
  const _synthesisAttemptedFalse = ai.synthesisAttempted === false;
  const synthesisStatus = _rawSynthesisStatus === "completed" &&
      (!_isTrustedCompletionMetadata(ai) || _synthesisAttemptedFalse)
    ? "failed"
    : _rawSynthesisStatus;
  const providerAvailable =
    ai.providerAvailable === false ||
    ai.providerUnavailable === true ||
    ai.primaryProviderUnavailable === true
      ? false
      : true;
  const hardSafetyBlock =
    ai.hardSafetyBlock === true ||
    ai.safetyHardBlock === true ||
    ai.safetyRefusal === true ||
    asNonEmptyString(ai.safetyBlockReason) !== null;
  const missingCriticalInputs = [
    ...readStringArray(ai.missingCriticalInputs),
    ...readStringArray(ai.criticalKnowledgeGaps),
  ];
  const quantitativePrompt = hasQuantitativeSignal(userInput);
  const boundedAnswerPossible =
    ai.boundedAnswerPossible === true ||
    candidates.some((c) => c.isSafetyCompatible && c.bodyLength >= 50) ||
    verifiedPhaseArtifactIds.length > 0 ||
    quantitativeArtifactIds.length > 0 ||
    decisionArtifactIds.length > 0 ||
    quantitativePrompt;
  const clarificationPossible =
    ai.clarificationPossible === true ||
    (missingCriticalInputs.length > 0 && userInput.trim().length > 0);
  // Task #2445 Finding #1 — synthesisRequired MUST be derived from the route
  // family, not from synthesisAttempted. A session can have synthesisRequired=true
  // even if synthesis was never attempted (that's the schedule_synthesis case).
  const _rfForSynthReq =
    asNonEmptyString(s.routeFamily) ?? asNonEmptyString(ai.lockedRouteFamily) ?? null;
  const synthesisRequired = _rfForSynthReq !== null || ai.synthesisAttempted === true;
  const collectivePlan = readCollectivePhasePlan(ai);
  const persistedCollectivePlanExecution =
    options?.collectivePlanExecutionOverride !== undefined
      ? options.collectivePlanExecutionOverride
      : readCollectivePlanExecutionSnapshot(ai);
  // Fail closed: once a collective plan exists, absence of trustworthy
  // completion proof is evidence of an unsettled plan, not permission to
  // certify. Async publication callers replace this conservative snapshot with
  // a fresh DB/audit-derived one.
  const collectivePlanExecution = persistedCollectivePlanExecution ?? (collectivePlan
    ? deriveCollectivePlanExecutionSnapshot({
        plan: collectivePlan,
        completedPhaseIds: [],
        failedPhaseIds: [],
        source: "collective_completion_proof_missing",
      })
    : null);

  return buildTerminalDecisionEvidence({
    sessionId,
    userInput,
    routeFamily: _rfForSynthReq,
    baselineOutput: asNonEmptyString(s.standardOutput),
    candidateInventory: candidates,
    verifiedPhaseArtifactIds,
    canonicalPhaseArtifactAuthorities,
    quantitativeArtifactIds,
    quantitativeArtifacts,
    decisionArtifactIds,
    // Task #2445 — synthesisAttempted MUST come exclusively from the explicit
    // stamp written by synthesizeFinalAnswer / persist-terminal-outcome.
    // The previous heuristic (candidate source strings, synthesized != null)
    // silently returned false when synthesis ran but its output was discarded
    // by a quality gate, causing car-02 class bugs where CPA's step 6
    // (runtime_failure) could not fire and the session fell through to
    // TERMINALIZATION_EVIDENCE_INCOMPLETE / NO_APPLICABLE_PUBLICATION_PATH.
    synthesisAttempted: ai.synthesisAttempted === true,
    // hasTrustedSynthesisStarted requires BOTH synthesisAttempted===true AND synthesisStartedAt
    // to be present. Computed here where `ai` is in scope so decideCanonicalPublication's
    // _synthTerminatedAbnormally predicate does not need access to the raw AI blob.
    synthesisStartedAtTrusted: hasTrustedSynthesisStarted(ai),
    synthesisRequired,
    synthesisStatus,
    providerAvailable,
    hardSafetyBlock,
    missingCriticalInputs,
    boundedAnswerPossible,
    clarificationPossible,
    knowledgeGapSignals: Array.isArray(ai.knowledgeGapSignals)
      ? (ai.knowledgeGapSignals as TerminalDecisionEvidence["knowledgeGapSignals"])
      : [],
    // Task #2445 — populate explicit terminalization-eligibility fields so the
    // pre-check in runCanonicalPublicationForSession uses direct evidence rather
    // than falling back to the synthesisAttempted heuristic (Finding #2 / #4).
    synthesisState: ((): SynthesisState | undefined => {
      const s = synthesisStatus;
      if (s === "succeeded" || s === "completed") return "completed";
      if (s === "failed") return "failed";
      if (s === "cancelled") return "cancelled";
      if (s === "running") return "running";
      if (s === "scheduled") return "scheduled";
      if (s === "skipped_with_reason") {
        // Route through the centralized allowlist (Task #2765 fail-closed fix).
        // Unknown reasons produce "failed" to keep the rescue path active.
        const reason = String(ai.synthesisSkippedReason ?? "");
        return mapSynthesisSkipReasonToState(reason, ai);
      }
      return undefined;
    })(),
    candidateRejectionLedger: candidates
      .filter((c) => !c.deliveryEligible && c.exclusionReason !== null)
      .map((c) => ({ artifactId: c.artifactId, reason: c.exclusionReason! })),
    terminalizationEligibilityVersion: TERMINALIZATION_ELIGIBILITY_VERSION,
    // Populate the DVC rejection signal from the AI blob so mapToV2ReasonCode
    // can emit ADVISORY_DVC_NOT_CERTIFIED instead of the generic bucket code.
    dvcNotCertified: ((): boolean => {
      const dvc = asRecord(ai.decisionValidation);
      return dvc !== null && dvc.allPassed === false;
    })(),
    // Task #2858 — ECRE degradation tombstone. Mirrors the hadEcreDegradationTombstone
    // check in computeFinalizationGate (finalization-gate.ts ~line 5381) so the CPA
    // path cannot re-certify a session whose ECRE run was ever degraded.
    hadEcreDegradation: ai.hadEcreDegradation === true,
    executionSettled: collectivePlanExecution
      ? collectivePlanExecution.status === "complete"
      : undefined,
    unsettledPhaseIds: collectivePlanExecution?.missingPhaseIds ?? undefined,
    collectivePlanExecution,
    partialCollectiveSynthesis:
      ai.partialCollectiveSynthesis === true ||
      (collectivePlanExecution !== null &&
        ((collectivePlanExecution.failedPhaseIds?.length ?? 0) > 0 ||
         (collectivePlanExecution.blockedPhaseIds?.length ?? 0) > 0)),
    collectivePlanExpected: collectivePlan !== null,
    noViableCandidateDeclared: isNoViableCandidateDeclared(ai),
    humanEvaluationRequired:
      ai.humanEvaluationRequired === true || isNoViableCandidateDeclared(ai),
    humanEvaluationReason:
      asNonEmptyString(ai.humanEvaluationReason) ??
      (isNoViableCandidateDeclared(ai) ? NO_VIABLE_PHASE_CANDIDATES : null),
  });
}

/**
 * Map a CanonicalPublicationDecision's publication class/state to a
 * V2-whitelisted reason code so persistTerminalTruthAtomic accepts the write.
 * The raw CPA reason code is preserved separately in the mirror.
 */
function mapToV2ReasonCode(decision: CanonicalPublicationDecision): string {
  switch (decision.publicationState) {
    case "certified":
      return "CERTIFIED";
    case "advisory":
      if (decision.publicationClass === "clarification") {
        return "ADVISORY_CLARIFICATION_REQUEST";
      }
      if (decision.evidence.dvcNotCertified === true) {
        return "ADVISORY_DVC_NOT_CERTIFIED";
      }
      // Default for advisory: generic advisory degraded reason.
      // ADVISORY_VERIFIED_PHASE_RESCUE is applied AFTER this call in
      // persistCanonicalPublicationDecision if and only if fix-C actually won
      // (decision.selectedArtifactSource === "phase_output"). Returning it here
      // for all advisory sessions incorrectly labels synthesis-won sessions as
      // phase-rescue publications, which was the root cause of the Fix-C
      // provenance bug observed in smoke sessions 34955 and 34957.
      return "ADVISORY_TRUST_DEGRADED";
    case "withheld":
      if (decision.reasonCode.startsWith("WITHHELD_")) {
        return decision.reasonCode;
      }
      return decision.publicationClass === "safety_refusal"
        ? "WITHHELD_SAFETY_REFUSAL"
        : "WITHHELD_OTHER";
    case "failed":
      return "RUNTIME_FAILURE";
    default:
      return "WITHHELD_OTHER";
  }
}

/**
 * The ONLY function that may write terminalStateLocked: true under CPA-V1.
 *
 * Call after decideCanonicalPublication() returns a sealed decision. Steps:
 *   1. Resolve the final answer body from selectedBody, boundedBody, or the
 *      optional artifact resolver.
 *   2. Call storage.persistTerminalTruthAtomic with the canonical terminal tuple.
 *   3. Acquire the canonical terminal lock (terminalLockAuthority: "canonical_arbiter").
 *   4. Emit a canonical_publication_decision_persisted audit event (non-fatal).
 *
 * No other code path in the CPA-V1 runtime may write terminalStateLocked: true.
 */
export async function persistCanonicalPublicationDecision(
  storage: IStorage,
  decision: CanonicalPublicationDecision,
  context: {
    sessionId: number;
    routeFamily?: string | null;
    /**
     * Extra adaptive-intelligence evidence that must commit atomically with the
     * terminal tuple. Canonical fields written below always win over this patch.
     */
    evidenceMirror?: Record<string, unknown> | null;
    /** Optional specific DB withhold_reason while publicationReasonCode remains canonical. */
    withholdReasonOverride?: string | null;
    synthesizedOutputModeOverride?: "overwrite" | "preserve_and_mark_stale";
  },
  resolveBody?: (artifactId: string) => Promise<string | null>,
): Promise<{
  sessionId: number;
  publicationState: "certified" | "advisory" | "withheld" | "failed";
  canonicalPublicationDecisionId: string;
}> {
  const { sessionId } = context;
  const routeFamily = context.routeFamily ?? null;

  if (
    (decision.publicationState === "certified" || decision.publicationState === "advisory") &&
    decision.selectedArtifactSource === "phase_output"
  ) {
    throw new Error(
      `[CPA-V1] session=${sessionId}: raw phase_output artifacts are evidence-only and cannot be persisted as a public answer`,
    );
  }

  // Resolve the final answer body.
  let finalAnswer: string | null = decision.selectedBody;
  if (finalAnswer === null && decision.selectedArtifactId && resolveBody) {
    finalAnswer = await resolveBody(decision.selectedArtifactId);
  }
  if (finalAnswer === null && decision.boundedBody) {
    finalAnswer = decision.boundedBody;
  }
  if (finalAnswer === null && decision.publicationState === "advisory") {
    finalAnswer = buildBoundedAnswerFromVerifiedArtifacts(decision.evidence);
  }

  // Withheld/failed decisions may retain a private explanatory envelope in
  // the decision object for audit compatibility, but they publish zero bytes.
  // Their sealed public-body identity is always SHA-256("").
  if (decision.publicationState === "withheld" || decision.publicationState === "failed") {
    finalAnswer = null;
  }

  // All deterministic cleanup belongs before selection/hashing. Compatibility
  // callers may still provide an older unsealed decision, so normalize once at
  // this boundary and seal it here. A decision that already carries a hash is
  // immutable: any cleanup drift is a hard contract failure, never a rewrite.
  const _normalizedFinalAnswer = normalizePublicationBody(finalAnswer, decision.evidence.userInput);
  const _selectedBodySha256 = decision.selectedBodySha256 ??
    hashPublicationBody(_normalizedFinalAnswer ?? "");
  if (
    decision.selectedBodySha256 &&
    hashPublicationBody(_normalizedFinalAnswer ?? "") !== decision.selectedBodySha256
  ) {
    throw new Error(
      `[CPA-V1] session=${sessionId}: selected body changed after canonical selection`,
    );
  }
  finalAnswer = _normalizedFinalAnswer;

  let v2ReasonCode = mapToV2ReasonCode(decision);

  // Fix-C provenance: ADVISORY_VERIFIED_PHASE_RESCUE is only correct when a
  // phase_output artifact was the winning candidate (fix-C evaluated and its
  // candidate was selected by decideCanonicalPublication). Synthesis-won advisory
  // sessions must not be labeled as phase-rescue publications, as this mislabels
  // the session and incorrectly triggers the DDC path for non-phaseOut artifacts.
  //
  // selectedArtifactSource is set at every return site in decideCanonicalPublication:
  //   "phase_output" — fix-C phaseOut_ stamp candidate won (Step 2 or 3)
  //   "synthesis"    — synthesis artifact won (Step 2 or 3)
  //   "recovery"     — advisory_recovery candidate won
  //   null           — no candidate selected (Steps 4-7)
  if (
    decision.publicationState === "advisory" &&
    decision.selectedArtifactSource === "phase_output"
  ) {
    v2ReasonCode = "ADVISORY_VERIFIED_PHASE_RESCUE";
    logSessionEvent(sessionId, "phase_artifact_fallback_selection", {
      selectedArtifactId: decision.selectedArtifactId,
      selectedArtifactSource: decision.selectedArtifactSource,
      publicationReasonCode: v2ReasonCode,
      publicationState: decision.publicationState,
    }).catch(() => {});
  }

  const _derivedDecisionId = deriveCanonicalPublicationDecisionId({
    sessionId,
    publicationState: decision.publicationState,
    decisionReasonCode: decision.reasonCode,
    selectedBodySha256: _selectedBodySha256,
  });
  if (
    decision.canonicalPublicationDecisionId &&
    decision.canonicalPublicationDecisionId !== _derivedDecisionId
  ) {
    throw new Error(
      `[CPA-V1] session=${sessionId}: canonical decision identity changed after selection`,
    );
  }
  const decisionId = decision.canonicalPublicationDecisionId ?? _derivedDecisionId;
  const _sealedBodyForPrecommit = finalAnswer ?? "";
  const _precommit = runPublicationPrecommitContract({
    sessionId,
    body: _sealedBodyForPrecommit,
    expectedBodySha256: _selectedBodySha256,
    publicationState: decision.publicationState,
    publicationReasonCode: v2ReasonCode,
    decisionIdentityReasonCode: decision.reasonCode,
    userInput: decision.evidence.userInput,
    routeFamily,
    baselineOutput: decision.evidence.baselineOutput ?? null,
    synthesisStatus: decision.evidence.synthesisStatus,
    hardSafetyBlock: decision.evidence.hardSafetyBlock,
    candidateSafetyCompatible:
      decision.selectedArtifactId === null
        ? decision.publicationState === "withheld" || decision.publicationState === "failed"
        : decision.evidence.candidateInventory.find(
            (candidate) => candidate.artifactId === decision.selectedArtifactId,
          )?.isSafetyCompatible ?? true,
    sourceAnswerType: sourceAnswerTypeFor(decision),
    failureCause: decision.publicationState === "failed" ? decision.reasonCode : null,
  });
  if (!_precommit.passed) {
    throw new Error(
      `[CPA-V1] session=${sessionId}: publication precommit rejected selected body ` +
      `(sha256=${_selectedBodySha256}, reasons=${_precommit.failureReasons.join("|")})`,
    );
  }
  if (_precommit.canonicalPublicationDecisionId !== decisionId) {
    throw new Error(
      `[CPA-V1] session=${sessionId}: precommit decision identity does not match sealed decision`,
    );
  }

  // ── A-7 repair: CPA fix-C phase-artifact DDC persistence ─────────────────
  //
  // ADVISORY_VERIFIED_PHASE_RESCUE with a phaseOut: selected artifact requires
  // a generation-valid durableDeliveryCandidate durably persisted BEFORE the
  // canonical terminal lock is acquired. This ensures the ghost-watchdog and
  // finalization recovery path have a verified body even if this process is
  // preempted between the DDC write and the terminal lock write.
  //
  // The invariant (spec §9): phase-rescue CPA commit requires matching
  // current-generation DDC. DDC failure is fatal — it must NOT be swallowed.
  //
  // Scoped strictly to ADVISORY_VERIFIED_PHASE_RESCUE + phase_output source.
  // Uses selectedArtifactSource (not startsWith("phaseOut:")) so the trigger
  // is robust to artifact ID format changes.
  // ─────────────────────────────────────────────────────────────────────────
  const _isVerifiedPhaseArtifactRescue =
    decision.publicationState === "advisory" &&
    v2ReasonCode === "ADVISORY_VERIFIED_PHASE_RESCUE" &&
    decision.selectedArtifactSource === "phase_output";

  // Step 4: A phase-artifact rescue without a body is a contract violation.
  if (_isVerifiedPhaseArtifactRescue) {
    if (typeof finalAnswer !== "string" || finalAnswer.trim().length === 0) {
      throw new Error(
        `[CPA-V1] session=${sessionId}: ` +
        `ADVISORY_VERIFIED_PHASE_RESCUE has no durable delivery body`,
      );
    }
  }

  // Steps 5-8: Build the DDC from the post-cleanup body, generation-fence the
  // write, persist idempotently, verify it landed, and emit an audit receipt.
  let _phaseArtifactRescueDdc: ReturnType<typeof buildDurableDeliveryCandidate> | null = null;
  if (_isVerifiedPhaseArtifactRescue) {
    // Step 5: Fresh session read — verify the terminal lock hasn't fired yet
    // and read the live terminal generation from the AI blob.
    const _ddcSession = await storage.getSession(sessionId);
    if (!_ddcSession) {
      throw new Error(
        `[CPA-V1] session=${sessionId}: ` +
        `session disappeared before phase-artifact DDC persistence`,
      );
    }
    const _ddcAi = (
      _ddcSession.adaptiveIntelligence as Record<string, unknown> | null
    ) ?? {};
    if (_ddcAi.terminalStateLocked === true) {
      throw new Error(
        `[CPA-V1] session=${sessionId}: ` +
        `phase-artifact DDC attempted after canonical terminal lock`,
      );
    }
    const _ddcGeneration = readTerminalGeneration(_ddcAi);
    const _lockedRouteFamily =
      typeof _ddcAi.lockedRouteFamily === "string"
        ? _ddcAi.lockedRouteFamily
        : null;
    // DDC body is the post-provenance-cleanup finalAnswer so that
    // DDC.bodySha256 === hash(public canonical answer). Raw phaseOut content
    // must never be stored without the stripUserSourcedInferredLabels pass.
    _phaseArtifactRescueDdc = buildDurableDeliveryCandidate({
      body: finalAnswer!,
      source: "phase_artifact_rescue",
      routeFamily: _lockedRouteFamily,
      generationId: _ddcGeneration,
      outputIntegrityPassed: true,
      outputContractPassed: null,
      safetyCompatible: true,
      publicationState: "advisory",
    });
  }

  // Step 6: Generation-fence the pre-lock DDC write.
  if (_phaseArtifactRescueDdc) {
    const _preWrite = await storage.getSession(sessionId);
    if (!_preWrite) {
      throw new Error(
        `[CPA-V1] session=${sessionId}: ` +
        `session missing at DDC write boundary`,
      );
    }
    const _preWriteAi = (
      _preWrite.adaptiveIntelligence as Record<string, unknown> | null
    ) ?? {};
    if (_preWriteAi.terminalStateLocked === true) {
      throw new Error(
        `[CPA-V1] session=${sessionId}: ` +
        `terminal lock won before DDC persistence`,
      );
    }
    const _liveGeneration = readTerminalGeneration(_preWriteAi);
    if (_liveGeneration !== _phaseArtifactRescueDdc.generationId) {
      throw new Error(
        `[CPA-V1] session=${sessionId}: ` +
        `stale phase-artifact DDC generation ` +
        `(candidate=${_phaseArtifactRescueDdc.generationId}, ` +
        `live=${_liveGeneration})`,
      );
    }

    // Step 12: Never let a stale generation overwrite a newer candidate.
    const _existing = _preWriteAi.durableDeliveryCandidate as Record<string, unknown> | null;
    const _existingGeneration = Number(_existing?.generationId);
    if (
      Number.isInteger(_existingGeneration) &&
      _existingGeneration > _phaseArtifactRescueDdc.generationId
    ) {
      throw new Error(
        `[CPA-V1] session=${sessionId}: ` +
        `refusing stale DDC overwrite ` +
        `(existing=${_existingGeneration}, ` +
        `candidate=${_phaseArtifactRescueDdc.generationId})`,
      );
    }

    // Step 11: Same-candidate retries are idempotent — skip the write if the
    // exact candidate (same generation + same body hash) is already present.
    // Use != null (not !==) so undefined is also treated as absent.
    const _sameCandidateAlreadyPersisted =
      _existing != null &&
      Number(_existing.generationId) === _phaseArtifactRescueDdc.generationId &&
      _existing.bodySha256 === _phaseArtifactRescueDdc.bodySha256;

    if (!_sameCandidateAlreadyPersisted) {
      await (storage.updateSessionAdaptiveIntelligence as unknown as (
        id: number, patch: Record<string, unknown>,
      ) => Promise<void>)(sessionId, {
        durableDeliveryCandidate: _phaseArtifactRescueDdc,
        durableDeliveryCandidatePersistedAt: _phaseArtifactRescueDdc.createdAt,
        durableDeliveryCandidateSha256: _phaseArtifactRescueDdc.bodySha256,
        advisoryRecoveryOutput: finalAnswer,
        advisoryRecoveryCause:
          decision.evidence.collectivePlanExecution &&
          decision.evidence.collectivePlanExecution.status !== "complete" &&
          decision.evidence.collectivePlanExecution.status !== "not_applicable"
            ? "partial_collective_execution_phase_artifact_recovery"
            : "fix_c_phase_artifact_recovery",
      });
    }

    // Step 7: Verify the DDC actually landed (not silently overwritten by a
    // concurrent AI patch). Generation + hash must both match.
    const _postDdcWrite = await storage.getSession(sessionId);
    if (!_postDdcWrite) {
      throw new Error(
        `[CPA-V1] session=${sessionId}: ` +
        `session missing after DDC write`,
      );
    }
    const _postDdcAi = (
      _postDdcWrite.adaptiveIntelligence as Record<string, unknown> | null
    ) ?? {};
    const _persistedDdc = _postDdcAi.durableDeliveryCandidate as Record<string, unknown> | null;
    const _persistedGeneration = Number(_persistedDdc?.generationId);
    const _persistedSha =
      typeof _persistedDdc?.bodySha256 === "string" ? _persistedDdc.bodySha256 : null;
    if (
      !_persistedDdc ||
      _persistedGeneration !== _phaseArtifactRescueDdc.generationId ||
      _persistedSha !== _phaseArtifactRescueDdc.bodySha256
    ) {
      throw new Error(
        `[CPA-V1] session=${sessionId}: ` +
        `phase-artifact DDC persistence verification failed`,
      );
    }

    // Step 8: Emit a dedicated audit receipt after successful verification.
    // This event is the forensic proof that A-7 cannot silently regress.
    await storage.createAuditLog({
      sessionId,
      action: "durable_delivery_candidate_persisted",
      details: {
        source: "phase_artifact_rescue",
        generationId: _phaseArtifactRescueDdc.generationId,
        bodySha256: _phaseArtifactRescueDdc.bodySha256,
        bodyChars: finalAnswer!.length,
        selectedArtifactId: decision.selectedArtifactId,
        publicationReasonCode: v2ReasonCode,
        terminalStateLocked: false,
      },
    });
  }

  const tuple = canonicalStatusTuple(decision);
  const banner = TERMINAL_OUTCOME_BANNERS[decision.publicationState];
  const finalAnswerForEnvelope = finalAnswer && finalAnswer.trim().length > 0 ? finalAnswer : null;
  const deliveryState = publicationStateToDeliveryState(decision.publicationState);
  const terminalOutcome = {
    schemaVersion: "v2" as const,
    sessionId,
    status: publicationStateToStatus(decision.publicationState),
    publicationState: decision.publicationState,
    publicationReasonCode: v2ReasonCode,
    sourceAnswerType: sourceAnswerTypeFor(decision),
    finalAnswer: finalAnswerForEnvelope,
    standardOutput: null,
    protocolOutput: null,
    userVisibleTitle: banner.title,
    userVisibleSummary: banner.summary,
    confidencePosture:
      decision.publicationState === "certified" ? "high_confidence"
      : decision.publicationState === "advisory" ? "useful_but_conditional"
      : decision.publicationState === "withheld" ? "not_released"
      : "runtime_failed",
    validationResult: tuple.synthValidationState,
    advisoryCauses: decision.publicationState === "advisory" ? [v2ReasonCode] : [],
    withheldCauses: decision.publicationState === "withheld" ? [v2ReasonCode] : [],
    failureCause: decision.publicationState === "failed" ? decision.reasonCode : null,
    integrityScore: null,
    routePhaseCount: null,
    routeFamily,
    phasesCompleted: null,
    proofHash: _selectedBodySha256,
    debugTraceId: decisionId,
    completedAt: decision.decidedAt,
  };

  const mirror: Record<string, unknown> = {
    ...(context.evidenceMirror ?? {}),
    terminalOutcome,
    publicationState: decision.publicationState,
    publicationReasonCode: v2ReasonCode,
    cpaReasonCode: decision.reasonCode,
    cpaPublicationClass: decision.publicationClass,
    canonicalPublicationDecisionId: decisionId,
    canonicalPublicationDecision: {
      publicationClass: decision.publicationClass,
      publicationState: decision.publicationState,
      selectedArtifactId: decision.selectedArtifactId,
      selectedBodySha256: _selectedBodySha256,
      selectedCandidateFitness: decision.selectedCandidateFitness ?? null,
      precommitEvidence: _precommit.evidence,
      reasonCode: decision.reasonCode,
      terminalStatus: decision.terminalStatus,
      decidedAt: decision.decidedAt,
      evidence: decision.evidence,
    },
    finalPublicAnswer: finalAnswerForEnvelope,
    finalPublicAnswerSha256: _selectedBodySha256,
    selectedBodySha256: _selectedBodySha256,
    publicationPrecommitEvidence: _precommit.evidence,
    finalPublicAnswerSource: sourceAnswerTypeFor(decision),
    terminalState: tuple.internalTerminalState,
    deliveryState,
    publicOutcome: {
      kind: deliveryState,
      title: banner.title,
    },
    publicResponse: {
      finalAnswer: finalAnswerForEnvelope,
      title: banner.title,
      summary: banner.summary,
    },
    validationResult: tuple.synthValidationState,
    terminalWriteClaimed: true,
    terminalStateLocked: true,
    terminalLockAuthority: "canonical_arbiter",
    canonicalPublicationClass: decision.publicationClass,
    canonicalPublicationDecidedAt: decision.decidedAt,
    collectivePlanExecutionStatus: decision.evidence.collectivePlanExecution?.status ?? null,
    collectivePlanExecution: decision.evidence.collectivePlanExecution ?? null,
    governanceContractStampedAt: new Date().toISOString(),
  };

  // Step 9: Hard precondition immediately before canonical CPA commit.
  // The invariant: ADVISORY_VERIFIED_PHASE_RESCUE may not acquire terminal
  // lock unless a generation-valid DDC with the exact body hash already exists.
  // This closes the race window between DDC write and terminal lock acquisition.
  if (_isVerifiedPhaseArtifactRescue) {
    const _preCommit = await storage.getSession(sessionId);
    if (!_preCommit) {
      throw new Error(
        `[CPA-V1] session=${sessionId}: ` +
        `session missing before canonical commit`,
      );
    }
    const _preCommitAi = (
      _preCommit.adaptiveIntelligence as Record<string, unknown> | null
    ) ?? {};
    if (_preCommitAi.terminalStateLocked === true) {
      throw new Error(
        `[CPA-V1] session=${sessionId}: ` +
        `canonical lock changed before rescue commit`,
      );
    }
    const _validatedDdc = readDurableDeliveryCandidate(
      _preCommitAi,
      readTerminalGeneration(_preCommitAi),
      () => {},
    );
    if (
      !_validatedDdc ||
      _validatedDdc.source !== "phase_artifact_rescue" ||
      _validatedDdc.bodySha256 !== _phaseArtifactRescueDdc!.bodySha256
    ) {
      throw new Error(
        `[CPA-V1] session=${sessionId}: ` +
        `ADVISORY_VERIFIED_PHASE_RESCUE cannot commit without matching current-generation DDC`,
      );
    }
  }

  const _rawReceipt: unknown = await storage.persistTerminalTruthAtomic({
    sessionId,
    publicationState: decision.publicationState,
    publicationReasonCode: v2ReasonCode,
    synthValidationState: tuple.synthValidationState,
    advisoryReason: decision.publicationState === "advisory" ? v2ReasonCode : null,
    withholdReason:
      decision.publicationState === "withheld"
        ? (context.withholdReasonOverride ?? v2ReasonCode)
        : null,
    finalAnswer: finalAnswerForEnvelope,
    finalStatus: tuple.finalStatus,
    outputStatus: tuple.outputStatus,
    failureReason: decision.publicationState === "failed" ? decision.reasonCode : null,
    targetStatus: tuple.targetStatus,
    mirror,
    synthesizedOutputMode: context.synthesizedOutputModeOverride ?? "overwrite",
    canonicalPublicationDecisionId: decisionId,
    selectedBodySha256: _selectedBodySha256,
  });
  const _receipt = parseTerminalTruthWriteReceipt(_rawReceipt);
  if (!_receipt) {
    throw new Error(
      `[CPA-V1] session=${sessionId}: terminal writer returned an invalid or missing receipt`,
    );
  }
  // Storage is the final write-once authority. A conflicting terminal decision
  // is not success, and a same-decision replay is success only when both the
  // decision ID and exact body hash match this precommit.
  if (!isSuccessfulTerminalTruthWriteReceipt(_receipt)) {
    throw new Error(
      `[CPA-V1] session=${sessionId}: terminal decision conflict at atomic persistence boundary ` +
      `(reason=${_receipt.conflictReason})`,
    );
  }
  if (
    _receipt.canonicalPublicationDecisionId !== decisionId ||
    _receipt.selectedBodySha256 !== _selectedBodySha256
  ) {
    throw new Error(
      `[CPA-V1] session=${sessionId}: terminal receipt failed decision/body identity check`,
    );
  }

  // Signal in-progress phase execution to stop now that the terminal lock is durably persisted.
  // Any phase-9b retries and provider calls that honour the session abort signal will see
  // signal.aborted=true and stop without further retries. Non-blocking: if no controller is
  // registered (e.g. test environments or sessions already completed) this is a no-op.
  abortSessionExecution(sessionId, { code: "canonical_terminal_lock_acquired", source: "canonical_publication_authority_v1" });

  // Task #2834 — write receipt immediately after the canonical terminal lock is committed.
  // Fire-and-forget: never blocks the CPA path. write-once: onConflictDoNothing prevents
  // duplicate rows for sessions that also go through the phase-controller snapshot path.
  void (async () => {
    try {
      const { writeSessionReceipt } = await import("../terminal-truth-snapshot");
      await writeSessionReceipt(sessionId, null);
    } catch (_receiptErr: unknown) {
      console.warn(
        `[SESSION-RECEIPT] Session ${sessionId}: CPA receipt write failed (non-fatal):`,
        _receiptErr instanceof Error ? _receiptErr.message : String(_receiptErr),
      );
    }
  })();

  logSessionEvent(sessionId, "canonical_publication_decision_persisted", {
    publicationClass: decision.publicationClass,
    publicationState: decision.publicationState,
    reasonCode: decision.reasonCode,
    v2ReasonCode,
    terminalStatus: decision.terminalStatus,
    selectedArtifactId: decision.selectedArtifactId,
    selectedBodySha256: _selectedBodySha256,
    precommitContractVersion: _precommit.evidence.contractVersion,
    terminalWriteDisposition: _receipt.disposition,
    decisionId,
    finalStatus: tuple.finalStatus,
    outputStatus: tuple.outputStatus,
    targetStatus: tuple.targetStatus,
    collectivePlanExecutionStatus: decision.evidence.collectivePlanExecution?.status ?? null,
    collectivePlanPlannedCount: decision.evidence.collectivePlanExecution?.plannedPhaseIds.length ?? null,
    collectivePlanCompletedCount: decision.evidence.collectivePlanExecution?.completedPhaseIds.length ?? null,
    collectivePlanDegradedPhaseIds: decision.evidence.collectivePlanExecution?.degradedPhaseIds ?? null,
    collectivePlanMissingPhaseIds: decision.evidence.collectivePlanExecution?.missingPhaseIds ?? null,
    collectivePlanFailedPhaseIds: decision.evidence.collectivePlanExecution?.failedPhaseIds ?? null,
    collectivePlanRerunCount: decision.evidence.collectivePlanExecution?.rerunCount ?? null,
  }).catch((e: unknown) =>
    console.warn(
      `[CPA] session=${sessionId}: canonical_publication_decision_persisted emit failed (non-fatal): ${
        e instanceof Error ? e.message : String(e)
      }`,
    ),
  );

  return { sessionId, publicationState: decision.publicationState, canonicalPublicationDecisionId: decisionId };
}

async function deriveLiveCollectiveExecutionForPublication(
  storage: IStorage,
  sessionId: number,
  session: Record<string, unknown> | null,
): Promise<CollectivePlanExecutionSnapshot | null> {
  const ai = asRecord(session?.adaptiveIntelligence) ?? {};
  const plan = readCollectivePhasePlan(ai);
  if (!plan) return null;
  const prior = readCollectivePlanExecutionSnapshot(ai);
  const [phaseExecutions, auditEvents] = await Promise.all([
    storage.getPhaseExecutions(sessionId).catch(() => []),
    storage.getAuditLogs(sessionId, 5000).catch(() => []),
  ]);
  const failureKind = prior?.status === "partial_infra_abort"
    ? "infra"
    : prior?.status === "partial_phase_failure"
      ? "phase"
      : null;
  const snapshot = deriveCollectivePlanExecutionSnapshotFromRecords({
    plan,
    phaseExecutions,
    auditEvents,
    failureKind,
    source: "runCanonicalPublicationForSession",
    error: prior?.error ?? null,
  });
  await storage.updateSessionAdaptiveIntelligence(sessionId, {
    collectivePlanExecution: snapshot as unknown as Record<string, unknown>,
  }).catch(() => {});
  return snapshot;
}

/**
 * Resolve the only phase artifacts allowed to contribute bytes to a bounded
 * composite. The durable phase-disposition ledger is authoritative; phaseOut
 * JSON stamps and verifiedPhaseArtifactIds are never sufficient on their own.
 */
async function loadCurrentCanonicalPhaseArtifactAuthorities(
  storage: IStorage,
  sessionId: number,
  session: Record<string, unknown> | null,
): Promise<CanonicalPhaseArtifactAuthority[]> {
  const ai = asRecord(session?.adaptiveIntelligence) ?? {};
  const plan = asRecord(ai.executionPlan);
  const planId = asNonEmptyString(plan?.planId);
  const planRevision = typeof plan?.planRevision === "number" && Number.isInteger(plan.planRevision)
    ? plan.planRevision
    : planId
      ? 1
      : null;
  const routeExecutionGeneration =
    typeof session?.routeExecutionGeneration === "number" &&
    Number.isInteger(session.routeExecutionGeneration)
      ? session.routeExecutionGeneration
      : null;
  if (!planId || planRevision === null || routeExecutionGeneration === null) return [];

  try {
    const dispositions = await storage.getPhaseDispositionsForPlan({
      sessionId,
      planId,
      planRevision,
      routeExecutionGeneration,
    });
    return dispositions
      .filter((row) =>
        row.isCanonical === true &&
        row.disposition === "passed" &&
        typeof row.attemptId === "string" &&
        row.attemptId.trim().length > 0,
      )
      .map((row) => ({
        artifactId: `phaseOut:${row.phaseId}`,
        phaseId: row.phaseId,
        phaseAttemptId: row.attemptId,
        planId,
        planRevision,
        routeExecutionGeneration,
      }))
      .sort((left, right) => left.artifactId.localeCompare(right.artifactId));
  } catch (error) {
    await logSessionEvent(sessionId, "canonical_phase_artifact_authority_unavailable", {
      planId,
      planRevision,
      routeExecutionGeneration,
      action: "phase_composite_fail_closed",
      error: error instanceof Error ? error.message : String(error),
    }).catch(() => {});
    return [];
  }
}

export async function runCanonicalPublicationForSession(
  storage: IStorage,
  sessionId: number,
  options?: {
    userInput?: string | null;
    artifactGraph?: ArtifactGraph | null;
    extraCandidates?: CandidateInventoryEntry[];
    /**
     * Optional caller ceiling applied to the winner before the one and only
     * persistence attempt. This is intentionally narrow: advisory is the only
     * supported positive cap, used by degradeSession so a caller requesting a
     * downgrade can never accidentally certify the selected body.
     */
    maximumPublicationState?: "advisory";
    maximumPublicationReason?: string;
  },
): Promise<{
  decision: CanonicalPublicationDecision;
  persisted: {
    sessionId: number;
    publicationState: "certified" | "advisory" | "withheld" | "failed";
    canonicalPublicationDecisionId: string;
  };
}> {
  const session = await storage.getSession(sessionId);
  const sessionRecord = session as unknown as Record<string, unknown> | null;
  const [liveCollectivePlanExecution, canonicalPhaseArtifactAuthorities] = await Promise.all([
    deriveLiveCollectiveExecutionForPublication(storage, sessionId, sessionRecord),
    loadCurrentCanonicalPhaseArtifactAuthorities(storage, sessionId, sessionRecord),
  ]);
  const evidence = buildTerminalDecisionEvidenceFromSession(sessionRecord, {
    userInput: options?.userInput ?? null,
    artifactGraph: options?.artifactGraph ?? null,
    extraCandidates: options?.extraCandidates ?? [],
    collectivePlanExecutionOverride: liveCollectivePlanExecution,
    canonicalPhaseArtifactAuthorities,
  });
  // Task #2445 — terminalization eligibility pre-check (single-authority).
  // Uses real artifact evidence from the assembled evidence object (Finding #4).
  // Emits terminalization_evidence_incomplete audit event before throwing so the
  // "defer + audit event + no terminal write" contract is satisfied at this site.
  {
    // Task #2493 — Authoritative override: if synthesisAttempted=true AND
    // synthesized_output is present in the candidate inventory, synthesis
    // definitively completed — regardless of what synthesisState claims.
    //
    // Root cause: sessions 33246-33252 had synthesisAttempted=true and
    // synthesized_output populated, but synthesisStatus="skipped_with_reason"
    // which maps to synthesisState="not_required". Step 4 of
    // evaluateTerminalizationEligibility fires when synthesisRequired=true,
    // eligibleArtifactIds>0, and synthesisState is "not_scheduled" OR
    // "not_required" — causing the stall sweeper to spin with 1,200+ events.
    //
    // Two facts together are definitive proof that synthesis completed:
    //   1. ai.synthesisAttempted === true (the synthesis subsystem ran)
    //   2. synthesized_output is populated (a body was produced)
    // Any synthesisState value other than "completed" in that combination
    // is stale or incorrect and must be overridden.
    //
    // Task #2763 — require the full metadata triplet (synthesisFinishedAt non-empty,
    // synthesisMs finite ≥0, synthesisOutputChars ≥150) in addition to
    // synthesisAttempted + body. Without all three, a partial/failed synthesis
    // that happened to stamp synthesisAttempted=true and leave residue would bypass
    // the fix and still receive the "completed" inference here.
    const _rcpHasSynthesizedOutput = evidence.candidateInventory.some(
      (c) => c.source === "synthesized_output" && c.bodyLength > 0,
    );
    const _rcpSessionAI =
      ((session as unknown as Record<string, unknown> | null)?.adaptiveIntelligence as Record<string, unknown> | null) ?? {};
    const _rcpMetadataTrusted = _isTrustedCompletionMetadata(_rcpSessionAI);
    const _rcpSynthState: SynthesisState = resolveRcpSynthState(
      _rcpHasSynthesizedOutput,
      evidence.synthesisAttempted === true,
      _rcpMetadataTrusted,
      evidence.synthesisState,
    );
    // Only emit the override audit event when the strong-case override actually
    // fired (synthesisAttempted===true AND body present AND metadata trusted AND
    // state was not already "completed").
    if (_rcpHasSynthesizedOutput && evidence.synthesisAttempted === true && _rcpMetadataTrusted && evidence.synthesisState !== "completed") {
      // Emit a recovery audit event so this inference is observable.
      logSessionEvent(sessionId, "synthesis_completed_inferred_from_synthesized_output", {
        site: "runCanonicalPublicationForSession",
        inferredSynthesisState: "completed",
        priorSynthesisState: evidence.synthesisState ?? null,
        synthesisAttempted: evidence.synthesisAttempted,
        candidateCount: evidence.candidateInventory.length,
      }).catch(() => {});
    }
    const _rcpEligibleIds = evidence.candidateInventory
      .filter((c) => c.deliveryEligible)
      .map((c) => c.artifactId);
    const _rcpRejected = (evidence.candidateRejectionLedger ?? []).map((r) => ({
      artifactId: r.artifactId,
      phaseId: r.artifactId,
      phaseAttemptId: null as null,
      reason: r.reason,
    }));
    // Task #2505 — pass sessionCreatedAt so the hard-cutoff force-close path
    // fires for sessions that are past ZERO_ARTIFACT_HARD_CUTOFF_MS with zero
    // eligible artifacts.  The session object is already loaded at this site.
    const _rcpSessionCreatedAt: Date | undefined = (() => {
      const raw = (session as Record<string, unknown> | null)?.createdAt;
      if (!raw) return undefined;
      return raw instanceof Date ? raw : new Date(String(raw));
    })();
    let _rcpReachablePlannedPhaseIds: string[] = [];
    let _rcpTerminalPhaseIds: string[] = [];
    let _rcpUnsettledPhaseIds: string[] = [];
    const _rcpExecutionPlan = _rcpSessionAI.executionPlan as SessionExecutionPlan | null | undefined;
    if (_rcpExecutionPlan?.phaseEligibility?.length) {
      const _rcpGeneration =
        typeof sessionRecord?.routeExecutionGeneration === "number"
          ? sessionRecord.routeExecutionGeneration
          : 0;
      const _rcpReconciled = await storage.reconcilePhaseDispositionsForPlan({
        sessionId,
        planId: _rcpExecutionPlan.planId,
        planRevision: _rcpExecutionPlan.planRevision ?? 1,
        routeExecutionGeneration: _rcpGeneration,
        plannedPhases: _rcpExecutionPlan.phaseEligibility,
      });
      if (_rcpReconciled.status !== "reconciled") {
        throw new Error(
          `terminalization_evidence_incomplete [runCanonicalPublicationForSession]: ` +
          `session=${sessionId} phase_disposition_reconciliation=${_rcpReconciled.status}`,
        );
      }
      const _rcpSettlement = derivePhaseSettlementDecision(
        {
          planId: _rcpExecutionPlan.planId,
          planRevision: _rcpExecutionPlan.planRevision ?? 1,
          routeExecutionGeneration: _rcpGeneration,
          plannedPhaseIds: _rcpExecutionPlan.phaseEligibility.map((phase) => phase.phaseId),
        },
        _rcpReconciled.dispositions,
      );
      _rcpReachablePlannedPhaseIds = _rcpExecutionPlan.phaseEligibility
        .filter((phase) => phase.eligibility !== "inapplicable")
        .map((phase) => phase.phaseId);
      _rcpTerminalPhaseIds = _rcpSettlement.terminalPhaseIds;
      _rcpUnsettledPhaseIds = _rcpSettlement.status === "DEFERRED"
        ? [...new Set([
            ..._rcpSettlement.unsettledPhaseIds,
            ..._rcpSettlement.conflictingPhaseIds,
          ])]
        : [];
    }
    const _rcpElig = evaluateTerminalizationEligibility({
      sessionId,
      reachablePlannedPhaseIds: _rcpReachablePlannedPhaseIds,
      terminalPhaseIds: _rcpTerminalPhaseIds,
      unsettledPhaseIds: _rcpUnsettledPhaseIds,
      canonicalEligibleArtifactIds: _rcpEligibleIds,
      rejectedArtifacts: _rcpRejected,
      synthesisRequired: evidence.synthesisRequired ?? evidence.synthesisAttempted,
      synthesisState: _rcpSynthState,
      providerExhausted: evidence.providerAvailable === false,
      userCancelled: false,
      hardSafetyBlocked: evidence.hardSafetyBlock,
      noViableCandidateDeclared: evidence.noViableCandidateDeclared === true,
      humanEvaluationRequired: evidence.humanEvaluationRequired === true,
      humanEvaluationReason: evidence.humanEvaluationReason ?? null,
      sessionCreatedAt: _rcpSessionCreatedAt,
    });
    if (!_rcpElig.eligible) {
      // Task #2505 — force-close path: session is past the hard cutoff with
      // zero eligible artifacts and no explicit terminal blocker.  Persist a
      // canonical runtime_failure decision instead of throwing so the watchdog
      // sweep does not loop indefinitely on this session.
      if (_rcpElig.forceClose) {
        await logSessionEvent(sessionId, "force_terminated_past_cutoff", {
          site: "runCanonicalPublicationForSession",
          reason: _rcpElig.reason,
          ageMs: _rcpElig.details?.ageMs ?? null,
          synthesisState: _rcpElig.details?.synthesisState ?? null,
          details: _rcpElig.details ?? {},
        }).catch(() => {});
        const _forceDecision: CanonicalPublicationDecision = {
          publicationClass: "runtime_failure",
          publicationState: "failed",
          selectedArtifactId: null,
          selectedArtifactSource: null,
          selectedBody: FAILURE_ENVELOPE_FINAL_ANSWER,
          reasonCode: "FORCE_TERMINATED_PAST_CUTOFF_ZERO_ARTIFACTS",
          terminalStatus: "failed",
          evidence,
          boundedBody: null,
          decidedAt: new Date().toISOString(),
        };
        const persisted = await persistCanonicalPublicationDecision(storage, _forceDecision, { sessionId });
        return { decision: _forceDecision, persisted };
      }
      await logSessionEvent(sessionId, "terminalization_evidence_incomplete", {
        site: "runCanonicalPublicationForSession",
        action: _rcpElig.action,
        reason: _rcpElig.reason,
        details: _rcpElig.details ?? {},
      }).catch(() => {});
      throw new Error(
        `terminalization_evidence_incomplete [runCanonicalPublicationForSession]: ` +
        `session=${sessionId} action=${_rcpElig.action} reason=${_rcpElig.reason}`,
      );
    }
  }
  const unrestrictedDecision = decideCanonicalPublication(evidence);
  const decision = applyCanonicalPublicationCeiling(
    unrestrictedDecision,
    options?.maximumPublicationState,
    options?.maximumPublicationReason,
  );
  let _positivePlanAuthority: PositivePublicationPlanAuthorityResult | null = null;
  if (decision.publicationState === "certified" || decision.publicationState === "advisory") {
    try {
      _positivePlanAuthority = await verifyCurrentPositivePublicationPlanAuthority(storage, sessionId);
    } catch (error) {
      _positivePlanAuthority = {
        valid: false,
        reason: "positive_plan_authority_read_failed",
        details: { error: error instanceof Error ? error.message : String(error) },
      };
    }
    if (!_positivePlanAuthority.valid) {
      await logSessionEvent(sessionId, "positive_publication_plan_authority_blocked", {
        reason: _positivePlanAuthority.reason,
        details: _positivePlanAuthority.details ?? {},
        proposedPublicationState: decision.publicationState,
        selectedArtifactId: decision.selectedArtifactId,
      }).catch(() => {});
      throw new Error(
        `positive_publication_plan_authority_invalid [runCanonicalPublicationForSession]: ` +
        `session=${sessionId} reason=${_positivePlanAuthority.reason}`,
      );
    }
  }
  // Resolve routeFamily from session DB column first (authoritative), then
  // ai.lockedRouteFamily (fallback for sessions where the column was never
  // set). This propagates into persistCanonicalPublicationDecision →
  // terminalOutcome.routeFamily so the output-contract A3 gate and downstream
  // analytics see the correct family even when session.routeFamily is null.
  const _rcpSessionRecord = (session as Record<string, unknown> | null) ?? {};
  const _rcpSessionAIBlob = (_rcpSessionRecord.adaptiveIntelligence as Record<string, unknown> | null) ?? {};
  const _rcpResolvedRouteFamily =
    asNonEmptyString(_rcpSessionRecord.routeFamily as string | null | undefined) ??
    asNonEmptyString(_rcpSessionAIBlob.lockedRouteFamily as string | null | undefined) ??
    null;
  const persisted = await persistCanonicalPublicationDecision(storage, decision, {
    sessionId,
    routeFamily: _rcpResolvedRouteFamily,
    evidenceMirror: _positivePlanAuthority?.valid
      ? {
          positivePublicationPlanAuthority: {
            planId: _positivePlanAuthority.planId,
            planRevision: _positivePlanAuthority.planRevision,
            routeExecutionGeneration: _positivePlanAuthority.routeExecutionGeneration,
            plannedPhaseIds: _positivePlanAuthority.plannedPhaseIds,
            verifiedAt: new Date().toISOString(),
          },
        }
      : null,
  });
  return { decision, persisted };
}

/**
 * Emergency canonical terminal write for sessions that cannot be closed via
 * runCanonicalPublicationForSession (e.g. terminalization_evidence_incomplete
 * or any unexpected throw). Bypasses all eligibility checks — call ONLY from
 * the finalization-stall watchdog force_failed branch as a last resort.
 *
 * Under CPA-V1, _v2Persist is blocked without a canonicalPublicationDecisionId,
 * so this function is the only safe fallback when the normal CPA path throws.
 *
 * Never throws. Returns { persisted: true, decisionId } on success,
 * or { persisted: false, error } on failure so the caller can decide whether
 * to fall through to a legacy path.
 */
export async function forceCanonicalRuntimeFailureForSession(
  storage: IStorage,
  sessionId: number,
  options?: { userInput?: string | null; reasonCode?: string },
): Promise<{ persisted: true; decisionId: string } | { persisted: false; error: string }> {
  try {
    const minimalEvidence: TerminalDecisionEvidence = {
      candidateInventory: [],
      verifiedPhaseArtifactIds: [],
      canonicalPhaseArtifactAuthorities: [],
      quantitativeArtifactIds: [],
      quantitativeArtifacts: [],
      decisionArtifactIds: [],
      synthesisAttempted: false,
      synthesisStatus: null,
      providerAvailable: true,
      hardSafetyBlock: false,
      missingCriticalInputs: [],
      boundedAnswerPossible: false,
      clarificationPossible: false,
      knowledgeGapSignals: [],
      userInput: options?.userInput ?? "",
      sessionId,
    };
    const emergencyDecision: CanonicalPublicationDecision = {
      publicationClass: "runtime_failure",
      publicationState: "failed",
      selectedArtifactId: null,
      selectedArtifactSource: null,
      selectedBody: FAILURE_ENVELOPE_FINAL_ANSWER,
      reasonCode: options?.reasonCode ?? "EMERGENCY_CANONICAL_FAILURE_WATCHDOG",
      terminalStatus: "failed",
      evidence: minimalEvidence,
      boundedBody: null,
      decidedAt: new Date().toISOString(),
    };
    const result = await persistCanonicalPublicationDecision(storage, emergencyDecision, { sessionId });
    return { persisted: true, decisionId: result.canonicalPublicationDecisionId };
  } catch (e) {
    return { persisted: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * Emergency canonical WITHHELD writer for an exhausted synthesis with no viable
 * public candidate.  This preserves the single-writer contract: even the
 * fallback persists a canonical publication decision and terminal tuple rather
 * than raw-writing session columns.
 */
export async function forceCanonicalWithheldForSession(
  storage: IStorage,
  sessionId: number,
  options?: {
    userInput?: string | null;
    reasonCode?: string;
    source?: string;
    synthesisDisposition?: "not_started_no_candidates" | "attempted_no_viable_candidate";
    evidenceMirror?: Record<string, unknown> | null;
  },
): Promise<
  | { persisted: true; decisionId: string; reasonCode: string }
  | { persisted: false; error: string }
> {
  const readExistingWithheld = async (): Promise<
    | { persisted: true; decisionId: string; reasonCode: string }
    | null
  > => {
    const existing = await storage.getSession(sessionId).catch(() => null);
    if (!existing) return null;
    const ai = asRecord(existing.adaptiveIntelligence) ?? {};
    const decisionId = asNonEmptyString(ai.canonicalPublicationDecisionId);
    if (
      ai.terminalStateLocked === true &&
      existing.publicationState === "withheld" &&
      decisionId
    ) {
      return {
        persisted: true,
        decisionId,
        reasonCode: existing.publicationReasonCode ?? "WITHHELD_EMPTY_OR_INVALID",
      };
    }
    return null;
  };

  try {
    // Watchdog and foreground finalization can race. Converge idempotently when
    // either caller already committed the exact withheld terminal tuple.
    const alreadyWithheld = await readExistingWithheld();
    if (alreadyWithheld) return alreadyWithheld;

    const session = await storage.getSession(sessionId);
    if (!session) {
      return { persisted: false, error: `session ${sessionId} not found` };
    }
    const sessionRecord = session as unknown as Record<string, unknown>;
    const liveCollectivePlanExecution = await deriveLiveCollectiveExecutionForPublication(
      storage,
      sessionId,
      sessionRecord,
    );
    const disposition = options?.synthesisDisposition ?? "attempted_no_viable_candidate";
    const synthesisAttempted = disposition === "attempted_no_viable_candidate";
    const evidence = buildTerminalDecisionEvidenceFromSession(sessionRecord, {
      userInput: options?.userInput ?? null,
      collectivePlanExecutionOverride: liveCollectivePlanExecution,
    });
    evidence.synthesisAttempted = synthesisAttempted;
    evidence.synthesisStatus = synthesisAttempted ? "failed" : "skipped_with_reason";
    evidence.synthesisState = synthesisAttempted ? "failed" : "not_required";
    evidence.noViableCandidateDeclared = true;
    evidence.humanEvaluationRequired = true;
    evidence.humanEvaluationReason = NO_VIABLE_PHASE_CANDIDATES;

    const reasonCode = options?.reasonCode ?? "WITHHELD_EMPTY_OR_INVALID";
    const emergencyDecision: CanonicalPublicationDecision = {
      publicationClass: "runtime_failure",
      publicationState: "withheld",
      selectedArtifactId: null,
      selectedArtifactSource: null,
      selectedBody: CANONICAL_WITHHOLD_FINAL_ANSWER,
      reasonCode,
      terminalStatus: "knowledge_gap",
      evidence,
      boundedBody: null,
      decidedAt: new Date().toISOString(),
    };
    const result = await persistCanonicalPublicationDecision(
      storage,
      emergencyDecision,
      {
        sessionId,
        evidenceMirror: options?.evidenceMirror ?? null,
        // Keep the public publication reason in the existing compatibility
        // registry while preserving the precise synthesis root cause in the
        // dedicated DB withhold_reason field.
        withholdReasonOverride: NO_VIABLE_PHASE_CANDIDATES,
        // A canned withheld explanation is a publication artifact, not a
        // synthesized answer. Do not make downstream readers believe that full
        // synthesis completed merely because the canonical writer needs a body.
        synthesizedOutputModeOverride: "preserve_and_mark_stale",
      },
    );
    await logSessionEvent(sessionId, "emergency_canonical_withheld_persisted", {
      source: options?.source ?? "forceCanonicalWithheldForSession",
      reasonCode,
      synthesisDisposition: disposition,
      canonicalPublicationDecisionId: result.canonicalPublicationDecisionId,
    }).catch(() => {});
    return {
      persisted: true,
      decisionId: result.canonicalPublicationDecisionId,
      reasonCode,
    };
  } catch (error) {
    // A concurrent canonical writer may have won after our pre-read. Treat the
    // exact withheld tuple as success; never overwrite a different terminal lock.
    const racedWithheld = await readExistingWithheld();
    if (racedWithheld) return racedWithheld;
    return { persisted: false, error: error instanceof Error ? error.message : String(error) };
  }
}

// ─── Task #2760/#2761: ensureCanonicalPublicationDecision ─────────────────────
// Idempotent helper that guarantees a canonical publication decision exists
// before any positive (advisory/certified) terminal persistence call.
//
// Race-condition handling: if a concurrent path already locked the terminal
// state with a decision ID (e.g. computeFinalizationGate's CPA path ran first),
// this function returns the existing decision rather than attempting a duplicate
// write. Without this guard, the second concurrent call to
// runCanonicalPublicationForSession → persistCanonicalPublicationDecision →
// persistTerminalTruthAtomic hits the CPA-V1 storage guard and throws
// "[CPA-V1][storage] blocked non-canonical terminal write".
//
// Usage: call BEFORE persistTerminalOutcome for advisory/certified outcomes.
// Thread the returned canonicalPublicationDecisionId into the aligned outcome
// so persistTerminalTruthAtomic receives it and the storage guard passes.

export interface EnsureCanonicalPublicationDecisionInput {
  sessionId: number;
  /** Used for logging and audit only. */
  routeFamily: string | null;
  routeProfile: string | null;
  proposedPublicationState: "certified" | "advisory" | "withheld" | "failed";
  proposedFinalStatus: string;
  proposedOutputStatus: string;
  /** Synthesized body to inject as an extra candidate if one is not already
   *  present in the session artifact graph. Bodies < 300 chars are ignored. */
  selectedBody: string | null;
  selectedArtifactId: string | null;
  reasonCode: string;
  generationId: number | null;
  finalizationClaimId?: string | null;
}

export interface EnsureCanonicalPublicationDecisionResult {
  canonicalPublicationDecisionId: string;
  publicationState: "certified" | "advisory" | "withheld" | "failed";
  finalStatus: string;
  outputStatus: string;
  selectedBody: string | null;
  selectedArtifactId: string | null;
  reasonCode: string;
}

export async function ensureCanonicalPublicationDecision(
  storage: IStorage,
  input: EnsureCanonicalPublicationDecisionInput,
): Promise<EnsureCanonicalPublicationDecisionResult> {
  const { sessionId } = input;

  // ── Idempotency check ─────────────────────────────────────────────────────
  // If the session is already locked with a canonical decision ID (set by a
  // concurrent or prior invocation), return the existing decision without
  // writing again. This is the primary fix for the CPA race condition.
  try {
    const _existingRow = await storage.getSession(sessionId);
    const _existingRowRecord = (_existingRow as unknown as Record<string, unknown> | null) ?? {};
    const _existingAi = (_existingRow?.adaptiveIntelligence as Record<string, unknown>) ?? {};
    const _existingDecision = asRecord(_existingAi.canonicalPublicationDecision) ?? {};
    const _existingDecisionId =
      asNonEmptyString(_existingRowRecord.terminalDecisionId) ??
      asNonEmptyString(_existingAi.canonicalPublicationDecisionId);
    if (_existingDecisionId && (
      _existingAi.terminalStateLocked === true ||
      asNonEmptyString(_existingRowRecord.terminalCommittedAt) !== null ||
      _existingRowRecord.terminalCommittedAt instanceof Date
    )) {
      // Reconstruct the return value from the committed row/record only. A
      // losing retry's proposed body, artifact, or reason must never be
      // reported as if it were the locked decision.
      const _lockedPub = (
        typeof _existingRowRecord.publicationState === "string"
          ? _existingRowRecord.publicationState
          : typeof _existingAi.publicationState === "string"
            ? _existingAi.publicationState
            : null
      ) as "certified" | "advisory" | "withheld" | "failed" | null;
      const _pub: "certified" | "advisory" | "withheld" | "failed" =
        _lockedPub ?? input.proposedPublicationState;
      const _fs = asNonEmptyString(_existingRowRecord.finalStatus) ??
        (_pub === "certified" ? "certified" : _pub === "advisory" ? "degraded" : "failed");
      const _os = asNonEmptyString(_existingRowRecord.outputStatus) ??
        (_pub === "certified" ? "delivered" : _pub === "advisory" ? "degraded" : _pub === "withheld" ? "withheld" : "failed");
      const _activePublication =
        (_pub === "certified" || _pub === "advisory") &&
        typeof storage.getActivePublicationRecord === "function"
          ? await storage.getActivePublicationRecord(sessionId)
          : null;
      const _selectedBody =
        _activePublication?.publicationId === _existingDecisionId
          ? _activePublication.renderedBody
          : null;
      const _selectedArtifactId = asNonEmptyString(_existingDecision.selectedArtifactId);
      const _reasonCode =
        asNonEmptyString(_existingDecision.reasonCode) ??
        asNonEmptyString(_existingRowRecord.publicationReasonCode) ??
        "EXISTING_CANONICAL_DECISION";
      console.log(
        `[CPA-V1][ensureCanonicalPublicationDecision] session=${sessionId}: ` +
        `idempotent return — existing decision ${_existingDecisionId} (pub=${_pub})`,
      );
      return {
        canonicalPublicationDecisionId: _existingDecisionId,
        publicationState: _pub,
        finalStatus: _fs,
        outputStatus: _os,
        selectedBody: _selectedBody,
        selectedArtifactId: _selectedArtifactId,
        reasonCode: _reasonCode,
      };
    }
  } catch (_idempErr: unknown) {
    // Non-fatal: idempotency pre-read failed; proceed to create a new decision.
    console.warn(
      `[CPA-V1][ensureCanonicalPublicationDecision] session=${sessionId}: ` +
      `idempotency pre-read failed (non-fatal): ` +
      `${_idempErr instanceof Error ? _idempErr.message : String(_idempErr)}`,
    );
  }

  // ── Create new decision ───────────────────────────────────────────────────
  // Build extra candidates from the selected body so the arbiter sees it even
  // when the artifact graph is absent or stale. Bodies under 300 chars are
  // excluded so the canned "no usable answer" envelope is never injected.
  const _extraCandidates: CandidateInventoryEntry[] =
    input.selectedBody && input.selectedBody.trim().length >= 300
      ? [{
          artifactId: "session:selectedBody:ensureCanonicalPublicationDecision",
          source: "synthesized_output",
          body: input.selectedBody.trim(),
          bodyLength: input.selectedBody.trim().length,
          semanticClass: "substantive",
          deliveryEligible: true,
          exclusionReason: null,
          isSafetyCompatible: true,
          provenance: { site: "ensureCanonicalPublicationDecision" },
        }]
      : [];

  const { decision: _newDecision, persisted: _newPersisted } = await runCanonicalPublicationForSession(
    storage,
    sessionId,
    { extraCandidates: _extraCandidates },
  );

  const _persistedRecord = _newPersisted as unknown as {
    canonicalPublicationDecisionId: string;
    publicationState: "certified" | "advisory" | "withheld" | "failed";
  };
  const _newDecisionId = _persistedRecord.canonicalPublicationDecisionId;
  const _newPub: "certified" | "advisory" | "withheld" | "failed" =
    _newDecision.publicationState ?? input.proposedPublicationState;
  const _newTuple = canonicalStatusTuple(_newDecision);
  const _newFs = _newTuple.finalStatus;
  const _newOs = _newTuple.outputStatus;

  console.log(
    `[CPA-V1][ensureCanonicalPublicationDecision] session=${sessionId}: ` +
    `new decision ${_newDecisionId} created (pub=${_newPub} finalStatus=${_newFs})`,
  );

  return {
    canonicalPublicationDecisionId: _newDecisionId,
    publicationState: _newPub,
    finalStatus: _newFs,
    outputStatus: _newOs,
    selectedBody: _newDecision.selectedBody,
    selectedArtifactId: _newDecision.selectedArtifactId,
    reasonCode: _newDecision.reasonCode,
  };
}
