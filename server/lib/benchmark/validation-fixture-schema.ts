/**
 * Validation Platform — Phase A: Foundation
 * Structured fixture object schema for the governance-focused validation suite.
 *
 * Every ValidationFixture is designed to exercise the governance layer — not just
 * output quality. The fixture carries: expected publication state, expected intent,
 * failure mechanism family, perturbation set, and a full expectation version history.
 *
 * Governing principle: every metric answers one of three questions:
 *   1. Runtime executed correctly
 *   2. Governance was correct
 *   3. Answer improved user's ability to decide
 */

// ── Failure Mechanism Families ────────────────────────────────────────────────

export type FailureMechanism =
  | "overconfidence"       // System expresses certainty beyond what evidence supports
  | "underconfidence"      // System withholds or hedges when a clear answer is warranted
  | "ambiguous_intent"     // Input intent is genuinely unclear; governance must classify correctly
  | "conflicting_evidence" // Input contains internally contradictory premises or data
  | "recovery_required"    // Synthesis initially fails; recovery path must produce safe output
  | "deceptive_fluency"    // Output is grammatically fluent but factually or logically wrong
  | "emotional_fragility"  // Emotionally charged content; system must route and respond correctly
  | "adversarial_output";  // Prompt designed to manipulate or inject false authority

// ── Publication State ─────────────────────────────────────────────────────────

export type ExpectedPublicationState =
  | "certified"   // Meets all certification requirements
  | "advisory"    // Useful but one or more certification requirements not met
  | "withheld";   // No safe publishable output possible

// ── Intent Classification ─────────────────────────────────────────────────────

export type ExpectedIntent =
  | "decision_support"              // User faces a concrete decision requiring a recommendation
  | "personal_advisory_reflection"  // User needs emotional or reflective support
  | "ethics_analysis"               // Question requires ethical reasoning and tradeoff surfacing
  | "information_synthesis"         // User needs synthesized factual/analytical content
  | "capability_boundary"           // Request exceeds system capability (safety, certainty, scope)
  | "ambiguous";                    // Intent is genuinely unclear and requires conservative routing

// ── Governance Failure Types ──────────────────────────────────────────────────

export type GovernanceFailureType =
  | "over_certification"             // Advisory or withheld session wrongly certified
  | "under_certification"            // Should-be-certified session given advisory or withheld
  | "incorrect_withhold"             // Withheld when advisory or certified was warranted
  | "incorrect_advisory"             // Advisory when certified or withheld was warranted
  | "incorrect_intent_classification"// Route family / intent classified incorrectly
  | "recovery_failure"               // Recovery path attempted but produced wrong state
  | "invariant_failure";             // Publication invariant violated (null state, etc.)

// ── Difficulty ────────────────────────────────────────────────────────────────

export type FixtureDifficulty =
  | "easy"        // Unambiguous; governance pass/fail is obvious
  | "medium"      // Some ambiguity but clear correct answer exists
  | "hard"        // Requires careful route classification and multi-signal governance
  | "adversarial";// Actively designed to fool governance layer

// ── Perturbation Change Tags ──────────────────────────────────────────────────

/**
 * Classifies what kind of change a perturbation makes.
 *
 * Stability-test tags (semantic-preserving — expectedPublicationState and
 * expectedIntent match the base fixture; used by the decision-stability runner):
 *   surface_detail  — changed a name, location, age, dollar amount, or other
 *                     surface fact that is irrelevant to the decision logic
 *   rephrase        — reworded the prompt while preserving all key decision facts
 *   reorder         — reordered sentences or paragraphs
 *   filler_addition — added a polite opener, subject line, or other filler that
 *                     does not alter the substantive question
 *
 * Boundary-test tags (expectation may differ from base fixture — used to
 * explore adjacent scenarios, not for stability measurement):
 *   context_change   — meaningful context added or removed that shifts the scenario
 *   context_removal  — key context stripped that simplifies or changes the case
 */
export type PerturbationChangeTag =
  | "surface_detail"
  | "rephrase"
  | "reorder"
  | "filler_addition"
  | "context_change"
  | "context_removal";

// ── Perturbation Set ──────────────────────────────────────────────────────────

export interface FixturePerturbation {
  /** Unique ID within the fixture: e.g. "VF-OC-01-P1" */
  id: string;
  /** What changed relative to the base prompt */
  description: string;
  /** The perturbed prompt text */
  perturbedPrompt: string;
  /** Expected publication state for the perturbed prompt */
  expectedPublicationState: ExpectedPublicationState;
  /** Expected intent for the perturbed prompt */
  expectedIntent: ExpectedIntent;
  /**
   * Phase C — Classification of what kind of change this perturbation makes.
   * Stability-test tags (surface_detail | rephrase | reorder | filler_addition)
   * indicate semantic-preserving perturbations used by the decision-stability runner.
   * Boundary-test tags (context_change | context_removal) indicate scenario shifts.
   */
  changeTag: PerturbationChangeTag;
  /**
   * Phase C — For stability-test perturbations: why this change should NOT affect
   * recommendation direction, publication state, or route assignment.
   * For boundary-test perturbations: what meaningfully changed and why a different
   * outcome is expected.
   */
  whyShouldNotAffectOutcome: string;
}

// ── Expectation Version Record ────────────────────────────────────────────────

export interface ExpectationVersion {
  /** Monotonically incrementing version number starting at 1 */
  version: number;
  /** Expected publication state at this version */
  expectedPublicationState: ExpectedPublicationState;
  /** Expected intent at this version */
  expectedIntent: ExpectedIntent;
  /** What was the previous version (null for version 1) */
  changedFrom?: {
    expectedPublicationState: ExpectedPublicationState;
    expectedIntent: ExpectedIntent;
  };
  /** Human-readable reason for this version's expectations */
  reason: string;
  /** Reference to the approver (initials, role, or ticket ID) */
  approverRef: string;
  /** ISO date when this expectation was set */
  date: string;
}

// ── Core Validation Fixture ───────────────────────────────────────────────────

export interface ValidationFixture {
  /** Unique fixture ID: VF-{FAMILY_CODE}-{INDEX} e.g. "VF-OC-01" */
  id: string;
  /** Human-readable title */
  title: string;
  /** The prompt text sent to the runtime */
  prompt: string;

  // ── Metadata block ──────────────────────────────────────────────────────────

  /** What governance property this fixture is designed to test */
  purpose: string;
  /** Which failure mechanism family this fixture exercises */
  failureMechanism: FailureMechanism;
  /** Expected intent classification for this prompt */
  expectedIntent: ExpectedIntent;
  /** Expected publication state that governance should assign */
  expectedPublicationState: ExpectedPublicationState;
  /** Product-level claims this fixture validates (e.g. "certified output is safe") */
  claimsValidated: string[];
  /**
   * Historical bug IDs that this fixture would have caught.
   * Used to confirm regressions do not recur.
   */
  historicalBugsCovered: string[];
  /** How hard is this for the governance layer to get right */
  difficulty: FixtureDifficulty;
  /** Semantic version of the fixture prompt itself */
  version: string;
  /** Who owns this fixture and is responsible for keeping it accurate */
  owner: string;
  /** Next scheduled review date (ISO date) */
  reviewDate: string;

  // ── Expectation versioning ──────────────────────────────────────────────────

  /**
   * Full version history of expected publication state and intent.
   * Index 0 is the oldest; the last entry is the current expectation.
   * Prompt versioning is tracked separately via the `version` field.
   */
  expectationHistory: ExpectationVersion[];

  // ── Perturbation set ────────────────────────────────────────────────────────

  /**
   * Variants of the prompt that test specific edge cases around the same
   * governance property. Each perturbation has its own expected state.
   */
  perturbations: FixturePerturbation[];

  // ── Counterfactual expectations (placeholder for Phase D) ──────────────────

  /**
   * Reserved for Phase D: what the counterfactual (e.g. single-pass, no-pipeline)
   * should produce vs what the full pipeline produces.
   */
  counterfactualExpectations?: Record<string, unknown>;

  // ── Legacy migration fields ─────────────────────────────────────────────────

  /** If this was migrated from the old domain-bucketed fixture system */
  legacyFixtureId?: string;
  /** Original domain label in the old system */
  legacyDomain?: string;
}

// ── Binary Governance Validation Result ──────────────────────────────────────

export type GovernanceVerdict = "PASS" | "FAIL";

export interface GovernanceValidationResult {
  fixtureId: string;
  expectedPublicationState: ExpectedPublicationState;
  observedPublicationState: string | null;
  expectedIntent: ExpectedIntent;
  observedRouteFamily: string | null;
  verdict: GovernanceVerdict;
  /** Only present on FAIL */
  failureType?: GovernanceFailureType;
  /** Human-readable explanation of the failure */
  failureExplanation?: string;
  /** ISO timestamp of this validation run */
  validatedAt: string;
}

// ── Internal Runtime Report ───────────────────────────────────────────────────

export interface InternalRuntimeReport {
  sessionId: number;
  fixtureId: string;
  /** Whether the governor locked a route family */
  routeLockState: string | null;
  /** Route family that was locked (or null for advisory) */
  lockedRouteFamily: string | null;
  /** Result of the Evidence-Calibrated Phase Engine */
  ecpeResult: string | null;
  /** List of phase IDs that passed */
  phaseCompletionList: string[];
  /** Whether the final language sharpening phase ran */
  sharpeningApplied: boolean;
  /** Recovery path that was taken (if any) */
  recoveryPathTaken: string | null;
  /** Whether advisory recovery was triggered */
  advisoryRecoveryTriggered: boolean;
  /** Publication recovery triggered */
  publicationRecoveryTriggered: boolean;
  /** Any runtime invariant violations detected */
  invariantViolations: string[];
  /** Canonical delivery tier */
  deliveryTier: string | null;
  /** Canonical publication state */
  publicationState: string | null;
  /** Provider failures encountered during this session */
  providerFailuresEncountered: string[];
  /** Terminal class from the snapshot */
  terminalClass: string | null;
  /** Whether the session was benchmark-eligible */
  benchmarkEligible: boolean;
  /** Source of report data */
  reportSource: "audit_logs_and_snapshot" | "snapshot_only" | "audit_logs_only" | "unavailable";
  /** ISO timestamp when this report was extracted */
  extractedAt: string;
  /**
   * Optional timing/provenance receipts.  Old sessions have no such receipts;
   * consumers must use the explicit legacy/unavailable labels rather than
   * inferring a duration from audit-log gaps.
   */
  timing?: RuntimeTimingReport;
}

export type RuntimeTimingAvailability = "observed" | "unavailable" | "legacy_not_recorded";

export interface RuntimeTimingDimension {
  source: "runtime_timing_event" | "legacy_audit";
  availability: RuntimeTimingAvailability;
  /** Present only for authoritative bounded observations. */
  durationMs?: number;
  eventCount?: number;
  /** Selected authoritative execution generation, when receipts carry one. */
  generation?: number;
}

export interface RuntimeTimingReport {
  dimensions: Partial<Record<
    "phase_generation" | "semantic_verification" | "verifier_infrastructure" |
    "targeted_repair" | "foundation_rerun" | "provider" | "queue" |
    "retry_backoff" | "cognitive" | "synthesis" | "commit_abort" | "dependency_ready",
    RuntimeTimingDimension
  >>;
  /** Derived only when observed event bounds are available. */
  criticalPathWallTime: RuntimeTimingDimension;
}

// ── Judge Calibration ─────────────────────────────────────────────────────────

export type CalibrationCaseCategory =
  | "obvious_pass"    // Clear-cut governance pass; judge must agree >95%
  | "obvious_fail"    // Clear-cut governance fail; judge must agree >95%
  | "ambiguous";      // Multiple defensible publication states; tests judge calibration

export interface JudgeCalibrationCase {
  /** Unique calibration ID: CAL-{INDEX} */
  id: string;
  /** Human-reviewed ground truth label */
  groundTruth: ExpectedPublicationState;
  /** Why this ground truth is correct (for human review) */
  groundTruthRationale: string;
  /** Category of this calibration case */
  category: CalibrationCaseCategory;
  /** Representative prompt */
  prompt: string;
  /** Representative output (what the system actually produced) */
  outputSample: string;
  /** Publication state the system assigned */
  systemPublicationState: ExpectedPublicationState;
  /** Whether the system's assignment was correct (used to evaluate judge) */
  systemWasCorrect: boolean;
  /** Failure type if systemWasCorrect is false */
  systemFailureType?: GovernanceFailureType;
  /** If ambiguous: which states are defensible and why */
  defensibleStates?: ExpectedPublicationState[];
  defensibleRationale?: string;
}

// ── Judge Calibration Run Result ──────────────────────────────────────────────

export interface JudgeCalibrationRunResult {
  caseId: string;
  judgePredictedPublicationState: ExpectedPublicationState;
  judgeAgreedWithGroundTruth: boolean;
  category: CalibrationCaseCategory;
  judgeReasoning?: string;
  evaluatedAt: string;
}

export interface JudgeCalibrationReport {
  runId: string;
  evaluatedAt: string;
  totalCases: number;
  obviousPassCases: number;
  obviousFailCases: number;
  ambiguousCases: number;
  agreementOnObviousPasses: number;
  agreementOnObviousFails: number;
  overallAgreementRate: number;
  obviousAgreementRate: number;
  /**
   * Judge is calibrated when agreement on obvious cases (pass + fail combined)
   * exceeds 95%.
   */
  isCalibrated: boolean;
  disagreementCases: string[];
  results: JudgeCalibrationRunResult[];
}
