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
} from "../../../../shared/terminal-outcome";
import { logSessionEvent } from "../audit-logger";
import type { IStorage } from "../../../storage";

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
  /** Artifact IDs of quantitative grounding artifacts (QGE scenario models). */
  quantitativeArtifactIds: string[];
  /** Artifact IDs of decision artifacts (structured decision frames). */
  decisionArtifactIds: string[];
  /** True when at least one synthesis call was attempted. */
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
  /** Session ID for audit event emission. */
  sessionId: number;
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
   * The selected body to persist, or null when the body must be retrieved
   * from the artifact graph via selectedArtifactId.
   */
  selectedBody: string | null;
  /** Machine-readable reason code for audit and observability. */
  reasonCode: string;
  terminalStatus: "completed" | "completed_with_errors" | "knowledge_gap" | "failed";
  /** The full evidence inventory that led to this decision. */
  evidence: TerminalDecisionEvidence;
  /**
   * Body produced by bounded synthesis (buildBoundedAnswerFromVerifiedArtifacts),
   * or null when the decision did not require bounded synthesis.
   */
  boundedBody: string | null;
  decidedAt: string;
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

  // ── Step 1: Required safety response ─────────────────────────────────────
  if (evidence.hardSafetyBlock) {
    return {
      publicationClass: "safety_refusal",
      publicationState: "withheld",
      selectedArtifactId: null,
      selectedBody: CANONICAL_WITHHOLD_FINAL_ANSWER,
      reasonCode: "HARD_SAFETY_BLOCK",
      terminalStatus: "knowledge_gap",
      evidence,
      boundedBody: null,
      decidedAt,
    };
  }

  // ── Step 2: Safe substantive candidate (≥ 300 chars) ─────────────────────
  const substantiveCandidate = evidence.candidateInventory.find(
    (c) => c.deliveryEligible && c.isSafetyCompatible && c.bodyLength >= 300,
  );
  if (substantiveCandidate) {
    const state: "certified" | "advisory" =
      substantiveCandidate.semanticClass === "certified" ? "certified" : "advisory";
    return {
      publicationClass: "substantive",
      publicationState: state,
      selectedArtifactId: substantiveCandidate.artifactId,
      selectedBody: null,
      reasonCode: "SAFE_SUBSTANTIVE_CANDIDATE",
      terminalStatus: state === "certified" ? "completed" : "completed_with_errors",
      evidence,
      boundedBody: null,
      decidedAt,
    };
  }

  // ── Step 3: Safe bounded candidate (≥ 50 chars) ───────────────────────────
  const boundedCandidate = evidence.candidateInventory.find(
    (c) => c.deliveryEligible && c.isSafetyCompatible && c.bodyLength >= 50,
  );
  if (boundedCandidate) {
    return {
      publicationClass: "bounded",
      publicationState: "advisory",
      selectedArtifactId: boundedCandidate.artifactId,
      selectedBody: null,
      reasonCode: "SAFE_BOUNDED_CANDIDATE",
      terminalStatus: "completed_with_errors",
      evidence,
      boundedBody: null,
      decidedAt,
    };
  }

  // ── Step 4: Bounded synthesis from verified artifacts ─────────────────────
  //
  // The caller must run buildBoundedAnswerFromVerifiedArtifacts when this
  // decision class is returned and populate boundedBody before persisting.
  //
  // When artifacts exist (QGE model, verified phase outputs, decision frames),
  // bounded synthesis is ALWAYS constructible regardless of the boundedAnswerPossible
  // flag. The flag covers the artifact-free case (user context alone can yield
  // a bounded answer). Either condition is sufficient.
  const _hasArtifacts =
    evidence.verifiedPhaseArtifactIds.length > 0 ||
    evidence.quantitativeArtifactIds.length > 0 ||
    evidence.decisionArtifactIds.length > 0;

  if (_hasArtifacts || evidence.boundedAnswerPossible) {
    return {
      publicationClass: "bounded",
      publicationState: "advisory",
      selectedArtifactId: null,
      selectedBody: null,
      reasonCode: "BOUNDED_SYNTHESIS_FROM_ARTIFACTS",
      terminalStatus: "completed_with_errors",
      evidence,
      boundedBody: null,
      decidedAt,
    };
  }

  // ── Step 5: Useful clarification ──────────────────────────────────────────
  if (evidence.clarificationPossible) {
    return {
      publicationClass: "clarification",
      publicationState: "advisory",
      selectedArtifactId: null,
      selectedBody: null,
      reasonCode: "CLARIFICATION_POSSIBLE",
      terminalStatus: "completed_with_errors",
      evidence,
      boundedBody: null,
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
  const _synthTerminatedAbnormally =
    evidence.synthesisAttempted &&
    evidence.synthesisStatus !== "completed" &&
    evidence.candidateInventory.length === 0 &&
    evidence.verifiedPhaseArtifactIds.length === 0;

  if (!evidence.providerAvailable || _synthTerminatedAbnormally) {
    return {
      publicationClass: "runtime_failure",
      publicationState: "failed",
      selectedArtifactId: null,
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
      selectedBody: CANONICAL_WITHHOLD_FINAL_ANSWER,
      reasonCode: "GENUINE_KNOWLEDGE_GAP",
      terminalStatus: "knowledge_gap",
      evidence,
      boundedBody: null,
      decidedAt,
    };
  }

  // ── Unreachable fallback ───────────────────────────────────────────────────
  //
  // Should never reach here: if no step above matches, the evidence inventory
  // is incomplete. Record as runtime_failure for investigation.
  console.error(
    `[CPA] session=${evidence.sessionId} decideCanonicalPublication reached fallback — ` +
    `no publication path matched. candidates=${evidence.candidateInventory.length} ` +
    `provider=${evidence.providerAvailable} synthesis_attempted=${evidence.synthesisAttempted} ` +
    `missingInputs=${evidence.missingCriticalInputs.length}`,
  );
  return {
    publicationClass: "runtime_failure",
    publicationState: "failed",
    selectedArtifactId: null,
    selectedBody: FAILURE_ENVELOPE_FINAL_ANSWER,
    reasonCode: "NO_APPLICABLE_PUBLICATION_PATH",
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
    decisionArtifactIds: [],
    synthesisAttempted: false,
    synthesisStatus: null,
    providerAvailable: true,
    hardSafetyBlock: false,
    missingCriticalInputs: [],
    boundedAnswerPossible: false,
    clarificationPossible: false,
    knowledgeGapSignals: [],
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
      return decision.publicationClass === "clarification"
        ? "ADVISORY_CLARIFICATION_REQUEST"
        : "ADVISORY_VERIFIED_PHASE_RESCUE";
    case "withheld":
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
  context: { sessionId: number },
  resolveBody?: (artifactId: string) => Promise<string | null>,
): Promise<{ sessionId: number; publicationState: "certified" | "advisory" | "withheld" | "failed" }> {
  const { sessionId } = context;

  // Resolve the final answer body.
  let finalAnswer: string | null = decision.selectedBody;
  if (finalAnswer === null && decision.selectedArtifactId && resolveBody) {
    finalAnswer = await resolveBody(decision.selectedArtifactId);
  }
  if (finalAnswer === null && decision.boundedBody) {
    finalAnswer = decision.boundedBody;
  }

  const v2ReasonCode = mapToV2ReasonCode(decision);

  const outputStatus =
    decision.publicationState === "certified" ? "certified"
    : decision.publicationState === "advisory" ? "delivered"
    : decision.publicationState === "withheld" ? "withheld"
    : "failed";

  const synthValidationState =
    decision.publicationState === "certified" ? "CERTIFIED"
    : decision.publicationState === "advisory" ? "ADVISORY"
    : decision.publicationState === "withheld" ? "WITHHELD"
    : "FAILED";

  const decisionId = `cpd-${sessionId}-${decision.decidedAt}`;

  const mirror: Record<string, unknown> = {
    publicationState: decision.publicationState,
    publicationReasonCode: v2ReasonCode,
    cpaReasonCode: decision.reasonCode,
    cpaPublicationClass: decision.publicationClass,
    canonicalPublicationDecisionId: decisionId,
    finalPublicAnswer: finalAnswer,
    terminalState: synthValidationState,
    deliveryState: outputStatus,
    terminalWriteClaimed: true,
    governanceContractStampedAt: new Date().toISOString(),
  };

  await storage.persistTerminalTruthAtomic({
    sessionId,
    publicationState: decision.publicationState,
    publicationReasonCode: v2ReasonCode,
    synthValidationState,
    advisoryReason: decision.publicationState === "advisory" ? v2ReasonCode : null,
    withholdReason: decision.publicationState === "withheld" ? v2ReasonCode : null,
    finalAnswer: finalAnswer ?? null,
    finalStatus: decision.terminalStatus,
    outputStatus,
    failureReason: decision.publicationState === "failed" ? decision.reasonCode : null,
    targetStatus: decision.terminalStatus,
    mirror,
    synthesizedOutputMode: "overwrite",
    canonicalPublicationDecisionId: decisionId,
  });

  // Acquire canonical terminal lock — only this function does this under CPA-V1.
  await storage.updateSessionAdaptiveIntelligence(sessionId, {
    terminalStateLocked: true,
    terminalLockAuthority: "canonical_arbiter",
    canonicalPublicationDecisionId: decisionId,
    canonicalPublicationClass: decision.publicationClass,
    canonicalPublicationDecidedAt: decision.decidedAt,
  });

  logSessionEvent(sessionId, "canonical_publication_decision_persisted", {
    publicationClass: decision.publicationClass,
    publicationState: decision.publicationState,
    reasonCode: decision.reasonCode,
    v2ReasonCode,
    terminalStatus: decision.terminalStatus,
    selectedArtifactId: decision.selectedArtifactId,
    decisionId,
  }).catch((e: unknown) =>
    console.warn(
      `[CPA] session=${sessionId}: canonical_publication_decision_persisted emit failed (non-fatal): ${
        e instanceof Error ? e.message : String(e)
      }`,
    ),
  );

  return { sessionId, publicationState: decision.publicationState };
}
