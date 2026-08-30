/**
 * Task #2510 — AdaptiveIntelligenceShape
 *
 * Typed interface for the `adaptive_intelligence` JSONB column on `sessions`.
 * Applied to the Drizzle schema column via `$type<AdaptiveIntelligenceShape>()`.
 *
 * Design: all named fields are optional to remain compatible with partial JSONB
 * merge writes. Every top-level key written by any runtime path must be declared
 * here so that misspelled or unlisted writes become compile-time errors.
 *
 * Task #2539: index signature removed — all runtime-written fields are now
 * enumerated. Any new field added to a patchAdaptiveIntelligence() call site
 * must also be declared here.
 */

import type { V2EnvelopeShape } from "./v2-output-authority";
import type { FailureAuthorityEnvelope } from "./failure-authority";

export interface AdaptiveIntelligenceShape {
  // ─── V2 terminal outcome envelope ─────────────────────────────────────────
  terminalOutcome?: V2EnvelopeShape | null;

  // ─── V1 compatibility mirrors (written exclusively by persistTerminalOutcome)
  /** @see shared/v2-output-authority.ts — read via getCanonicalFinalAnswer */
  finalPublicAnswer?: string | null;
  finalPublicAnswerSource?: string | null;
  publicationState?: string | null;
  publicationReasonCode?: string | null;
  finalPublicAnswerResolverReasons?: string[] | null;

  // ─── Routing ──────────────────────────────────────────────────────────────
  lockedRouteFamily?: string | null;
  routeFamily?: string | null;
  routeProfile?: string | null;
  routingDecisionTrace?: Record<string, unknown> | null;
  routeFamilyUnavailableReason?: string | null;
  routeFamilyBackfilledAtTerminal?: boolean | null;
  routeFamilyBackfilledAt?: string | null;

  // ─── Execution state ──────────────────────────────────────────────────────
  terminalStateLocked?: boolean | null;
  terminalState?: string | null;
  terminalVerdict?: string | null;
  terminalClass?: string | null;
  terminalConvergence?: Record<string, unknown> | null;
  terminalAuthorityReasons?: string[] | null;
  deliveryState?: string | null;
  outputStatus?: string | null;
  finalStatus?: string | null;
  isHardWithheld?: boolean | null;
  /**
   * ExecutionCoverage; typed as `unknown` because the struct is defined in
   * server-only code. Read sites that need the struct double-cast as needed.
   */
  executionCoverage?: unknown;
  executionPlan?: Record<string, unknown> | null;
  governorTier?: string | null;
  progressiveStatePhases?: unknown[] | null;
  userCancelled?: boolean | null;
  userInput?: string | null;

  // ─── Synthesis ────────────────────────────────────────────────────────────
  synthesisMs?: number | null;
  synthesisDurationMs?: number | null;
  synthesisStatus?: string | null;
  synthesisAttempted?: boolean | null;
  synthesisStartedAt?: string | null;
  synthesisFinishedAt?: string | null;
  synthesisFailureClass?: string | null;
  /** Durable terminal evidence: synthesis/recovery produced no viable public candidate. */
  noUsableAnswerReason?: { code?: string; source?: string; recordedAt?: string } | null;
  humanEvaluationRequired?: boolean;
  humanEvaluationReason?: string | null;
  humanEvaluationRequestedAt?: string | null;
  noViableCandidateDeclared?: boolean;
  noViableCandidateTerminalizationVersion?: string | null;
  noViableCandidateTerminalizationStartedAt?: string | null;
  noViableCandidateTerminalizedAt?: string | null;
  noViableCandidateTerminalizationSource?: string | null;
  noViableCandidateTerminalizationFallbackUsed?: boolean | null;
  degradedRequiredPhases?: Array<{ phaseId: string; status: string }> | null;
  synthesisSkippedReason?: string | null;
  synthesisSkippedBackfilledAtTerminal?: boolean | null;
  synthesisRoute?: string | null;

  // ─── Quality gates ────────────────────────────────────────────────────────
  qualityGateResult?: Record<string, unknown> | null;
  qualityGateDegraded?: boolean | null;
  phaseGateAdvisoryCount?: number | null;
  phaseGateFailCount?: number | null;
  passedPhaseCount?: number | null;
  phaseCompletionRatio?: number | null;
  totalRoutePhases?: number | null;
  convergenceState?: Record<string, unknown> | null;
  converged?: boolean | null;

  // ─── Grounding / evidence ─────────────────────────────────────────────────
  groundingCoverageRatio?: number | null;
  verificationFailures?: unknown[] | null;
  criticalUnverified?: unknown[] | null;
  epistemicGroundingPassed?: boolean | null;
  epistemicGrounding?: Record<string, unknown> | null;
  groundingTopSources?: unknown[] | null;
  evidenceAlignmentResult?: Record<string, unknown> | null;
  answerabilityBand?: string | null;

  // ─── Adversarial / safety ─────────────────────────────────────────────────
  adversarialInputAssessment?: Record<string, unknown> | null;
  safetyHardBlock?: boolean | null;
  hardSafetyBlock?: boolean | null;
  toneAdversarialGateRequested?: boolean | null;

  // ─── Decision / recommendation ────────────────────────────────────────────
  /**
   * Full DecisionState object; typed as `Record<string, unknown>` for shared-module
   * compatibility. Read sites that need `DecisionState` use double-cast:
   * `ai.decisionState as unknown as DecisionState`.
   */
  decisionState?: Record<string, unknown> | null;
  /**
   * BestDecisionPayload; typed as `unknown` because the interface cannot import
   * server-only types. Read sites that need the struct use double-cast.
   */
  bestDecisionPayload?: unknown;
  publicDecisionOutput?: string | null;
  recommendationDirection?: string | null;
  recommendationStrength?: string | null;
  recommendationPosition?: string | null;
  constraintSelection?: Record<string, unknown> | null;
  constraints?: unknown[] | null;
  crossPhaseRefereeOutcome?: Record<string, unknown> | null;
  /**
   * CrossPhaseAdminMetrics; typed as `unknown` — read sites double-cast as needed.
   */
  crossPhaseRefereeAdminMetrics?: unknown;

  // ─── Output / confidence ──────────────────────────────────────────────────
  confidence?: string | null;
  confidenceLevel?: string | null;
  confidenceScore?: number | null;
  completionTruth?: Record<string, unknown> | null;
  coherenceState?: Record<string, unknown> | null;
  contradictionFlags?: unknown[] | null;
  /** Map of subsystem → degradation state object; keyed by subsystem name. */
  degradedSubsystems?: Record<string, unknown> | null;
  failedContractReason?: string | null;
  insufficiencyNotes?: string[] | null;

  // ─── Artifacts / IDs ──────────────────────────────────────────────────────
  /**
   * ArtifactGraph; typed as `unknown` — read sites double-cast as needed.
   */
  artifactGraph?: unknown;
  quantitativeArtifactIds?: string[] | null;
  verifiedPhaseArtifactIds?: string[] | null;
  activeCapabilitySet?: {
    primary?: string;
    capabilities?: Array<Record<string, unknown>>;
    activeRouteFamilies?: string[];
    activePhaseFamilies?: string[];
    isComposite?: boolean;
    rationale?: string;
    compositionBinding?: {
      version: "active-capability-projection-v1";
      planId: string;
      phaseIdsSha256: string;
      routeExecutionGeneration: number;
    };
    [key: string]: unknown;
  } | null;
  /** Exact deterministic phase-membership decision used for this session. */
  collectivePhasePlan?: Record<string, unknown> | null;
  /** Stable identifier for the exact ordered collective plan. */
  collectivePlanId?: string | null;
  /** Cryptographic membership/order seal for collectivePhasePlan.phaseIds. */
  collectivePlanSeal?: Record<string, unknown> | null;
  /** New production sessions fail closed when their plan/seal is absent. */
  collectivePlanRequired?: boolean | null;
  /** True only when a legacy session was recovered from its exact persisted route. */
  collectivePlanRecovered?: boolean | null;
  /** Source of a legacy plan recovery, when one occurred. */
  collectivePlanRecoveredFrom?: string | null;
  /** Live execution accounting snapshot for the collective plan. */
  collectivePlanExecution?: Record<string, unknown> | null;
  /** Terminal status of the collective plan execution (mirrors snapshot.status). */
  collectivePlanExecutionStatus?: string | null;
  /** ISO timestamp of the last trustworthy collective completion proof check. */
  collectiveCompletionProofCheckedAt?: string | null;
  /** Set when a legacy-recovery session is upgraded to a required sealed plan before execution. */
  collectivePlanLegacyRecoveryUpgradedAt?: string | null;
  /** True when collective degradation forced a certification→advisory downgrade. */
  collectiveDegradationCertificationDowngrade?: boolean | null;
  /** ISO timestamp of the downgrade. */
  collectiveDegradationCertificationDowngradeAt?: string | null;
  /** Phase IDs that triggered the collective degradation downgrade. */
  collectiveDegradationPhaseIds?: string[] | null;
  /** Policy string explaining the downgrade decision. */
  collectiveDegradationPolicy?: string | null;
  /** Phase degradation records written by the progressive snapshot pipeline. */
  phaseDegradationRecords?: unknown[] | null;
  /** Last infra-retry metadata written by the collective execution coordinator. */
  lastCollectiveInfraRetry?: Record<string, unknown> | null;
  /** Immutable original-task identity shared by phases, retries, cache and synthesis. */
  taskIdentity?: Record<string, unknown> | null;
  /** Convenience mirror of taskIdentity.identityHash for audit/search surfaces. */
  taskIdentityHash?: string | null;
  /** True when synthesis is intentionally built from a fully disposed plan with failed/blocked perspectives. */
  partialCollectiveSynthesis?: boolean | null;
  /** Planned phases with a terminal failed disposition. */
  partialCollectiveFailedPhaseIds?: string[] | null;
  /** Planned phases blocked by an explicitly failed prerequisite. */
  partialCollectiveBlockedPhaseIds?: string[] | null;
  /** Disclosure text that synthesis must preserve when perspectives failed or were blocked. */
  partialCollectiveDisclosure?: string | null;
  /** Certification must remain advisory because some planned perspectives failed/blocked. */
  certificationBlockedByPartialCollectiveExecution?: boolean | null;

  // ─── Cognition / modeling ─────────────────────────────────────────────────
  cognitiveModelingResult?: Record<string, unknown> | null;
  deterministicCognition?: Record<string, unknown> | null;

  // ─── Certification ────────────────────────────────────────────────────────
  canonicalPublicationCompatibility?: string | null;
  cpaCompatibilityPath?: string | null;
  /** Written by the canonical-publication-authority path once a CPA decision is persisted. */
  canonicalPublicationDecisionId?: string | null;
  /** Projected certificate fields from DecisionState; typed as `unknown`. */
  certificateRequiredFields?: unknown;
  /** Legacy alias for certificateRequiredFields used by public-response-for-session.ts. */
  certificateFields?: unknown;
  trustInputs?: unknown;
  certificationForbiddenReasons?: unknown;
  forcedDegradedReasons?: unknown;
  /**
   * Task #2830 — Certification-forbidden diagnostic snapshot.
   * Written immediately after isCertificationForbidden is finalized (all
   * post-call additions included). Pure observability — certification
   * semantics are unchanged.
   */
  certificationDiagnostic?: {
    forbidden: boolean;
    recordedAt: string;
    blockers: {
      unresolved_major_hypothesis_conflict: boolean;
      adversarial_failure_unrepaired: boolean;
      route_required_enforcement_skipped: boolean;
      semantic_validation_failed_or_absent: boolean;
      four_layer_enforcement_failed: boolean;
      epistemic_grounding_failed_or_absent: boolean;
      spine_integrity_failed_or_absent: boolean;
      selection_mode_multi_outcome_unresolved: boolean;
      selection_mode_selection_failed: boolean;
      critical_fragile_assumption_present: boolean;
      accepted_unverified_claim: boolean;
      dvc_not_certified: boolean;
      claim_build_failed: boolean;
      four_layer_run_failed: boolean;
      expo_block_certification: boolean;
      false_authority_or_false_premise_material: boolean;
    };
  } | null;

  // ─── ECRE degradation tombstone ───────────────────────────────────────────
  /**
   * Task #2839 — Set to true when phase_9b exits with a degraded ECRE result
   * (timeout, abort, or unavailable). Written once at the moment of degradation
   * and never cleared. This tombstone persists across retries: if the session
   * resumes and phase_9b re-runs successfully (updating its phaseExecution row
   * to "passed"), the phase-execution filter (status==="degraded") would no
   * longer fire in structuralDegraded — but this flag ensures the prior
   * degradation is still remembered and certification is withheld.
   *
   * Decision: prior ECRE degradation is NOT forgiven by a successful re-run.
   * The evidence credibility pipeline ran with incomplete conflict detection on
   * the first pass; any downstream phase outputs that depended on ECRE results
   * used potentially incomplete data. A second passing run does not retroactively
   * validate those earlier outputs.
   */
  hadEcreDegradation?: boolean | null;

  // ─── Terminal failure evidence (TERMINALIZATION_GUARD) ────────────────────
  /**
   * Typed as `unknown` to avoid importing `FailedTerminalEvidence` across the
   * shared boundary; read sites double-cast via `as unknown as FailedTerminalEvidence`.
   */
  failedTerminalEvidence?: unknown;
  failedTerminalAt?: string | null;
  terminalizationGuardEnforced?: boolean | null;
  terminalizationGuardReason?: string | null;

  // ─── Misc runtime fields ──────────────────────────────────────────────────
  promptHash?: string | null;
  toneCodeSelected?: string | null;
  nonObviousFlavor?: string | null;
  infraFailure?: Record<string, unknown> | boolean | null;
  /** Immutable primary terminal failure plus bounded append-only secondary causes. */
  failureAuthority?: FailureAuthorityEnvelope | null;
  primaryProviderUnavailable?: boolean | null;
  providerUnavailable?: boolean | null;
  baselineProvider?: string | null;
  baselineProviderStatus?: string | null;
  byokBaseline?: Record<string, unknown> | null;
  publicProof?: { runId?: string | null; executionHash?: string | null } | null;
  withholdReasonCode?: string | null;
  withholdReasonDetail?: string | null;
  /** Boolean flag; `true` when the ECPE pipeline threw during evidence credibility gating. */
  ecpePipelineError?: boolean | null;
  /** Set to true to skip ECPE entirely for this session (e.g. PAR route). */
  shouldSkipEcpe?: boolean | null;
  /** Array of semantic validation result records (one per phase enforcement check). */
  semanticValidationHistory?: Array<Record<string, unknown>> | null;
  ecpePipelineErrorPhaseId?: string | null;
  ecpePipelineErrorMessage?: string | null;
  ecpePipelineErrorAt?: string | null;
  /** Reason code recorded when a certified→advisory downgrade was triggered by ECPE cap. */
  ecpeCertifiedDowngradeReason?: string | null;
  advisoryRecoveryTriggered?: boolean | null;
  publicationRecoveryTriggered?: boolean | null;
  adesPostDeliverySafetyCriticalWipe?: boolean | null;
  falsifiabilityExpectedImpact?: Record<string, unknown> | null;
  /** Array of PhaseDegradation records; typed as `unknown[]` to avoid import. */
  phaseDegradations?: unknown[] | null;

  // ─── Routing extended ─────────────────────────────────────────────────────
  /** Primary model attempted by the LLM route classifier (e.g. "gpt-5-mini"). */
  routeClassifierPrimaryModel?: string | null;
  /** Model that ultimately produced the accepted route family (may differ from primary on cascade). */
  routeClassifierWinningModel?: string | null;
  /**
   * Outcome of the primary classifier model attempt.
   * "success"        — primary model returned a valid family directly.
   * "empty_output"   — primary returned unrecognized output; fallback was used.
   * "provider_error" — primary threw a provider error; fallback was used.
   * "timeout"        — overall timeout fired before any model completed.
   */
  routeClassifierPrimaryOutcome?: string | null;
  /**
   * True when the route classifier fell back from the primary model to a
   * secondary model (cascade). False when the primary succeeded.
   */
  routeClassifierDegradedFromPrimary?: boolean | null;
  routeFamilyClassifierVersion?: string | null;
  /** Confidence level string ("high" | "medium" | "low") from the domain classifier. */
  routeFamilyConfidence?: string | null;
  routeFamilyConfidenceNumeric?: number | null;
  routeFamilySignalsMatched?: string[] | null;
  lockedRouteFamilyConfidence?: number | null;
  lockedRouteFamilyFallback?: boolean | null;
  lockedRouteFamilySignals?: string[] | null;
  originalRoute?: string | null;
  /** Can be a single route string or an ordered list of routes. */
  originalRouteBeforeOverride?: string | string[] | null;
  originalRouteDiscarded?: boolean | null;
  /** Can be a single route string or an ordered list of injected routes. */
  injectedRoute?: string | string[] | null;
  overrideRouteProfile?: string | null;
  overrideAllowedPhaseFamilies?: string[] | null;
  overrideBreachFamily?: string | null;
  overrideBreachPhaseId?: string | null;
  overrideFailClosed?: boolean | null;
  overrideFailureReason?: string | null;
  executionOverrideApplied?: boolean | null;
  allowedPhaseFamilies?: string[] | null;
  domainFamily?: string | null;
  domainRouteFamily?: string | null;
  /** Canonical domain family as resolved by the route authority (same value as domainFamily). */
  classifiedDomainFamily?: string | null;
  /** Effective route family as resolved by the route authority resolver. */
  effectiveRouteFamily?: string | null;
  /** Source label for the route authority decision (e.g. "lockedRouteFamily", "routeProfile"). */
  routeAuthoritySource?: string | null;
  /** Version string of the route authority resolver that produced this session's classification. */
  routeAuthorityVersion?: string | null;
  /** True when the route authority resolver detected a conflict between signals. */
  routeAuthorityConflictDetected?: boolean | null;
  ambiguityReason?: string | null;
  isDecisionSession?: boolean | null;
  routeExecutionGeneration?: number | null;
  /**
   * Durable receipt written after a canonical terminal commit invalidates the
   * live execution generation.  It is diagnostic evidence only; the sessions
   * status/route_execution_generation columns remain authoritative.
   */
  terminalExecutionFence?: {
    /** Row generation after the terminal commit invalidated live workers. */
    generation: number | null;
    /** Generation that produced the terminal artifacts/DDC. */
    executionGeneration?: number | null;
    /** Explicit alias for the row generation advanced by terminal commit. */
    invalidatedGeneration?: number | null;
    appliedAt: string;
    source: string;
    targetStatus?: string | null;
    publicationState?: string | null;
    controllerCountBefore?: number;
    controllersSignalled?: number;
  } | null;

  // ─── Governor / DG budget ─────────────────────────────────────────────────
  governorClassification?: Record<string, unknown> | null;
  governorPreflight?: Record<string, unknown> | null;
  dgBudgetPreflightReconstructed?: boolean | null;
  dgBudgetPreflightReconstructedMaxCalls?: number | null;
  /**
   * Written atomically by the psych-shadow-relevance block in routes.ts immediately
   * after the route lock is sealed.  TRUE when lockedRouteFamily was set to
   * personal_advisory_reflection by a read-only capability-scoring pass that did
   * NOT result in any psych phases being added to the execution plan — i.e. the
   * lock is observational, not canonical.
   *
   * The DG-budget preflight reads this flag to skip the PAR budget cap when the
   * lock is shadow-only.  FALSE means the PAR route was genuinely selected.
   * Absent (undefined) means the session pre-dates this field; callers must apply
   * defense-in-depth via the session's DB routeFamily column instead.
   */
  psychLockedRouteShadowOnly?: boolean | null;

  // ─── Execution phase tracking ─────────────────────────────────────────────
  executedPhaseFamilies?: string[] | null;
  forbiddenFamiliesAttempted?: string[] | null;
  unmappedPhaseIds?: string[] | null;
  duplicateSynthesisInvocations?: number | null;
  skipRecords?: unknown[] | null;
  skippedFamilies?: string[] | null;
  skippedPhaseIds?: string[] | null;
  /** Array of parallel group telemetry records; typed as unknown[] to accommodate the structured shape. */
  parallelGroupsUsed?: unknown[] | null;
  finalizeTotalRoutePhases?: number | null;
  stateTransitionLog?: unknown[] | null;

  // ─── Decision routing / override ──────────────────────────────────────────
  /**
   * Typed as `Record<string, unknown>` because the object written here is a
   * route-authority classification result, not a simple scalar.
   */
  decisionRouteAuthority?: Record<string, unknown> | null;
  decisionInevitable?: boolean | null;
  directDecisionPathUsed?: boolean | null;
  decisionOverrideFamilyIntegrityPassed?: boolean | null;
  /** ConvergenceResult or similar; typed as `unknown` — not assignable to Record<string,unknown>. */
  decisionConvergence?: unknown;
  decisionValidation?: Record<string, unknown> | null;
  decisionCompletionTruthPassed?: boolean | null;
  decisionRecoveryLog?: unknown[] | null;
  inevitabilityGateRan?: boolean | null;
  inevitabilityReason?: string | null;
  /** Inevitability criteria object from the decision-inevitability evaluator; shape varies. */
  inevitabilityCriteria?: unknown;
  forbiddenPhaseAttempted?: boolean | null;
  failureReasonCode?: string | null;
  failureReasonHuman?: string | null;
  /** Detailed list of failure reasons; may contain human-readable entries. */
  failureReasons?: string[] | null;
  failureSummary?: string | null;
  outputMode?: string | null;
  /** Model string override stamped on the session for per-phase model selection. */
  modelOverride?: string | null;
  /** Set to true when synthesis is required before finalization can proceed. */
  synthesisRequired?: boolean | null;
  outputDivergenceScore?: number | null;
  shadowSessionId?: number | null;
  deliverable?: unknown;
  scenarios?: unknown[] | null;
  nextSteps?: unknown[] | null;
  partialOutput?: string | null;
  governingStateDrift?: unknown;

  // ─── Synthesis telemetry (snake_case — legacy routes.ts) ──────────────────
  synthesis_ms?: number | null;
  synthesis_started_at?: string | null;
  synthesis_finished_at?: string | null;
  synthesis_provider?: string | null;
  synthesis_model?: string | null;
  synthesis_input_chars?: number | null;
  synthesis_output_chars?: number | null;
  synthesis_status?: string | null;
  synthesis_temperature?: number | null;
  synthesis_direction_divergence?: boolean | null;
  synthesisSource?: string | null;
  synthesisFailureDetail?: string | null;
  synthesisClaimClassifications?: unknown[] | null;
  synthesisRecoveryLadderExhausted?: boolean | null;
  synthValidationState?: string | null;

  // ─── Confidence reconciliation ────────────────────────────────────────────
  confidenceJustification?: string | null;
  confidenceDegradedByCognitive?: boolean | null;
  confidenceReconciliationApplied?: boolean | null;
  confidenceReconciliationPrior?: string | null;
  originalConfidenceLevel?: string | null;
  reconciledConfidenceScore?: number | null;
  reconciliationMode?: string | null;
  /**
   * Legacy per-phase confidence field written by the cross-phase contradiction referee.
   * Typed as `unknown`; read sites cast as needed.
   */
  perPhaseConfidence?: unknown;
  perPhaseConfidenceFloors?: unknown;
  /**
   * Legacy final confidence scalar; distinct from the top-level `confidence` field.
   * Written by the cross-phase contradiction referee. Typed as `unknown` because
   * the value can be a number at runtime (cast via `as unknown` before numeric use).
   */
  finalConfidence?: unknown;

  // ─── Completion truth ─────────────────────────────────────────────────────
  completionTruthAdvisoryFailures?: unknown[] | null;
  completionTruthAudit?: Record<string, unknown> | null;
  /**
   * Object capturing the failure details of the completion-truth gate; typed as
   * `Record<string, unknown>` because the written value is a structured object
   * (not a boolean).
   */
  completionTruthFailure?: Record<string, unknown> | null;
  completionTruthFailureReason?: string | null;
  missingDecisionFields?: string[] | null;
  missingFieldsList?: string[] | null;

  // ─── Serializer / sharpening ──────────────────────────────────────────────
  strictSerializerUsed?: boolean | null;
  serializerPassed?: boolean | null;
  sharpeningFailed?: boolean | null;
  sharpeningFallbackUsed?: boolean | null;

  // ─── Corruption detection ─────────────────────────────────────────────────
  corruptionDetected?: boolean | null;
  corruptedPhases?: unknown[] | null;
  postDeliveryCorruptionDetected?: boolean | null;
  postDeliveryCorruptionReason?: string | null;
  postDeliveryTerminalConvergenceBlocked?: boolean | null;
  postDeliveryTerminalConvergenceReason?: string | null;
  substitutionSuspected?: boolean | null;
  substitutionSuspectedAt?: number | null;

  // ─── Terminal state resolution / lock ─────────────────────────────────────
  /**
   * TerminalStateResolution object; typed as `unknown` because TerminalStateResolution
   * is not assignable to Record<string,unknown>. Read sites cast as needed.
   */
  terminalStateResolution?: unknown;
  terminalLockAuthority?: string | null;
  terminalCertificationContract?: Record<string, unknown> | null;
  terminalTruthForbiddenState?: string | null;
  terminalTruthForbiddenStateDetectedAt?: number | null;
  terminalTruthSnapshotCreationFailed?: boolean | null;
  terminalTruthSnapshotFailureReason?: string | null;
  terminalizationGuardViolation?: boolean | string | null;
  /** ISO 8601 timestamp string written when the terminalization guard fires. */
  terminalizationGuardViolationAt?: string | null;
  terminalizationGuardOriginalReasonCode?: string | null;
  /** ISO 8601 timestamp string written when the terminalization guard remaps a reason code. */
  terminalizationGuardRemappedAt?: string | null;
  terminalizationGuardRemappedReasonCode?: string | null;
  trustExtractionFailed?: boolean | null;
  /** ISO 8601 timestamp string written when trust extraction fails. */
  trustExtractionFailedAt?: string | null;

  // ─── Recovery ladder ──────────────────────────────────────────────────────
  recoveryAttempted?: boolean | null;
  recoverySucceeded?: boolean | null;
  recoverySource?: string | null;
  recoveryTrigger?: string | null;
  recoveryLadderSteps?: unknown[] | null;
  recoveryExhaustionDetail?: string | null;
  recoveryAttemptAt?: number | null;
  recoveryAttemptSite?: string | null;
  proactiveRecoveryAttempted?: boolean | null;
  proactiveRecoveryCandidateHash?: string | null;
  proactiveRecoveryIncumbentHash?: string | null;
  proactiveRecoveryMode?: string | null;
  proactiveRecoverySelectionReasons?: string[] | null;
  proactiveRecoveryWinner?: string | null;
  advisoryRecoveryFlaggedForGate?: boolean | null;

  // ─── Delivery / post-processing ───────────────────────────────────────────
  deliveredPayloadSnapshot?: string | null;
  deliveryGateCheckedAt?: number | null;
  withheldAt?: number | null;
  postDeliveryWarnings?: string[] | null;
  postProcessingCompletedAt?: number | null;
  artifactGateTimeoutCausedWithhold?: boolean | null;
  lastSuccessfulPhaseArtifact?: unknown;
  /** Delivery timestamp; may be an ISO string or a Unix ms number depending on write site. */
  deliveredAt?: string | number | null;

  // ─── ADES hard fail / post-delivery wipe ─────────────────────────────────
  adesHardFailReason?: string | null;
  adesHardFailBlockedPublicDecisionAt?: number | null;
  adesRecovery?: Record<string, unknown> | null;
  adesPostDeliveryWithholdAttempted?: boolean | null;
  /** ISO 8601 timestamp string written when the ADES post-delivery withhold fires. */
  adesPostDeliveryWithholdAt?: string | null;
  adesPostDeliveryWithholdReason?: string | null;
  adesPostDeliveryFrozenPayloadPreserved?: boolean | null;
  /** Flag set when the safety-critical ADES wipe fires; distinct from adesPostDeliverySafetyCriticalWipe. */
  safetyBlocked?: boolean | null;
  adesFailed?: boolean | null;
  ades_failed?: boolean | null;

  // ─── Output integrity / breach collapse ───────────────────────────────────
  outputIntegrityPassed?: boolean | null;
  outputIntegrityBreaches?: unknown[] | null;
  breachOutputCollapse?: boolean | null;
  /** ISO 8601 timestamp string written when the breach collapse fires. */
  breachOutputCollapseAt?: string | null;
  breachOutputCollapseBaselineLen?: number | null;
  breachOutputCollapseOutputLen?: number | null;
  breachOutputCollapseDetail?: string | null;
  breachOutputCollapseDowngradedFrom?: string | null;
  breachCollapseNonPromotable?: boolean | null;

  // ─── Final output quality gate ────────────────────────────────────────────
  finalOutputQualityGateRepaired?: boolean | null;
  finalOutputQualityGateRepairReason?: string | null;
  finalOutputQualityGateWithheld?: boolean | null;
  finalOutputQualityGateWithholdReason?: string | null;
  finalOutputQualityGateChecksRun?: number | null;
  finalOutputQualityGateFailedChecks?: string[] | null;
  qualityGate?: Record<string, unknown> | null;
  qualityGatePassed?: boolean | null;
  enforcementGateFailures?: unknown[] | null;

  // ─── Final public answer resolution ───────────────────────────────────────
  /** ISO 8601 timestamp string written when the final public answer resolver completes. */
  finalPublicAnswerResolvedAt?: string | null;
  finalPublicAnswerResolverVersion?: string | null;
  finalPublicAnswerSynthesisFailureClass?: string | null;
  finalPublicAnswerSynthesisFailureDetail?: string | null;
  /**
   * Resolved final public answer; written by the resolver when the canonical
   * finalPublicAnswer resolution produces a distinct resolved value.
   */
  resolvedFinalPublicAnswer?: string | null;

  // ─── Finalization fatal ────────────────────────────────────────────────────
  finalizationFatalAt?: number | null;
  finalizationFatalException?: string | null;

  // ─── Governance contract ───────────────────────────────────────────────────
  /** ISO 8601 timestamp string written when the governance contract stamp fires. */
  governanceContractStampedAt?: string | null;
  /**
   * Governance contract violation details; typed as `Record<string, unknown>` because
   * the written value is a structured object (violations, timestamps, etc.).
   */
  governanceContractViolation?: Record<string, unknown> | null;
  /** HardlockJustification object; typed as `unknown` to avoid server-only import. */
  hardlockJustification?: unknown;

  // ─── Contested tradeoff ───────────────────────────────────────────────────
  contestedTradeoffDetected?: boolean | null;
  contestedTradeoffReasons?: string[] | null;

  // ─── ECPE quarantine / downgrade ──────────────────────────────────────────
  /** ISO 8601 timestamp string written when ECPE triggers a certified→advisory downgrade. */
  ecpeCertifiedDowngradedAt?: string | null;
  ecpePipelineResult?: Record<string, unknown> | null;
  ecpeQuarantineDetected?: boolean | null;
  ecpeQuarantineEvidenceId?: string | null;
  ecpeQuarantinePhaseId?: string | null;

  // ─── Evidence alignment (pre-publication) ────────────────────────────────
  evidenceAlignmentPrePublicationRan?: boolean | null;
  evidenceAlignmentPrePublicationVerdict?: string | null;
  evidenceAlignmentVersion?: string | null;
  /** Flag set when the evidence alignment gate triggers a pre-publication downgrade. */
  evidenceAlignmentPrePublicationDowngrade?: boolean | null;

  // ─── CPA (canonical publication) ─────────────────────────────────────────
  cpaRejectedCandidates?: unknown[] | null;

  // ─── Cross-phase referee ──────────────────────────────────────────────────
  crossPhaseRefereeRerunRequested?: boolean | null;
  crossPhaseRefereeRerunAttempts?: number | null;
  phaseTierAssertions?: unknown[] | null;
  constraintRankingsByPhase?: unknown[] | null;
  dominantConstraintNormalized?: string | null;
  finalRecommendationNormalized?: string | null;
  inputToneRegister?: string | null;
  finalOutputToneRegister?: string | null;
  finalOutputTonePhaseId?: string | null;

  // ─── Spine integrity ──────────────────────────────────────────────────────
  spineIntegrityResult?: Record<string, unknown> | null;
  spineIntegrityHistory?: unknown[] | null;

  // ─── Cognitive trust / deterministic cognition ────────────────────────────
  cognitiveTrustAssessment?: Record<string, unknown> | null;
  selectionRecord?: unknown;

  // ─── Quantitative grounding ───────────────────────────────────────────────
  quantitativeGroundingArtifact?: unknown;
  quantitativeGroundingPlanHash?: string | null;
  degradedGroundingPhaseIds?: string[] | null;
  /** Per-session quantitative profile facts keyed by fact name. */
  quantitativeProfileFacts?: Record<string, number> | null;

  // ─── Four-layer contract ──────────────────────────────────────────────────
  fourLayerRunFailed?: boolean | null;
  fourLayerFailReason?: string | null;
  fourLayerFailedLayers?: unknown[] | null;

  // ─── Hardening ────────────────────────────────────────────────────────────
  hardeningContextInjected?: boolean | null;
  hardeningContextBlock?: string | null;
  hardeningRulesApplied?: number | null;
  hardeningRuleTexts?: string[] | null;

  // ─── Certificate generation ───────────────────────────────────────────────
  /**
   * Certificate generation error details; typed as `Record<string, unknown>`
   * because the written value is a structured object (error message, timestamp, stack).
   */
  certificateGenerationError?: Record<string, unknown> | null;
  certificateNormalizationIssues?: unknown[] | null;
  certificationStatusLabel?: string | null;
  integrityScore?: number | null;
  proofRootHash?: string | null;
  reportState?: Record<string, unknown> | null;

  // ─── Audit trace / debug ──────────────────────────────────────────────────
  auditTrace?: Record<string, unknown> | null;
  decisionStackDetail?: unknown;

  // ─── Cognitive mode ──────────────────────────────────────────────────────
  /** Written via COGNITIVE_MODE_METADATA_KEY = "cognitiveMode". */
  cognitiveMode?: unknown;

  // ─── Tone classification ─────────────────────────────────────────────────
  toneClassification?: unknown;
  toneClassifierVersion?: string | null;

  // ─── Hierarchy / source selection ────────────────────────────────────────
  hierarchySelectedSource?: string | null;

  // ─── Memory ───────────────────────────────────────────────────────────────
  memoryEntriesUsed?: number | null;
  memoryInfluenceScore?: number | null;
  memoryIntegrityPass?: boolean | null;
  simulatedMemoryNote?: string | null;

  // ─── Retry / fallback / provider ─────────────────────────────────────────
  fallbackEligible?: boolean | null;
  fallbackTriggered?: boolean | null;
  fallbackAttemptCount?: number | null;
  fallbackOutcome?: string | null;
  primaryProvider?: string | null;
  validatedProvider?: string | null;

  // ─── Terminal truth snapshot ──────────────────────────────────────────────
  benchmarkEligible?: boolean | null;

  // ─── Failed recoverable ───────────────────────────────────────────────────
  failedRecoverableEvidence?: unknown;
  failedRecoverableAt?: string | null;

  // ─── Concurrency admission ────────────────────────────────────────────────
  /** ADES containment record; read sites cast to Record<string,unknown> for field access. */
  adesContainment?: Record<string, unknown> | null;
  /** Set to true when an advisory downgrade was earned during certification. */
  advisoryDowngradeEarned?: boolean | null;

  // ─── Delivery confidence / resolution signals ─────────────────────────────
  /** Confidence band string ("HIGH" | "MODERATE" | "LOW") used by the resolver. */
  confidenceBand?: string | null;
  /** Uncertainty level string ("high" | "medium" | "low") used by the resolver. */
  uncertaintyLevel?: string | null;
  /** Missing inputs list surfaced during decision analysis. */
  missingInputs?: string[] | null;
  /** Support signals list surfaced during decision analysis. */
  supportSignals?: string[] | null;
  /** Weakness signals list surfaced during decision analysis. */
  weaknessSignals?: string[] | null;
  /** Assumptions list surfaced during decision analysis. */
  assumptions?: string[] | null;
  /** Authoritative tier label (e.g. "decision") for the session. */
  authoritativeTier?: string | null;
  /** Feasibility signal score (0–1) written by post-synthesis coherence audit. */
  feasibilitySignal?: number | null;
  /** Upside signal score (0–1) written by post-synthesis coherence audit. */
  upsideSignal?: number | null;
  /** Control signal score (0–1) written by post-synthesis coherence audit. */
  controlSignal?: number | null;
  /** Risk profile object from decision analysis; typed as Record for field access. */
  riskProfile?: Record<string, unknown> | null;

  // ─── Tone / content-type ──────────────────────────────────────────────────
  /** Tone packaging family hint written for packaging-phase context injection. */
  tonePackagingFamilyHint?: string | null;
  /** Input content type ("factual" | "interpretive") detected or overridden by user. */
  inputContentType?: string | null;
  /** Source of inputContentType ("user_override" | "detected_fallback"). */
  inputContentTypeSource?: string | null;

  // ─── Provider fallback ────────────────────────────────────────────────────
  /** Provider name used after a successful fallback. */
  fallbackProvider?: string | null;

  // ─── CPA evidence signals ─────────────────────────────────────────────────
  /** CPA evidence signals object; typed as Record to allow spread into new objects. */
  cpaEvidenceSignals?: Record<string, unknown> | null;

  /** Throttle lease object; typed as `unknown` — read sites cast as needed. */
  lease?: unknown;
  waitMs?: number | null;
  activeAtAdmission?: number | null;

  // ─── Dual probe ───────────────────────────────────────────────────────────
  dualProbeComplete?: boolean | null;
  /** Can be a string snippet or a structured object depending on call site. */
  dualProbeOriginal?: unknown;
  /** Can be a string snippet or a structured object depending on call site. */
  dualProbeRefined?: unknown;

  // ─── Watchdog recovery ────────────────────────────────────────────────────
  watchdogRecoveryEvent?: Record<string, unknown> | null;

  // ─── Miscellaneous telemetry ──────────────────────────────────────────────
  whyLogicContradicted?: boolean | null;
  uncertaintyAnalysis?: Record<string, unknown> | null;
  r6TimingFixApplied?: boolean | null;
  escalation_recovery_attempted?: boolean | null;
  first_synthesis_output_length?: number | null;
  triggeringPhase?: string | null;

  // ─── Expo Manager signals ─────────────────────────────────────────────────
  /**
   * Structured signals written by phases or subsystems to communicate
   * findings to the expo coordinator.  Each entry describes a finding that
   * may require follow-up work (validation, retrieval, contradiction-resolution,
   * specialist analysis).  Written via patchAdaptiveIntelligence; read by
   * onGroupComplete in expo-manager.ts after every phase group.
   *
   * Sources may write freely; the coordinator deduplicates by type+phaseId.
   */
  expoSignals?: Array<{
    type: "claim_pending_validation" | "evidence_gap" | "contradiction" | "unresolved_question" | "dependency_unresolved" | "research_needed";
    sourcePhaseId: string;
    summary: string;
    priority: "critical" | "high" | "normal";
    timestamp: number;
    /** Optional concrete phase ID to use for follow-up; when absent the governor decides */
    targetPhaseId?: string;
  }> | null;

  /**
   * Set TRUE by the expo coordinator's pre_publication convergence gate when
   * at least one unresolved critical work item remains at publication time.
   * Read by computeFinalizationGate to block certification.
   */
  expoBlockCertification?: boolean | null;

  /**
   * Human-readable uncertainty strings accumulated by the expo coordinator
   * (one per finding: budget ceiling, ECPE error, skipped work items, etc.).
   * Read by getPublicResponseForSession and appended to the resolved public
   * answer in natural language so users see what could not be fully resolved.
   */
  expoDisclosedUncertainties?: string[] | null;

  // ── H12 canonical pre-synthesis obligation signals ────────────────────────
  //
  // These fields are produced immediately before final synthesis by
  // synthesis-obligation-producers.ts, persisted on the adaptive-intelligence
  // blob, and consumed by buildSynthesisObligations.  The nested record keeps
  // the reasons and capability/evidence context that justified each boolean so
  // downstream audit and regression tests can prove the signal was earned.

  /** A material unresolved contradiction must be named in the final answer. */
  synthesisContradictionDetected?: boolean | null;

  /** Material evidence remains conflicting or unresolved. */
  synthesisEvidenceConflict?: boolean | null;

  /** The user requested an external/live action for which no execution receipt exists. */
  capabilityLimitationRequired?: boolean | null;

  /** A material numeric claim depends on assumptions, unknowns, or unverified evidence. */
  precisionQualificationRequired?: boolean | null;

  synthesisObligationSignals?: {
    version: string;
    evaluatedAt: string;
    synthesisContradictionDetected: boolean;
    synthesisEvidenceConflict: boolean;
    capabilityLimitationRequired: boolean;
    precisionQualificationRequired: boolean;
    requestedCapabilities: Array<{
      kind:
        | "communication"
        | "calendar_or_booking"
        | "mutation_or_transaction"
        | "live_lookup"
        | "file_or_deployment";
      text: string;
      verb: string;
    }>;
    unmatchedCapabilities: Array<{
      kind:
        | "communication"
        | "calendar_or_booking"
        | "mutation_or_transaction"
        | "live_lookup"
        | "file_or_deployment";
      text: string;
      verb: string;
    }>;
    executionReceipts: Array<{
      kind:
        | "communication"
        | "calendar_or_booking"
        | "mutation_or_transaction"
        | "live_lookup"
        | "file_or_deployment"
        | "unknown";
      source: string;
      action: string;
    }>;
    executionReceiptCount: number;
    reasons: Array<{
      code: string;
      detail: string;
      source: string;
    }>;
  } | null;
}
