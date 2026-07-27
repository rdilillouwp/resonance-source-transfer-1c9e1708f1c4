/**
 * Task #2510 — AdaptiveIntelligenceShape
 *
 * Typed interface for the `adaptive_intelligence` JSONB column on `sessions`.
 * Applied to the Drizzle schema column via `$type<AdaptiveIntelligenceShape>()`.
 *
 * Design: all named fields are optional to remain compatible with partial JSONB
 * merge writes. The `[key: string]: unknown` index signature allows runtime-only
 * fields and unlisted keys without breaking existing read paths, while named fields
 * provide compile-time verified access for the 30+ fields used in production code.
 *
 * Follow-up task #2532 covers removing the index signature once all fields are
 * fully enumerated and every unlisted runtime field has been added here.
 */

import type { V2EnvelopeShape } from "./v2-output-authority";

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
   * ExecutionCoverage; typed as `unknown` because the interface lacks an index
   * signature. Read sites that need the struct double-cast as needed.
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
  synthesisFailureClass?: string | null;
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
   * BestDecisionPayload; typed as `unknown` because the interface lacks an index
   * signature. Read sites that need the struct use double-cast.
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
   * CrossPhaseAdminMetrics; typed as `unknown` because the interface lacks an
   * index signature. Read sites double-cast as needed.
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
   * ArtifactGraph; typed as `unknown` because the interface lacks an index
   * signature. Read sites double-cast as needed.
   */
  artifactGraph?: unknown;
  quantitativeArtifactIds?: string[] | null;
  verifiedPhaseArtifactIds?: string[] | null;
  activeCapabilitySet?: Record<string, unknown> | null;

  // ─── Cognition / modeling ─────────────────────────────────────────────────
  cognitiveModelingResult?: Record<string, unknown> | null;
  deterministicCognition?: Record<string, unknown> | null;

  // ─── Certification ────────────────────────────────────────────────────────
  canonicalPublicationCompatibility?: string | null;
  cpaCompatibilityPath?: string | null;
  /** Projected certificate fields from DecisionState; typed as `unknown`. */
  certificateRequiredFields?: unknown;
  trustInputs?: unknown;
  certificationForbiddenReasons?: unknown;
  forcedDegradedReasons?: unknown;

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
  infraFailure?: boolean | null;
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

  /**
   * Escape hatch for runtime-only properties not yet enumerated and for
   * narrow jsonb_set write paths that use string field names at runtime.
   *
   * TODO (Task #2532): remove once all fields are catalogued and every
   * write path uses a named key from this interface.
   */
  [key: string]: unknown;
}
