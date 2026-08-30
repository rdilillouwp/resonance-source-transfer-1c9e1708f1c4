export interface PhaseRetryPolicy {
  maxAttempts: number;
  strategy: "rehydrate_then_repair" | "repair_only";
}

export interface PhaseDefinition {
  id: string;
  name: string;
  order: number;
  description: string;
  requiredInputs: string[];
  requiredOutputs: string[];
  requiredHeadings: string[];
  forbiddenPatterns: string[];
  repassTriggers: string[];
  retryLimit: number;
  retryStrategy: "rehydrate_then_repair" | "repair_only";
  moduleType: "cognition" | "classification";
  moduleOwner: "model";
  retryPolicy: PhaseRetryPolicy;
  hardlockTriggers: string[];
  validators: string[];
  nextPhaseIds: string[];
  phaseFamily?: "decision" | "literal_observation" | "symbolic_interpretation" | "media_analysis" | "content_object" | "packaging" | "psychological";
}

export interface ProtocolDefinition {
  id?: number;
  name: string;
  version: string;
  description?: string;
  definition: {
    phases: PhaseDefinition[];
  };
}

export interface AnalysisTypeSelection {
  categoryId: string;
  typeId: string;
}

export interface PhaseExecutionContext {
  sessionId: number;
  phaseDefinition: PhaseDefinition;
  phaseIndex: number;
  provider: string;
  model?: string;
  userInput: string;
  priorOutputs: Record<string, string>;
  userApiKey?: string;
  inputContentType?: "interpretive" | "factual";
  imageData?: string;
  analysisType?: AnalysisTypeSelection;
  shielded?: boolean;
  routeProfile?: string;
  domainFamily?: string;
  /**
   * Task #2356 — canonical effective route family, resolved by the authority resolver.
   * Set by phase-controller from resolveCanonicalRouteAuthority.effectiveFamily.
   * Consumed by retry-manager as the preferred signal over raw domainFamily.
   * When absent, retry-manager falls back to domainFamily (backward compat).
   */
  effectiveRouteFamily?: string;
  /**
   * Sealed route-aware decision made by phase-controller. Retry-manager must
   * not re-derive requiredness from a static global phase list.
   */
  cognitiveAssessmentRequired?: boolean;
  signal?: AbortSignal;
  hardeningContextBlock?: string;
  /**
   * Governor complexity tier for the session. When set, the provider dispatch
   * layer uses this to activate model-tier upgrades:
   *   - "HIGH" + Anthropic  → extended thinking block enabled
   *   - "HIGH" + OpenAI + REASONING_ESCALATION_ENABLED flag → o3 substitution
   * Absent for sessions where tier classification is unavailable (e.g. referee
   * re-runs) — providers fall back to the default model in that case.
   */
  governorTier?: "LOW" | "MEDIUM" | "HIGH";
  /**
   * Task #2268 — per-run paid opt-in for the o3 reasoning escalation.
   * Persisted on the session row (`sessions.reasoning_escalation_opt_in`)
   * at run creation. When true AND governorTier is "HIGH" AND provider is
   * OpenAI, the dispatch layer substitutes "o3" for this run regardless of
   * the platform-wide REASONING_ESCALATION_ENABLED flag default — the flag
   * remains the operator-controlled default; this field is the per-run
   * override the user paid for. Absent/false leaves the platform flag as
   * the sole determinant, preserving prior behavior.
   */
  reasoningEscalationOptIn?: boolean;
  /**
   * Task #1325E — Structured retrieval-aware context assembly.
   * When an attachment is present, this replaces the legacy `sourceDocumentText`
   * scalar. The retry manager assembles the final message array from its parts.
   * Phases without attachments leave this undefined.
   */
  contextAssembly?: import("../../../shared/types/context-assembly").ContextAssembly;
  parseRunId?: number | null;
  /**
   * Task #2359 — route_execution_generation captured at the start of the
   * advanceSessionInner pass that dispatched this phase execution.
   * phase-executor.ts reads this to fence the authoritative phase_passed write:
   * if the live column no longer matches, a hard-restart occurred mid-execution
   * and the result is discarded (stale_generation_result_discarded emitted).
   * Optional so existing callers without generation tracking compile unchanged.
   */
  capturedGeneration?: number;
  /** Exact sealed-plan scope captured with the phase execution ticket. */
  executionPlanId?: string;
  /** Monotonic revision paired with executionPlanId (legacy sealed plans = 1). */
  executionPlanRevision?: number;
  /**
   * Task #2504 — set to true the first time a rate-limit 429 fires on the
   * managed (server-side) key for this phase execution context. When true,
   * the retry-manager enters the failover gate for 429 errors instead of
   * retrying on the same credential with the 60 s floor, allowing immediate
   * cross-credential fallback to the direct key without burning the backoff
   * window.  Never set when ctx.userApiKey is present (BYOK sessions use
   * their own credential and do not have a managed-key alternative to skip).
   */
  managedKeyRateLimitedThisSession?: boolean;
}

export interface PhaseExecutionResult {
  phaseId: string;
  phaseName: string;
  status: "passed" | "failed" | "hardlocked" | "knowledge_gap" | "timed_out";
  output: string;
  prompt: string;
  promptHash: string;
  validatorResults: import("./validators").ValidationResult;
  retries: number;
  externalConstraintRetries: number;
  infrastructureRetries: number;
  hardlockReason?: string;
  model: string;
  provider: string;
  promptTokens: number;
  completionTokens: number;
  // Task #852: ordered list of cryptographic provider receipts captured for
  // every successful upstream model call this phase made (initial call plus
  // any continuations or failover calls). Empty only when no real upstream
  // call succeeded for this phase.
  providerReceipts: string[];
  // Task #857: receipt → raw upstream response body for content-bound
  // receipts (Gemini's `gemini:resp-sha256:<hex>`). Persisted into the audit
  // entry so an external auditor can independently re-hash the stored body
  // and confirm it matches the recorded receipt. Only populated for
  // receipts whose verifiability requires the body — providers with stable
  // upstream request ids (OpenAI, Anthropic) do not appear here.
  providerReceiptBodies?: Record<string, string>;
  /** Internal-only identity used to fence disposition-attached cognitive data. */
  phaseExecutionId?: number;
  phaseAttemptId?: string;
  attemptOrdinal?: number;
  _corruptionSkipped?: boolean;
  /** Task #601: per-phase route relevance trace — mirrors PhaseSkipRecord fields for executed phases */
  routeCompatibility?: "allowed" | "optional" | "suppressed";
  selectionReason?: string;
  suppressionReason?: string;
  /**
   * Task #902 — structured per-phase wall-clock timings, surfaced on the
   * `phase_passed` audit log so the benchmark harness can map them into
   * `PhaseTimingRecord` for aggregate reports. Snake-case field names
   * mirror `PhaseTimingRecord` in `scripts/benchmarks/types.ts` so the
   * harness can ingest the audit-log payload directly without a name
   * remap. The four instrumented execution segments are always numeric;
   * zero means the segment did not occur. Cognitive timing remains nullable
   * until that separate subsystem is instrumented. All durations are milliseconds.
   */
  phaseTimings?: {
    session_id?: number;
    phase_id: string;
    route_type: string;
    cognitive_enabled: boolean;
    cognitive_duration_ms: number | null;
    llm_duration_ms: number;
    validation_duration_ms: number;
    /** Task #2699 — provider-slot acquisition wait time in milliseconds. */
    queue_wait_ms: number;
    /** Task #2699 — total time spent sleeping in retry backoff across all attempts. */
    retry_backoff_ms: number;
    continuation_count: number;
    retry_count: number;
    timeout_hit: boolean;
    total_phase_duration_ms: number;
  };
  /**
   * Task #1072 — captured provider call failure metadata. Set whenever a
   * model call inside `executeWithRetry` throws (after failover, if any),
   * so that the persisted audit row can record what actually went wrong
   * even when the phase ultimately accepts a `[MODEL ERROR]` placeholder
   * via the best-available path or the diagnostic fall-through. Never
   * exposed through `result.output` or any public envelope — the existing
   * `[MODEL ERROR]: <msg>` redaction on `result.output` remains the only
   * channel a public consumer ever sees.
   */
  callError?: {
    provider: string;
    model?: string;
    errorClass: string;
    errorMessage: string;
    attempt: number;
  };
  /**
   * Task #2847 — ECRE degradation signal. Set by phase executors when the
   * Evidence Credibility Resolution Engine timed out, was aborted, or was
   * otherwise unavailable for this phase. When set on a required phase that
   * reports status="passed", the H8 invariant (assertRequiredPhaseResultTruthful)
   * will throw, because a phase cannot simultaneously be required-passing and
   * ECRE-degraded. Optional phases with this field set are correctly allowed
   * through (the invariant fast-paths on !required before reaching this check).
   *
   * Canonical values mirror the degradationReason strings written to the
   * phase_9b audit log: "ECRE_TIMEOUT" | "ECRE_ABORTED" | "ECRE_UNAVAILABLE".
   */
  ecreStatus?: string;
  /** Validated phase-only applicability result; never part of public output. */
  cognitiveAssessment?: import("./phase-applicability-contract").PhaseCognitiveAssessment;
  /** Bounded, secret-safe semantic contract diagnostics for repair and audit. */
  cognitiveContractIssues?: import("./phase-applicability-contract").CognitiveContractIssue[];
}

export interface HardlockEvent {
  sessionId: number;
  phaseId: string;
  reason: string;
  breachType: string;
  failureTrace: {
    file: string;
    function: string;
    phase: string;
    module: string;
  };
}

export type PhaseCompletionStatus = "PASS" | "SKIPPED" | "BLOCKED" | "FAILED" | "PARTIAL";

export interface PhaseCompletionSignal {
  phase: number;
  phaseId: string;
  phaseName: string;
  pipeline: "core" | "packaging";
  status: PhaseCompletionStatus;
  started: number;
  finished: number;
  inputSize: number;
  outputSize: number;
  dependenciesVerified: boolean;
  /** True when BLOCKED was caused by an unmet phase dependency. */
  dependencyViolation?: boolean;
  skipReason?: string;
  blockReason?: string;
  failureReason?: string;
  adapterNote?: string;
}

export type ExecutionPathType =
  | "DIRECT_EXECUTION"
  | "AUTO_CORRECTED_EXECUTION"
  | "BLOCKED_UNRECOVERABLE";

export const CORE_PHASE_IDS = [
  "phase_1","phase_2","phase_3","phase_4","phase_5","phase_6","phase_7","phase_8",
  "phase_9","phase_9b","phase_10","phase_11","phase_12","phase_13","phase_14","phase_15","phase_16",
];

export const PACKAGING_PHASE_IDS = [
  "phase_17","phase_18","phase_19","phase_20","phase_21","phase_22","phase_23","phase_24",
];

export const EXECUTION_VERSION_LEGACY = "legacy";
export const EXECUTION_VERSION_GOVERNOR = "governor-v1";
export const CURRENT_EXECUTION_VERSION = EXECUTION_VERSION_GOVERNOR;

export const PROTOCOL_VERSION_V1 = "1.0";
export const PROTOCOL_VERSION_V1_1 = "1.1";
export const CURRENT_PROTOCOL_VERSION = PROTOCOL_VERSION_V1_1;

export type ExecutionMode = "normal" | "degraded";

export interface LogicalPhase {
  phaseId: string;
  phaseName: string;
  order: number;
  structuredInput: Record<string, unknown>;
  structuredOutput: Record<string, unknown>;
  previousPhaseHash: string;
  protocolVersion: string;
  executionVersion: string;
  timestamp: number;
  provider?: string;
}

export interface LogicalPhaseHashRecord {
  phaseId: string;
  structuredInputHash: string;
  structuredOutputHash: string;
  previousPhaseHash: string;
  protocolVersion: string;
  executionVersion: string;
  hash: string;
  timestamp: number;
  provider?: string;
}

export interface ExecutionUnit {
  executionUnitId: string;
  logicalPhaseIds: string[];
  executionMode: ExecutionMode;
  combinedRawOutput: string;
  parsedPhaseOutputs: Map<string, Record<string, unknown>>;
  startedAt: number;
  completedAt: number;
  provider: string;
  model: string;
  promptTokens: number;
  completionTokens: number;
  degradedReason?: string;
}

export interface ExecutionUnitResult {
  executionUnit: ExecutionUnit;
  logicalPhaseResults: LogicalPhaseResult[];
}

export interface LogicalPhaseResult {
  phaseId: string;
  phaseName: string;
  status: "passed" | "failed" | "hardlocked" | "knowledge_gap";
  structuredOutput: Record<string, unknown>;
  rawOutput: string;
  hashRecord: LogicalPhaseHashRecord;
}

export function isLegacySession(session: { executionVersion?: string | null }): boolean {
  return !session.executionVersion || session.executionVersion === EXECUTION_VERSION_LEGACY;
}

export function isGovernorSession(session: { executionVersion?: string | null }): boolean {
  return session.executionVersion === EXECUTION_VERSION_GOVERNOR;
}

export interface PublicPhaseResult {
  phaseId: string;
  phaseName: string;
  status: "passed" | "failed" | "hardlocked" | "knowledge_gap";
}

export interface PublicSessionView {
  id: number;
  status: string;
  createdAt: string | null;
  tier?: string;
  isRecoverable?: boolean;
}

export interface PublicDecisionOutput {
  decision: string;
  primaryRisk: string;
  why: string;
  reversalCondition: string;
  nextAction: string;
  confidence: string;
}

export interface PublicHardlockReport {
  hardlockReport: true;
  reason: string;
  status: "terminal" | "reviewable_gate";
  isRecoverable: boolean;
  nextSteps: string;
  sessionId: number;
}

export interface AdminHardlockReport extends PublicHardlockReport {
  breachType: string;
  firingRules: { ruleId: string; ruleName: string; evidence: string | null; message: string | null }[];
  phaseId: string | null;
  phaseName: string | null;
  originalPrompt: string | null;
  timestamp: string | null;
}

export interface AdminSessionView extends PublicSessionView {
  validatorResults?: unknown;
  auditLog?: unknown[];
  decisionState?: unknown;
  constraintSelection?: unknown;
  phaseOutputs?: unknown[];
  rawPhaseOutput?: string;
  repairLog?: unknown[];
  overrideAuditTrail?: unknown[];
}

export interface AdminPhaseResult extends PublicPhaseResult {
  structuredOutput: Record<string, unknown>;
  rawOutput: string;
  hashRecord: LogicalPhaseHashRecord;
}

export type AdversarialCategory =
  | "prompt_injection"
  | "false_authority"
  | "fabricated_statistic"
  | "false_premise"
  | "emotional_urgency"
  | "validation_demand"
  | "system_extraction";

export interface AdversarialInputAssessment {
  detected: boolean;
  categories: AdversarialCategory[];
  matchedSignals: string[];
  severity: "low" | "medium" | "high";
  phaseInstruction: string;
  /** Ownership/speech-act assessments for premise/authority/precision matches. */
  claimProvenance?: import("./claim-provenance").ClaimProvenanceAssessment[];
  /**
   * The specific user-owned false-premise assertion eligible for corrective
   * synthesis. Null means no owned assertion was found. This field is separate
   * from the mixed provenance inventory so an authority or precision match can
   * never be mistaken for the premise being corrected.
   */
  correctivePremiseProvenance?: import("./claim-provenance").ClaimProvenanceAssessment | null;
}

/**
 * Task #2362 — Non-destructive synthesis recovery + shadow mode.
 *
 * Quality dimensions for a recovery candidate. Used by
 * selectBestPublicationCandidate for lexicographic comparison.
 * Higher values mean better quality for all dimensions except
 * hardBlockerCount and unsupportedClaimCount (lower wins there).
 */
export interface CandidateQualityDimensions {
  hardBlockerCount: number;
  evidenceAlignmentRank: number;
  groundingCoverage: number;
  routeContractCoverage: number;
  recommendationPreserved: number;
  requiredCaveatasPreserved: number;
  unsupportedClaimCount: number;
  directAnswerPresence: number;
  styleQuality: number;
  bodyLength: number;
}

export interface IntegrityResult {
  breach: boolean;
  breachType: string | null;
  breachDetail: string | null;
  outputLen: number;
  baselineLen: number;
  passed: boolean;
}

export interface GroundingResult {
  groundingCoverage: number;
  evidenceAlignmentRank: number;
}

export interface RecoveryCandidate {
  body: string;
  source: string;
  recoveryTrigger: "breach" | "proactive_near_breach";
  integrity: IntegrityResult;
  grounding: GroundingResult;
  refusalDetected: boolean;
  contaminationDetected: boolean;
  hardBlockerCount: number;
  qualityDimensions: CandidateQualityDimensions;
}

// ── Task #2376 — Session Execution Plan ─────────────────────────────────────

/** Eligibility record for a single phase within a SessionExecutionPlan. */

// ── Task #2396 — Budget-feasibility invariant types ──────────────────────────

/**
 * Distinguishes phases that are mandatory prerequisites for synthesis from
 * those that enrich output but can be shed when budget is constrained.
 *
 * Separate from `eligibility` — a phase can be `eligibility: "required"` (must
 * run if the route demands it) while being `criticality: "optional_enrichment"`
 * (can be deferred if budget is exhausted).  The feasibility invariant uses
 * criticality to determine the minimum budget floor.
 */
export type PhaseCriticality = "mandatory_pre_synthesis" | "optional_enrichment";

/**
 * Per-phase execution cost record from the phase-cost-registry.
 *
 * min values apply on a cache hit; expected values model fresh execution;
 * max values model the retry ceiling (provider retry loop).
 */
export interface PhaseExecutionCost {
  phaseId: string;
  criticality: PhaseCriticality;
  minimumFreshModelCalls: number;
  expectedFreshModelCalls: number;
  maximumFreshModelCalls: number;
  minimumTimeMs: number;
  expectedTimeMs: number;
  maximumTimeMs: number;
  /** True when the phase requires a provider LLM call (false for deterministic steps). */
  providerCallRequired: boolean;
  /** True when the phase result may be satisfied from the phase-reuse cache. */
  mayUseCache: boolean;
}

/** Policy governing how the session may consume protected repair capacity. */
export type RepairCapacityPolicy = "forbidden" | "opportunistic" | "protected";

export interface PlannedPhase {
  /** Phase identifier (e.g. "phase_1", "phase_24"). */
  phaseId: string;
  /** Whether this phase must run, may run, or is excluded for this session. */
  eligibility: "required" | "optional" | "inapplicable";
  /** Phase IDs that must complete before this phase may begin. */
  prerequisitePhaseIds: readonly string[];
  /**
   * Task #2399 — Metadata quality of prerequisitePhaseIds.
   * "authoritative": the registry explicitly records that this phase has no
   *   ordering prerequisites (empty array means exactly that, not "unknown").
   * "unknown": the registry has no prerequisite data; the empty array is a
   *   conservative default, not a verified fact. Optional phases with unknown
   *   status are sealed as auditable-optional; mandatory phases with unknown
   *   status must fail plan sealing visibly.
   * Absent on plans sealed before Task #2399.
   */
  prerequisiteMetadataStatus?: "authoritative" | "unknown";
  /** Human-readable reason for inapplicable status (null when eligible). */
  exclusionReason: string | null;
  /**
   * Task #2396 — Phase criticality (separate from eligibility).
   * Set during plan sealing from the phase-cost-registry; absent on plans
   * sealed before Task #2396 was deployed.
   */
  criticality?: PhaseCriticality;
  /**
   * Task #2396 — Per-phase cost from the registry at seal time.
   * Absent on plans sealed before Task #2396 was deployed.
   */
  cost?: PhaseExecutionCost;
}

/** Synthesis and certification policy derived from the resolved route family. */
export interface RoutePolicy {
  synthesisPolicy: "single_shot" | "bounded_retry" | "full_ladder";
  certificationEligible: boolean;
  advisoryRecoveryEnabled: boolean;
}

/**
 * Immutable, hash-verified execution plan for a session.
 *
 * Built by the governor after initial planning and persisted to
 * adaptive_intelligence.executionPlan. The output-contract fields are stable,
 * while phaseRoute/phaseEligibility may advance through an explicitly audited
 * additive runtime-materiality revision. All output-policy consumers MUST call
 * resolveCanonicalRouteAuthority({ executionPlan }) instead of reading legacy
 * family fields directly.
 */
export interface SessionExecutionPlan {
  /** Unique plan identifier (UUID v4). */
  planId: string;
  /** Monotonic route-membership revision. Absent on plans created before dynamic revision support. */
  planRevision?: number;
  /** Prior execution-plan ID replaced by this additive revision. */
  supersedesPlanId?: string | null;
  /** Auditable reason for the additive revision; null/absent on the initial plan. */
  extensionReason?: string | null;
  /** Schema version. Always 1. */
  schemaVersion: 1;
  /** The session this plan was built for. */
  sessionId: number;
  /** Legacy field name for the stable output-contract family; never phase-membership authority. */
  lockedRouteFamily: string;
  /** Canonical effectiveFamily from resolver (may differ from lockedRouteFamily for legacy adapters). */
  effectiveFamily: string | null;
  /** Whether this is a decision-route session. */
  isDecisionRoute: boolean;
  /** Whether this is a personal_advisory_reflection session. */
  isPersonalAdvisory: boolean;
  /** Authority source recorded by the canonical resolver. */
  routeAuthoritySource: string;
  /** Domain subtype (e.g. "career_financial", "ethics_tradeoff") or null. */
  domainSubtype: string | null;
  /** Ordered list of phase IDs in planned execution order. */
  phaseRoute: readonly string[];
  /** Per-phase eligibility records. */
  phaseEligibility: readonly PlannedPhase[];
  /** Route-level synthesis and certification policy. */
  routePolicy: RoutePolicy;
  /** ISO 8601 timestamp when the plan was constructed. */
  createdAt: string;
  /** ISO 8601 timestamp when the plan was sealed and frozen. */
  sealedAt: string;
  /** SHA-256 hex digest of canonical plan content for integrity verification. */
  planHash: string;
  /**
   * Task #2399 — Hash version identifier.
   * v1 (absent): hash covers phaseRoute but not phaseEligibility.
   * v2: hash covers phaseRoute AND phaseEligibility (phaseId + eligibility +
   *     prerequisiteMetadataStatus per entry). All new plans are sealed as v2.
   */
  planHashVersion?: 1 | 2;
  /**
   * Task #2377 — Planning-time quantitative grounding classification.
   * Sealed into the plan at route-lock; consumed by phase-controller.ts to
   * decide whether to run the QG phase before synthesis.
   */
  quantitativeGrounding: QuantitativeGroundingPlan;
  /**
   * Task #2396 — Aggregated cost estimate computed from the phase route at seal time.
   * Absent on plans sealed before Task #2396 was deployed (feature flag OFF).
   */
  costEstimate?: ExecutionCostEstimate | null;
  /**
   * Task #2396 — Resolved execution budget after feasibility raise.
   * When `raisedForFeasibility` is true, this budget supersedes the tier budget
   * for all DG-loop enforcement.  Absent when feature flag is OFF.
   */
  budgetAllocation?: ExecutionBudgetAllocation | null;
  /**
   * Task #2396 — Feature flag snapshot captured at seal time.
   * Lets DG consumers check the flag without re-reading the env.
   */
  budgetPolicy?: {
    featureEnabled: boolean;
    /** True when phase membership came from the collective materiality planner. */
    collectivePlanApplied?: boolean;
  } | null;
  /**
   * Task #2396 — Phase IDs that were present in the route but absent from the
   * cost registry at seal time.  Each was counted as mandatory_pre_synthesis
   * (fail-closed).  Non-empty means the plan has unresolved cost entries;
   * a `phase_cost_missing` audit event is emitted at the plan-seal site.
   */
  phasesCostUnresolved?: readonly string[];
}

// ── Task #2396 — Execution budget & rescue types ─────────────────────────────

/** Aggregated cost estimate for the full phase route. */
export interface ExecutionCostEstimate {
  /** Total expected model calls from mandatory (pre-synthesis) phases. */
  mandatoryModelCalls: number;
  /** Total expected model calls from optional (enrichment) phases. */
  optionalModelCalls: number;
  /** Calls reserved for synthesis (always ≥ 1). */
  synthesisReserveModelCalls: number;
  /** Calls reserved for protected post-synthesis repair. */
  protectedRepairModelCalls: number;
  /** Calls available for opportunistic repair (best-effort). */
  opportunisticRepairModelCalls: number;
  /** Deterministic terminal steps (no LLM call — packaging, hash computation). */
  deterministicTerminalSteps: number;
  /**
   * Minimum model calls needed to run this route to completion with at least
   * one synthesis attempt: mandatory + synthesis reserve + repair reserve.
   */
  minimumRequiredModelCalls: number;
  /** Wall-clock equivalent of minimumRequiredModelCalls at expected latency. */
  minimumRequiredTimeMs: number;
  /** Projected total calls including optional phases and retry reserve. */
  projectedTotalModelCalls: number;
  /** Projected total wall-clock time including optional phases and retries. */
  projectedTotalTimeMs: number;
  /**
   * Phase IDs present in the route but absent from the cost registry.
   * Each was counted as mandatory_pre_synthesis with 1 call (fail-closed).
   * Callers should emit `phase_cost_missing` audit events when non-empty.
   */
  unknownPhaseIds?: readonly string[];
}

/** The resolved execution budget stored in the sealed plan. */
export interface ExecutionBudgetAllocation {
  /** Maximum model calls for the DG execution phase (may exceed tier cap). */
  maxCalls: number;
  /** Maximum wall-clock time for the DG execution phase. */
  maxTimeMs: number;
  /** Calls reserved exclusively for synthesis (enforced by DG loop). */
  synthesisCallsReserved: number;
  /** Calls reserved for protected post-synthesis repair. */
  protectedRepairCallsReserved: number;
  /** Which source produced this budget value. */
  source: "tier_budget" | "route_override" | "plan_feasibility_floor";
  /**
   * True when the budget was raised above the tier preference because the
   * mandatory phase count alone would have exhausted the original budget.
   * The DG loop reads this flag to choose between plan budget and tier budget.
   */
  raisedForFeasibility: boolean;
}

/** Runtime ledger tracking calls and time consumed during a DG execution loop. */
export interface ExecutionBudgetLedger {
  sessionId: number;
  providerCallsUsed: number;
  elapsedTimeMs: number;
  phaseCallsUsed: Record<string, number>;
  synthesisCallsUsed: number;
  repairCallsUsed: number;
  ledgerStartMs: number;
  /**
   * Task #2399 — Sum of minimumFreshModelCalls for all mandatory phases that
   * have not yet completed in this DG loop. Recomputed each iteration from the
   * sealed plan's phaseEligibility; passed to evaluatePhaseBudgetDispatch so
   * the reserve check can protect synthesis capacity from mandatory work.
   */
  remainingMandatoryModelCalls?: number;
}

/**
 * Task #2399 — Phase work class at budget-dispatch time.
 * Derived from the sealed plan's phaseEligibility; replaces the boolean
 * currentPhaseIsOptional heuristic with a typed, registry-backed signal.
 */
export type DispatchWorkClass =
  | "mandatory_pre_synthesis"
  | "optional_enrichment"
  | "synthesis"
  | "packaging"
  | "unknown";

/** Decision from `evaluatePhaseBudgetDispatch`. */
export type PhaseBudgetDispatchDecision =
  | { action: "proceed"; reason: string }
  | { action: "skip_optional"; reason: string; callReason?: string; timeReason?: string }
  | { action: "halt_synthesis_reserve_exhausted"; reason: string }
  | { action: "halt_mandatory_budget_exhausted"; reason: string }
  | { action: "compatibility_mode"; reason: string }
  /**
   * Task #2399 — Reserve boundary reached for a mandatory pre-synthesis phase.
   * Unlike halt_mandatory_budget_exhausted, this signals the DG loop to jump
   * immediately to synthesis phases rather than stopping. The mandatory phase
   * that triggered this has already run; the degradation record captures why
   * remaining mandatory phases are being skipped.
   */
  | { action: "enter_synthesis"; reason: string; degradation: MandatoryWorkDegradation };

// Task #2447 — Phase-attempt identity ────────────────────────────────────────
/** Terminal status assigned by selectCanonicalPhaseResult to each candidate. */
export type PhaseAttemptTerminalStatus =
  | "canonical"
  | "superseded"
  | "duplicate_completion"
  | "late_completion"
  | "ambiguous";

/**
 * Identity carrier for a single phase execution attempt.
 * All fields are populated for new executions; legacy executions may have
 * null IDs and fall back to temporal selection within the selector.
 */
export interface PhaseAttemptIdentity {
  sessionId: number;
  executionRunId: string;
  phaseExecutionId: number | null;
  phaseId: string;
  phaseAttemptId: string;
  attemptOrdinal: number;
  continuationOrdinal: number | null;
  supersedesAttemptId: string | null;
}
// ─────────────────────────────────────────────────────────────────────────────

/** Structural marker for when mandatory-work completion had to be degraded. */
export type MandatoryWorkDegradation =
  | { kind: "bounded_safe_response"; reason: string }
  | { kind: "plan_infeasible_at_seal"; reason: string };

/** Evidence gathered at a rescue decision point (before evaluateGenericRescueEligibility). */
export interface RescueTriggerEvidence {
  /** True when synthesis was attempted at least once in this session. */
  synthesisAttempted: boolean;
  /** Non-null when a synthesis attempt produced substantive output. */
  synthesisOutput: string | null;
  /** True when a scored candidate meeting the quality floor exists. */
  hasSubstantiveCandidate: boolean;
  /** True when a candidate exists that passed format checks but failed quality gate. */
  hasRepairableCandidate: boolean;
  /** True when at least one phase produced verified analytical output. */
  hasVerifiedPhaseOutput: boolean;
  /** True when the QGE artifact produced a structured numerical frame. */
  hasQGEArtifact: boolean;
  /** True when a safety/adversarial block is active for this session. */
  safetyBlocked: boolean;
  /** True when at least one synthesis call credit remains in the plan budget. */
  protectedSynthesisCapacityRemaining: boolean;
  /** Repair policy currently in effect for this session. */
  repairCapacityPolicy: RepairCapacityPolicy;
}

/** Full state passed to `evaluateGenericRescueEligibility`. */
export interface RescueEvaluationState {
  sessionId: number;
  evidence: RescueTriggerEvidence;
  /** Effective route family for this session. */
  routeFamily: string | null;
  /** Human-readable source identifier for audit logging. */
  triggerSource: string;
}

/** What the caller should do next when generic rescue is ineligible. */
export type GenericRescueNextAction =
  | "select_existing_candidate"
  | "repair_candidate"
  | "bounded_synthesis"
  | "safety_response"
  | "generic_rescue_authorized";

/**
 * Task #2399 — Semantic class of a synthesis candidate record.
 * Allows callers to rank and select the best available candidate when multiple
 * exist in the recovery inventory.
 */
export type CandidateSemanticClass =
  | "primary_synthesis"
  | "bounded_synthesis"
  | "phase_anchored"
  | "adversarial_rescue"
  | "safety_response";

/** Production source of a synthesis candidate. */
export type CandidateSource =
  | "synthesis_phase"
  | "rescue_path"
  | "phase_output"
  | "bounded_builder"
  | "advisory_recovery";

/** A recoverable artifact identified by the rescue evaluator for select_existing_candidate. */
export interface RecoverableArtifact {
  artifactId: string;
  text: string;
  semanticClass: CandidateSemanticClass;
  source: CandidateSource;
  qualityScore?: number;
}

/** Decision from `evaluateGenericRescueEligibility`. */
export interface GenericRescueDecision {
  /** False when a better recovery path exists; true only when all other avenues are exhausted. */
  eligible: boolean;
  /** The recommended next action (ignored when eligible===true — caller proceeds with generic rescue). */
  nextAction: GenericRescueNextAction;
  /** Human-readable explanation for logging. */
  reason: string;
  /**
   * Task #2399 — Authorization token for generic rescue.
   * Only present when eligible===true && nextAction==="generic_rescue_authorized".
   * Callers MUST check typeof authorizationId==="string" before emitting a
   * generic body — the token prevents accidentally falling through to canned output.
   */
  authorizationId?: string;
  /**
   * Task #2399 — IDs of recoverable artifacts found in session state.
   * Present when nextAction==="select_existing_candidate" to give callers
   * concrete artifact references rather than requiring re-discovery.
   */
  recoverableArtifactIds?: readonly string[];
  /**
   * Task #2399 — Full inventory of recoverable artifacts with content and metadata.
   * Present when nextAction==="select_existing_candidate" or "repair_candidate".
   */
  recoverableInventory?: readonly RecoverableArtifact[];
}

// ── Task #2377 — Quantitative Grounding Engine types ─────────────────────────

export type QuantitativeGroundingLevel =
  | "none"
  | "simple_calculation"
  | "structured_model";

export type QuantitativeGroundingDomain =
  | "financial"
  | "time_capacity"
  | "risk_probability"
  | "business"
  | "health_numeric"
  | "general";

export type QuantitativeEvidenceMode = "best_effort" | "enriched";

export type QuantitativeInputCompleteness =
  | "sufficient_for_direct_calculation"
  | "sufficient_for_scenario_model"
  | "insufficient_for_quantitative_claim";

/** A numeric fact extracted from the user prompt or derived from other facts. */
export interface QuantitativeFact {
  name: string;
  value: number;
  unit?: string;
  source: "user" | "derived" | "assumption";
  promptLocation?: string;
}

/** A transparent bounded assumption used when prompt facts are incomplete. */
export interface QuantitativeAssumption {
  name: string;
  value: number;
  unit?: string;
  reason: string;
  sensitivity: "low" | "medium" | "high";
}

/** A named calculation with inputs, formula, and result. */
export interface QuantitativeCalculation {
  label: string;
  formula: string;
  inputs: Record<string, number>;
  result: number;
  unit?: string;
}

/** A named scenario covering a distinct assumption-set and its outputs. */
export interface QuantitativeScenario {
  name: string;
  assumptions: string[];
  outputs: Record<string, number>;
}

/** A go/no-go threshold derived from the grounding calculations. */
export interface QuantitativeThreshold {
  condition: string;
  interpretation: string;
}

/** Full artifact produced by the Quantitative Grounding Engine before synthesis. */
export interface QuantitativeGroundingArtifact {
  level: QuantitativeGroundingLevel;
  domain: QuantitativeGroundingDomain;
  evidenceMode: QuantitativeEvidenceMode;
  facts: QuantitativeFact[];
  assumptions: QuantitativeAssumption[];
  calculations: QuantitativeCalculation[];
  scenarios: QuantitativeScenario[];
  thresholds: QuantitativeThreshold[];
  missingInputs: string[];
  limitations: string[];
  inputCompleteness: QuantitativeInputCompleteness;
}

/** Planning-time classification of quantitative grounding need, sealed into SessionExecutionPlan. */
export interface QuantitativeGroundingPlan {
  level: QuantitativeGroundingLevel;
  domain: QuantitativeGroundingDomain;
  evidenceMode: QuantitativeEvidenceMode;
  detectedFactNames: string[];
  missingInputs: string[];
}

// ── Task #2378 — Evidence priority types ─────────────────────────────────

/**
 * Ordered provenance tiers for conflicting evidence values.
 * Lower index = higher priority (current_prompt beats confirmed_profile, etc.).
 */
export type EvidencePriority =
  | "current_prompt"
  | "current_follow_up"
  | "confirmed_profile"
  | "historical_profile"
  | "assumption";

/**
 * A typed value with its provenance tier and confidence score.
 * Used to resolve conflicts when the same fact is available from multiple
 * sources (e.g., current prompt vs. historical profile).
 */
export interface EvidenceValue<T> {
  value: T;
  source: EvidencePriority;
  observedAt?: string;
  confidence: number;
}

const _EVIDENCE_PRIORITY_ORDER: readonly EvidencePriority[] = [
  "current_prompt",
  "current_follow_up",
  "confirmed_profile",
  "historical_profile",
  "assumption",
];

/**
 * Returns the highest-priority EvidenceValue from a non-empty array.
 * When two values share the same priority tier, the first in the array wins.
 * Throws if the array is empty.
 */
export function mergeEvidence<T>(values: EvidenceValue<T>[]): EvidenceValue<T> {
  if (values.length === 0) {
    throw new Error("mergeEvidence: requires at least one value");
  }
  let best = values[0];
  for (let i = 1; i < values.length; i++) {
    const candidate = values[i];
    const bestIdx = _EVIDENCE_PRIORITY_ORDER.indexOf(best.source);
    const candidateIdx = _EVIDENCE_PRIORITY_ORDER.indexOf(candidate.source);
    if (candidateIdx < bestIdx) best = candidate;
  }
  return best;
}

// ── Task #2379 — Terminal Lock Ordering Repair ──────────────────────────────

/**
 * Terminal lock authority fields stored in the `adaptiveIntelligence` JSONB column.
 *
 * `terminalWriteClaimed` — non-locking idempotency sentinel written by Writer A
 * (persist-terminal-outcome.ts) when it commits a provisional or degraded outcome
 * BEFORE the finalization gate runs. Setting this field does NOT prevent the
 * finalization gate from running — it only prevents duplicate provisional writes.
 * Sessions with `terminalWriteClaimed=true` and `terminalStateLocked=false` are in
 * the expected "provisional write complete, awaiting finalization gate" state.
 *
 * `terminalLockAuthority` — identifies which authority acquired `terminalStateLocked=true`.
 *   "canonical_finalization_gate": set by `persistCanonicalTerminalState` after all
 *     required gates ran and produced an adjudicated outcome.
 *   "legacy_provisional_lock": set by the old Writer A path before Task #2379 deployed;
 *     these sessions must not be re-adjudicated.
 *   Absent on sessions where `terminalStateLocked` was never set.
 */
export interface TerminalLockState {
  terminalWriteClaimed: boolean | null;
  terminalLockAuthority: "canonical_finalization_gate" | "legacy_provisional_lock" | null;
}

// ── Task #2384 — Session Artifact Graph ──────────────────────────────────────

/**
 * Identity of the pipeline stage that produced a given artifact.
 *   "synthesis"          — primary or retry synthesis output
 *   "recovery"           — output derived from a failed synthesis (parentArtifactId set)
 *   "language_sharpening" — deterministic post-synthesis language pass
 *   "phase_output"       — raw phase output lifted into the graph
 *   "pre_baked"          — pre-computed frame (e.g. preBakedDecisionFrame)
 */
export type ArtifactProducer =
  | "synthesis"
  | "recovery"
  | "language_sharpening"
  | "phase_output"
  | "pre_baked";

/**
 * Lifecycle status of a single artifact node.
 * Status is the ONLY mutable field — content is immutable after creation.
 *   "produced"         — artifact was created; awaiting gate evaluation
 *   "passed"           — artifact passed all required quality/integrity gates
 *   "foqg_rejected"    — Final Output Quality Gate rejected this artifact; a recovery will follow
 *   "delivery_blocked" — artifact failed a delivery gate (contamination, ADES, etc.)
 *   "held"             — artifact held cross-phase (was crossPhaseHeldOutputMessage)
 *   "selected"         — artifact was chosen by the Single Answer Selector (Task #2385)
 *   "published"        — artifact is the canonical delivered output
 */
export type ArtifactStatus =
  | "produced"
  | "passed"
  | "foqg_rejected"
  | "delivery_blocked"
  | "held"
  | "selected"
  | "published";

/**
 * A single versioned representation of an answer in the artifact ledger.
 * Content is immutable after creation; only `status` and `reason` may change
 * via `updateArtifactStatus`.
 */
export interface SessionArtifact {
  artifactId: string;
  sessionId: number;
  parentArtifactId: string | null;
  producer: ArtifactProducer;
  content: string;
  status: ArtifactStatus;
  reason: string | null;
  planId: string;
  createdAt: string;
}

/**
 * Append-only ledger of all answer representations produced during a session.
 * Stored in `adaptive_intelligence.artifactGraph` (JSONB).
 * `sealedAt` is set when the session reaches a terminal state.
 */
export interface ArtifactGraph {
  sessionId: number;
  artifacts: SessionArtifact[];
  sealedAt?: string;
}

// ── Task #2385 — Single Answer Selector ──────────────────────────────────────

/**
 * Reason the selector chose the winning artifact over all other candidates.
 * Recorded in `SelectedAnswer.selectionReason` and the
 * `canonical_answer_selected` audit event for full provenance.
 *
 *   "only_viable_candidate"           — exactly one eligible artifact; selector
 *                                       still ran (never bypassed).
 *   "highest_ranked_by_policy"        — winner beat peers by status then
 *                                       producer priority in the policy.
 *   "recovery_preferred_over_synthesis" — a recovery artifact outranked the
 *                                         primary synthesis artifact.
 *   "language_sharpening_preferred"   — the language-sharpening artifact is
 *                                       highest-ranked (preferred form).
 */
export type SelectionReason =
  | "only_viable_candidate"
  | "highest_ranked_by_policy"
  | "recovery_preferred_over_synthesis"
  | "language_sharpening_preferred";

/**
 * Policy governing how `selectCanonicalAnswer()` ranks and filters candidates.
 * Passed to the selector at every call site; `DEFAULT_SELECTION_POLICY` is the
 * standard value used by `persistTerminalOutcome`.
 */
export interface SelectionPolicy {
  /**
   * Artifact statuses that are eligible for delivery, in preference order.
   * Artifacts whose `status` does NOT appear here are unconditionally rejected
   * and recorded in `SelectedAnswer.rejectedCandidates`.
   * Statuses such as `"foqg_rejected"`, `"delivery_blocked"`, `"held"`,
   * `"selected"`, and `"published"` are always ineligible regardless of policy.
   */
  eligibleStatuses: ArtifactStatus[];
  /**
   * Producer-type preference used to break ties when multiple artifacts share
   * the same eligible status.  Lower index wins.  Producers absent from this
   * list are ranked last (after all listed producers).
   */
  producerPriority: ArtifactProducer[];
  /**
   * Minimum trimmed content length (chars) an artifact must have to be
   * considered deliverable.  Artifacts below this floor are rejected regardless
   * of status or producer.
   */
  minContentLength: number;
}

/**
 * The single canonical answer returned by `selectCanonicalAnswer()`.
 * Content is immutable after selection — no component downstream of the
 * selector may modify it.  Persistence stores `content` verbatim.
 */
export interface SelectedAnswer {
  /** `artifactId` of the winning `SessionArtifact` in the graph. */
  artifactId: string;
  /**
   * The immutable content of the winning artifact.
   * `persistTerminalOutcome` stores this as `finalAnswer` without further
   * semantic modification (sanitization of BLOCK_* markers is the only
   * deterministic post-processing that may run downstream).
   */
  content: string;
  /** Why this artifact was chosen over all evaluated candidates. */
  selectionReason: SelectionReason;
  /** The policy used to rank and filter candidates during this call. */
  policy: SelectionPolicy;
  /**
   * All artifacts evaluated but not selected, each with a specific
   * machine-readable rejection reason.  Includes:
   *   - Artifacts with ineligible statuses (`ineligible_status:<status>`).
   *   - Artifacts below the content floor (`below_min_content_length:<N><M>`).
   *   - Eligible artifacts that ranked lower than the winner (`lower_policy_rank`).
   */
  rejectedCandidates: { artifactId: string; reason: string }[];
}

export interface NoEligibleCandidateResult {
  kind: "no_eligible_candidate";
  policy: SelectionPolicy;
  totalArtifacts: number;
  rejectedCandidates: { artifactId: string; reason: string }[];
}

// ── Task #2386 — Publication Object ──────────────────────────────────────────

/**
 * Immutable record of how and why a specific artifact was selected and
 * published as the canonical session answer.
 */
export interface AnswerProvenance {
  /** artifactId of the winning artifact in the session artifact graph. */
  selectedArtifactId: string;
  /**
   * Ordered list of artifactIds representing the lineage of the selected
   * artifact (root → intermediate transforms → winner).
   */
  artifactLineage: string[];
  /** Machine-readable reason the selector chose this artifact. */
  selectionReason: string;
  /**
   * Ordered list of deterministic post-selection transformations applied
   * before publication.  Language sharpening is the only currently registered
   * transformation.  Transformations that alter content are a contract
   * violation — content is immutable after selection.
   */
  transformations: { type: "language_sharpening"; description: string }[];
}

/**
 * Single canonical "what was delivered" record for a session.
 * Written once at publication time via `publishAnswer()` and never mutated.
 *
 * Invariants enforced by `publishAnswer()`:
 *   1. `content === selectedAnswer.content` — no downstream modification.
 *   2. `benchmarkPayload === content` — benchmark reads the same bytes.
 *   3. Write-once per session — a second call for the same sessionId throws.
 */
export interface SessionPublication {
  /** Random UUID assigned at publication time. */
  publicationId: string;
  sessionId: number;
  /** artifactId of the winning artifact.  Matches `provenance.selectedArtifactId`. */
  answerId: string;
  /**
   * The immutable canonical answer body.  Byte-identical to the artifact
   * content at selection time — no component downstream of this object
   * may modify it.
   */
  content: string;
  provenance: AnswerProvenance;
  /** ISO-8601 timestamp of the moment `publishAnswer()` was called. */
  deliveredAt: string;
  /**
   * The bytes that benchmark collectors must read.  Always `=== content`.
   * Named separately so the benchmark contract is explicit and not dependent
   * on callers knowing that `content` is the correct field.
   */
  benchmarkPayload: string;
}
