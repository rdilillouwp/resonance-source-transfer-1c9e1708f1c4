import { db, retryQuery } from "./db";
import { AsyncLocalStorage } from "node:async_hooks";
import { REASONING_ESCALATION_EXTRA_CREDIT_COST } from "@shared/constants";
import { compareRecoveryCode } from "./lib/auth/recovery-codes";
import { normalizeLoopBound } from "./lib/util/normalize-loop-bound";
import { stripInternalCritique, containsInternalArtifacts, sanitizeProtocolOutput } from "./lib/output-sanitizer";
import { cleanOutputTail } from "./lib/runtime/output-tail-cleanup";
import { featureFlags as __ff } from "./lib/runtime/feature-flags";
import { phaseCognitiveAssessmentSchema } from "./lib/runtime/phase-applicability-contract";
import { 
  protocols, sessions, sessionInputs, phaseExecutions, phaseDispositions, semanticRepairAttempts, auditLogs, feedback, ipBans, inviteCodes, userSessions, appSettings, logSessions, symbolExtractions, generatedAssets, outputBundles, adminAuthAttempts, emergentFunctions, emergentStressRuns,
  organizations, apiKeys, apiProtocolTiers, entitlements, apiCreditsLedger, parseRuns, parsePhaseEvents, apiBillingEvents, apiAccessRequests, paypalCustomers, paypalWebhookEvents, paypalCaptureAttempts,
  billingOrganizations, billingApiKeys, protocolTiers, billingEvents, creditsLedger,
  creditPacks,
  personalizedInvites,
  type InsertProtocol, type Protocol, type Session, type InsertSession, type PhaseExecution, type PhaseDisposition, type PhaseDispositionDetails, type SemanticRepairAttempt, type AuditLog, type InsertFeedback, type Feedback, type IpBan, type InviteCode, type UserSession, type LogSession, type InsertLogSession, type SymbolExtraction, type InsertSymbolExtraction, type GeneratedAsset, type InsertGeneratedAsset, type OutputBundleRecord, type InsertOutputBundle, type AdminAuthAttempt, type EmergentFunction, type InsertEmergentFunction, type EmergentStressRun, type InsertEmergentStressRun,
  type Organization, type InsertOrganization, type ApiKey, type InsertApiKey, type ApiProtocolTier, type InsertApiProtocolTier, type Entitlement, type InsertEntitlement, type ApiCreditsLedgerEntry, type InsertApiCreditsLedger, type ParseRun, type InsertParseRun, type ParsePhaseEvent, type InsertParsePhaseEvent, type ApiBillingEvent, type InsertApiBillingEvent, type ApiAccessRequest, type InsertApiAccessRequest, type PaypalCustomer, type InsertPaypalCustomer, type PaypalWebhookEvent, type InsertPaypalWebhookEvent, type PaypalCaptureAttempt, type InsertPaypalCaptureAttempt,
  type BillingOrganization, type InsertBillingOrg, type BillingApiKey, type ProtocolTier, type BillingEvent, type InsertBillingEvent, type CreditsLedgerEntry,
  type PersonalizedInvite, type InsertPersonalizedInvite,
  subscriptionPlans, type SubscriptionPlan, type InsertSubscriptionPlan,
  executiveSummaries, type ExecutiveSummary, type InsertExecutiveSummary,
  crossRunPatterns, type CrossRunPattern, type InsertCrossRunPattern,
  accessRequests, type AccessRequest, type InsertAccessRequest,
  behavioralEvents, type BehavioralEvent, type InsertBehavioralEvent,
  researchCitations, type ResearchCitation, type InsertResearchCitation,
  behavioralResonanceScores, type BehavioralResonanceScore, type InsertBehavioralResonanceScore,
  behavioralPatternArchive, type BehavioralPatternArchiveEntry, type InsertBehavioralPatternArchive,
  resonancePatterns, patternEvolutionLog,
  type ResonancePattern, type InsertResonancePattern, type PatternEvolutionLog, type InsertPatternEvolutionLog,
  evidenceItems, evidenceClaims, credibilityDimensionScores, evidenceConflicts, broadTermDefinitions, evidenceDecisionOutcomes,
  claimWeightAdjustments, evidenceQuarantine,
  type EvidenceItem, type InsertEvidenceItem, type EvidenceClaim, type InsertEvidenceClaim,
  type CredibilityDimensionScore, type InsertCredibilityDimensionScore,
  type EvidenceConflict, type InsertEvidenceConflict,
  type BroadTermDefinition, type InsertBroadTermDefinition,
  type EvidenceDecisionOutcome, type InsertEvidenceDecisionOutcome,
  rateLimits,
  evidenceObjects, claimObjects, credibilityScores, reasoningWeights, ecpePatternMemory,
  type EvidenceObject, type InsertEvidenceObject, type ClaimObject, type InsertClaimObject,
  type CredibilityScore, type InsertCredibilityScore, type ReasoningWeight, type InsertReasoningWeight,
  type EcpePatternMemory, type InsertEcpePatternMemory,
  type ClaimWeightAdjustment, type InsertClaimWeightAdjustment,
  type EvidenceQuarantineEntry, type InsertEvidenceQuarantine,
  goalValidationResults, adaptiveMemoryEntries,
  type GoalValidationResult, type InsertGoalValidationResult,
  type AdaptiveMemoryEntry, type InsertAdaptiveMemoryEntry,
  userMemoryProfiles, memoryEntries,
  type UserMemoryProfile, type InsertUserMemoryProfile,
  type MemoryEntry, type InsertMemoryEntry,
  accounts, passwordResetTokens,
  type Account, type InsertAccount,
  type PasswordResetToken, type InsertPasswordResetToken,
benchmarks, benchmarkRuns, benchmarkResults,
  type Benchmark, type InsertBenchmark,
  type BenchmarkRun, type InsertBenchmarkRun,
  type BenchmarkResult, type InsertBenchmarkResult,
  benchmarkCases,
  type BenchmarkCase, type InsertBenchmarkCase,
  benchmarkPublications,
  type BenchmarkPublication, type InsertBenchmarkPublication,
  evaluationSets, evaluationResponses,
  type EvaluationSet, type InsertEvaluationSet, type EvaluationResponse, type InsertEvaluationResponse,
  calibrationProfiles,
  type CalibrationProfile, type InsertCalibrationProfile,
  decisionProofObjects,
  type DecisionProofObjectRecord, type InsertDecisionProofObject,
  enterpriseAuditEntries,
  type EnterpriseAuditEntry, type InsertEnterpriseAuditEntry,
  decisionCertificates,
  type DecisionCertificate, type InsertDecisionCertificate,
  rewardsClaimed, referrals,
  type RewardClaimed, type InsertRewardClaimed,
  type Referral, type InsertReferral,
  outcomeFeedback,
  type OutcomeFeedback, type InsertOutcomeFeedback,
  runHardeningLogs, hardeningMemoryEntries,
  type RunHardeningLog, type InsertRunHardeningLog,
  type HardeningMemoryEntry, type InsertHardeningMemoryEntry,
  benchmarkFamilies, benchmarkCaseItems, regressionBenchmarkRuns, benchmarkCaseResults,
  benchmarkFamilyResults, patchImpactReports, failurePromotionRecords, longitudinalBenchmarkMetrics,
  type BenchmarkFamily, type InsertBenchmarkFamily,
  type BenchmarkCaseItem, type InsertBenchmarkCaseItem,
  type RegressionBenchmarkRun, type InsertRegressionBenchmarkRun,
  type BenchmarkCaseResult, type InsertBenchmarkCaseResult,
  type BenchmarkFamilyResult, type InsertBenchmarkFamilyResult,
  type PatchImpactReport, type InsertPatchImpactReport,
  type FailurePromotionRecord, type InsertFailurePromotionRecord,
  type LongitudinalBenchmarkMetric, type InsertLongitudinalBenchmarkMetric,
  userReports,
  type UserReport, type InsertUserReport,
  sessionSnapshotCorrections,
  type SessionSnapshotCorrection,
  autoBenchmarkCases, anomalyClusters, anomalyClusterStaging, sessionReplay,
  type AutoBenchmarkCase, type InsertAutoBenchmarkCase,
  type AnomalyCluster, type AnomalyClusterStaging,
  type SessionReplay, type InsertSessionReplay,
  validationCampaigns, validationArtifacts, validationSuiteHashes,
  type ValidationCampaign, type InsertValidationCampaign,
  type ValidationArtifact, type InsertValidationArtifact,
  type ValidationSuiteHash, type InsertValidationSuiteHash,
  falsifiabilityRecords,
  decisionCalibrationProfiles,
  decisionCalibrationProcessedResolutions,
  type FalsifiabilityRecord, type InsertFalsifiabilityRecord, type FalsifiabilityRecordStatus,
  explanations,
  type Explanation, type ExplanationVisibility, type ExplanationStatus, type ExplanationTargetType,
  runtimeAttributionRecords,
  type RuntimeAttributionRecord, type InsertRuntimeAttributionRecord,
  synthesisAttempts,
  type SynthesisAttempt,
  sourceDocuments,
  type SourceDocument, type InsertSourceDocument,
  documentChunks,
  type DocumentChunk, type InsertDocumentChunk,
  ndaAgreements, ndaVersions, ndaAcceptanceEvents,
  type NdaAgreement, type InsertNdaAgreement,
  type NdaVersion, type InsertNdaVersion,
  type NdaAcceptanceEvent, type InsertNdaAcceptanceEvent,
  sessionGuidance,
  type SessionGuidance, type InsertSessionGuidance,
  pendingPaymentOrders,
  type PendingOrderPayload,
  psychHypotheses,
  type PsychHypothesis, type InsertPsychHypothesis,
  type PsychConfidenceFactors,
  postDeployBenchmarkRuns,
  type PostDeployBenchmarkRun, type InsertPostDeployBenchmarkRun,
  sharedRecords,
  type SharedRecord, type InsertSharedRecord,
  sessionReceipts,
  type SessionReceipt, type InsertSessionReceipt,
  phasePrerequisiteProxies,
  type PhasePrerequisiteProxy,
  publicationRecords,
  type PublicationRecord,
  type InsertPublicationRecord,
} from "@shared/schema";
import { eq, desc, asc, and, or, gte, gt, count, lt, lte, sql, isNotNull, ne, isNull, sum, notExists, inArray } from "drizzle-orm";
import { randomBytes, randomUUID, createHash } from "crypto";
import { isCanonicalCombination, isLegalSessionTransition, NON_TERMINAL_SESSION_STATUSES, assertCanonicalPublicationStateTuple, type SessionStatus } from "@shared/session-state-machine";
import { assertStrictWithholdCodeForWrite } from "@shared/decision-recovery-contract";
import {
  assertTerminalOutcomeReasonCodeForWrite,
  isTerminalOutcomePublicationState,
  mapColumnToCanonicalPublicationState,
} from "@shared/terminal-outcome";
import { PROTECTED_TERMINAL_STATUSES, NON_TERMINAL_TARGETS, validateCompletionInvariants } from "./lib/runtime/session-state-guards";
import { TERMINAL_GUARD_STATUS_SET, PROTECTED_TERMINAL_STATUS_SET, type TerminalStatus } from "./lib/runtime/status-taxonomy";
import { emitTerminalStateTransition, isTerminalStatusForAudit } from "./lib/runtime/terminal-state-transition-audit";
import { isTerminalOutcomeV2Enabled } from "./lib/runtime/terminal-outcome/feature-flag";
import { normalizeSynthValidationStateTuple, isPublicationTupleContradictory } from "./lib/runtime/terminal-outcome/publication-tuple-integrity";
import { checkExecutionCoverageOverwrite, checkV1MirrorLegacyWriter } from "./lib/runtime/adaptive-intelligence-guards";
import type { MergedCapabilityDocument } from "./lib/runtime/merged-capability-document";
import { SessionExecutionFenceLostError } from "./lib/runtime/execution-generation-fence";
import {
  derivePlanInapplicablePhaseIds,
  legacyPhaseEvidenceMatchesScope,
} from "./lib/runtime/terminalization-eligibility";
import {
  deriveTerminalAssessmentFromSession,
  type TerminalAssessmentSourceRow,
} from "./lib/runtime/terminal-assessment-helpers";
import type { AdaptiveIntelligenceShape } from "@shared/adaptive-intelligence-shape";
import { evaluateSessionLiveness, getLatestSessionLiveness, SESSION_LIVENESS_ACTIONS } from "@shared/session-liveness";
import {
  isSuccessfulTerminalTruthWriteReceipt,
  type TerminalTruthWriteReceipt,
} from "@shared/terminal-write-receipt";

/**
 * Performance Sweep Phase 2 (Task #1187, Step 2) — narrow allow-list.
 *
 * Field names approved for the atomic `jsonb_set` write path
 * (`updateSessionAdaptiveIntelligenceField`). Each entry is a top-level,
 * scalar (or small leaf) key on `session.adaptiveIntelligence` that:
 *   - is NOT one of the guarded keys (`publicationState`,
 *     `lockedRouteFamily`, `executionCoverage`) — those still flow through
 *     the legacy `updateSessionAdaptiveIntelligence` so their guards fire,
 *   - is NOT a deeply-nested patch (jsonb_set with a single text path
 *     element only),
 *   - is the kind of value typically updated independently and where a
 *     read-modify-write race could clobber a concurrent narrow write.
 *
 * Adding a key here requires confirming the storage guards do NOT need to
 * see it (no canonical-mirror or lock semantics).
 */
export const ADAPTIVE_INTELLIGENCE_NARROW_FIELDS: ReadonlySet<string> = new Set([
  "deliveryState",
  "toneCodeSelected",
  "nonObviousFlavor",
  // Task #2829: inputContentType is stamped at public-run ingress and read by
  // routing and Phase-1 directive logic. It is a top-level scalar with no
  // canonical publication, route-lock, or execution-coverage guard semantics.
  // Atomic jsonb_set is safe.
  "inputContentType",
  // Task #2829: psychLockedRouteShadowOnly is a top-level scalar flag that
  // preserves whether the locked psychology route is shadow-only. It does not
  // own canonical route-lock state and does not require the guarded full
  // merge path.
  "psychLockedRouteShadowOnly",
  // Task #1371: promptHash must be written atomically (jsonb_set) to avoid
  // being clobbered by concurrent read-modify-write calls to
  // updateSessionAdaptiveIntelligence that read the row before this stamp
  // commits and then overwrite the full adaptiveIntelligence blob.
  "promptHash",
  // Task #1904: adversarialInputAssessment is written once at phase-0 ingress
  // by the adversarial firewall and never patched again — safe for atomic
  // jsonb_set path with no guard semantics required.
  "adversarialInputAssessment",
]);

// SQL fragment derived from PROTECTED_TERMINAL_STATUSES so the DB-level
// guards in updateSessionStatus stay in lock-step with the helper used by
// tests/contracts/canonical-state-machine.test.ts. Comma-joined quoted list,
// e.g. `'failed','completed','hardlocked','hardlocked_reviewable','knowledge_gap'`.
const PROTECTED_TERMINAL_SQL_LIST = sql.raw(
  Array.from(PROTECTED_TERMINAL_STATUSES).map((s) => `'${s}'`).join(", "),
);
// Same idea, minus 'failed' — used by the failed-transition guard which
// allows failed → failed but blocks failed overwriting another terminal.
const PROTECTED_TERMINAL_SQL_LIST_NO_FAILED = sql.raw(
  Array.from(PROTECTED_TERMINAL_STATUSES)
    .filter((s) => s !== "failed")
    .map((s) => `'${s}'`)
    .join(", "),
);

/**
 * Task #760 — persistence-layer guard.
 *
 * Rejects any (status, finalStatus, outputStatus) tuple that is not part of
 * the canonical state machine defined in shared/session-state-machine.ts.
 * This is the only place the matrix is enforced, so callers cannot create
 * the historically-observed inconsistencies (e.g. status='completed' with
 * zero phase executions, or status='knowledge_gap' with outputStatus='delivered').
 *
 * Throws on violation — callers should route through the named transition
 * helpers in server/lib/runtime/session-state-transitions.ts.
 */
function assertCanonicalCombination(
  context: string,
  status: string | null | undefined,
  finalStatus: string | null | undefined,
  outputStatus: string | null | undefined,
  publicationState?: string | null,
): void {
  const check = isCanonicalCombination(status, finalStatus, outputStatus, publicationState);
  if (!check.valid) {
    throw new Error(`[CANONICAL-STATE-MACHINE][${context}] forbidden combination: ${check.reason}`);
  }
}

/**
 * Task #2227 (Step 1) — single publication-state write guard (terminal lock).
 *
 * The atomic terminal chokepoint (`persistTerminalTruthAtomic`) owns the first
 * terminal publication-state write and already runs the full invariant battery
 * (reason-code whitelist, canonical-combination, mirror-drift). Three "side-door"
 * writers can also touch `publication_state` AFTER a session is terminal — the
 * legacy fallback (`updateSessionPublicationState`), the web-grounding promotion
 * (`updateSessionWebGrounding`), and the null-repair scanner
 * (`repairNullPublicationStates`). This guard enforces the terminal lock
 * uniformly across those side doors so none of them can silently re-label a
 * committed terminal outcome.
 *
 * Terminal lock (status ∈ PROTECTED_TERMINAL_STATUS_SET): once a session is
 * terminal AND already carries a committed (non-null) publication state, the
 * only permitted publication-label changes are:
 *   - idempotent same-state re-writes;
 *   - strictly-pessimistic downgrades to `failed` / `withheld`;
 *
 * A currently-absent (null / unrecognized) publication state is faithful-
 * reconstruction territory: the repair scanner and legacy fallback derive the
 * target from the authoritative terminal `status`, and both scope their writes
 * with `publication_state IS NULL` so they cannot overwrite a committed value.
 * Non-terminal rows are owned by the normal finalization path and are not locked.
 *
 * Pure + synchronous so it is unit-testable without a DB. Callers read the
 * current (status, publicationState) once and pass them in. Throws on violation.
 */
function assertPublicationWriteAllowed(args: {
  context: string;
  sessionId: number;
  currentStatus: string | null | undefined;
  currentPublicationState: string | null | undefined;
  targetPublicationState: string;
}): void {
  const {
    context,
    sessionId,
    currentStatus,
    currentPublicationState,
    targetPublicationState,
  } = args;

  const targetCanonical = mapColumnToCanonicalPublicationState(targetPublicationState);
  // A write of an unrecognized publication label is never allowed — it would
  // poison every downstream read that maps the column to a canonical state.
  if (targetCanonical === "unknown") {
    throw new Error(
      `[PUBLICATION-WRITE-GUARD][${context}] session ${sessionId}: refusing to write ` +
        `unrecognized publication state '${targetPublicationState}'.`,
    );
  }

  const statusIsTerminal =
    typeof currentStatus === "string" &&
    PROTECTED_TERMINAL_STATUS_SET.has(currentStatus as never);

  // Not yet terminal → the normal finalization path owns the write. The
  // canonical tuple/reason-code invariants are still enforced at each write site.
  if (!statusIsTerminal) {
    return;
  }

  const currentCanonical = mapColumnToCanonicalPublicationState(currentPublicationState);

  // Terminal row with no committed publication state → faithful reconstruction
  // from the authoritative status (repair / legacy fallback). Allowed; the
  // callers already gate these writes with `publication_state IS NULL`.
  if (currentCanonical === "unknown") {
    return;
  }

  // Idempotent same-state write.
  if (currentCanonical === targetCanonical) {
    return;
  }

  // Strictly-pessimistic downgrade to a suppressed terminal state.
  if (targetCanonical === "failed" || targetCanonical === "withheld") {
    return;
  }

  throw new Error(
    `[PUBLICATION-WRITE-GUARD][${context}] session ${sessionId}: refusing to change committed ` +
      `terminal publication state '${currentCanonical}' → '${targetCanonical}' (status='${currentStatus}'). ` +
      `Only an idempotent same-state re-write or a pessimistic downgrade to failed/withheld is permitted once a session is terminal.`,
  );
}

function generateCode(): string {
  return randomBytes(6).toString("hex").toUpperCase();
}

// Task #1031: receipt returned by `updateSessionPublicationState`. The
// adaptiveIntelligence verdict mirror writer requires this receipt as
// proof that the column write succeeded with the same publication state
// it is about to mirror — making it impossible for the AI envelope to
// drift away from the column.
export interface PublicationStateWriteReceipt {
  sessionId: number;
  publicationState: string;
  publicationReasonCode: string;
  synthValidationState: string;
}

/**
 * An updateSessionStatus compare-and-set that matched no row.  Carrying the
 * observed row lets the structured wrapper report the durable state without
 * ever mistaking a concurrent writer's identical target status for its own
 * successful write.
 */
class SessionStatusUpdateConflict extends Error {
  constructor(readonly observedSession: Session) {
    super(`Session ${observedSession.id} status update did not commit`);
    this.name = "SessionStatusUpdateConflict";
  }
}

export interface DeletionSummary {
  sessionId: number;
  preview: boolean;
  deleted: boolean;
  counts: {
    phaseExecutions: number;
    auditLogs: number;
    feedback: number;
    symbolExtractions: number;
    generatedAssets: number;
    outputBundles: number;
    executiveSummaries: number;
    behavioralEvents: number;
    researchCitations: number;
    behavioralResonanceScores: number;
    evidenceItems: number;
    evidenceObjects: number;
    evidenceClaims: number;
    credibilityDimensionScores: number;
    evidenceConflicts: number;
    claimWeightAdjustments: number;
    evidenceQuarantine: number;
    broadTermDefinitions: number;
    evidenceDecisionOutcomes: number;
    goalValidationResults: number;
    sessionSnapshotCorrections: number;
    autoBenchmarkCases: number;
    sessionReplay: number;
    runtimeAttributionRecords: number;
    synthesisAttempts: number;
    outcomeFeedback: number;
    sessionGuidance: number;
    sharedRecords: number;
    sessionReceipts: number;
    phasePrerequisiteProxies: number;
    publicationRecords: number;
    patternEvolutionLog: number;
    sourceDocuments: number;
    runHardeningLogs: number;
    memoryEntries: number;
    adaptiveMemoryEntries: number;
    crossRunPatternsFirst: number;
    crossRunPatternsLatest: number;
    hardeningMemoryEntries: number;
    userReports: number;
    ndaAcceptanceEvents: number;
    parseRuns: number;
    benchmarkResults: number;
    evaluationSets: number;
    decisionProofObjects: number;
    enterpriseAuditEntries: number;
    decisionCertificates: number;
    falsifiabilityRecords: number;
  };
  restrictedBy?: string[];
}

/**
 * Parameters for the heartbeat-aware atomic finalization-claim reclaim.
 * Every field is compared atomically in the UPDATE WHERE clause so a
 * concurrent refreshFinalizationLease call defeats the reclaim.
 */
export interface ReclaimFinalizationLeaseParams {
  sessionId: number;
  /** The claimId the watchdog will own after a successful reclaim. */
  watchdogClaimId: string;
  /** The claimId the watchdog observed in finalization_claimed_by and the lease. */
  expectedOwnerClaimId: string;
  /** The heartbeatAt ISO string the watchdog observed in the lease. */
  expectedLeaseHeartbeatAt: string;
  /** Only reclaim when the observed heartbeat is older than this timestamp. */
  staleBefore: Date;
  /**
   * Task #2753 — lease hardening: if provided, the UPDATE WHERE clause also
   * requires `heartbeatSequence = expectedHeartbeatSequence`.  A concurrent
   * refreshFinalizationLeaseOwned() call that increments the sequence to N+1
   * will cause zero rows to match (compare-and-swap failure → no reclaim).
   */
  expectedHeartbeatSequence?: number | null;
  /**
   * Task #2753 — lease hardening: if provided, the UPDATE WHERE clause also
   * requires `stage = expectedStage` so a concurrent stage transition defeats
   * the watchdog reclaim when the observed stage has already advanced.
   */
  expectedStage?: string | null;
}

/**
 * Task #2753 — lease hardening: parameters for the owner-qualified atomic
 * heartbeat write that continuously renews the finalization lease.
 */
export interface RefreshFinalizationLeaseOwnedParams {
  sessionId: number;
  /** Must match finalization_claimed_by for the UPDATE to succeed. */
  claimId: string;
  stage: string;
  stageStartedAt: string;   // ISO timestamp
  stageDeadlineAt: string;  // ISO timestamp
  candidateSha256: string | null;
  generationId: number | null;
}

/**
 * Result returned by refreshFinalizationLeaseOwned.
 */
export interface RefreshFinalizationLeaseOwnedResult {
  /** false when the session no longer matches the ownership predicate. */
  refreshed: boolean;
  /** ISO timestamp of the heartbeat just written (only present when refreshed=true). */
  heartbeatAt?: string | null;
  /** Monotonically increasing sequence number after this write. */
  heartbeatSequence?: number | null;
}

/** Every terminal disposition a planned phase can hold in the durable ledger. */
export type PhaseDispositionValue =
  | "passed"
  | "degraded"
  | "timed_out"
  | "failed"
  | "blocked"
  | "skipped"
  | "inapplicable"
  | "cancelled";

export interface PhaseDispositionScope {
  sessionId: number;
  planId: string;
  planRevision: number;
  routeExecutionGeneration: number;
}

export interface PersistPhaseDispositionParams extends PhaseDispositionScope {
  phaseId: string;
  disposition: PhaseDispositionValue;
  source: string;
  reason?: string | null;
  details?: PhaseDispositionDetails | null;
  phaseExecutionId?: number | null;
  attemptId?: string | null;
  attemptOrdinal?: number | null;
}

/**
 * Ledger reads must remain usable even if an old/manual JSONB row contains a
 * malformed cognitive field. Preserve unrelated legacy details, but never
 * expose that malformed field to materiality or synthesis consumers.
 */
function sanitizePhaseDispositionDetails(
  details: unknown,
): PhaseDispositionDetails | null {
  if (!details || typeof details !== "object" || Array.isArray(details)) return null;
  const record = { ...(details as Record<string, unknown>) };
  if (!Object.prototype.hasOwnProperty.call(record, "cognitiveAssessment")) {
    return record as PhaseDispositionDetails;
  }
  const parsed = phaseCognitiveAssessmentSchema.safeParse(record.cognitiveAssessment);
  if (!parsed.success) {
    delete record.cognitiveAssessment;
    return record as PhaseDispositionDetails;
  }
  return { ...record, cognitiveAssessment: parsed.data } as PhaseDispositionDetails;
}

const SHA256_HEX = /^[0-9a-f]{64}$/;
const UNSAFE_RECEIPT_KEYS = new Set([
  "prompt", "rawprompt", "output", "rawoutput", "modeloutput",
  "response", "rawresponse", "content",
]);

/** Receipt JSON is intentionally metadata only: no prompt/model-output fields. */
function assertSafeSemanticReceiptJson(value: unknown, field: string): void {
  const visit = (candidate: unknown, path: string, depth: number): void => {
    if (depth > 12) throw new Error(`[storage.commitSemanticRepairAttempt] ${field} is too deeply nested`);
    if (candidate == null || typeof candidate === "boolean" || typeof candidate === "number") return;
    if (typeof candidate === "string") {
      if (candidate.length > 4096) throw new Error(`[storage.commitSemanticRepairAttempt] ${field} contains oversized receipt text`);
      return;
    }
    if (Array.isArray(candidate)) {
      if (candidate.length > 100) throw new Error(`[storage.commitSemanticRepairAttempt] ${field} contains too many receipt values`);
      candidate.forEach((item, index) => visit(item, `${path}[${index}]`, depth + 1));
      return;
    }
    if (!candidate || typeof candidate !== "object") {
      throw new Error(`[storage.commitSemanticRepairAttempt] ${field} is not JSON-safe`);
    }
    for (const [key, child] of Object.entries(candidate as Record<string, unknown>)) {
      if (UNSAFE_RECEIPT_KEYS.has(key.toLowerCase())) {
        throw new Error(`[storage.commitSemanticRepairAttempt] ${field}.${key} may not contain raw prompt or model output`);
      }
      visit(child, `${path}.${key}`, depth + 1);
    }
  };
  visit(value, field, 0);
}

function stableReceiptJson(value: unknown): string {
  if (value == null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableReceiptJson).join(",")}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${stableReceiptJson(record[key])}`).join(",")}}`;
}
export type PersistPhaseDispositionResult =
  | { status: "committed" | "already_committed"; disposition: PhaseDisposition }
  | { status: "stale_generation"; expectedGeneration: number; actualGeneration: number | null }
  | { status: "stale_plan"; expectedPlanId: string; actualPlanId: string | null; expectedPlanRevision: number; actualPlanRevision: number | null }
  | { status: "attempt_conflict"; canonical: PhaseDisposition };

export interface CommitSemanticRepairAttemptParams extends PhaseDispositionScope {
  phaseId: string;
  phaseExecutionId: number;
  repairAttemptId: string;
  originalPhaseOutputHash: string;
  repairContent: string;
  repairOutputHash: string;
  repairProof: Record<string, unknown>;
  validator: Record<string, unknown>;
  provenance: Record<string, unknown>;
  /** Safe, non-prompt metadata copied to the phase_passed audit receipt. */
  safeMetadata: Record<string, unknown>;
}

export type CommitSemanticRepairAttemptResult =
  | { status: "committed"; repairAttempt: SemanticRepairAttempt; disposition: PhaseDisposition }
  | { status: "already_committed"; repairAttempt: SemanticRepairAttempt; disposition: PhaseDisposition };

export type CanonicalSemanticRepairResolution =
  | { status: "found"; repairAttempt: SemanticRepairAttempt }
  | { status: "missing" }
  | { status: "invalid"; reason: string };

export interface ReconcilePhaseDispositionsParams extends PhaseDispositionScope {
  plannedPhases: ReadonlyArray<{
    phaseId: string;
    eligibility?: "required" | "optional" | "inapplicable" | string;
    prerequisitePhaseIds?: readonly string[];
  }>;
}

export type ReconcilePhaseDispositionsResult =
  | {
      status: "reconciled";
      dispositions: PhaseDisposition[];
      importedFromPriorPlan: number;
      importedFromAudit: number;
      importedFromExecutions: number;
      declaredInapplicable: number;
    }
  | Exclude<PersistPhaseDispositionResult, { status: "committed" | "already_committed" | "attempt_conflict" }>;

export type CanonicalSessionInputReceipt =
  | { disposition: "found"; input: string; inputSha256: string; receiptValidated: true }
  | { disposition: "missing"; receiptValidated: false }
  | { disposition: "invalid_receipt"; receiptValidated: false; reason: string }
  | { disposition: "error"; receiptValidated: false; reason: string };

export type InterruptedRecoveryClaim = {
  mode: "resume" | "restart_fresh";
  expectedGeneration: number;
  resumePhaseIndex: number;
  reason: string;
  liveness: Record<string, unknown>;
  checkpoint: Record<string, unknown>;
  executionVersion?: string;
  protocolVersion?: string;
  /** Closing-sequence recovery removes only incomplete presentation state. */
  clearPartialSynthesis?: boolean;
};

export type InterruptedRecoveryClaimResult =
  | { claimed: true; session: Session; oldGeneration: number; newGeneration: number }
  | { claimed: false; reason: "not_interrupted" | "generation_changed" | "claim_error" };

/**
 * Recovery is a long-running operation, so a read-before-write check is not an
 * ownership primitive.  The async-local fence carries the generation claimed by
 * the recovery transaction to every storage write made by that recovery call
 * graph.  Mutators below turn it into a SQL WHERE predicate at commit time.
 */
const recoveryWriteFence = new AsyncLocalStorage<{ sessionId: number; generation: number }>();

export interface IStorage {
  runWithRecoveryWriteFence<T>(sessionId: number, generation: number, operation: () => Promise<T>): Promise<T>;
  getProtocols(): Promise<Protocol[]>;
  getProtocol(id: number): Promise<Protocol | undefined>;
  createProtocol(protocol: InsertProtocol): Promise<Protocol>;
  updateProtocol(id: number, protocol: InsertProtocol): Promise<Protocol>;

  getSessions(): Promise<Session[]>;
  getRecentSessions(limit: number): Promise<Session[]>;
  getActiveInProgressSessions(): Promise<Session[]>;
  getSessionsByStatuses(statuses: string[], limit?: number): Promise<Session[]>;
  getSession(id: number): Promise<Session | undefined>;
  createSession(session: InsertSession & { executionMode?: string; displayMode?: string }): Promise<Session>;
  createSessionWithAuditLogs(
    session: InsertSession & { executionMode?: string; displayMode?: string },
    inputAudit: { prompt: string; details: Record<string, unknown> },
    routeAudit: { details: Record<string, unknown> },
  ): Promise<Session>;
  updateSessionStatus(id: number, status: string, phaseIndex?: number, adminOverride?: boolean, expectedStatus?: string): Promise<Session>;
  /**
   * Task #751: structured-result variant of updateSessionStatus. Returns
   * `{ updated: false, reason: 'protected_terminal' }` when the atomic guard
   * blocks the transition (instead of silently returning the existing row),
   * so callers like the ghost watchdog have a positive signal to stop retrying.
   */
  tryUpdateSessionStatus(id: number, status: string, phaseIndex?: number, expectedStatus?: string): Promise<{ updated: boolean; session: Session; reason?: string }>;
  /**
   * The sole authority for moving a parked interrupted execution back to active.
   * The row lock, status/generation validation, reset (when requested), durable
   * provenance receipt, and active transition commit as one transaction.
   */
  claimInterruptedRecovery(sessionId: number, claim: InterruptedRecoveryClaim): Promise<InterruptedRecoveryClaimResult>;
  /**
   * Task #751: atomic write of the session_input audit row + flipping the
   * sessions.has_user_input column inside one transaction. Replaces audit-log
   * scanning in the ghost watchdog.
   */
  recordSessionInput(sessionId: number, prompt: string, details: Record<string, unknown>): Promise<void>;
  getCanonicalSessionInput(sessionId: number): Promise<CanonicalSessionInputReceipt>;
  atomicFinalizeSession(id: number, phaseIndex: number, finalPhaseRoute?: string[]): Promise<{ success: boolean; session: Session; reason?: string }>;
  /**
   * BUG-006: Atomic finalization claim gate.
   * Performs UPDATE sessions SET finalization_claimed_at = NOW(),
   * finalization_claimed_by = claimerId WHERE id = sessionId AND
   * finalization_claimed_at IS NULL.
   * Returns true when the claim succeeds (this caller owns finalization),
   * false when already claimed by another writer.
   */
  tryClaimFinalization(sessionId: number, claimerId: string): Promise<boolean>;
  /**
   * Watchdog-only stale-liveness claim. Atomically verifies that no recognized
   * durable liveness event exists at or after `freshAfter`, claims finalization,
   * and advances the execution generation so a late worker cannot race the
   * terminal writer. Returns the invalidated/new generation on success.
   */
  tryClaimStaleSessionForTerminalization(params: {
    sessionId: number;
    claimerId: string;
    expectedGeneration: number;
    freshAfter: Date;
    source: string;
  }): Promise<{ claimed: boolean; invalidatedGeneration: number | null }>;
  /** Atomically claims a phase-0 session only when no active phase attempt exists. */
  tryClaimNoPhaseProgressSessionForTerminalization(params: {
    sessionId: number;
    claimerId: string;
    expectedGeneration: number;
    noProgressBefore: Date;
    source: string;
  }): Promise<{ claimed: boolean; invalidatedGeneration: number | null }>;
  /**
   * BUG-006 watchdog: Reclaim a stale finalization claim for a session whose
   * prior claimer crashed or was killed. ONLY for watchdog/recovery paths —
   * NOT for the regular persistTerminalOutcome finalization path.
   * Returns true when a stale claim was reclaimed, false when no stale claim exists.
   */
  reclaimStaleFinalization(sessionId: number, claimerId: string, staleMs?: number): Promise<boolean>;
  /**
   * Owner-qualified finalization claim release.
   *
   * After `reclaimStaleSessionFinalization` atomically transfers ownership to
   * the watchdog (via `reclaimStaleFinalizationWithLease`), the watchdog
   * RETAINS its claim through the full recovery path so that no window exists
   * where another caller could steal it between the reclaim and the write.
   * The caller (routes.ts BUG-006 watchdog block) releases the retained claim
   * via this method — owner-qualified — after `ensureCanonicalTerminalClosure`
   * completes, whether it succeeded or failed.
   *
   * Also used by `persistTerminalOutcome` to release a claim on guard failure
   * (e.g. assertValidPublicationOutcome throws after claim acquisition).
   *
   * Only clears `finalization_claimed_by` when it still matches `claimId` —
   * safe against races with other watchdog ticks or a concurrent recovery that
   * already transferred ownership.
   *
   * Returns true when the claim was cleared, false when it no longer matched.
   */
  clearFinalizationClaim(sessionId: number, claimId: string): Promise<boolean>;
  /**
   * BUG-006 watchdog (heartbeat-aware path): Atomically reclaim a finalization
   * claim ONLY when the stored lease state exactly matches what the watchdog
   * observed. All predicates are evaluated in a single UPDATE statement so a
   * concurrent refreshFinalizationLease call between the watchdog read and
   * this UPDATE will change heartbeatAt and cause zero rows to be updated.
   *
   * Predicates (all evaluated atomically in the UPDATE WHERE clause):
   *   1. session ID matches
   *   2. session is nonterminal
   *   3. finalization_claimed_by = expectedOwnerClaimId
   *   4. adaptive_intelligence -> 'finalizationLease' ->> 'claimId' = expectedOwnerClaimId
   *   5. adaptive_intelligence -> 'finalizationLease' ->> 'heartbeatAt' = expectedLeaseHeartbeatAt
   *   6. (adaptive_intelligence -> 'finalizationLease' ->> 'heartbeatAt')::timestamptz < staleBefore
   *
   * Returns true when the atomic update transferred ownership. A false return
   * means the lease was refreshed between the watchdog read and this call;
   * the original owner remains unchanged.
   */
  reclaimStaleFinalizationWithLease(params: ReclaimFinalizationLeaseParams): Promise<boolean>;
  /**
   * Task #2753 — lease hardening: atomically write a new finalization lease
   * heartbeat that is owner-qualified.  The UPDATE WHERE clause includes
   * `finalization_claimed_by = claimId` so a concurrent watchdog reclaim
   * that transfers ownership causes zero rows to match (CAS failure).
   *
   * Returns `{ refreshed: false }` when the session no longer belongs to
   * this owner (terminal status, ownership transferred, session deleted).
   * Callers MUST treat `refreshed: false` as ownership loss and stop writing.
   */
  refreshFinalizationLeaseOwned(
    params: RefreshFinalizationLeaseOwnedParams,
  ): Promise<RefreshFinalizationLeaseOwnedResult>;
  /**
   * BUG-008: Persist the 6 provenance fields as schema-backed columns.
   */
  updateSessionProvenanceFields(sessionId: number, fields: {
    synthesisRoute?: string | null;
    recommendationDirection?: string | null;
    recommendationStrength?: string | null;
    recommendationPosition?: string | null;
    advisoryRecoveryTriggered?: boolean | null;
    publicationRecoveryTriggered?: boolean | null;
  }): Promise<void>;
  updateSessionPhaseRoute(id: number, phaseRoute: string[]): Promise<Session>;
  updateSessionRouteProfile(id: number, routeProfile: string): Promise<Session>;
  updateSessionRouteFamily(id: number, routeFamily: string | null, confidence: number | null, signalsMatched: string | null, classifierVersion: string | null): Promise<void>;
  updateSessionNotifyEmail(id: number, email: string): Promise<Session>;
  setSessionClarification(id: number, question: string | null, deadline: Date | null): Promise<void>;
  touchSessionHeartbeat(id: number): Promise<void>;
  touchLastPhaseCompleted(id: number): Promise<void>;
  /**
   * Generation-fenced execution writes.  These are the only allowed worker-side
   * mutations after a run has captured routeExecutionGeneration.  Canonical
   * terminal persistence advances the generation in the same transaction as
   * the terminal tuple, so stale workers receive `false` and must stop.
   */
  touchSessionHeartbeatIfGenerationMatches(id: number, capturedGeneration: number): Promise<boolean>;
  touchLastPhaseCompletedIfGenerationMatches(id: number, capturedGeneration: number, includeFinalizationStatuses?: boolean): Promise<boolean>;
  updateSessionProgressIfGenerationMatches(id: number, capturedGeneration: number, phaseIndex: number): Promise<boolean>;
  updateSessionPhaseRouteIfGenerationMatches(id: number, capturedGeneration: number, phaseRoute: string[]): Promise<boolean>;
  updateCollectivePlanExecutionIfGenerationMatches(
    id: number,
    capturedGeneration: number,
    snapshot: Record<string, unknown>,
    status: string,
  ): Promise<boolean>;
  updateExecutionAdaptiveIntelligenceFieldIfGenerationMatches(
    id: number,
    capturedGeneration: number,
    field: string,
    value: unknown,
  ): Promise<boolean>;
  restoreSessionCredits(sessionId: number, reason?: string, options?: { requireZeroPassedWork?: boolean }): Promise<boolean>;
  reconcilePublicRunDebitReceipts(options?: { expireUnboundBefore?: Date }): Promise<{ examined: number; refunded: number; cancelled: number; errors: number }>;
  markSessionFailedWithRetry(sessionId: number, phaseIndex: number, errorMessage?: string, maxRetries?: number): Promise<boolean>;
  // Task #1611: batch-repair null publication_state on terminal sessions.
  repairNullPublicationStates(repairs: Array<{ id: number; targetPublicationState: string }>): Promise<number>;

  createPhaseExecution(
    execution: Omit<PhaseExecution, "id" | "createdAt" | "updatedAt">,
    capturedGeneration?: number,
  ): Promise<PhaseExecution>;
  updatePhaseExecution(id: number, status: string, retries: number, externalConstraintRetries?: number, stepHash?: string, stepHashTimestamp?: string, phaseInputHash?: string, phaseOutputHash?: string, proofVersion?: number, providerUsed?: string, infrastructureRetries?: number, coherenceScore?: number | null, semanticVerdict?: string, terminalAttemptStatus?: "canonical" | "superseded" | null, capturedGeneration?: number): Promise<PhaseExecution>;
  getPhaseExecutions(sessionId: number): Promise<PhaseExecution[]>;
  persistPhaseDisposition(params: PersistPhaseDispositionParams): Promise<PersistPhaseDispositionResult>;
  commitSemanticRepairAttempt(params: CommitSemanticRepairAttemptParams): Promise<CommitSemanticRepairAttemptResult>;
  resolveCanonicalSemanticRepairAttempt(scope: PhaseDispositionScope & {
    phaseId: string;
    originalPhaseOutputHash: string;
  }): Promise<CanonicalSemanticRepairResolution>;
  getPhaseDispositionsForPlan(scope: PhaseDispositionScope): Promise<PhaseDisposition[]>;
  reconcilePhaseDispositionsForPlan(params: ReconcilePhaseDispositionsParams): Promise<ReconcilePhaseDispositionsResult>;

  getAuditLogs(sessionId?: number, limit?: number): Promise<AuditLog[]>;
  getAuditLogsBatch(sessionIds: number[], sinceMinutes?: number): Promise<Map<number, AuditLog[]>>;
  createAuditLog(log: Pick<AuditLog, "sessionId" | "action"> & Partial<Omit<AuditLog, "id" | "createdAt">>): Promise<AuditLog>;
  // Task #1026 — diagnostic-only Runtime Attribution Audit.
  createRuntimeAttributionRecord(record: InsertRuntimeAttributionRecord): Promise<RuntimeAttributionRecord>;
  getRuntimeAttributionRecords(opts?: { sinceMinutes?: number; limit?: number }): Promise<RuntimeAttributionRecord[]>;

  // Task #1103 — synthesis attempts lease + heartbeat ledger.
  // The watchdog reads `findStalledSynthesisAttempts` to detect rungs that
  // haven't heartbeated within their expected timeout + grace, emitting
  // `synthesis_stalled_no_heartbeat` and aborting the rung. This replaces
  // the legacy `updated_at`-only heuristic that could not see a wedged
  // provider call as long as the 60s wall-clock heartbeat kept firing.
  acquireSynthesisAttempt(input: {
    sessionId: number;
    attemptId: string;
    ladderStep: string;
    expectedTimeoutMs: number;
  }): Promise<SynthesisAttempt>;
  heartbeatSynthesisAttempt(attemptId: string): Promise<void>;
  completeSynthesisAttempt(attemptId: string, providerCallId: string | null): Promise<void>;
  failSynthesisAttempt(attemptId: string, reason: string): Promise<void>;
  /**
   * Atomically transition any still-running attempt to `stalled` and return
   * the rows the watchdog actually claimed. Idempotent: a second tick that
   * finds the same row in `stalled` returns nothing so we don't double-fire
   * the abort/escalation logic.
   */
  reapStalledSynthesisAttempts(graceMs: number): Promise<SynthesisAttempt[]>;
  getActiveSynthesisAttempts(sessionId: number): Promise<SynthesisAttempt[]>;

  // Task #1103 — explicit baseline lifecycle (decoupled from deep-analysis).
  // setBaselineStatus is the single writer the baseline helper uses for
  // every transition; incrementBaselineRetry returns whether the caller
  // is allowed to attempt another retry given the persisted retry count.
  setBaselineStatus(
    sessionId: number,
    status: "pending" | "running" | "retrying" | "succeeded" | "failed" | "timed_out" | "credits_exhausted" | "failed_over" | "unavailable",
    opts?: {
      retryAvailable?: boolean;
      lastError?: string | null;
      bumpAttemptAt?: boolean;
      errorCode?: string | null;
      completedAt?: Date | null;
    },
  ): Promise<void>;
  incrementBaselineRetryCount(sessionId: number): Promise<{ count: number }>;
  /**
   * Atomically insert an audit log row only if no row with the same (session_id, action) already
   * exists.  Relies on the partial unique index created by migration 0021.  Returns true when the
   * row was actually inserted (caller should proceed), false when a duplicate was detected and the
   * insert was silently skipped (caller should not send the email again).
   */
  createAuditLogIfAbsent(log: Pick<AuditLog, "sessionId" | "action"> & Partial<Omit<AuditLog, "id" | "createdAt">>): Promise<boolean>;
  /**
   * Task #866: replace the `details` JSON of a single audit log row in place.
   * Used by the Gemini receipt-body archival job to swap raw bodies for
   * truncation markers without disturbing other columns or the row id.
   */
  updateAuditLogDetails(id: number, details: Record<string, unknown>): Promise<void>;
  /**
   * Task #866: list session ids in a terminal status whose last activity
   * (`updated_at`) is older than the given cutoff. Used to scope the
   * receipt-body archival job to long-finished sessions only.
   */
  listFinishedSessionsOlderThan(cutoff: Date, terminalStatuses: string[]): Promise<{ id: number; updatedAt: Date | null; status: string }[]>;
  getSessionFailureReasons(sessionIds: number[]): Promise<Record<number, string>>;
  /**
   * Task #2467 — Session child-table FK policy.
   * Deletes a session and enforces the FK taxonomy:
   *   CASCADE  — ephemeral child rows are removed automatically
   *   SET NULL — audit/memory rows are retained with session_id nulled
   *   RESTRICT — compliance rows (certificates, proof objects, enterprise audit
   *              entries, falsifiability records) block deletion with a FK error
   * When opts.preview is true the function counts affected rows and returns
   * without deleting anything. On successful deletion a session_deleted audit
   * event is emitted (session_id is later nulled by the SET NULL policy).
   */
  deleteSessionSafely(sessionId: number, opts?: { preview?: boolean }): Promise<DeletionSummary>;

  submitFeedback(data: InsertFeedback): Promise<Feedback>;
  listFeedback(filters?: { publicationStatus?: "pending" | "published" | "hidden" }): Promise<Feedback[]>;
  updateFeedbackModeration(
    id: number,
    data: { publicationStatus: "pending" | "published" | "hidden"; moderatedAt: Date },
  ): Promise<Feedback | undefined>;

  createUserReport(data: InsertUserReport): Promise<UserReport>;
  listUserReports(filters?: { status?: string; category?: string; limit?: number; offset?: number }): Promise<{ reports: UserReport[]; total: number }>;
  getUserReport(id: number): Promise<UserReport | undefined>;
  updateUserReport(id: number, data: Partial<Pick<UserReport, "status" | "adminNote" | "resolvedAt">>): Promise<UserReport>;
  countUserReportsByStatus(): Promise<{ open: number; investigating: number; resolved: number; dismissed: number }>;

  countRecentSessionsByIp(ip: string, windowMinutes: number): Promise<number>;
  countRecentHardlocksByIp(ip: string, windowMinutes: number): Promise<number>;

  getIpBan(ip: string): Promise<IpBan | undefined>;
  recordIpOffense(ip: string): Promise<IpBan>;
  listIpBans(): Promise<IpBan[]>;
  removeIpBan(ip: string): Promise<void>;

  getSetting(key: string): Promise<string | null>;
  setSetting(key: string, value: string): Promise<void>;

  getLogSessions(): Promise<LogSession[]>;
  createLogSession(data: InsertLogSession): Promise<LogSession>;
  deleteLogSession(id: number): Promise<void>;

  cleanupStaleSessions(): Promise<number>;
  cleanupStaleInviteCodes(): Promise<number>;
  detectAndMarkInterruptedSessions(recencyCutoff?: Date): Promise<Session[]>;
  detectStuckSessions(inactivityMinutes?: number): Promise<Session[]>;
  findRecentInterruptedSession(userSessionId: number): Promise<Session | undefined>;
  findRecentInterruptedSessionByInviteCode(inviteCodeId: number): Promise<Session | undefined>;
  findActiveSessionByUserSession(userSessionId: number): Promise<Session | undefined>;
  findRecentSessionByUserSession(userSessionId: number): Promise<Session | undefined>;
  findRecentSessionByPromptHashForUser(userSessionId: number, promptHash: string, windowHours: number): Promise<Session | undefined>;

  getSessionByVerificationId(verificationId: string): Promise<Session | undefined>;
  setSessionVerificationId(sessionId: number, verificationId: string): Promise<void>;
  // Task #766: per-session public visibility for shareable verify URLs.
  setSessionIsPublic(sessionId: number, isPublic: boolean): Promise<void>;
  setSessionPublicShowPrompt(sessionId: number, publicShowPrompt: boolean): Promise<void>;
  // Task #766: account-wide default for newly-created sessions.
  getAccountDefaultSessionPublic(accountId: number): Promise<boolean>;
  setAccountDefaultSessionPublic(accountId: number, isPublic: boolean): Promise<void>;

  createInviteCode(label?: string, maxUses?: number, customCode?: string, adaptiveCalibrationEnabled?: boolean, runMode?: string | null, creditGrant?: number, expiresAt?: Date): Promise<InviteCode>;
  listInviteCodes(): Promise<InviteCode[]>;
  updateInviteCodeRunMode(id: number, runMode: string | null, creditGrant: number): Promise<InviteCode | null>;
  updateInviteCodeForBenchmark(id: number, expiresAt: Date, maxUses: number): Promise<void>;
  redeemInviteCode(code: string): Promise<{ token: string; remainingUses: number; expired?: boolean; fullyUsed?: boolean } | null>;
  validateSessionToken(token: string): Promise<boolean>;
  invalidateSessionToken(token: string): Promise<void>;
  markSessionTokenUsed(token: string): Promise<void>;
  tryMarkSessionTokenUsed(token: string): Promise<boolean>;
  unmarkSessionTokenUsed(token: string): Promise<void>;
  tryUnmarkSessionTokenUsed(token: string): Promise<boolean>;
  hasActiveSessionForToken(token: string): Promise<boolean>;
  prepareNewRun(token: string, requiredUses?: number, runMode?: string, extraCreditCost?: number): Promise<{ ok: boolean; reason?: string; viewOnly?: boolean; creditBalance?: number; creditCost?: number; reasoningEscalationCost?: number }>;
  atomicReserveAccountRun(accountId: number, token: string, amount: number): Promise<{ ok: boolean; reason?: string; newBalance?: number }>;
  // Claim the session token for an account-based run at run-start.
  // When userSessions.reservedRunBalance is non-null (normal path), only the
  // token is claimed — prepareNewRun already deducted the balance. When null
  // (bypass path), this method deducts the balance atomically before claiming.
  atomicClaimSessionToken(token: string, accountId: number, amount: number, expectedSessionCount?: number): Promise<{ ok: boolean; reason?: string; claimId?: string }>;
  atomicClaimInviteRun(token: string, inviteCodeId: number, amount: number, expectedSessionCount?: number): Promise<{ ok: boolean; reason?: string; claimId?: string }>;
  bindPublicRunDebit(claimId: string, binding: { sessionId?: number; comparisonGroupId?: string; expectedSessionCount?: number }): Promise<boolean>;
  cancelPublicRunDebit(claimId: string, reason: string): Promise<boolean>;

  listCreditPacks(): Promise<import("@shared/schema").CreditPack[]>;
  getCreditPack(id: number): Promise<import("@shared/schema").CreditPack | undefined>;
  upsertCreditPack(data: import("@shared/schema").InsertCreditPack): Promise<import("@shared/schema").CreditPack>;
  updateCreditPack(id: number, data: Partial<import("@shared/schema").InsertCreditPack>): Promise<import("@shared/schema").CreditPack>;
  deleteCreditPack(id: number): Promise<void>;
  incrementInviteCodeUseCount(inviteCodeId: number, amount?: number): Promise<boolean>;
  deductInviteCodeCredits(inviteCodeId: number, creditCost: number): Promise<boolean>;
  decrementInviteCodeUseCount(inviteCodeId: number, amount?: number): Promise<boolean>;
  restoreInviteCodeCredits(inviteCodeId: number, creditCost: number): Promise<void>;
  restoreRunCredits(inviteCodeId: number, sessionRunMode?: string | null, extraCreditCost?: number): Promise<void>;
  getAccountRunBalance(accountId: number): Promise<number>;
  addAccountRunBalance(accountId: number, runs: number): Promise<void>;
  deductAccountRun(accountId: number, amount?: number): Promise<boolean>;
  updateInviteCodeMaxUses(id: number, maxUses: number): Promise<InviteCode | null>;
  deleteInviteCode(id: number): Promise<void>;

  createPersonalizedInvite(data: InsertPersonalizedInvite): Promise<PersonalizedInvite>;
  getPersonalizedInviteByCodeId(inviteCodeId: number): Promise<PersonalizedInvite | undefined>;

  // Task #1527 — NDA Enforcement & Acceptance Audit System
  createNdaAgreement(data: InsertNdaAgreement): Promise<NdaAgreement>;
  listNdaAgreements(): Promise<NdaAgreement[]>;
  getNdaAgreement(id: number): Promise<NdaAgreement | undefined>;
  setNdaAgreementActive(id: number, isActive: boolean): Promise<NdaAgreement>;
  createNdaVersion(data: InsertNdaVersion): Promise<NdaVersion>;
  listNdaVersions(agreementId?: number): Promise<NdaVersion[]>;
  getNdaVersion(id: number): Promise<NdaVersion | undefined>;
  revokeNdaVersion(id: number, reason: string): Promise<NdaVersion>;
  updateInviteCodeNda(id: number, opts: { ndaRequired: boolean; ndaVersionId: number | null; ndaAccessTier: string; ndaBlockBeforeAccess: boolean }): Promise<import("@shared/schema").InviteCode>;
  createNdaAcceptanceEvent(data: InsertNdaAcceptanceEvent): Promise<NdaAcceptanceEvent>;
  getNdaAcceptanceBySession(userSessionId: number): Promise<NdaAcceptanceEvent | undefined>;
  getNdaAcceptanceByInvite(inviteCodeId: number, ndaVersionId: number): Promise<NdaAcceptanceEvent | undefined>;
  listNdaAcceptanceEvents(opts?: { inviteCodeId?: number; ndaVersionId?: number; limit?: number }): Promise<NdaAcceptanceEvent[]>;
  getNdaAcceptanceEventById(id: number): Promise<NdaAcceptanceEvent | undefined>;
  checkNdaAcceptance(inviteCodeId: number, userSessionId: number): Promise<{ required: boolean; accepted: boolean; versionId: number | null; accessTier: string | null; blockBeforeAccess: boolean; acceptanceEventId: string | null; acceptedAt: string | null }>;
  getNdaVersionAcceptanceCount(ndaVersionId: number): Promise<number>;

  createSymbolExtraction(data: InsertSymbolExtraction): Promise<SymbolExtraction>;
  getSymbolExtractionsBySession(sessionId: number): Promise<SymbolExtraction[]>;
  getSymbolFrequency(): Promise<{ symbol: string; count: number; sessions: number }[]>;

  getSessionGuidance(sessionId: number): Promise<SessionGuidance | null>;
  upsertSessionGuidance(sessionId: number, data: Partial<InsertSessionGuidance>): Promise<void>;

  createPendingOrder(id: string, payload: PendingOrderPayload): Promise<void>;
  getPendingOrder(id: string): Promise<PendingOrderPayload | null>;
  deletePendingOrder(id: string): Promise<void>;
  deleteExpiredPendingOrders(olderThanMs: number): Promise<void>;
  getAllCreatorInsights(): Promise<{ inviteCodeId: number; code: string; label: string | null; sessionCount: number; dominantSymbols: string[]; lensProfile: Record<string, number>; lastActive: string | null }[]>;

  updateSessionStandardOutput(sessionId: number, output: string, sourceType?: string, request?: Record<string, unknown>): Promise<void>;
  updateSessionSynthesizedOutput(sessionId: number, output: string, capturedGeneration?: number): Promise<{ written: boolean }>;
  /**
   * Task #2666 / publication-authority hardening — Output finalization ledger.
   * Atomically merges provenance fields into the existing JSONB document.
   * Merge semantics are required because finalization and the first public
   * publication read can legitimately overlap; a replace write would let the
   * later writer erase the other writer's evidence.
   */
  writeOutputFinalizationLedger(sessionId: number, data: Record<string, unknown>): Promise<void>;
  updateSessionStandardError(sessionId: number, error: string): Promise<void>;
  updateSessionExecutionPath(sessionId: number, executionPath: string): Promise<void>;
  updateSessionRuntimeLayers(sessionId: number, layers: any): Promise<void>;
  updateSessionObjectiveScores(sessionId: number, scores: any): Promise<void>;
  updateSessionFinalizationStatus(sessionId: number, finalStatus: string, outputStatus: string, failureReason: string | null): Promise<void>;
  /**
   * Task #1048 — V2 canonical publication-state writer. Exposed on
   * IStorage so the V2 `persistTerminalOutcome` writer (the only caller
   * permitted to write terminal truth when the TERMINAL_OUTCOME_V2 flag
   * is on) can be wired against the interface, not the concrete class.
   * The implementation lives in DatabaseStorage; the receipt is required
   * by the AI-envelope mirror writer to prove no drift between column
   * and mirror (Task #1031 contract).
   */
  updateSessionPublicationState(sessionId: number, fields: {
    publicationState: string;
    publicationReasonCode: string;
    r6OutcomeReason: string | null;
    synthValidationState: string;
    advisoryReason?: string | null;
    withholdReason?: string | null;
    /** C-3 defense-in-depth: when true, certified publication is forbidden at
     *  this write site. Passed from finalization gate where trust extraction
     *  failed so the assertion at the storage boundary also enforces the invariant. */
    extractionFailed?: boolean;
  }): Promise<PublicationStateWriteReceipt>;
  /**
   * Task #2215 — Additive capability composition. Persists the auditable
   * MergedCapabilityDocument to its dedicated `merged_capability_document`
   * column ONCE at finalization (never into adaptiveIntelligence — that would
   * leak it through wholesale reads and amplify every patch write). Single
   * targeted column write; no other session state is touched. Called only when
   * featureFlags.additiveCapabilityCompositionV1 is ON.
   */
  updateSessionMergedCapabilityDocument(
    sessionId: number,
    document: MergedCapabilityDocument,
  ): Promise<void>;
  /** Writes a composition document only when the execution generation still matches. */
  compareAndSetSessionMergedCapabilityDocument(
    sessionId: number,
    expectedRouteExecutionGeneration: number,
    document: MergedCapabilityDocument,
  ): Promise<boolean>;
  /**
   * Task #1048 — V2 atomic terminal-truth writer. Performs every write
   * required to land a TerminalOutcome (publication-state columns,
   * synthesized output, finalization status, status, AI mirror) inside
   * a SINGLE database transaction. Throws on any failure; partial state
   * is impossible by construction. The V2 `persistTerminalOutcome`
   * orchestrator calls only this method.
   *
   * The mirror-drift guard is enforced inside the same tx because the
   * column write and the mirror write share a transactional snapshot.
   * Canonical-state-machine guards (assertCanonicalCombination) and
   * strict withhold-code validation (assertStrictWithholdCodeForWrite)
   * also run inside the tx — any violation rolls the whole write back.
   */
  persistTerminalTruthAtomic(payload: {
    sessionId: number;
    publicationState: string;
    publicationReasonCode: string;
    synthValidationState: string;
    advisoryReason: string | null;
    withholdReason: string | null;
    finalAnswer: string | null;
    finalStatus: string;
    outputStatus: string;
    failureReason: string | null;
    targetStatus: string;
    mirror: Record<string, unknown>;
    /**
     * Task #1168 — scoped `synthesized_output` rule.
     *   - "overwrite" (default / legacy):
     *       always write `finalAnswer` (or NULL when empty) into
     *       `sessions.synthesized_output`. Used when the truth-integrity
     *       gate did not run (failure path) or chose `synth` as the body
     *       source.
     *   - "preserve_and_mark_stale":
     *       leave `sessions.synthesized_output` untouched and set
     *       `sessions.synthesized_output_stale = true` so downstream
     *       readers know the persisted synth is NOT the published body.
     *       Used when the gate's `chosenSource` is `baseline` /
     *       `recovery` / `none`.
     */
    synthesizedOutputMode?: "overwrite" | "preserve_and_mark_stale";
    /**
     * Task #1168 — opt-in marker for sessions whose persisted outcome was
     * produced by the legacy direct-build resolver path. Stamped on
     * historical reprocessing only; the in-process V2 caller passes
     * `false`.
     */
    hasBypassBug?: boolean;
    /**
     * Task #1404 — canonical R6 outcome reason from the coherence resolver.
     * When MASTER_COHERENCE_V1 is ON, the V2 persist path derives this from
     * the publicationReasonCode and passes it here. When absent (legacy callers
     * or flag OFF), the column is written as null (pre-existing behavior).
     */
    r6OutcomeReason?: string | null;
    /** BUG-008 — 6 provenance fields written atomically in Step 1 SET clause. */
    synthesisRoute?: string | null;
    recommendationDirection?: string | null;
    recommendationStrength?: string | null;
    recommendationPosition?: string | null;
    advisoryRecoveryTriggered?: boolean | null;
    publicationRecoveryTriggered?: boolean | null;
    /** Stable identity of the decision attempting the write. Required for every state. */
    canonicalPublicationDecisionId: string;
    /** SHA-256 of exact public bytes; no-body terminal decisions hash the empty string. */
    selectedBodySha256: string;
    terminalCommitSource?: string;
    /** Optional diagnostic fields that must commit only with the winning tuple. */
    currentPhaseIndex?: number;
    standardError?: string;
  }): Promise<TerminalTruthWriteReceipt>;
  /**
   * Canonical empty-body closure for failure/withhold/hardlock outcomes.
   * This API cannot publish answer bytes or create certified/advisory tuples.
   */
  persistNonDeliveryTerminalDecision(args: {
    sessionId: number;
    publicationState: "withheld" | "failed";
    terminalClass?: "failed" | "knowledge_gap" | "hardlocked" | "hardlocked_reviewable";
    failureReason: string | null;
    publicationReasonCode?: string;
    source: string;
    currentPhaseIndex?: number;
    standardError?: string;
    failureAuthority?: import("@shared/failure-authority").FailureAuthorityEnvelope;
  }): Promise<TerminalTruthWriteReceipt>;
  /**
   * Append one bounded diagnostic cause after terminal commit only when the
   * caller still names the winning decision. This cannot mutate or reopen the
   * canonical terminal tuple.
   */
  appendTerminalFailureAuthoritySecondaryCause(args: {
    sessionId: number;
    expectedCanonicalPublicationDecisionId: string;
    cause: import("@shared/failure-authority").FailureAuthoritySecondaryCause;
  }): Promise<import("@shared/failure-authority").FailureAuthorityEnvelope | null>;
  /**
   * Task #924 — persist the canonical TerminalAssessment on a session row.
   * Best-effort: callers must not block request flow on this; the /status
   * and /view endpoints fall back to on-the-fly derivation when the column
   * is NULL.
   */
  updateSessionTerminalAssessment(sessionId: number, assessment: import("@shared/delivery-tier").TerminalAssessment): Promise<void>;
  countRecentWithheldSessionsByInviteCode(inviteCodeId: number, cutoff: Date): Promise<number>;
  getAdesMonitorData(days?: number): Promise<{
    repeatAlerts: Array<{ id: number; sessionId: number | null; inviteCodeId: number; withholdCount: number; windowMinutes: number; createdAt: string }>;
    inviteCodeStats: Array<{ inviteCodeId: number; code: string; label: string | null; withheldCount: number; alertCount: number }>;
    checkFailureCounts: Array<{ check: string; count: number }>;
    totalWithheld: number;
    totalAlerts: number;
  }>;
  // Task #650: Terminal Truth Contract
  persistTerminalTruthSnapshot(sessionId: number, snapshot: Record<string, unknown>): Promise<void>;
  /** Atomic conditional write: only writes if terminal_truth_snapshot IS NULL. Returns true if written, false if race. */
  persistTerminalTruthSnapshotAtomic(sessionId: number, snapshot: Record<string, unknown>): Promise<boolean>;
  getTerminalTruthSnapshot(sessionId: number): Promise<Record<string, unknown> | null>;
  updateSnapshotStatus(sessionId: number, status: "pending" | "created" | "failed"): Promise<void>;
  /**
   * Atomically saves the superseded snapshot to session_snapshot_corrections
   * AND writes the new corrected snapshot to sessions.terminal_truth_snapshot.
   * Uses a DB transaction so both succeed or both fail.
   */
  atomicCorrectTerminalTruthSnapshot(
    sessionId: number,
    supersededSnapshot: Record<string, unknown>,
    correctionMeta: {
      correctionReason: string;
      correctedBy: string;
      correctedAt: number;
      chainDepth: number;
      originalSnapshotId: string | undefined;
    },
    corrected: Record<string, unknown>,
  ): Promise<void>;
  /** Get the full correction history for a session (ordered by correctedAt desc). */
  getSnapshotCorrectionHistory(sessionId: number): Promise<SessionSnapshotCorrection[]>;
  updateSessionDisplayMode(sessionId: number, displayMode: string): Promise<void>;
  updateSessionCompressionMetadata(sessionId: number, metadata: {
    displayMode: string;
    renderedCompressionLevel: string;
    hasExpandableDeepView: boolean;
    decisiveReasoningElements: any;
    compressionIntegrityPass: boolean;
  }): Promise<void>;
  updateUserSessionDisplayModePreference(userSessionId: number, preference: string): Promise<void>;

  getAuthAttempt(ip: string): Promise<AdminAuthAttempt | undefined>;
  upsertAuthAttempt(ip: string, count: number, resetAt: Date): Promise<void>;
  clearAuthAttempt(ip: string): Promise<void>;

  createGeneratedAsset(data: InsertGeneratedAsset): Promise<GeneratedAsset>;
  getGeneratedAssetBySession(sessionId: number): Promise<GeneratedAsset | undefined>;
  deleteGeneratedAsset(sessionId: number): Promise<void>;

  createSourceDocument(data: InsertSourceDocument): Promise<SourceDocument>;
  getSourceDocument(id: number): Promise<SourceDocument | undefined>;
  getSourceDocumentBySession(sessionId: number): Promise<SourceDocument | undefined>;
  linkSourceDocumentToSession(documentId: number, sessionId: number): Promise<void>;
  updateSourceDocumentIngestion(documentId: number, chunkCount: number, ingestionStatus: string): Promise<void>;
  insertDocumentChunks(chunks: InsertDocumentChunk[]): Promise<DocumentChunk[]>;
  insertDocumentChunksAndFinalize(documentId: number, chunks: InsertDocumentChunk[], chunkCount: number): Promise<DocumentChunk[]>;
  getChunksBySourceDocument(sourceDocumentId: number): Promise<DocumentChunk[]>;

  getUserSessionByToken(token: string | undefined): Promise<UserSession | undefined>;
  getUserSessionById(id: number): Promise<UserSession | undefined>;
  getSessionsByInviteCode(inviteCodeId: number): Promise<Session[]>;
  getSessionsByProfile(routeProfile: string): Promise<Session[]>;
  getActiveTestRunsByExecutionMode(executionMode: string): Promise<Session[]>;
  getInviteCodeByCode(code: string): Promise<InviteCode | undefined>;
  getInviteCodeById(id: number): Promise<InviteCode | undefined>;
  getTotalSessionCount(): Promise<number>;

  createOutputBundle(data: InsertOutputBundle): Promise<OutputBundleRecord>;
  getOutputBundleBySession(sessionId: number): Promise<OutputBundleRecord | undefined>;
  deleteOutputBundleBySession(sessionId: number): Promise<void>;

  createEmergentFunction(data: InsertEmergentFunction): Promise<EmergentFunction>;
  getEmergentFunctions(filters?: { status?: string; bucket?: string; detectionClass?: string }): Promise<EmergentFunction[]>;
  getEmergentFunction(efId: string): Promise<EmergentFunction | undefined>;
  getEmergentFunctionByHash(hash: string): Promise<EmergentFunction | undefined>;
  updateEmergentFunction(efId: string, updates: Partial<Omit<EmergentFunction, "id" | "createdAt" | "updatedAt">>): Promise<EmergentFunction>;
  getEmergentFunctionStats(): Promise<{ total: number; byStatus: Record<string,number>; byBucket: Record<string,number>; byClass: Record<string,number>; avgEcs: number; highRiskCount: number; seedHits: number; totalCompletedSessions: number }>;
  getNextEfId(): Promise<string>;
  getSeededEFs(): Promise<EmergentFunction[]>;

  createStressRun(data: InsertEmergentStressRun): Promise<EmergentStressRun>;
  getStressRun(runId: string): Promise<EmergentStressRun | undefined>;
  getLatestStressRun(): Promise<EmergentStressRun | undefined>;
  updateStressRun(runId: string, updates: Partial<Omit<EmergentStressRun, "id" | "createdAt">>): Promise<EmergentStressRun>;
  getNextStressRunId(): Promise<string>;

  getRuntimeStats(): Promise<{
    tiers: { tier: string; p50: number; p90: number; sampleCount: number }[];
  }>;

  getSessionsByComparisonGroup(groupId: string): Promise<Session[]>;
  createOrganization(data: InsertOrganization): Promise<Organization>;
  getOrganization(id: number): Promise<Organization | undefined>;
  getOrgByUserSessionId(userSessionId: number): Promise<Organization | undefined>;
  listOrganizations(): Promise<Organization[]>;
  updateOrganizationSubscription(orgId: number, updates: {
    subscriptionPlanSlug?: string | null;
    termsAcceptedAt?: Date | null;
    paypalSubscriptionId?: string | null;
    monthlyCreditsUsed?: number;
    currentPeriodStart?: Date | null;
    currentPeriodEnd?: Date | null;
    overageChargesAccrued?: string;
    billingMode?: string | null;
    paypalOrderId?: string | null;
    passExpiresAt?: Date | null;
    autoOverageEnabled?: boolean;
    approvedVaultToken?: string | null;
  }): Promise<Organization>;
  getOrganizationSubscriptionStatus(orgId: number): Promise<{
    org: Organization;
    plan: import("@shared/schema").SubscriptionPlan | null;
    creditsBalance: number;
    monthlyCreditsUsed: number;
    overageChargesAccrued: string;
  } | null>;

  createApiKey(data: InsertApiKey): Promise<ApiKey>;
  getApiKeyByHash(hash: string): Promise<ApiKey | undefined>;
  deactivateApiKey(id: number): Promise<void>;
  touchApiKey(id: number): Promise<void>;

  getApiProtocolTiers(): Promise<ApiProtocolTier[]>;
  getApiProtocolTier(id: number): Promise<ApiProtocolTier | undefined>;
  getProtocolTierBySlug(slug: string): Promise<ApiProtocolTier | undefined>;
  upsertApiProtocolTier(data: InsertApiProtocolTier): Promise<ApiProtocolTier>;

  createEntitlement(data: InsertEntitlement): Promise<Entitlement>;
  getActiveEntitlement(orgId: number): Promise<Entitlement | undefined>;

  addApiCredits(data: InsertApiCreditsLedger): Promise<ApiCreditsLedgerEntry>;
  getApiCreditsBalance(orgId: number): Promise<number>;
  getApiLedgerEntries(orgId: number, limit?: number): Promise<ApiCreditsLedgerEntry[]>;

  createParseRun(data: InsertParseRun): Promise<ParseRun>;
  getParseRun(id: number): Promise<ParseRun | undefined>;
  getParseRunByIdempotencyKey(orgId: number, idempotencyKey: string): Promise<ParseRun | undefined>;
  updateParseRun(id: number, updates: Partial<Omit<ParseRun, "id" | "createdAt">>): Promise<ParseRun>;
  countActiveParseRuns(orgId: number): Promise<number>;

  createParsePhaseEvent(data: InsertParsePhaseEvent): Promise<ParsePhaseEvent>;
  getPhaseP90(phaseId: string): Promise<{ p90: number | null; p99: number | null; sampleCount: number }>;

  createApiBillingEvent(data: InsertApiBillingEvent): Promise<ApiBillingEvent | null>;
  getApiBillingEventByParseRun(parseRunId: number): Promise<ApiBillingEvent | undefined>;

  createApiAccessRequest(data: InsertApiAccessRequest): Promise<ApiAccessRequest>;
  getApiAccessRequests(status?: string): Promise<ApiAccessRequest[]>;
  getApiAccessRequest(id: number): Promise<ApiAccessRequest | undefined>;
  updateApiAccessRequest(id: number, updates: Partial<Omit<ApiAccessRequest, "id" | "createdAt">>): Promise<ApiAccessRequest>;

  createAccessRequest(data: InsertAccessRequest): Promise<AccessRequest>;
  getAccessRequests(status?: string): Promise<AccessRequest[]>;
  getAccessRequest(id: number): Promise<AccessRequest | undefined>;
  updateAccessRequest(id: number, updates: Partial<Omit<AccessRequest, "id" | "createdAt">>): Promise<AccessRequest>;

  getEmailForSession(sessionId: number): Promise<string | null>;

  getPaypalCustomerByInviteCode(inviteCodeId: number): Promise<PaypalCustomer | undefined>;
  getPaypalCustomerByPayerId(paypalPayerId: string): Promise<PaypalCustomer | undefined>;
  createPaypalCustomer(data: InsertPaypalCustomer): Promise<PaypalCustomer>;
  updatePaypalCustomer(id: number, updates: Partial<Omit<PaypalCustomer, "id" | "createdAt" | "updatedAt">>): Promise<PaypalCustomer>;
  deletePaypalCustomer(id: number): Promise<void>;
  listPaypalCustomers(): Promise<PaypalCustomer[]>;

  getPaypalWebhookEvent(eventId: string): Promise<PaypalWebhookEvent | undefined>;
  createPaypalWebhookEvent(data: InsertPaypalWebhookEvent): Promise<PaypalWebhookEvent>;
  upsertPaypalWebhookEvent(data: InsertPaypalWebhookEvent): Promise<{ row: PaypalWebhookEvent; isNew: boolean }>;
  markPaypalWebhookEventProcessed(eventId: string): Promise<void>;

  getExecutiveSummary(sessionId: number): Promise<ExecutiveSummary | undefined>;
  saveExecutiveSummary(data: InsertExecutiveSummary): Promise<ExecutiveSummary>;

  listBillingOrgs(): Promise<BillingOrganization[]>;
  getBillingOrg(id: number): Promise<BillingOrganization | undefined>;
  createBillingOrg(data: InsertBillingOrg): Promise<BillingOrganization>;
  updateBillingOrg(id: number, data: Partial<InsertBillingOrg>): Promise<BillingOrganization>;

  listBillingApiKeys(orgId?: number): Promise<BillingApiKey[]>;
  createBillingApiKey(orgId: number, label?: string, scopes?: string[]): Promise<{ key: BillingApiKey; plaintext: string }>;
  revokeBillingApiKey(id: number): Promise<BillingApiKey>;

  listProtocolTiers(): Promise<ProtocolTier[]>;
  upsertProtocolTier(data: { slug: string; name: string; phaseRange: string; creditCost: number }): Promise<ProtocolTier>;
  deleteProtocolTiersBySlugs(slugs: string[]): Promise<void>;

  listBillingEvents(orgId?: number, limit?: number): Promise<BillingEvent[]>;
  createBillingEvent(data: InsertBillingEvent): Promise<BillingEvent>;

  listCreditsLedger(orgId: number, limit?: number): Promise<CreditsLedgerEntry[]>;
  addCredits(orgId: number, amount: string, reason: string): Promise<CreditsLedgerEntry>;

  listSubscriptionPlans(activeOnly?: boolean): Promise<SubscriptionPlan[]>;
  getSubscriptionPlan(id: number): Promise<SubscriptionPlan | undefined>;
  getSubscriptionPlanBySlug(slug: string): Promise<SubscriptionPlan | undefined>;
  createSubscriptionPlan(data: InsertSubscriptionPlan): Promise<SubscriptionPlan>;
  updateSubscriptionPlan(id: number, updates: Partial<InsertSubscriptionPlan>): Promise<SubscriptionPlan>;
  upsertSubscriptionPlan(data: InsertSubscriptionPlan): Promise<SubscriptionPlan>;

  createCrossRunPattern(data: InsertCrossRunPattern): Promise<CrossRunPattern>;
  getCrossRunPatterns(filters?: { status?: string; type?: string; runId?: number }): Promise<CrossRunPattern[]>;
  getCrossRunPattern(id: number): Promise<CrossRunPattern | undefined>;
  getCrossRunPatternBySignature(signature: string): Promise<CrossRunPattern | undefined>;
  updateCrossRunPattern(id: number, updates: Partial<CrossRunPattern>): Promise<CrossRunPattern>;
  getCrossRunPatternsBySession(sessionId: number): Promise<CrossRunPattern[]>;
  getCrossRunPatternSummary(): Promise<{ candidates: number; recurring: number; canonGrade: number; driftWarnings: number }>;

  createBehavioralEvent(data: InsertBehavioralEvent): Promise<BehavioralEvent>;
  createBehavioralEvents(data: InsertBehavioralEvent[]): Promise<BehavioralEvent[]>;
  getBehavioralEventsBySession(sessionId: number): Promise<BehavioralEvent[]>;

  createResearchCitation(data: InsertResearchCitation): Promise<ResearchCitation>;
  updateResearchCitationStatus(citationId: number, status: string): Promise<void>;
  markResearchCitationInjected(citationId: number): Promise<void>;
  getResearchCitationsBySession(sessionId: number): Promise<ResearchCitation[]>;
  getRecentResearchCitations(limit?: number): Promise<ResearchCitation[]>;

  createBehavioralResonanceScore(data: InsertBehavioralResonanceScore): Promise<BehavioralResonanceScore>;
  getBehavioralResonanceScore(sessionId: number): Promise<BehavioralResonanceScore | undefined>;
  updateBehavioralResonanceScore(sessionId: number, updates: Partial<BehavioralResonanceScore>): Promise<BehavioralResonanceScore>;
  getAllBehavioralResonanceScores(): Promise<BehavioralResonanceScore[]>;

  createBehavioralPattern(data: InsertBehavioralPatternArchive): Promise<BehavioralPatternArchiveEntry>;
  getBehavioralPatternByPatternId(patternId: string): Promise<BehavioralPatternArchiveEntry | undefined>;
  updateBehavioralPattern(patternId: string, updates: Partial<BehavioralPatternArchiveEntry>): Promise<BehavioralPatternArchiveEntry>;
  getBehavioralPatterns(filters?: { emergentOnly?: boolean }): Promise<BehavioralPatternArchiveEntry[]>;
  getBehavioralResonanceSummary(): Promise<{ totalSessions: number; avgCombinedScore: number; emergentPatterns: number; totalCitations: number }>;

  createResonancePattern(data: InsertResonancePattern): Promise<ResonancePattern>;
  getResonancePatterns(filters?: { status?: string; minConfidence?: number; minOccurrences?: number }): Promise<ResonancePattern[]>;
  getResonancePattern(id: number): Promise<ResonancePattern | undefined>;
  updateResonancePattern(id: number, updates: Partial<ResonancePattern>): Promise<ResonancePattern>;
  getEmergentResonanceStructures(): Promise<ResonancePattern[]>;
  getTopResonancePatterns(limit?: number): Promise<ResonancePattern[]>;

  createPatternEvolutionLog(data: InsertPatternEvolutionLog): Promise<PatternEvolutionLog>;
  getPatternEvolutionLogs(patternId: number, limit?: number): Promise<PatternEvolutionLog[]>;
  getAllPatternEvolutionLogs(limit?: number): Promise<PatternEvolutionLog[]>;

  createEvidenceItem(data: InsertEvidenceItem): Promise<EvidenceItem>;
  getEvidenceItemsBySession(sessionId: number): Promise<EvidenceItem[]>;
  updateEvidenceItemMemoryStatus(id: number, memoryStatus: string): Promise<void>;
  updateEvidenceItemEliminationPrivilege(id: number, eliminationPrivilege: boolean): Promise<void>;
  clearEvidenceBySession(sessionId: number): Promise<void>;
  clearEcreDataBySession(sessionId: number): Promise<void>;
  createEvidenceClaim(data: InsertEvidenceClaim): Promise<EvidenceClaim>;
  getEvidenceClaimsBySession(sessionId: number): Promise<EvidenceClaim[]>;
  createCredibilityDimensionScore(data: InsertCredibilityDimensionScore): Promise<CredibilityDimensionScore>;
  getCredibilityScoresBySession(sessionId: number): Promise<CredibilityDimensionScore[]>;
  createEvidenceConflict(data: InsertEvidenceConflict): Promise<EvidenceConflict>;
  getEvidenceConflictsBySession(sessionId: number): Promise<EvidenceConflict[]>;
  createBroadTermDefinition(data: InsertBroadTermDefinition): Promise<BroadTermDefinition>;
  getBroadTermDefinitionsBySession(sessionId: number): Promise<BroadTermDefinition[]>;
  createEvidenceDecisionOutcome(data: InsertEvidenceDecisionOutcome): Promise<EvidenceDecisionOutcome>;
  updateEvidenceDecisionOutcomePermissions(id: number, canEnterMemory: boolean, canEliminateModels: boolean): Promise<void>;
  getEvidenceDecisionOutcomesBySession(sessionId: number): Promise<EvidenceDecisionOutcome[]>;
  getEvidenceCredibilityReport(sessionId: number): Promise<{
    items: EvidenceItem[];
    claims: EvidenceClaim[];
    scores: CredibilityDimensionScore[];
    conflicts: EvidenceConflict[];
    broadTerms: BroadTermDefinition[];
    decisions: EvidenceDecisionOutcome[];
  }>;

  createEvidenceObject(data: InsertEvidenceObject): Promise<EvidenceObject>;
  getEvidenceObject(id: number): Promise<EvidenceObject | undefined>;
  getEvidenceObjectsBySession(sessionId: number): Promise<EvidenceObject[]>;
  getEvidenceObjectsByRunId(runId: string): Promise<EvidenceObject[]>;
  listEvidenceObjects(limit?: number): Promise<EvidenceObject[]>;
  updateEvidenceObject(id: number, updates: Partial<EvidenceObject>): Promise<EvidenceObject>;

  createClaimObject(data: InsertClaimObject): Promise<ClaimObject>;
  getClaimObject(id: number): Promise<ClaimObject | undefined>;
  getClaimsByEvidence(evidenceId: number): Promise<ClaimObject[]>;
  updateClaimObject(id: number, updates: Partial<ClaimObject>): Promise<ClaimObject>;

  upsertCredibilityScore(data: InsertCredibilityScore & { claimId: number }): Promise<CredibilityScore>;
  getCredibilityScore(claimId: number): Promise<CredibilityScore | undefined>;

  upsertReasoningWeight(data: InsertReasoningWeight & { claimId: number }): Promise<ReasoningWeight>;
  getReasoningWeight(claimId: number): Promise<ReasoningWeight | undefined>;

  createEcpePatternMemory(data: InsertEcpePatternMemory): Promise<EcpePatternMemory>;
  getEcpePatternMemory(claimId: number): Promise<EcpePatternMemory | undefined>;
  listEcpePatternMemory(limit?: number): Promise<EcpePatternMemory[]>;

  quarantineEvidence(id: number, reason: string): Promise<EvidenceObject>;
  overrideCredibilityScore(claimId: number, overrideData: { score: number; reason: string; adminUser: string }): Promise<CredibilityScore>;
  flagAdversarialEvidence(id: number): Promise<EvidenceObject>;
  removeCorruptedPattern(memoryId: number, reason: string): Promise<void>;

  updateEvidenceConflict(id: number, updates: Partial<Omit<EvidenceConflict, "id" | "createdAt">>): Promise<EvidenceConflict>;

  createClaimWeightAdjustment(data: InsertClaimWeightAdjustment): Promise<ClaimWeightAdjustment>;
  getClaimWeightAdjustmentsBySession(sessionId: number): Promise<ClaimWeightAdjustment[]>;
  updateClaimWeightAdjustment(id: number, updates: Partial<Omit<ClaimWeightAdjustment, "id" | "createdAt">>): Promise<ClaimWeightAdjustment>;

  createEvidenceQuarantine(data: InsertEvidenceQuarantine): Promise<EvidenceQuarantineEntry>;
  getEvidenceQuarantineBySession(sessionId: number): Promise<EvidenceQuarantineEntry[]>;
  updateEvidenceQuarantine(id: number, updates: Partial<Omit<EvidenceQuarantineEntry, "id" | "createdAt">>): Promise<EvidenceQuarantineEntry>;

  getConflictMatrix(sessionId: number): Promise<EvidenceConflict[]>;
  getPatternSafetyChecksBySession(sessionId: number): Promise<{ patternId: number; blocked: boolean; reason: string }[]>;

  purgeSession(sessionId: number): Promise<void>;

  // ── Shareable Certified Records ────────────────────────────────────────
  createSharedRecord(data: InsertSharedRecord): Promise<SharedRecord>;
  getSharedRecord(recordId: string): Promise<SharedRecord | undefined>;
  listSharedRecordsForSession(sessionId: number): Promise<SharedRecord[]>;
  updateOrgAllowShareRecords(orgId: number, allow: boolean): Promise<void>;

  checkAndIncrementRateLimit(key: string, limit: number, windowMs: number): Promise<{ allowed: boolean; current: number; resetAt: Date }>;
  clearRateLimit(key: string): Promise<void>;
  cleanupExpiredRateLimits(): Promise<number>;

  createGoalValidationResult(data: InsertGoalValidationResult): Promise<GoalValidationResult>;
  getGoalValidationResult(sessionId: number): Promise<GoalValidationResult | undefined>;
  updateGoalValidationResult(id: number, updates: Partial<InsertGoalValidationResult>): Promise<GoalValidationResult>;
  deleteGoalValidationResult(id: number): Promise<void>;

  createAdaptiveMemoryEntry(data: InsertAdaptiveMemoryEntry): Promise<AdaptiveMemoryEntry>;
  getAdaptiveMemoryEntries(userSessionId: number): Promise<AdaptiveMemoryEntry[]>;
  getAdaptiveMemoryEntry(id: number): Promise<AdaptiveMemoryEntry | undefined>;
  updateAdaptiveMemoryEntry(id: number, updates: Partial<AdaptiveMemoryEntry>): Promise<AdaptiveMemoryEntry>;
  deleteAdaptiveMemoryEntry(id: number): Promise<void>;

  // ── Psych Hypothesis Model ──────────────────────────────────────────────
  // These are the ONLY write paths for durable psych hypotheses. No direct
  // inserts or updates outside this storage abstraction are permitted.
  // upsertPsychHypothesis is INSERT-ONLY (ON CONFLICT DO NOTHING). All updates
  // to existing rows must go through updatePsychHypothesisIfVersion.
  upsertPsychHypothesis(data: InsertPsychHypothesis): Promise<PsychHypothesis>;
  getPsychHypothesesForAccount(accountId: number): Promise<PsychHypothesis[]>;
  findPsychHypothesisByFamilyKey(accountId: number, familyKey: string): Promise<PsychHypothesis | undefined>;
  retirePsychHypothesis(id: number): Promise<void>;
  /**
   * Optimistic-lock update: applies the given data to the hypothesis only when
   * the stored version equals expectedVersion. Returns the updated row on success,
   * or null when the version predicate fails (concurrent write detected). Callers
   * must handle null by logging and skipping — the next session will re-process.
   */
  updatePsychHypothesisIfVersion(
    id: number,
    expectedVersion: number,
    data: Partial<Omit<InsertPsychHypothesis, "accountId" | "familyKey">>,
  ): Promise<PsychHypothesis | null>;

  updateSessionAdaptiveIntelligence(sessionId: number, data: Partial<AdaptiveIntelligenceShape>, capturedGeneration?: number): Promise<void>;
  /**
   * T004 (auto-resume safety): re-stamp a session's execution/protocol version
   * columns. Used only by the restart-fresh resume path, when a version-drifted
   * interrupted session is being re-run under the currently-running code so the
   * stored stamps (used by proof-chain hashing/verification) stay accurate.
   */
  updateSessionVersions(sessionId: number, executionVersion: string, protocolVersion: string): Promise<void>;
  /**
   * T004 (auto-resume safety): hard overwrite of adaptive_intelligence to `{}`.
   * updateSessionAdaptiveIntelligence performs a JSONB *merge* (empty patch is a
   * no-op by design), so it cannot be used to actually clear the blob. This is
   * used only by the restart-fresh resume path, which discards a version-drifted
   * or stale-heartbeat session's stale route-lock/classification state before
   * re-running it from phase 0.
   */
  resetSessionAdaptiveIntelligence(sessionId: number): Promise<void>;
  /**
   * Performance Sweep Phase 2 (Task #1187, Step 2) — atomic narrow-field
   * write to the `adaptive_intelligence` JSON blob via Postgres
   * `jsonb_set`. Eliminates the read-modify-write race for small fields
   * such as `deliveryState` and `toneCodeSelected`. The set of allowed
   * field names is intentionally narrow (see `ADAPTIVE_INTELLIGENCE_NARROW_FIELDS`)
   * so the legacy guards in `updateSessionAdaptiveIntelligence` (publication
   * mirror, route lock, executionCoverage lock) never need to fire on this
   * code path. Throws when the field name is outside that allow-list.
   */
  updateSessionAdaptiveIntelligenceField(
    sessionId: number,
    field: string,
    value: unknown,
  ): Promise<void>;
  /**
   * Task #1915 — Atomic nested JSONB merge for `adaptive_intelligence.routingDecisionTrace`.
   * Merges `fields` into the sub-object without touching any other key in
   * adaptiveIntelligence. Pure SQL — no application-level read-modify-write.
   */
  mergeRoutingDecisionTrace(sessionId: number, fields: Record<string, unknown>): Promise<void>;
  /**
   * Task #2171 — Atomic nested JSONB merge for sub-objects inside `adaptive_intelligence`.
   * Sets `adaptive_intelligence[subsystem][key] = value` without any application-level
   * read-modify-write cycle — pure SQL, safe under concurrent writes from different
   * execution paths (phase executor, quality gate, synthesis IIFE).
   * Both `subsystem` and `key` must be internal constants, never user input.
   */
  mergeAdaptiveSubsystemEntry(sessionId: number, subsystem: string, key: string, value: unknown): Promise<void>;
  /**
   * Task #1376 Fix-C — TASK521 transactional withhold writer.
   *
   * Atomically writes `withheldContent` to `synthesized_output` AND merges
   * `aiPatch` into `adaptive_intelligence` in a single `db.transaction`, so
   * no partial (inconsistent) state is ever observable between the two
   * columns.  Used exclusively by the ADES safety-critical post-freeze wipe
   * path where single-write consistency is required (three impossible states:
   * canned envelope as advisory / advisory metadata alongside withheld body /
   * partial candidate clear with stale publicationState=advisory).
   *
   * Callers MUST NOT include `lockedRouteFamily`, `executionCoverage`, or
   * `publicationState` in `aiPatch` — those fields are governed by separate
   * immutability contracts and are not validated here.
   */
  updateSessionWithholdTransactional(
    sessionId: number,
    withheldContent: string,
    aiPatch: Record<string, unknown>,
  ): Promise<void>;
  // Task #961: persist the typed ArtifactDocument and its discrete
  // falsifiability fields atomically. `falsifiability` may be null when the
  // artifact carries no falsifiability statement.
  updateSessionArtifactDocument(
    sessionId: number,
    document: import("./../shared/artifact-contract").ArtifactDocument,
    falsifiability: { condition: string | null; timeframe: string | null; conclusionId: string | null },
  ): Promise<void>;

  getMemoryProfile(inviteCodeId: number): Promise<UserMemoryProfile | undefined>;
  upsertMemoryProfile(inviteCodeId: number, updates: Partial<InsertUserMemoryProfile>): Promise<UserMemoryProfile>;

  createMemoryEntry(data: InsertMemoryEntry): Promise<MemoryEntry>;
  getMemoryEntries(inviteCodeId: number, activeOnly?: boolean): Promise<MemoryEntry[]>;
  getMemoryEntry(id: number): Promise<MemoryEntry | undefined>;
  updateMemoryEntry(id: number, updates: Partial<MemoryEntry>): Promise<MemoryEntry>;
  deleteMemoryEntry(id: number): Promise<void>;
  deleteAllMemoryEntries(inviteCodeId: number): Promise<number>;
  getMemoryEntriesBySession(sessionId: number): Promise<MemoryEntry[]>;
  getMemoryStats(): Promise<{ totalEntries: number; totalProfiles: number; avgImpactScore: number; topUsers: { inviteCodeId: number; entryCount: number }[] }>;

  checkMembershipByInviteCode(inviteCodeId: number): Promise<boolean>;
  updateUserSessionMemoryEnabled(userSessionId: number, enabled: boolean): Promise<void>;

  createAccount(account: InsertAccount): Promise<Account>;
  getAccountById(id: number): Promise<Account | undefined>;
  getAccountByEmail(email: string): Promise<Account | undefined>;
  getAccountByOAuth(provider: string, providerId: string): Promise<Account | undefined>;
  updateAccount(id: number, data: Partial<InsertAccount & { emailVerificationToken: string | null; emailVerificationExpires: Date | null; totpSecret: string | null }>): Promise<Account | undefined>;
  /**
   * Atomically consume a TOTP recovery code for an account.
   *
   * Uses a pre-read (no lock) for the expensive bcrypt comparisons, then a
   * FOR UPDATE transaction to serialize the final consume write. Returns:
   *   - "consumed"    — code matched and was removed from the array
   *   - "not_found"   — no matching code (wrong code, or codes exhausted)
   *   - "already_used" — code matched in the pre-read snapshot but was gone
   *                       by the time the row lock was acquired (concurrent use)
   *
   * Also handles legacy plaintext detection: if any stored string lacks a
   * known hash prefix ($2b$, $2a$, $argon2), the entire codes array is nulled
   * and a `legacy_recovery_codes_invalidated` audit event is emitted.
   */
  consumeRecoveryCode(accountId: number, submittedCode: string): Promise<"consumed" | "not_found" | "already_used">;
  createPasswordResetToken(data: InsertPasswordResetToken): Promise<PasswordResetToken>;
  getPasswordResetToken(token: string): Promise<PasswordResetToken | undefined>;
  markPasswordResetTokenUsed(id: number): Promise<void>;
  invalidatePasswordResetTokensByAccountId(accountId: number): Promise<void>;
  consumePasswordResetToken(token: string): Promise<PasswordResetToken | undefined>;
  setSensitiveOpChallenge(accountId: number, token: string, expires: Date): Promise<void>;
  consumeSensitiveOpChallenge(accountId: number, token: string): Promise<boolean>;

  getRewardsClaimed(inviteCodeId: number): Promise<RewardClaimed[]>;
  getRewardClaimed(inviteCodeId: number, rewardType: string): Promise<RewardClaimed | undefined>;
  createRewardClaimed(data: InsertRewardClaimed): Promise<RewardClaimed>;
  createReferral(data: InsertReferral): Promise<Referral>;
  getReferralByAccessRequest(accessRequestId: number): Promise<Referral | undefined>;
  getReferralByReferredInviteCode(inviteCodeId: number): Promise<Referral | undefined>;
  updateReferral(id: number, updates: Partial<Omit<Referral, "id" | "createdAt">>): Promise<Referral>;
  getInviteCodeByReferralSlug(slug: string): Promise<InviteCode | undefined>;
  setInviteCodeReferralSlug(id: number, slug: string): Promise<InviteCode | undefined>;

  createBenchmark(data: InsertBenchmark): Promise<Benchmark>;
  getBenchmark(id: number): Promise<Benchmark | undefined>;
  listBenchmarks(): Promise<Benchmark[]>;
  deleteBenchmark(id: number): Promise<void>;
  createBenchmarkRun(data: InsertBenchmarkRun): Promise<BenchmarkRun>;
  getBenchmarkRun(id: number): Promise<BenchmarkRun | undefined>;
  listBenchmarkRuns(): Promise<BenchmarkRun[]>;
  updateBenchmarkRun(id: number, updates: Partial<BenchmarkRun>): Promise<BenchmarkRun>;
  createBenchmarkResult(data: InsertBenchmarkResult): Promise<BenchmarkResult>;
  getBenchmarkResult(id: number): Promise<BenchmarkResult | undefined>;
  getBenchmarkResultsByBenchmark(benchmarkId: number): Promise<BenchmarkResult[]>;
  getBenchmarkResultsByRun(runId: number): Promise<BenchmarkResult[]>;
  listBenchmarkResults(): Promise<BenchmarkResult[]>;
  updateBenchmarkResult(id: number, updates: Partial<BenchmarkResult>): Promise<BenchmarkResult>;

  createBenchmarkCase(data: InsertBenchmarkCase): Promise<BenchmarkCase>;
  getBenchmarkCase(id: number): Promise<BenchmarkCase | undefined>;
  getBenchmarkCaseBySlug(slug: string): Promise<BenchmarkCase | undefined>;
  listBenchmarkCases(): Promise<BenchmarkCase[]>;
  listApprovedBenchmarkCases(): Promise<BenchmarkCase[]>;
  updateBenchmarkCase(id: number, updates: Partial<Omit<BenchmarkCase, "id" | "createdAt">>): Promise<BenchmarkCase>;
  deleteBenchmarkCase(id: number): Promise<void>;

  createBenchmarkPublication(data: InsertBenchmarkPublication): Promise<BenchmarkPublication>;
  listBenchmarkPublications(): Promise<BenchmarkPublication[]>;
  listBenchmarkPublicationsByMetric(metricName: string): Promise<BenchmarkPublication[]>;
  getLatestBenchmarkPublications(): Promise<BenchmarkPublication[]>;

  createEvaluationSet(data: InsertEvaluationSet): Promise<EvaluationSet>;
  getEvaluationSet(id: number): Promise<EvaluationSet | undefined>;
  getEvaluationSetByToken(token: string): Promise<EvaluationSet | undefined>;
  listEvaluationSets(): Promise<EvaluationSet[]>;
  deleteEvaluationSet(id: number): Promise<void>;

  createEvaluationResponse(data: InsertEvaluationResponse): Promise<EvaluationResponse>;
  getEvaluationResponsesBySet(evaluationSetId: number): Promise<EvaluationResponse[]>;
  getAllEvaluationResponses(): Promise<EvaluationResponse[]>;
  getEvaluationResponseCount(evaluationSetId: number): Promise<number>;

  createCalibrationProfile(data: InsertCalibrationProfile): Promise<CalibrationProfile>;
  getCalibrationProfileByInviteCode(inviteCodeId: number): Promise<CalibrationProfile | undefined>;
  updateCalibrationProfile(id: number, updates: Partial<InsertCalibrationProfile>): Promise<CalibrationProfile>;
  updateCalibrationProfileLanding(inviteCodeId: number, landing: { greeting: string; description: string; prompts: { title: string; prompt: string }[] }): Promise<CalibrationProfile | undefined>;

  createDecisionProofObject(data: InsertDecisionProofObject): Promise<DecisionProofObjectRecord>;
  getDecisionProofObject(sessionId: number): Promise<DecisionProofObjectRecord | undefined>;

  createEnterpriseAuditEntry(data: InsertEnterpriseAuditEntry): Promise<EnterpriseAuditEntry>;
  getEnterpriseAuditEntries(sessionId: number): Promise<EnterpriseAuditEntry[]>;
  getEnterpriseAuditEntriesPaginated(options?: { sessionId?: number; limit?: number; offset?: number }): Promise<EnterpriseAuditEntry[]>;

  createDecisionCertificate(data: InsertDecisionCertificate): Promise<DecisionCertificate>;
  getDecisionCertificateBySession(sessionId: number): Promise<DecisionCertificate | undefined>;
  getDecisionCertificateByHash(certificateHash: string): Promise<DecisionCertificate | undefined>;
  listDecisionCertificates(limit?: number, offset?: number): Promise<DecisionCertificate[]>;

  createOutcomeFeedback(data: InsertOutcomeFeedback): Promise<OutcomeFeedback>;
  getOutcomeFeedbackBySession(sessionId: number): Promise<OutcomeFeedback | undefined>;
  getOutcomeFeedbackByAccount(accountId: number): Promise<OutcomeFeedback[]>;
  getOutcomeFeedbackByInviteCode(inviteCodeId: number): Promise<OutcomeFeedback[]>;
  getOutcomeAccuracyStats(accountId?: number, inviteCodeId?: number): Promise<{ total: number; spotOn: number; partiallyRight: number; missedTheMark: number; tooEarly: number; accuracyRate: number }>;
  getAggregateOutcomeStats(): Promise<{ total: number; spotOn: number; partiallyRight: number; missedTheMark: number; tooEarly: number; accuracyRate: number; uniqueUsers: number; recentFeedback: { id: number; sessionId: number; rating: string; note: string | null; createdAt: string }[] }>;

  createRunHardeningLog(data: InsertRunHardeningLog): Promise<RunHardeningLog>;
  getRunHardeningLogs(limit?: number): Promise<RunHardeningLog[]>;
  getRunHardeningLogBySession(sessionId: number): Promise<RunHardeningLog | undefined>;

  createHardeningMemoryEntry(data: InsertHardeningMemoryEntry): Promise<HardeningMemoryEntry>;
  getHardeningMemoryEntryBySignature(failureCode: string, scenarioSignature: string): Promise<HardeningMemoryEntry | undefined>;
  updateHardeningMemoryEntry(id: number, updates: Partial<HardeningMemoryEntry>): Promise<HardeningMemoryEntry>;
  getActiveHardeningRules(): Promise<HardeningMemoryEntry[]>;
  getHardeningMemoryEntries(limit?: number): Promise<HardeningMemoryEntry[]>;
  getHardeningStats(): Promise<{ totalLogs: number; passRate: number; failureCodes: Record<string, number>; avgSeverity: number; activeRules: number; driftWarnings: number }>;

  // ── Failure-Family Regression Benchmark Harness ─────────────────────────
  createBenchmarkFamily(data: InsertBenchmarkFamily): Promise<BenchmarkFamily>;
  getBenchmarkFamily(id: number): Promise<BenchmarkFamily | undefined>;
  getBenchmarkFamilyByKey(familyKey: string): Promise<BenchmarkFamily | undefined>;
  getBenchmarkFamilies(): Promise<BenchmarkFamily[]>;
  updateBenchmarkFamily(id: number, updates: Partial<InsertBenchmarkFamily>): Promise<BenchmarkFamily>;

  createBenchmarkCaseItem(data: InsertBenchmarkCaseItem): Promise<BenchmarkCaseItem>;
  getBenchmarkCaseItem(id: number): Promise<BenchmarkCaseItem | undefined>;
  getBenchmarkCaseItemsByFamilyId(familyId: number): Promise<BenchmarkCaseItem[]>;
  getBenchmarkCaseItemsByFamilyKey(familyKey: string): Promise<BenchmarkCaseItem[]>;
  getBenchmarkCaseItems(): Promise<BenchmarkCaseItem[]>;
  updateBenchmarkCaseItem(id: number, updates: Partial<InsertBenchmarkCaseItem>): Promise<BenchmarkCaseItem>;

  createRegressionBenchmarkRun(data: InsertRegressionBenchmarkRun): Promise<RegressionBenchmarkRun>;
  getRegressionBenchmarkRun(id: number): Promise<RegressionBenchmarkRun | undefined>;
  listRegressionBenchmarkRuns(limit?: number): Promise<RegressionBenchmarkRun[]>;
  updateRegressionBenchmarkRun(id: number, updates: Partial<RegressionBenchmarkRun>): Promise<RegressionBenchmarkRun>;

  createBenchmarkCaseResult(data: InsertBenchmarkCaseResult): Promise<BenchmarkCaseResult>;
  getBenchmarkCaseResultsByRun(benchmarkRunId: number): Promise<BenchmarkCaseResult[]>;

  createBenchmarkFamilyResult(data: InsertBenchmarkFamilyResult): Promise<BenchmarkFamilyResult>;
  getBenchmarkFamilyResultsByRun(benchmarkRunId: number): Promise<BenchmarkFamilyResult[]>;

  createPatchImpactReport(data: InsertPatchImpactReport): Promise<PatchImpactReport>;
  getPatchImpactReport(id: number): Promise<PatchImpactReport | undefined>;
  getPatchImpactReportByRun(benchmarkRunId: number): Promise<PatchImpactReport | undefined>;
  listPatchImpactReports(limit?: number): Promise<PatchImpactReport[]>;

  createFailurePromotionRecord(data: InsertFailurePromotionRecord): Promise<FailurePromotionRecord>;
  getFailurePromotionRecordBySignature(signature: string): Promise<FailurePromotionRecord | undefined>;
  listFailurePromotionRecords(limit?: number): Promise<FailurePromotionRecord[]>;

  createLongitudinalBenchmarkMetric(data: InsertLongitudinalBenchmarkMetric): Promise<LongitudinalBenchmarkMetric>;
  getLongitudinalMetricsByFamily(familyKey: string, lastN?: number): Promise<LongitudinalBenchmarkMetric[]>;
  getLongitudinalMetricsByRun(benchmarkRunId: number): Promise<LongitudinalBenchmarkMetric[]>;

  // Aliases used by gate/promoter/tracker
  listBenchmarkFamilies(): Promise<BenchmarkFamily[]>;
  listBenchmarkCaseItemsByFamily(familyId: number): Promise<BenchmarkCaseItem[]>;
  listBenchmarkCaseResultsByRunAndFamily(runId: number, familyKey: string): Promise<BenchmarkCaseResult[]>;
  getLastCompletedBenchmarkRunForFamily(familyKey: string, excludeRunId: number): Promise<RegressionBenchmarkRun | null>;
  getBenchmarkFamilyResultByRunAndFamily(runId: number, familyKey: string): Promise<BenchmarkFamilyResult | null>;
  getAllBenchmarkFamilyResultsByFamilyKey(familyKey: string): Promise<BenchmarkFamilyResult[]>;
  getAllBenchmarkCaseResultsByFamilyKey(familyKey: string): Promise<BenchmarkCaseResult[]>;
  completeBenchmarkRun(runId: number, updates: { testedFamilyKeys: string[]; deploymentRecommendation: string }): Promise<void>;
  updatePatchImpactReportRecommendation(reportId: number, recommendation: string): Promise<void>;
  findFailurePromotionRecordBySignature(signature: string): Promise<FailurePromotionRecord | null>;
  findBenchmarkCaseByKey(caseKey: string): Promise<BenchmarkCaseItem | null>;

  // ── System Evolution Layer (#651–#654) ───────────────────────────────────
  createAutoBenchmarkCase(data: import("@shared/schema").InsertAutoBenchmarkCase): Promise<import("@shared/schema").AutoBenchmarkCase>;
  getAutoBenchmarkCases(filters?: { terminalClass?: string; routeType?: string; since?: Date; until?: Date; limit?: number }): Promise<import("@shared/schema").AutoBenchmarkCase[]>;
  getAutoBenchmarkCaseBySession(sessionId: number): Promise<import("@shared/schema").AutoBenchmarkCase | undefined>;

  upsertAnomalyCluster(clusterKey: string, sessionId: number, routeType: string | null, initialCount?: number): Promise<import("@shared/schema").AnomalyCluster>;
  getAnomalyCluster(clusterKey: string): Promise<import("@shared/schema").AnomalyCluster | undefined>;
  getAnomalyClusters(minOccurrences?: number, filters?: { routeType?: string; since?: Date; until?: Date; clusterKeyPrefix?: string }): Promise<import("@shared/schema").AnomalyCluster[]>;

  getAnomalyClusterStaging(clusterKey: string): Promise<import("@shared/schema").AnomalyClusterStaging | undefined>;
  upsertAnomalyClusterStaging(clusterKey: string, sessionId: number, routeType: string | null): Promise<import("@shared/schema").AnomalyClusterStaging>;
  deleteAnomalyClusterStaging(clusterKey: string): Promise<void>;
  promoteAnomalyClusterFromStaging(clusterKey: string, sampleSessionIds: number[], affectedRoutes: string[]): Promise<import("@shared/schema").AnomalyCluster>;

  upsertSessionReplay(data: import("@shared/schema").InsertSessionReplay): Promise<import("@shared/schema").SessionReplay>;
  getSessionReplay(sessionId: number): Promise<import("@shared/schema").SessionReplay | undefined>;

  upsertValidationCampaign(data: import("@shared/schema").InsertValidationCampaign): Promise<import("@shared/schema").ValidationCampaign>;
  getValidationCampaign(campaignId: string): Promise<import("@shared/schema").ValidationCampaign | undefined>;
  listValidationCampaigns(limit?: number): Promise<import("@shared/schema").ValidationCampaign[]>;
  upsertValidationArtifact(data: import("@shared/schema").InsertValidationArtifact): Promise<import("@shared/schema").ValidationArtifact>;
  getValidationSuiteHash(suiteId: string, suiteVersion: string): Promise<import("@shared/schema").ValidationSuiteHash | undefined>;
  recordValidationSuiteHash(data: import("@shared/schema").InsertValidationSuiteHash): Promise<import("@shared/schema").ValidationSuiteHash>;
  getValidationArtifact(campaignId: string, promptId: string): Promise<import("@shared/schema").ValidationArtifact | undefined>;
  listValidationArtifacts(campaignId: string): Promise<import("@shared/schema").ValidationArtifact[]>;

  // Task #966 — Falsifiability tracking & accuracy ledger.
  createFalsifiabilityRecord(
    data: import("@shared/schema").InsertFalsifiabilityRecord,
  ): Promise<import("@shared/schema").FalsifiabilityRecord | undefined>;
  findPendingFalsifiabilityRecords(
    now: Date,
    limit: number,
    unparseableGraceMs?: number,
  ): Promise<import("@shared/schema").FalsifiabilityRecord[]>;
  updateFalsifiabilityRecordStatus(
    id: number,
    status: import("@shared/schema").FalsifiabilityRecordStatus,
    notes: string,
    evaluatedAt: Date,
  ): Promise<void>;
  aggregateFalsifiabilityStats(): Promise<{
    totalTracked: number;
    pendingCount: number;
    heldCount: number;
    falsifiedCount: number;
    inconclusiveCount: number;
  }>;
  listFalsifiabilityRecordsByRun(
    runId: number,
  ): Promise<import("@shared/schema").FalsifiabilityRecord[]>;

  // Task #967 — Adaptive Decision Calibration profiles.
  getDecisionCalibrationProfile(
    contextKey: string,
  ): Promise<import("@shared/schema").DecisionCalibrationProfile | undefined>;
  /** Returns true when the profile for `contextKey` has at least
   *  `minSamples` resolved runs — the contract's "enough data" gate
   *  from Task #967. Returns false when the profile is missing or
   *  below the threshold. */
  hasSufficientCalibrationData(
    contextKey: string,
    minSamples: number,
  ): Promise<boolean>;
  /**
   * Atomic, idempotent profile update for a single resolved falsifiability
   * record. Returns false when the record was already processed (no-op).
   * Returns true when this call folded the record into the profile.
   * Wraps the ledger insert + the profile upsert in a single transaction.
   */
  applyResolvedFalsifiabilityToCalibration(
    falsifiabilityRecordId: number,
    contextKey: string,
    resolvedStatus: import("@shared/schema").FalsifiabilityRecordStatus,
    computeNext: (
      prior: import("@shared/schema").DecisionCalibrationProfile | undefined,
    ) => import("@shared/schema").InsertDecisionCalibrationProfile,
  ): Promise<{ applied: boolean; profile?: import("@shared/schema").DecisionCalibrationProfile }>;

  // Patent Change Log
  createPatentChangeLog(data: import("@shared/schema").InsertPatentChangeLog): Promise<import("@shared/schema").PatentChangeLog>;
  getPatentChangeLogs(): Promise<import("@shared/schema").PatentChangeLog[]>;
  getPatentChangeLog(id: number): Promise<import("@shared/schema").PatentChangeLog | undefined>;
  updatePatentChangeLog(id: number, updates: Partial<import("@shared/schema").PatentChangeLog>): Promise<import("@shared/schema").PatentChangeLog>;
  deletePatentChangeLog(id: number): Promise<void>;

  // ── Post-Deploy Benchmark Runs ─────────────────────────────────────────────
  createPostDeployBenchmarkRun(data: InsertPostDeployBenchmarkRun): Promise<PostDeployBenchmarkRun>;
  getLatestPostDeployBenchmarkRun(): Promise<PostDeployBenchmarkRun | undefined>;
  listPostDeployBenchmarkRuns(limit?: number): Promise<PostDeployBenchmarkRun[]>;
  updatePostDeployBenchmarkRun(id: number, updates: Partial<PostDeployBenchmarkRun>): Promise<PostDeployBenchmarkRun>;
  getPostDeployBenchmarkRunByCommitSha(commitSha: string): Promise<PostDeployBenchmarkRun | undefined>;

  // ── Task #2359: Route execution generation fence ───────────────────────────
  /**
   * Atomically increments sessions.route_execution_generation by 1 using a
   * CAS UPDATE … RETURNING.  Returns the NEW generation value.  Called once
   * per hard-restart reroute, before any replacement-route work is dispatched.
   * Throws on DB failure — the caller must abort the restart and withhold.
   */
  atomicIncrementRouteExecutionGeneration(sessionId: number): Promise<{ newGeneration: number }>;

  /**
   * Returns the current route_execution_generation for a session.
   * Used by phase-persistence sites to capture a generation snapshot before
   * the LLM call and compare after, discarding stale writes on mismatch.
   */
  getRouteExecutionGeneration(sessionId: number): Promise<number>;

  /**
   * Idempotent prerequisite proxy insert backed by the DB-level UNIQUE
   * constraint on (session_id, action, route_execution_generation, prerequisite_phase_id).
   * Uses ON CONFLICT DO NOTHING — a duplicate emit returns { inserted: false }
   * without error.  Also writes the proxy as an audit_logs row (action =
   * "phase_skipped_pre_governor") so the SATISFIED_PREREQ_ACTIONS scanner in
   * phase-controller can see it.
   *
   * Failure modes:
   *   - DB error on the proxy table write   → throws; caller MUST withhold the session
   *   - DB error on the audit_logs mirror  → logged internally; proxy row still committed
   */
  ensurePhasePrerequisiteProxy(params: {
    sessionId: number;
    phaseId: string;
    restartGeneration: number;
    substitutePhase: string;
  }): Promise<{ inserted: boolean }>;

  /**
   * Atomically increments sessions.route_execution_generation by 1 AND updates
   * sessions.phase_route to newRoute — both writes committed in one DB transaction.
   * This replaces the separate updateSessionPhaseRoute + atomicIncrementRouteExecutionGeneration
   * pair that previously had a TOCTOU window between the route write and the generation
   * stamp.  Callers that previously used both methods in sequence must switch to this
   * combined method.  Throws on DB failure — the caller must abort the restart and withhold.
   */
  atomicIncrementGenerationAndUpdateRoute(
    sessionId: number,
    newRoute: string[],
    expectedGeneration?: number,
  ): Promise<{ newGeneration: number }>;

  /**
   * Returns true when sessions.route_execution_generation equals capturedGeneration.
   * Phase persistence sites call this BEFORE writing their phase_passed row;
   * a false return means the session has been restarted since this phase began
   * and the result must be discarded (emitting a stale_generation_result_discarded
   * audit event instead).
   */
  checkRouteExecutionGeneration(sessionId: number, capturedGeneration: number): Promise<boolean>;

  /**
   * Atomically checks sessions.route_execution_generation === capturedGeneration
   * AND inserts an audit_logs row in a single CTE SQL statement, eliminating the
   * TOCTOU window between a separate checkRouteExecutionGeneration read and a
   * subsequent createAuditLog write.
   *
   * Returns { written: true }  — generation matched, row inserted.
   * Returns { written: false } — generation mismatch (hard-restart occurred); caller
   *   MUST emit stale_generation_result_discarded and discard the result.
   *
   * Phase persistence sites MUST use this for phase_passed writes whenever a
   * capturedGeneration is available, replacing the TOCTOU-prone
   * checkRouteExecutionGeneration + createAuditLog two-step.
   */
  createAuditLogIfGenerationMatches(
    sessionId: number,
    capturedGeneration: number,
    log: Pick<AuditLog, "action"> & Partial<Omit<AuditLog, "id" | "createdAt" | "sessionId">>,
    includeFinalizationStatuses?: boolean,
  ): Promise<{ written: boolean }>;

  // Task #2392: Durable publication record store.
  // These three methods replace the in-memory Map in
  // server/lib/runtime/publication.ts so publication records survive process
  // restarts and can be queried for audit and provenance purposes.

  /**
   * Inserts a new active publication record for the session.
   * Throws when the DB unique constraint is violated (session already has an
   * active record or the same publication_version already exists).
   */
  createPublicationRecord(data: InsertPublicationRecord): Promise<PublicationRecord>;

  /**
   * Returns the single active publication record for the session, or null when
   * no publication has been written yet.
   */
  getActivePublicationRecord(sessionId: number): Promise<PublicationRecord | null>;

  /**
   * Marks the active publication record for the session as inactive (is_active = false).
   * No-op when there is no active record.  Used when a corrected version is being issued.
   */
  deactivatePublicationRecord(sessionId: number): Promise<void>;

  // Task #2468: Replay-safe PayPal capture persistence.

  /**
   * Insert a new capture-attempt row. The idempotency_key unique constraint enforces
   * that the same logical charge (orgId + chargeRef + amountCents) is never double-inserted.
   * Returns undefined when the row already exists (ON CONFLICT DO NOTHING).
   */
  createPaypalCaptureAttempt(data: InsertPaypalCaptureAttempt): Promise<PaypalCaptureAttempt | undefined>;

  /**
   * Partial update for a capture-attempt row (status, paypalOrderId, paypalCaptureId,
   * attemptCount, nextRetryAt, lastErrorClass, providerResponseId). Always refreshes updatedAt.
   */
  updatePaypalCaptureAttempt(id: number, updates: Partial<PaypalCaptureAttempt>): Promise<PaypalCaptureAttempt>;

  /**
   * Look up a capture-attempt row by its idempotency key — used to detect an already-succeeded
   * charge before retrying so we never send a duplicate PayPal request.
   */
  getPaypalCaptureAttemptByIdempotencyKey(key: string): Promise<PaypalCaptureAttempt | undefined>;

  /**
   * Query all rows where status = 'failed_retryable' AND next_retry_at <= NOW(),
   * ordered by next_retry_at ASC. Used by the retry worker.
   */
  getRetryablePaypalCaptureAttempts(limit?: number): Promise<PaypalCaptureAttempt[]>;
  getAdminPaypalCaptureAttempts(status?: string, limit?: number): Promise<PaypalCaptureAttempt[]>;
  countPaypalCaptureAttemptsByStatus(status: string): Promise<number>;
  quarantineUnverifiablePaypalCaptureAttempts(limit?: number): Promise<number>;
  resetPaypalCaptureAttemptToRetryable(id: number): Promise<PaypalCaptureAttempt>;
}

export type TransactionDB = Parameters<Parameters<typeof db.transaction>[0]>[0];

export class DatabaseStorage implements IStorage {
  async runWithRecoveryWriteFence<T>(
    sessionId: number,
    generation: number,
    operation: () => Promise<T>,
  ): Promise<T> {
    return recoveryWriteFence.run({ sessionId, generation }, operation);
  }

  private recoveryFenceFor(sessionId: number): number | undefined {
    const fence = recoveryWriteFence.getStore();
    return fence?.sessionId === sessionId ? fence.generation : undefined;
  }

  private sessionLocks = new Set<number>();

  async tryAcquireSessionLock(sessionId: number): Promise<boolean> {
    if (this.sessionLocks.has(sessionId)) {
      return false;
    }
    this.sessionLocks.add(sessionId);
    return true;
  }

  async releaseSessionLock(sessionId: number): Promise<void> {
    this.sessionLocks.delete(sessionId);
  }

  async forceReleaseAllSessionLocks(): Promise<void> {
    this.sessionLocks.clear();
  }

  async runPhase9BTransaction(
    sessionId: number,
    writeFn: (tx: TransactionDB) => Promise<void>
  ): Promise<void> {
    await db.transaction(async (tx) => {
      await tx.delete(evidenceQuarantine).where(eq(evidenceQuarantine.sessionId, sessionId));
      await tx.delete(claimWeightAdjustments).where(eq(claimWeightAdjustments.sessionId, sessionId));
      await tx.delete(evidenceDecisionOutcomes).where(eq(evidenceDecisionOutcomes.sessionId, sessionId));
      await tx.delete(evidenceConflicts).where(eq(evidenceConflicts.sessionId, sessionId));
      await tx.delete(broadTermDefinitions).where(eq(broadTermDefinitions.sessionId, sessionId));
      await tx.delete(credibilityDimensionScores).where(eq(credibilityDimensionScores.sessionId, sessionId));
      await tx.delete(evidenceClaims).where(eq(evidenceClaims.sessionId, sessionId));
      await tx.delete(evidenceItems).where(eq(evidenceItems.sessionId, sessionId));
      await writeFn(tx);
    });
  }

  async getProtocols(): Promise<Protocol[]> {
    return await db.select().from(protocols).orderBy(desc(protocols.createdAt));
  }

  async getProtocol(id: number): Promise<Protocol | undefined> {
    const [protocol] = await db.select().from(protocols).where(eq(protocols.id, id));
    return protocol;
  }

  async createProtocol(protocol: InsertProtocol): Promise<Protocol> {
    const [created] = await db.insert(protocols).values(protocol).returning();
    return created;
  }

  async updateProtocol(id: number, protocol: InsertProtocol): Promise<Protocol> {
    const [updated] = await db.update(protocols)
      .set({ ...protocol })
      .where(eq(protocols.id, id))
      .returning();
    return updated;
  }

  async getSessions(): Promise<Session[]> {
    return await db.select().from(sessions).orderBy(desc(sessions.createdAt));
  }

  async getRecentSessions(limit: number): Promise<Session[]> {
    return await db.select().from(sessions)
      .orderBy(desc(sessions.updatedAt))
      .limit(Math.max(1, Math.min(limit, 500)));
  }

  async getActiveInProgressSessions(): Promise<Session[]> {
    return await db.select().from(sessions)
      .where(sql`${sessions.status} IN ('in_progress', 'running')`);
  }

  async getSessionsByStatuses(statuses: string[], limit?: number): Promise<Session[]> {
    if (statuses.length === 0) return [];
    return retryQuery(
      async () =>
        db.select().from(sessions)
          .where(sql`${sessions.status} IN (${sql.join(statuses.map(s => sql`${s}`), sql`, `)})`)
          .limit(limit ?? 200),
      3,
      `getSessionsByStatuses(${statuses.join(",")})`,
    );
  }

  async getSession(id: number): Promise<Session | undefined> {
    return retryQuery(async () => {
      const [session] = await db.select().from(sessions).where(eq(sessions.id, id));
      return session;
    }, 3, `getSession(${id})`);
  }

  async createSession(session: InsertSession & { executionMode?: string; displayMode?: string }): Promise<Session> {
    // Task #751: assign verificationId atomically at insert time so sessions are
    // never publicly addressable without a verifiable ID. Replaces the boot-time
    // backfill that ran every restart in server/index.ts.
    const verificationId = randomBytes(16).toString("hex"); // 32-char hex
    const created = await db.transaction(async (tx) => {
      if (session.publicRunClaimId) {
        const ownerLock = await tx.execute(sql`
          SELECT id FROM user_sessions WHERE id = ${session.userSessionId} FOR UPDATE
        `);
        if (ownerLock.rows.length !== 1) {
          throw new Error(`[PUBLIC_RUN_SESSION_OWNER_INVALID] claim=${session.publicRunClaimId}`);
        }
        const claimResult = await tx.execute(sql`
          SELECT d.user_session_id, d.status, d.expected_session_count,
                 d.binding_complete,
                 (SELECT count(*)::int FROM sessions s WHERE s.public_run_claim_id = d.claim_id) AS member_count
          FROM public_run_debits d
          WHERE d.claim_id = ${session.publicRunClaimId}
          FOR UPDATE
        `);
        const claim = claimResult.rows[0] as {
          user_session_id: number;
          status: string;
          expected_session_count: number | null;
          binding_complete: boolean;
          member_count: number;
        } | undefined;
        const expected = Number(claim?.expected_session_count);
        const isGroupShape = expected > 1 && typeof session.comparisonGroupId === "string" && session.comparisonGroupId.length > 0;
        const isSingleShape = expected === 1 && session.comparisonGroupId == null;
        if (
          !claim
          || claim.status !== "claimed"
          || claim.binding_complete
          || Number(claim.user_session_id) !== Number(session.userSessionId)
          || !Number.isSafeInteger(expected)
          || Number(claim.member_count) >= expected
          || (!isGroupShape && !isSingleShape)
        ) {
          throw new Error(`[PUBLIC_RUN_SESSION_CLAIM_INVALID] claim=${session.publicRunClaimId}`);
        }
      }
      const [inserted] = await tx.insert(sessions).values({
        ...session,
        status: "in_progress",
        currentPhaseIndex: 0,
        executionMode: session.executionMode || "user",
        executionVersion: session.executionVersion || "governor-v1",
        protocolVersion: session.protocolVersion || "1.1",
        verificationId,
      }).returning();
      return inserted;
    });
    db.insert(auditLogs).values({
      sessionId: created.id,
      action: "session_created",
      details: { sessionId: created.id, timestamp: new Date().toISOString() },
    }).catch(err => console.error(`[audit] Failed to write session_created for session ${created.id}:`, err));
    db.insert(auditLogs).values({
      sessionId: created.id,
      action: "session_shielded_mode",
      details: { shielded: true, mode: "deep-shield", timestamp: new Date().toISOString() },
    }).catch(err => console.error(`[audit] Failed to write session_shielded_mode for session ${created.id}:`, err));
    return created;
  }

  async createSessionWithAuditLogs(
    session: InsertSession & { executionMode?: string; displayMode?: string },
    inputAudit: { prompt: string; details: Record<string, unknown> },
    routeAudit: { details: Record<string, unknown> },
  ): Promise<Session> {
    return await db.transaction(async (tx) => {
      if (session.publicRunClaimId) {
        const ownerLock = await tx.execute(sql`
          SELECT id FROM user_sessions WHERE id = ${session.userSessionId} FOR UPDATE
        `);
        if (ownerLock.rows.length !== 1) {
          throw new Error(`[PUBLIC_RUN_SESSION_OWNER_INVALID] claim=${session.publicRunClaimId}`);
        }
        const claimResult = await tx.execute(sql`
          SELECT d.user_session_id, d.status, d.expected_session_count,
                 d.binding_complete,
                 (SELECT count(*)::int FROM sessions s WHERE s.public_run_claim_id = d.claim_id) AS member_count
          FROM public_run_debits d
          WHERE d.claim_id = ${session.publicRunClaimId}
          FOR UPDATE
        `);
        const claim = claimResult.rows[0] as {
          user_session_id: number;
          status: string;
          expected_session_count: number | null;
          binding_complete: boolean;
          member_count: number;
        } | undefined;
        const expected = Number(claim?.expected_session_count);
        const isGroupShape = expected > 1 && typeof session.comparisonGroupId === "string" && session.comparisonGroupId.length > 0;
        const isSingleShape = expected === 1 && session.comparisonGroupId == null;
        if (
          !claim
          || claim.status !== "claimed"
          || claim.binding_complete
          || Number(claim.user_session_id) !== Number(session.userSessionId)
          || !Number.isSafeInteger(expected)
          || Number(claim.member_count) >= expected
          || (!isGroupShape && !isSingleShape)
        ) {
          throw new Error(`[PUBLIC_RUN_SESSION_CLAIM_INVALID] claim=${session.publicRunClaimId}`);
        }
      }
      const canonicalPrompt = inputAudit.prompt.slice(0, 100_000);
      const canonicalPromptSha256 = createHash("sha256")
        .update(canonicalPrompt, "utf8")
        .digest("hex");
      // Task #751: atomic verificationId + has_user_input flag set inside the
      // same transaction as the session_input audit row.
      const verificationId = randomBytes(16).toString("hex");
      const [created] = await tx.insert(sessions).values({
        ...session,
        status: "in_progress",
        currentPhaseIndex: 0,
        executionMode: session.executionMode || "user",
        executionVersion: session.executionVersion || "governor-v1",
        protocolVersion: session.protocolVersion || "1.1",
        verificationId,
        hasUserInput: true,
      }).returning();

      await tx.insert(auditLogs).values({
        sessionId: created.id,
        action: "session_shielded_mode",
        details: { shielded: true, mode: "deep-shield", timestamp: new Date().toISOString() },
      });

      await tx.insert(auditLogs).values({
        sessionId: created.id,
        action: "session_input",
        prompt: canonicalPrompt,
        details: inputAudit.details,
      });

      await tx.insert(sessionInputs).values({
        sessionId: created.id,
        inputText: canonicalPrompt,
        inputSha256: canonicalPromptSha256,
        receiptVersion: "session-input-v1",
      });

      await tx.insert(auditLogs).values({
        sessionId: created.id,
        action: "route_selection",
        details: routeAudit.details,
      });

      return created;
    });
  }

  // Task #2319: extracted from updateSessionStatus()'s production terminal-write
  // refusal branch so the fix (no fabricated success object; real row + durable
  // audit record) can be exercised directly by tests. Not part of IStorage;
  // callers must go through updateSessionStatus().
  private async assertCpaDirectTerminalWriteAllowed(
    sessionId: number,
    writerPath: string,
  ): Promise<void> {
    if (!__ff.canonicalPublicationAuthorityV1) return;
    const [row] = await db
      .select({ adaptiveIntelligence: sessions.adaptiveIntelligence })
      .from(sessions)
      .where(eq(sessions.id, sessionId));
    const ai =
      row?.adaptiveIntelligence && typeof row.adaptiveIntelligence === "object"
        ? row.adaptiveIntelligence as AdaptiveIntelligenceShape
        : {};
    const compatibility =
      ai.canonicalPublicationCompatibility === "legacy_or_resumed_session" ||
      ai.cpaCompatibilityPath === "legacy_or_resumed_session";
    if (compatibility) return;
    throw new Error(
      `[CPA-V1][storage] blocked legacy direct terminal writer '${writerPath}' ` +
      `for new-session ${sessionId}. Route through decideCanonicalPublication ` +
      `and persistCanonicalPublicationDecision, or explicitly mark the session ` +
      `canonicalPublicationCompatibility='legacy_or_resumed_session'.`,
    );
  }

  private async handleRejectedTerminalWrite(id: number, status: string): Promise<Session> {
    // The write is refused, but the caller must see the session's REAL
    // current row — not a fabricated object shaped like the rejected target
    // status. Previously this returned `{ id, status } as any`, which made
    // any caller that trusts the returned status believe the session
    // actually reached `status` even though nothing was written to the DB.
    // Also persist a durable, queryable audit record (distinct from the
    // console.error in the caller) so this should-never-fire path is
    // actually monitorable in production, not just visible in transient logs.
    try {
      await this.createAuditLog({
        sessionId: id,
        action: "terminal_write_rejected",
        details: {
          task: 2319,
          attemptedStatus: status,
          reason:
            "updateSessionStatus() called with a terminal status outside the canonical V2 terminal writer " +
            "(writeCanonicalTerminalStatus → persistTerminalTruthAtomic). Write refused; DB unchanged.",
        },
      });
    } catch (err: unknown) {
      console.warn(
        `[STORAGE-GUARD] Failed to persist terminal_write_rejected audit log for session ${id}:`,
        err instanceof Error ? err.message : String(err),
      );
    }
    // MONITORING: this path should never fire in a healthy production deployment.
    // If it does, a concurrent ensureCanonicalTerminalClosure call will close the session.
    const [realCurrent] = await db.select().from(sessions).where(eq(sessions.id, id));
    if (!realCurrent) {
      throw new Error(
        `[STORAGE-GUARD] Session ${id} not found while refusing rejected terminal write (attempted status '${status}')`,
      );
    }
    return realCurrent;
  }

  async updateSessionStatus(
    id: number,
    status: string,
    phaseIndex?: number,
    adminOverride: boolean = false,
    expectedStatus?: string,
  ): Promise<Session> {
    const recoveryGeneration = this.recoveryFenceFor(id);
    // P0 single-writer boundary: this generic mutator is non-terminal only.
    // There is deliberately no adminOverride escape hatch. Migrations repair
    // historical rows with migration SQL; live terminal state always commits
    // through persistTerminalTruthAtomic with a durable decision/body receipt.
    if (TERMINAL_GUARD_STATUS_SET.has(status as never) || status === "degraded") {
      const message =
        `[STORAGE-GUARD][P0] updateSessionStatus(${id}) cannot write terminal or noncanonical ` +
        `status '${status}'. Use persistTerminalTruthAtomic via the canonical terminal outcome.`;
      await this.createAuditLog({
        sessionId: id,
        action: "terminal_write_rejected",
        details: { writer: "updateSessionStatus", attemptedStatus: status, adminOverride },
      }).catch(() => {});
      throw new Error(message);
    }

    return retryQuery(async () => {
      const [current] = await db.select().from(sessions).where(eq(sessions.id, id));
      if (!current) throw new Error(`Session ${id} not found during status update`);
      if (expectedStatus && current.status !== expectedStatus) {
        throw new SessionStatusUpdateConflict(current);
      }
      if (TERMINAL_GUARD_STATUS_SET.has(current.status as never)) {
        throw new Error(
          `[STORAGE-GUARD][P0] terminal session ${id} cannot be reopened through updateSessionStatus`,
        );
      }
      if (!adminOverride) {
        const transition = isLegalSessionTransition(current.status, status);
        if (!transition.legal) {
          throw new Error(
            `[CANONICAL-STATE-MACHINE][updateSessionStatus(${id})] illegal transition: ${transition.reason}`,
          );
        }
      }

      const where = expectedStatus
        ? and(
            eq(sessions.id, id),
            eq(sessions.status, expectedStatus),
            ...(recoveryGeneration !== undefined
              ? [eq(sessions.routeExecutionGeneration, recoveryGeneration)]
              : []),
          )
        : and(
            eq(sessions.id, id),
            sql`${sessions.status} NOT IN (${PROTECTED_TERMINAL_SQL_LIST})`,
            ...(recoveryGeneration !== undefined
              ? [eq(sessions.routeExecutionGeneration, recoveryGeneration)]
              : []),
          );
      const [updated] = await db
        .update(sessions)
        .set({
          status,
          updatedAt: new Date(),
          ...(phaseIndex !== undefined ? { currentPhaseIndex: phaseIndex } : {}),
        })
        .where(where)
        .returning();
      if (!updated) {
        if (recoveryGeneration !== undefined) {
          const [observedFence] = await db.select().from(sessions).where(eq(sessions.id, id));
          if ((observedFence?.routeExecutionGeneration ?? null) !== recoveryGeneration) {
            throw new SessionExecutionFenceLostError(id, recoveryGeneration, "storage.updateSessionStatus");
          }
        }
        const [observed] = await db.select().from(sessions).where(eq(sessions.id, id));
        if (observed) {
          throw new SessionStatusUpdateConflict(observed);
        }
        throw new Error(`Session ${id} not found during status update commit`);
      }
      try {
        const { publishSessionChange } = await import("./lib/runtime/session-events");
        publishSessionChange(updated.id, updated.status, updated.currentPhaseIndex);
      } catch (error: unknown) {
        console.warn(
          "[STORAGE] publish observability write failed (non-fatal):",
          error instanceof Error ? error.message : String(error),
        );
      }
      return updated;
    }, 3, `updateSessionStatus(${id}, ${status})`);
  }

  // Task #751: structured-result variant. Currently focuses on the protected
  // terminal-state guard so the ghost watchdog can stop retrying when a status
  // flip is rejected (instead of treating the silently-returned current row as
  // a successful write and looping every minute).
  async tryUpdateSessionStatus(
    id: number,
    status: string,
    phaseIndex?: number,
    expectedStatus?: string,
  ): Promise<{ updated: boolean; session: Session; reason?: string }> {
    const [current] = await db.select().from(sessions).where(eq(sessions.id, id));
    if (!current) {
      throw new Error(`Session ${id} not found during tryUpdateSessionStatus`);
    }
    // Source of truth: server/lib/runtime/status-taxonomy.ts — Tasks #1639, #1645.
    // PROTECTED_TERMINAL_STATUS_SET covers: completed, failed, hardlocked,
    // hardlocked_reviewable, knowledge_gap.
    // completed_with_errors is intentionally excluded from the protected set
    // (may be overwritten by failed) but is guarded here explicitly.
    // "degraded" is NOT a canonical session.status — it is an outputStatus/finalStatus
    // value only. Retained as a defensive catch for pre-v2 data anomalies.
    const isProtected =
      PROTECTED_TERMINAL_STATUS_SET.has(current.status as any) ||
      current.status === "completed_with_errors" ||
      current.status === "degraded"; // legacy anomaly guard — see Task #1645
    if (isProtected) {
      return { updated: false, session: current, reason: "protected_terminal" };
    }
    try {
      const updated = await this.updateSessionStatus(id, status, phaseIndex, false, expectedStatus);
      return { updated: true, session: updated };
    } catch (error: unknown) {
      if (error instanceof SessionStatusUpdateConflict) {
        return {
          updated: false,
          session: error.observedSession,
          reason: expectedStatus ? "expected_status_mismatch" : "guard_blocked",
        };
      }
      throw error;
    }
  }

  async claimInterruptedRecovery(
    sessionId: number,
    claim: InterruptedRecoveryClaim,
  ): Promise<InterruptedRecoveryClaimResult> {
    try {
      return await db.transaction(async (tx): Promise<InterruptedRecoveryClaimResult> => {
        // The lock is essential: a status-only CAS cannot protect reset writes
        // which occur after it.  Keep the parked row untouched on every error.
        await tx.execute(sql`SELECT id FROM sessions WHERE id = ${sessionId} FOR UPDATE`);
        const [current] = await tx.select().from(sessions).where(eq(sessions.id, sessionId));
        if (!current || current.status !== "interrupted") {
          return { claimed: false, reason: "not_interrupted" };
        }
        if ((current.routeExecutionGeneration ?? 0) !== claim.expectedGeneration) {
          return { claimed: false, reason: "generation_changed" };
        }

        const restartFresh = claim.mode === "restart_fresh";
        const oldGeneration = current.routeExecutionGeneration ?? 0;
        // A parked interrupted execution may still have an old process
        // unwinding after its heartbeat was lost.  Resume is therefore a new
        // worker ownership epoch too, not just restart_fresh.  Keeping the
        // generation on resume would allow that old worker to pass every
        // generation-qualified write fence after the new worker is launched.
        //
        // Trusted checkpoints are immutable evidence and are deliberately
        // retained below; only authority to mutate the live execution moves to
        // the new generation.
        const newGeneration = oldGeneration + 1;
        const cleanedAdaptiveIntelligence = (() => {
          if (!claim.clearPartialSynthesis || restartFresh) return undefined;
          const next = { ...((current.adaptiveIntelligence ?? {}) as Record<string, unknown>) };
          delete next.synthesizedOutput;
          delete next.publicDecisionOutput;
          return next;
        })();
        const [updated] = await tx.update(sessions)
          .set({
            status: "in_progress",
            currentPhaseIndex: claim.resumePhaseIndex,
            // A fresh generation must not retain any mutable routing/checkpoint
            // cursor. Immutable phase/repair receipts remain generation-scoped.
            ...(restartFresh ? {
              phaseRoute: [],
              adaptiveIntelligence: {},
              executionVersion: claim.executionVersion ?? current.executionVersion,
              protocolVersion: claim.protocolVersion ?? current.protocolVersion,
            } : {}),
            ...(cleanedAdaptiveIntelligence ? { adaptiveIntelligence: cleanedAdaptiveIntelligence } : {}),
            // Always advance ownership, including normal resume. See above.
            routeExecutionGeneration: newGeneration,
            updatedAt: new Date(),
          })
          .where(and(
            eq(sessions.id, sessionId),
            eq(sessions.status, "interrupted"),
            eq(sessions.routeExecutionGeneration, oldGeneration),
          ))
          .returning();
        if (!updated) return { claimed: false, reason: "generation_changed" };

        // This receipt is written in the same transaction as the transition,
        // rather than as best-effort audit provenance after a loop is launched.
        await tx.insert(auditLogs).values({
          sessionId,
          action: "interrupted_recovery_claimed",
          details: {
            mode: claim.mode,
            reason: claim.reason,
            oldGeneration,
            newGeneration,
            checkpointDisposition: restartFresh ? "discard_generation_scoped_state" : "preserve_trusted_checkpoints",
            liveness: claim.liveness,
            checkpoint: claim.checkpoint,
          },
        });
        return { claimed: true, session: updated, oldGeneration, newGeneration };
      });
    } catch (error) {
      console.error(`[STORAGE] interrupted recovery claim failed for ${sessionId}:`, error);
      return { claimed: false, reason: "claim_error" };
    }
  }

  async recordSessionInput(sessionId: number, prompt: string, details: Record<string, unknown>): Promise<void> {
    const MAX_INPUT_CHARS = 100_000;
    let safePrompt = prompt;
    if (prompt.length > MAX_INPUT_CHARS) {
      console.warn(`[recordSessionInput] Session ${sessionId}: prompt length ${prompt.length} exceeds ${MAX_INPUT_CHARS} — truncating (defense-in-depth)`);
      safePrompt = prompt.slice(0, MAX_INPUT_CHARS);
    }
    const inputSha256 = createHash("sha256").update(safePrompt, "utf8").digest("hex");
    await db.transaction(async (tx) => {
      await tx.insert(sessionInputs).values({
        sessionId,
        inputText: safePrompt,
        inputSha256,
        receiptVersion: "session-input-v1",
      }).onConflictDoNothing({ target: sessionInputs.sessionId });

      const [canonical] = await tx
        .select()
        .from(sessionInputs)
        .where(eq(sessionInputs.sessionId, sessionId));
      if (!canonical) {
        throw new Error(`[recordSessionInput] Session ${sessionId}: canonical input receipt missing after insert`);
      }
      if (canonical.inputSha256 !== inputSha256 || canonical.inputText !== safePrompt) {
        throw new Error(
          `[recordSessionInput] Session ${sessionId}: immutable canonical input conflict ` +
          `(existing=${canonical.inputSha256}, attempted=${inputSha256})`,
        );
      }
      await tx.update(sessions)
        .set({ hasUserInput: true, updatedAt: new Date() })
        .where(eq(sessions.id, sessionId));
      await tx.insert(auditLogs).values({
        sessionId,
        action: "session_input",
        prompt: safePrompt,
        details,
      });
    });
  }

  async getCanonicalSessionInput(sessionId: number): Promise<CanonicalSessionInputReceipt> {
    try {
      const [receipt] = await db
        .select()
        .from(sessionInputs)
        .where(eq(sessionInputs.sessionId, sessionId));
      if (!receipt) return { disposition: "missing", receiptValidated: false };
      const actualSha256 = createHash("sha256")
        .update(receipt.inputText, "utf8")
        .digest("hex");
      if (actualSha256 !== receipt.inputSha256) {
        return {
          disposition: "invalid_receipt",
          receiptValidated: false,
          reason: `input hash mismatch expected=${receipt.inputSha256} actual=${actualSha256}`,
        };
      }
      if (receipt.inputText.trim().length === 0) {
        return {
          disposition: "invalid_receipt",
          receiptValidated: false,
          reason: "canonical input is empty",
        };
      }
      return {
        disposition: "found",
        input: receipt.inputText,
        inputSha256: receipt.inputSha256,
        receiptValidated: true,
      };
    } catch (error) {
      return {
        disposition: "error",
        receiptValidated: false,
        reason: error instanceof Error ? error.message : String(error),
      };
    }
  }

  async persistNonDeliveryTerminalDecision(args: {
    sessionId: number;
    publicationState: "withheld" | "failed";
    terminalClass?: "failed" | "knowledge_gap" | "hardlocked" | "hardlocked_reviewable";
    failureReason: string | null;
    publicationReasonCode?: string;
    source: string;
    currentPhaseIndex?: number;
    standardError?: string;
    failureAuthority?: import("@shared/failure-authority").FailureAuthorityEnvelope;
  }): Promise<TerminalTruthWriteReceipt> {
    // Storage may close a non-delivery outcome for infrastructure recovery,
    // but it may never select or publish answer bytes. Positive publication
    // must pass canonical candidate arbitration and the common precommit gate.
    const exactBody = "";
    const selectedBodySha256 = createHash("sha256").update(exactBody, "utf8").digest("hex");
    const terminalClass = args.terminalClass ??
      (args.publicationState === "withheld" ? "knowledge_gap" : "failed");
    if (terminalClass === "failed" && args.publicationState !== "failed") {
      throw new Error(
        `[STORAGE-GUARD][P0] ${terminalClass} requires publicationState='failed'`,
      );
    }
    if (
      (
        terminalClass === "knowledge_gap" ||
        terminalClass === "hardlocked" ||
        terminalClass === "hardlocked_reviewable"
      ) &&
      args.publicationState !== "withheld"
    ) {
      throw new Error(
        `[STORAGE-GUARD][P0] ${terminalClass} requires publicationState='withheld'`,
      );
    }
    const tuple = terminalClass === "knowledge_gap"
      ? {
          targetStatus: "knowledge_gap",
          finalStatus: "knowledge_gap",
          outputStatus: "withheld",
          publicationReasonCode: "WITHHELD_OTHER",
          synthValidationState: "WITHHELD",
        }
      : terminalClass === "hardlocked_reviewable"
        ? {
            targetStatus: "hardlocked_reviewable",
            finalStatus: "hardlocked",
            outputStatus: "hardlocked",
            publicationReasonCode: "WITHHELD_VALIDATOR_BLOCKING",
            synthValidationState: "WITHHELD",
          }
        : terminalClass === "hardlocked"
          ? {
              targetStatus: "hardlocked",
              finalStatus: "hardlocked",
              outputStatus: "hardlocked",
              publicationReasonCode: "WITHHELD_VALIDATOR_BLOCKING",
              synthValidationState: "WITHHELD",
            }
          : {
              targetStatus: "failed",
              finalStatus: "failed",
              outputStatus: "failed",
              publicationReasonCode: "RUNTIME_FAILURE",
              synthValidationState: "FAILED",
            };
    const effectivePublicationReasonCode =
      args.publicationReasonCode ?? tuple.publicationReasonCode;
    const { failureAuthorityIdentityTuple } = await import("@shared/failure-authority");
    const authorityIdentity = failureAuthorityIdentityTuple(args.failureAuthority);
    const decisionDigest = createHash("sha256")
      .update(JSON.stringify([
        "storage-terminal-decision-v1",
        args.sessionId,
        authorityIdentity ? "failure_authority" : args.source,
        args.publicationState,
        terminalClass,
        tuple.targetStatus,
        tuple.finalStatus,
        tuple.outputStatus,
        effectivePublicationReasonCode,
        authorityIdentity ?? args.failureReason,
        selectedBodySha256,
      ]))
      .digest("hex");
    const canonicalPublicationDecisionId =
      `terminal-${args.sessionId}-${decisionDigest.slice(0, 40)}`;
    const publicBody = null;

    return this.persistTerminalTruthAtomic({
      sessionId: args.sessionId,
      publicationState: args.publicationState,
      publicationReasonCode: effectivePublicationReasonCode,
      synthValidationState: tuple.synthValidationState,
      advisoryReason: null,
      withholdReason:
        args.publicationState === "withheld" ? (args.failureReason ?? "withheld") : null,
      finalAnswer: publicBody,
      finalStatus: tuple.finalStatus,
      outputStatus: tuple.outputStatus,
      failureReason: args.failureReason,
      targetStatus: tuple.targetStatus,
      mirror: {
        publicationState: args.publicationState,
        publicationReasonCode: effectivePublicationReasonCode,
        synthValidationState: tuple.synthValidationState,
        finalPublicAnswer: publicBody,
        finalPublicAnswerSha256: selectedBodySha256,
        selectedBodySha256,
        canonicalPublicationDecisionId,
        terminalOutcome: {
          publicationState: args.publicationState,
          finalAnswer: publicBody,
          proofHash: selectedBodySha256,
        },
        publicResponse: {
          finalAnswer: publicBody,
          outputStatus: tuple.outputStatus,
        },
        ...(args.failureAuthority ? { failureAuthority: args.failureAuthority } : {}),
      },
      synthesizedOutputMode:
        "preserve_and_mark_stale",
      canonicalPublicationDecisionId,
      selectedBodySha256,
      terminalCommitSource: args.source,
      currentPhaseIndex: args.currentPhaseIndex,
      standardError: args.standardError,
    });
  }

  async appendTerminalFailureAuthoritySecondaryCause(args: {
    sessionId: number;
    expectedCanonicalPublicationDecisionId: string;
    cause: import("@shared/failure-authority").FailureAuthoritySecondaryCause;
  }): Promise<import("@shared/failure-authority").FailureAuthorityEnvelope | null> {
    const {
      appendFailureAuthoritySecondaryCause,
      projectFailureAuthorityForOwnerAdmin,
    } = await import("@shared/failure-authority");
    return db.transaction(async (tx: TransactionDB) => {
      const [locked] = await tx
        .select({
          status: sessions.status,
          terminalDecisionId: sessions.terminalDecisionId,
          adaptiveIntelligence: sessions.adaptiveIntelligence,
        })
        .from(sessions)
        .where(eq(sessions.id, args.sessionId))
        .for("update");
      if (
        !locked ||
        !PROTECTED_TERMINAL_STATUS_SET.has(locked.status as TerminalStatus) ||
        locked.terminalDecisionId !== args.expectedCanonicalPublicationDecisionId
      ) {
        return null;
      }
      const existingAi =
        locked.adaptiveIntelligence && typeof locked.adaptiveIntelligence === "object"
          ? locked.adaptiveIntelligence as AdaptiveIntelligenceShape
          : {};
      const existingAuthority = existingAi.failureAuthority;
      if (!projectFailureAuthorityForOwnerAdmin(existingAuthority)) return null;
      const appended = appendFailureAuthoritySecondaryCause(existingAuthority!, args.cause);
      await tx
        .update(sessions)
        .set({
          adaptiveIntelligence: {
            ...existingAi,
            failureAuthority: appended,
          },
        })
        .where(and(
          eq(sessions.id, args.sessionId),
          eq(sessions.terminalDecisionId, args.expectedCanonicalPublicationDecisionId),
        ));
      return appended;
    });
  }

  async atomicFinalizeSession(
    id: number,
    phaseIndex: number,
    finalPhaseRoute?: string[],
  ): Promise<{ success: boolean; session: Session; reason?: string }> {
    const [current] = await db.select().from(sessions).where(eq(sessions.id, id));
    if (!current) throw new Error(`Session ${id} not found during atomic finalization`);
    if (TERMINAL_GUARD_STATUS_SET.has(current.status as never)) {
      return {
        success: false,
        session: current,
        reason: "session already has a canonical terminal status",
      };
    }
    if (current.status !== "finalizing") {
      return {
        success: false,
        session: current,
        reason: `Session status is '${current.status}', not 'finalizing'`,
      };
    }

    const synth = current.synthesizedOutput?.trim() ? current.synthesizedOutput : null;
    if (synth) {
      return {
        success: false,
        session: current,
        reason:
          "positive finalization is not a storage decision; route through canonical publication authority",
      };
    }

    void phaseIndex;
    void finalPhaseRoute;
    const failureReason = "synthesizedOutput is NULL or empty at finalization";

    const receipt = await this.persistNonDeliveryTerminalDecision({
      sessionId: id,
      publicationState: "failed",
      failureReason,
      source: "storage.atomicFinalizeSession",
    });
    const [after] = await db.select().from(sessions).where(eq(sessions.id, id));
    if (!after) throw new Error(`Session ${id} disappeared after atomic finalization`);
    if (receipt.disposition === "conflict") {
      return {
        success: false,
        session: after,
        reason: `terminal decision conflict: ${receipt.conflictReason}`,
      };
    }
    return {
      success: true,
      session: after,
    };
  }
  // BUG-006: Atomic finalization claim gate — REGULAR PATH ONLY.
  // Claims finalization for a session that has NOT yet been claimed (finalization_claimed_at IS NULL).
  // The terminal-status guard is in the UPDATE predicate (no TOCTOU race).
  //
  // IMPORTANT: This method does NOT reclaim stale claims. Stale-claim recovery
  // is watchdog-scoped and must use reclaimStaleFinalization() — a separate method
  // with an explicit audit trail. Keeping the paths separate prevents the regular
  // finalization path from accidentally stomping a valid (non-stale) claim.
  async tryClaimFinalization(sessionId: number, claimerId: string): Promise<boolean> {
    const result = await db.execute(sql`
      UPDATE sessions
      SET finalization_claimed_at = NOW(),
          finalization_claimed_by = ${claimerId}
      WHERE id = ${sessionId}
        AND status NOT IN (
          'failed', 'completed', 'completed_with_errors',
          'knowledge_gap', 'hardlocked', 'hardlocked_reviewable'
        )
        AND finalization_claimed_at IS NULL
      RETURNING id
    `);
    const claimed = (result.rows?.length ?? 0) > 0;
    if (!claimed) {
      console.warn(
        `[BUG-006][CLAIM-DENIED] session=${sessionId}: regular claim denied — ` +
        `session is already terminal or already claimed. claimerId=${claimerId}`,
      );
    } else {
      db.insert(auditLogs).values({
        sessionId,
        action: "finalization_claimed",
        details: { claimerId, claimedAt: new Date().toISOString() },
      }).catch((e: unknown) => console.warn(
        `[BUG-006][CLAIM-AUDIT] session=${sessionId}: audit write failed:`,
        e instanceof Error ? e.message : String(e),
      ));
    }
    return claimed;
  }

  /**
   * Atomically convert an expired durable liveness lease into a watchdog-owned
   * terminalization claim. The transaction first takes an exclusive row lock.
   * Any heartbeat already holding the shared generation lock must finish before
   * that lock is granted; the following liveness SELECT then receives a fresh
   * READ COMMITTED snapshot and observes it. While the exclusive lock is held,
   * no later heartbeat can pass its generation check. This closes both sides of
   * the read→terminal-write race that killed session 43096.
   */
  async tryClaimStaleSessionForTerminalization(params: {
    sessionId: number;
    claimerId: string;
    expectedGeneration: number;
    freshAfter: Date;
    source: string;
  }): Promise<{ claimed: boolean; invalidatedGeneration: number | null }> {
    const result = await db.transaction(async (tx) => {
      const lockResult = await tx.execute(sql`
        SELECT id, status, route_execution_generation, finalization_claimed_at
          FROM sessions
         WHERE id = ${params.sessionId}
         FOR UPDATE
      `);
      const locked = lockResult.rows?.[0] as {
        id?: number;
        status?: string;
        route_execution_generation?: number;
        finalization_claimed_at?: Date | string | null;
      } | undefined;
      if (
        !locked ||
        locked.status !== "in_progress" ||
        Number(locked.route_execution_generation ?? -1) !== params.expectedGeneration ||
        locked.finalization_claimed_at != null
      ) {
        return null;
      }

      // This statement runs after the row lock is acquired, so it sees every
      // heartbeat that completed before the claim and blocks any new writer.
      const freshLiveness = await tx.select({
        id: auditLogs.id,
        action: auditLogs.action,
        createdAt: auditLogs.createdAt,
      })
        .from(auditLogs)
        .where(and(
          eq(auditLogs.sessionId, params.sessionId),
          inArray(auditLogs.action, Array.from(SESSION_LIVENESS_ACTIONS)),
          gte(auditLogs.createdAt, params.freshAfter),
        ))
        .orderBy(desc(auditLogs.createdAt))
        .limit(1);
      if (freshLiveness.length > 0) return null;

      const claimedAt = new Date();
      const invalidatedGeneration = params.expectedGeneration + 1;
      const claimReceipt = JSON.stringify({
        claimId: params.claimerId,
        source: params.source,
        claimedAt: claimedAt.toISOString(),
        freshAfter: params.freshAfter.toISOString(),
        executionGeneration: params.expectedGeneration,
        invalidatedGeneration,
      });
      const rows = await tx.update(sessions)
        .set({
          finalizationClaimedAt: claimedAt,
          finalizationClaimedBy: params.claimerId,
          routeExecutionGeneration: invalidatedGeneration,
          adaptiveIntelligence: sql`jsonb_set(
            jsonb_set(
              COALESCE(CAST(${sessions.adaptiveIntelligence} AS jsonb), '{}'::jsonb),
              '{routeExecutionGeneration}',
              to_jsonb(${invalidatedGeneration}::int),
              true
            ),
            '{watchdogExecutionClaim}',
            ${claimReceipt}::jsonb,
            true
          )`,
          updatedAt: claimedAt,
        })
        .where(and(
          eq(sessions.id, params.sessionId),
          eq(sessions.status, "in_progress"),
          eq(sessions.routeExecutionGeneration, params.expectedGeneration),
          isNull(sessions.finalizationClaimedAt),
        ))
        .returning({ generation: sessions.routeExecutionGeneration });
      if (rows.length === 0) return null;

      await tx.insert(auditLogs).values({
        sessionId: params.sessionId,
        action: "watchdog_stale_liveness_claim_acquired",
        details: {
          claimerId: params.claimerId,
          source: params.source,
          freshAfter: params.freshAfter.toISOString(),
          expectedGeneration: params.expectedGeneration,
          invalidatedGeneration: rows[0].generation,
          claimedAt: claimedAt.toISOString(),
        },
      });
      return rows[0].generation;
    });

    return result === null
      ? { claimed: false, invalidatedGeneration: null }
      : { claimed: true, invalidatedGeneration: result };
  }

  async tryClaimNoPhaseProgressSessionForTerminalization(params: {
    sessionId: number;
    claimerId: string;
    expectedGeneration: number;
    noProgressBefore: Date;
    source: string;
  }): Promise<{ claimed: boolean; invalidatedGeneration: number | null }> {
    const result = await db.transaction(async (tx) => {
      const lockedResult = await tx.execute(sql`
        SELECT id, status, current_phase_index, route_execution_generation,
               finalization_claimed_at, created_at
          FROM sessions
         WHERE id = ${params.sessionId}
         FOR UPDATE
      `);
      const locked = lockedResult.rows?.[0] as {
        status?: string;
        current_phase_index?: number | null;
        route_execution_generation?: number;
        finalization_claimed_at?: Date | string | null;
        created_at?: Date | string;
      } | undefined;
      if (
        !locked ||
        locked.status !== "in_progress" ||
        Number(locked.current_phase_index ?? 0) !== 0 ||
        Number(locked.route_execution_generation ?? -1) !== params.expectedGeneration ||
        locked.finalization_claimed_at != null ||
        !locked.created_at ||
        new Date(locked.created_at).getTime() > params.noProgressBefore.getTime()
      ) return null;

      const activeAttempt = await tx.select({ id: phaseExecutions.id })
        .from(phaseExecutions)
        .where(and(
          eq(phaseExecutions.sessionId, params.sessionId),
          inArray(phaseExecutions.status, ["executing", "retrying", "running"]),
        ))
        .limit(1);
      if (activeAttempt.length > 0) return null;

      const claimedAt = new Date();
      const invalidatedGeneration = params.expectedGeneration + 1;
      const claimReceipt = JSON.stringify({
        claimId: params.claimerId,
        source: params.source,
        claimedAt: claimedAt.toISOString(),
        noProgressBefore: params.noProgressBefore.toISOString(),
        executionGeneration: params.expectedGeneration,
        invalidatedGeneration,
      });
      const rows = await tx.update(sessions).set({
        finalizationClaimedAt: claimedAt,
        finalizationClaimedBy: params.claimerId,
        routeExecutionGeneration: invalidatedGeneration,
        adaptiveIntelligence: sql`jsonb_set(
          jsonb_set(COALESCE(CAST(${sessions.adaptiveIntelligence} AS jsonb), '{}'::jsonb),
            '{routeExecutionGeneration}', to_jsonb(${invalidatedGeneration}::int), true),
          '{watchdogExecutionClaim}', ${claimReceipt}::jsonb, true
        )`,
        updatedAt: claimedAt,
      }).where(and(
        eq(sessions.id, params.sessionId),
        eq(sessions.status, "in_progress"),
        eq(sessions.routeExecutionGeneration, params.expectedGeneration),
        isNull(sessions.finalizationClaimedAt),
      )).returning({ generation: sessions.routeExecutionGeneration });
      if (rows.length === 0) return null;

      await tx.insert(auditLogs).values({
        sessionId: params.sessionId,
        action: "watchdog_no_phase_progress_claim_acquired",
        details: {
          claimerId: params.claimerId,
          source: params.source,
          noProgressBefore: params.noProgressBefore.toISOString(),
          expectedGeneration: params.expectedGeneration,
          invalidatedGeneration: rows[0].generation,
          claimedAt: claimedAt.toISOString(),
        },
      });
      return rows[0].generation;
    });
    return result === null
      ? { claimed: false, invalidatedGeneration: null }
      : { claimed: true, invalidatedGeneration: result };
  }

  // BUG-006 watchdog path: Reclaim a finalization claim that has gone stale.
  // ONLY for watchdog/recovery use — NOT for the regular finalization flow.
  // A stale claim means the prior claimer crashed or was killed; a watchdog can
  // reclaim it after the stale timeout to allow a new finalization attempt.
  // Emits an explicit watchdog audit log for the reclaim event.
  async reclaimStaleFinalization(
    sessionId: number,
    claimerId: string,
    staleMs = parseInt(process.env.FINALIZATION_STALE_CLAIM_TIMEOUT_MS ?? "600000", 10),
  ): Promise<boolean> {
    const _staleMs = Number.isFinite(staleMs) && staleMs > 0 ? staleMs : 600000;
    // Explicit WATCHDOG-SCOPED predicate: requires finalization_claimed_at to
    // be non-null AND stale. Will NOT claim an unclaimed session (that's for
    // tryClaimFinalization). Terminal-status guard is also included atomically.
    const result = await db.execute(sql`
      UPDATE sessions
      SET finalization_claimed_at = NOW(),
          finalization_claimed_by = ${claimerId}
      WHERE id = ${sessionId}
        AND status IN ('in_progress', 'running', 'finalizing')
        AND finalization_claimed_at IS NOT NULL
        AND finalization_claimed_at < NOW() - (${_staleMs} * interval '1 millisecond')
      RETURNING id
    `);
    const reclaimed = (result.rows?.length ?? 0) > 0;
    if (reclaimed) {
      console.warn(
        `[BUG-006][WATCHDOG-RECLAIM] session=${sessionId}: stale claim reclaimed by watchdog. ` +
        `newClaimerId=${claimerId} staleMs=${_staleMs}`,
      );
      db.insert(auditLogs).values({
        sessionId,
        action: "finalization_stale_claim_reclaimed",
        details: {
          watchdogClaimerId: claimerId,
          reclaimedAt: new Date().toISOString(),
          staleTimeoutMs: _staleMs,
        },
      }).catch((e: unknown) => console.warn(
        `[BUG-006][WATCHDOG-AUDIT] session=${sessionId}: audit write failed:`,
        e instanceof Error ? e.message : String(e),
      ));
    }
    return reclaimed;
  }

  // BUG-006 watchdog (heartbeat-aware path): Atomically reclaim a finalization
  // claim only when the JSONB lease state exactly matches what the watchdog
  // observed. A concurrent refreshFinalizationLease call between the watchdog
  // read and this UPDATE changes heartbeatAt, causing zero rows to be affected.
  //
  // Task #2753 — lease hardening: optional expectedHeartbeatSequence and
  // expectedStage add extra compare predicates so a concurrent sequence
  // increment or stage transition defeats the watchdog reclaim (CAS fail).
  async reclaimStaleFinalizationWithLease(params: ReclaimFinalizationLeaseParams): Promise<boolean> {
    const {
      sessionId,
      watchdogClaimId,
      expectedOwnerClaimId,
      expectedLeaseHeartbeatAt,
      staleBefore,
      expectedHeartbeatSequence,
      expectedStage,
    } = params;

    // Build optional extra predicates for the compare-and-swap.
    // Null/undefined → empty fragment (predicate omitted, backward-compat).
    const seqCheck = expectedHeartbeatSequence != null
      ? sql` AND (adaptive_intelligence -> 'finalizationLease' ->> 'heartbeatSequence')::int = ${expectedHeartbeatSequence}`
      : sql``;
    const stageCheck = expectedStage != null
      ? sql` AND adaptive_intelligence -> 'finalizationLease' ->> 'stage' = ${expectedStage}`
      : sql``;

    const result = await db.execute(sql`
      UPDATE sessions
      SET finalization_claimed_at = NOW(),
          finalization_claimed_by = ${watchdogClaimId}
      WHERE id = ${sessionId}
        AND status IN ('in_progress', 'running', 'finalizing')
        AND finalization_claimed_at IS NOT NULL
        AND finalization_claimed_by = ${expectedOwnerClaimId}
        AND adaptive_intelligence -> 'finalizationLease' ->> 'claimId' = ${expectedOwnerClaimId}
        AND adaptive_intelligence -> 'finalizationLease' ->> 'heartbeatAt' = ${expectedLeaseHeartbeatAt}
        AND (adaptive_intelligence -> 'finalizationLease' ->> 'heartbeatAt')::timestamptz < ${staleBefore.toISOString()}::timestamptz
        ${seqCheck}${stageCheck}
      RETURNING id
    `);
    const reclaimed = (result.rows?.length ?? 0) > 0;
    if (reclaimed) {
      console.warn(
        `[BUG-006][WATCHDOG-RECLAIM-LEASE] session=${sessionId}: heartbeat-aware atomic reclaim succeeded. ` +
        `watchdogClaimId=${watchdogClaimId} expectedOwnerClaimId=${expectedOwnerClaimId} ` +
        `expectedLeaseHeartbeatAt=${expectedLeaseHeartbeatAt}`,
      );
      db.insert(auditLogs).values({
        sessionId,
        action: "finalization_reclaim_succeeded",
        details: {
          watchdogClaimId,
          expectedOwnerClaimId,
          expectedLeaseHeartbeatAt,
          staleBeforeIso: staleBefore.toISOString(),
          reclaimedAt: new Date().toISOString(),
        },
      }).catch((e: unknown) => console.warn(
        `[BUG-006][WATCHDOG-AUDIT] session=${sessionId}: audit write failed:`,
        e instanceof Error ? e.message : String(e),
      ));
    }
    return reclaimed;
  }

  // Task #2753 — lease hardening: owner-qualified atomic heartbeat writer.
  // The UPDATE WHERE clause includes finalization_claimed_by = claimId so a
  // concurrent watchdog reclaim that transfers ownership causes zero rows to
  // be updated (CAS failure → refreshed=false → controller aborts).
  async refreshFinalizationLeaseOwned(
    params: RefreshFinalizationLeaseOwnedParams,
  ): Promise<RefreshFinalizationLeaseOwnedResult> {
    const {
      sessionId,
      claimId,
      stage,
      stageStartedAt,
      stageDeadlineAt,
      candidateSha256,
      generationId,
    } = params;
    try {
      // Safe heartbeat SQL — Task #2753 repair (upgraded in Part 1).
      //
      // Root cause of the production "Failed query:" error (session 2999):
      //   adaptive_intelligence is a `json` column. The expression
      //   `(adaptive_intelligence -> 'finalizationLease' ->> 'heartbeatSequence')::int`
      //   throws when the stored value is a non-integer (e.g. a float like "1.0"
      //   stored by an older writer, or a json→jsonb type-resolution ambiguity).
      //
      // Fix (text-shape guard, Part 1 upgrade):
      //   1. Explicit `::jsonb` cast on the column in every read path to
      //      eliminate any json/jsonb operator ambiguity.
      //   2. Use `->>` (text extraction) + `SIMILAR TO '[0-9]+'` digit-only guard
      //      in both the SET expression and the RETURNING clause.  This rejects
      //      non-nonneg-integer values (floats, negatives, non-numeric strings)
      //      and maps them to COALESCE(NULL,0)+1 = 1.
      //   3. Implementation note: this query is executed via db.$client.query()
      //      (the underlying node-postgres pool) instead of db.execute(sql`...`).
      //      During integration testing we found that drizzle-orm's sql tagged
      //      template preprocessor conflicts with the `SIMILAR TO '[0-9]+'`
      //      pattern in this specific UPDATE+RETURNING context, producing a
      //      "syntax error at or near '::'" at the first $N parameter (verified:
      //      the raw SQL is valid and works correctly via pg directly).
      //      Using db.$client bypasses the drizzle template layer entirely.
      //   4. Zero-row ownership mismatch (finalization_claimed_by ≠ claimId
      //      or status is terminal) is handled by returning `refreshed: false`
      //      on empty result.
      //
      // Edge-case coverage (verified by unit test):
      //   JSON decimal "1.5" → SIMILAR TO '[0-9]+' fails → ELSE 0 → seq = 1
      //   Negative   "-3"   → SIMILAR TO '[0-9]+' fails → ELSE 0 → seq = 1
      //   Large nonneg "N"  → SIMILAR TO '[0-9]+' passes → N::int + 1 → seq = N+1
      const pgResult = await (db.$client as { query: (text: string, values: unknown[]) => Promise<{ rows: Record<string, unknown>[] }> }).query(
        `UPDATE sessions
         SET adaptive_intelligence = jsonb_set(
           COALESCE(adaptive_intelligence, '{}')::jsonb,
           '{finalizationLease}',
           jsonb_build_object(
             'claimId',          $1::text,
             'heartbeatAt',      to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
             'heartbeatSequence', (
               COALESCE(
                 CASE
                   WHEN (
                     COALESCE(adaptive_intelligence, '{}')::jsonb
                       -> 'finalizationLease'
                       ->> 'heartbeatSequence'
                   ) SIMILAR TO '[0-9]+'
                   THEN (
                     COALESCE(adaptive_intelligence, '{}')::jsonb
                       -> 'finalizationLease'
                       ->> 'heartbeatSequence'
                   )::int
                   ELSE NULL
                 END,
                 0
               ) + 1
             ),
             'stage',            $2::text,
             'stageStartedAt',   $3::text,
             'stageDeadlineAt',  $4::text,
             'candidateSha256',  $5::text,
             'generationId',     $6::int
           )
         )
         WHERE id = $7
           AND finalization_claimed_by = $8
           AND status NOT IN (
             'failed', 'completed', 'completed_with_errors',
             'knowledge_gap', 'hardlocked', 'hardlocked_reviewable'
           )
         RETURNING
           adaptive_intelligence::jsonb -> 'finalizationLease' ->> 'heartbeatAt' AS heartbeat_at,
           CASE
             WHEN (
               adaptive_intelligence::jsonb -> 'finalizationLease' ->> 'heartbeatSequence'
             ) SIMILAR TO '[0-9]+'
             THEN (
               adaptive_intelligence::jsonb -> 'finalizationLease' ->> 'heartbeatSequence'
             )::int
             ELSE NULL
           END AS heartbeat_sequence`,
        [claimId, stage, stageStartedAt, stageDeadlineAt, candidateSha256, generationId, sessionId, claimId],
      );
      const result = pgResult;
      const refreshed = (result.rows?.length ?? 0) > 0;
      if (!refreshed) {
        return { refreshed: false };
      }
      const row = result.rows[0] as Record<string, unknown>;
      // PostgreSQL returns bigint values as strings to avoid JS precision loss.
      // Accept both number (small values, some drivers) and digit-string forms.
      const rawSeq = row.heartbeat_sequence;
      const heartbeatSequence =
        typeof rawSeq === "number"
          ? rawSeq
          : typeof rawSeq === "string" && /^\d+$/.test(rawSeq)
          ? parseInt(rawSeq, 10)
          : null;
      return {
        refreshed: true,
        heartbeatAt: typeof row.heartbeat_at === "string" ? row.heartbeat_at : null,
        heartbeatSequence,
      };
    } catch (err: unknown) {
      // Re-throw — do NOT convert a DB/network exception to { refreshed: false }.
      // refreshed=false is the confirmed-ownership-loss signal; a storage exception
      // is a transient failure. The controller's _doRefresh() catch block handles
      // transient errors by keeping ownership assumed (returning true / not marking
      // _isLost). Mapping exceptions to refreshed=false here would make a temporary
      // DB outage indistinguishable from a legitimate ownership transfer, causing
      // healthy owners to abort/skip finalization incorrectly.
      throw err;
    }
  }

  // Owner-qualified finalization claim release.
  // The watchdog retains its reclaimed claim through the full recovery path;
  // routes.ts releases it via this method after ensureCanonicalTerminalClosure
  // completes. Also used by persistTerminalOutcome on guard failure.
  // Race-safe: only clears the row when finalization_claimed_by = claimId.
  async clearFinalizationClaim(sessionId: number, claimId: string): Promise<boolean> {
    // Use db.$client.query() to avoid drizzle's json↔jsonb coercion issue with
    // the COALESCE+jsonb-delete-key expression inside the CASE branch.
    // (db.execute(sql`...`) causes "COALESCE could not convert type jsonb to json"
    // when the adaptive_intelligence column is a jsonb column and drizzle's sql
    // template tries to unify the CASE arms with implicit json typing.)
    const result = await db.$client.query<{ id: number }>(
      `UPDATE sessions
       SET finalization_claimed_at = NULL,
           finalization_claimed_by = NULL,
           adaptive_intelligence = (CASE
             WHEN adaptive_intelligence::jsonb -> 'finalizationLease' ->> 'claimId' = $1
             THEN COALESCE(adaptive_intelligence::jsonb, '{}'::jsonb) - 'finalizationLease'
             ELSE adaptive_intelligence::jsonb
           END)::json
       WHERE id = $2
         AND finalization_claimed_by = $3
       RETURNING id`,
      [claimId, sessionId, claimId],
    );
    const cleared = (result.rows?.length ?? 0) > 0;
    if (cleared) {
      console.info(
        `[BUG-006][CLAIM-RELEASED] session=${sessionId}: finalization claim released ` +
        `(owner-qualified, claimId=${claimId}).`,
      );
    }
    return cleared;
  }

  // BUG-008: Write 6 provenance fields to schema-backed columns.
  // Called fire-and-forget from persistTerminalOutcome after the main write.
  // Never throws — any failure is logged and swallowed so the caller can
  // always proceed.
  async updateSessionProvenanceFields(sessionId: number, fields: {
    synthesisRoute?: string | null;
    recommendationDirection?: string | null;
    recommendationStrength?: string | null;
    recommendationPosition?: string | null;
    advisoryRecoveryTriggered?: boolean | null;
    publicationRecoveryTriggered?: boolean | null;
  }): Promise<void> {
    const patch: Record<string, unknown> = {};
    if (fields.synthesisRoute !== undefined) patch.synthesisRouteColumn = fields.synthesisRoute;
    if (fields.recommendationDirection !== undefined) patch.recommendationDirection = fields.recommendationDirection;
    if (fields.recommendationStrength !== undefined) patch.recommendationStrength = fields.recommendationStrength;
    if (fields.recommendationPosition !== undefined) patch.recommendationPosition = fields.recommendationPosition;
    if (fields.advisoryRecoveryTriggered !== undefined) patch.advisoryRecoveryTriggered = fields.advisoryRecoveryTriggered;
    if (fields.publicationRecoveryTriggered !== undefined) patch.publicationRecoveryTriggered = fields.publicationRecoveryTriggered;
    if (Object.keys(patch).length === 0) return;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await db.update(sessions).set(patch as any).where(eq(sessions.id, sessionId));
  }

  async updateSessionPhaseRoute(id: number, phaseRoute: string[]): Promise<Session> {
    const [updated] = await db.update(sessions)
      .set({ phaseRoute, updatedAt: new Date() })
      .where(eq(sessions.id, id))
      .returning();
    return updated;
  }

  async updateSessionRouteProfile(id: number, routeProfile: string): Promise<Session> {
    const [updated] = await db.update(sessions)
      .set({ routeProfile, updatedAt: new Date() })
      .where(eq(sessions.id, id))
      .returning();
    return updated;
  }

  async updateSessionRouteFamily(id: number, routeFamily: string | null, confidence: number | null, signalsMatched: string | null, classifierVersion: string | null): Promise<void> {
    await db.update(sessions)
      .set({ routeFamily, routeFamilyConfidence: confidence, routeFamilySignalsMatched: signalsMatched, routeFamilyClassifierVersion: classifierVersion, updatedAt: new Date() })
      .where(eq(sessions.id, id));
  }

  async updateSessionNotifyEmail(id: number, email: string): Promise<Session> {
    const [updated] = await db.update(sessions)
      .set({ notifyEmail: email, updatedAt: new Date() })
      .where(eq(sessions.id, id))
      .returning();
    return updated;
  }

  async setSessionClarification(id: number, question: string | null, deadline: Date | null): Promise<void> {
    if (question !== null && deadline !== null) {
      // Task #2227 (Step 5) — clarify/resume must not erase a real terminal
      // failure. Moving a session INTO awaiting_clarification overwrites its
      // status; if the session already committed a protected terminal status
      // (failed/hardlocked/knowledge_gap/etc.) or a suppressed terminal
      // publication state (failed/withheld), that overwrite would resurrect a
      // dead session and silently discard the recorded failure. Refuse it.
      const [_clarPre] = await db
        .select({ status: sessions.status, publicationState: sessions.publicationState })
        .from(sessions)
        .where(eq(sessions.id, id));
      const _clarStatus = _clarPre?.status ?? null;
      const _clarPub = mapColumnToCanonicalPublicationState(_clarPre?.publicationState ?? null);
      const _statusIsProtectedTerminal =
        typeof _clarStatus === "string" && PROTECTED_TERMINAL_STATUS_SET.has(_clarStatus as never);
      if (_statusIsProtectedTerminal || _clarPub === "failed" || _clarPub === "withheld") {
        throw new Error(
          `[storage:setSessionClarification] session ${id}: refusing to move a terminal session into ` +
          `awaiting_clarification (status='${_clarStatus}', publicationState='${_clarPub}'). A committed ` +
          `terminal failure/withhold must not be erased by a clarify/resume request.`,
        );
      }
      // Setting: store the question and deadline, set status to awaiting_clarification
      await db.update(sessions)
        .set({ clarificationQuestion: question, clarificationDeadline: deadline, status: "awaiting_clarification", updatedAt: new Date() })
        .where(eq(sessions.id, id));
    } else {
      // Clearing: remove clarification fields after resume/completion (historical audit is in audit_logs)
      await db.update(sessions)
        .set({ clarificationQuestion: null, clarificationDeadline: null, updatedAt: new Date() })
        .where(eq(sessions.id, id));
    }
  }

  async touchSessionHeartbeat(id: number): Promise<void> {
    await db.update(sessions)
      .set({ updatedAt: new Date() })
      .where(eq(sessions.id, id));
  }

  async touchLastPhaseCompleted(id: number): Promise<void> {
    await db.update(sessions)
      .set({ lastPhaseCompletedAt: new Date(), updatedAt: new Date() })
      .where(eq(sessions.id, id));
  }

  async touchSessionHeartbeatIfGenerationMatches(
    id: number,
    capturedGeneration: number,
  ): Promise<boolean> {
    const rows = await db.update(sessions)
      .set({ updatedAt: new Date() })
      .where(and(
        eq(sessions.id, id),
        eq(sessions.routeExecutionGeneration, capturedGeneration),
        inArray(sessions.status, ["in_progress", "running"]),
      ))
      .returning({ id: sessions.id });
    return rows.length > 0;
  }

  async touchLastPhaseCompletedIfGenerationMatches(
    id: number,
    capturedGeneration: number,
    includeFinalizationStatuses = false,
  ): Promise<boolean> {
    const activeStatuses = includeFinalizationStatuses
      ? ["in_progress", "running", "synthesizing", "finalizing"]
      : ["in_progress", "running"];
    const rows = await db.update(sessions)
      .set({ lastPhaseCompletedAt: new Date(), updatedAt: new Date() })
      .where(and(
        eq(sessions.id, id),
        eq(sessions.routeExecutionGeneration, capturedGeneration),
        inArray(sessions.status, activeStatuses),
      ))
      .returning({ id: sessions.id });
    return rows.length > 0;
  }

  async updateSessionProgressIfGenerationMatches(
    id: number,
    capturedGeneration: number,
    phaseIndex: number,
  ): Promise<boolean> {
    const rows = await db.update(sessions)
      .set({ status: "in_progress", currentPhaseIndex: phaseIndex, updatedAt: new Date() })
      .where(and(
        eq(sessions.id, id),
        eq(sessions.routeExecutionGeneration, capturedGeneration),
        inArray(sessions.status, ["in_progress", "running"]),
      ))
      .returning({ id: sessions.id });
    return rows.length > 0;
  }

  async updateSessionPhaseRouteIfGenerationMatches(
    id: number,
    capturedGeneration: number,
    phaseRoute: string[],
  ): Promise<boolean> {
    const rows = await db.update(sessions)
      .set({ phaseRoute, updatedAt: new Date() })
      .where(and(
        eq(sessions.id, id),
        eq(sessions.routeExecutionGeneration, capturedGeneration),
        inArray(sessions.status, ["in_progress", "running"]),
      ))
      .returning({ id: sessions.id });
    return rows.length > 0;
  }

  async updateCollectivePlanExecutionIfGenerationMatches(
    id: number,
    capturedGeneration: number,
    snapshot: Record<string, unknown>,
    status: string,
  ): Promise<boolean> {
    const snapshotJson = JSON.stringify(snapshot);
    const statusJson = JSON.stringify(status);
    const rows = await db.execute(sql`
      UPDATE sessions
         SET adaptive_intelligence = jsonb_set(
               jsonb_set(
                 COALESCE(adaptive_intelligence::jsonb, '{}'::jsonb),
                 '{collectivePlanExecution}',
                 ${snapshotJson}::jsonb,
                 true
               ),
               '{collectivePlanExecutionStatus}',
               ${statusJson}::jsonb,
               true
             ),
             updated_at = NOW()
       WHERE id = ${id}
         AND route_execution_generation = ${capturedGeneration}
         AND status IN ('in_progress', 'running')
       RETURNING id
    `);
    return (rows.rows?.length ?? 0) > 0;
  }

  async updateExecutionAdaptiveIntelligenceFieldIfGenerationMatches(
    id: number,
    capturedGeneration: number,
    field: string,
    value: unknown,
  ): Promise<boolean> {
    if (!/^[A-Za-z0-9_]+$/.test(field)) {
      throw new Error(`[storage:updateExecutionAdaptiveIntelligenceFieldIfGenerationMatches] invalid field '${field}'`);
    }
    const valueJson = JSON.stringify(value ?? null);
    const rows = await db.execute(sql`
      UPDATE sessions
         SET adaptive_intelligence = jsonb_set(
               COALESCE(adaptive_intelligence::jsonb, '{}'::jsonb),
               ARRAY[${field}]::text[],
               ${valueJson}::jsonb,
               true
             ),
             updated_at = NOW()
       WHERE id = ${id}
         AND route_execution_generation = ${capturedGeneration}
         AND status IN ('in_progress', 'running', 'synthesizing', 'finalizing')
       RETURNING id
    `);
    return (rows.rows?.length ?? 0) > 0;
  }

  async restoreSessionCredits(
    sessionId: number,
    reason: string = "terminal_non_delivery",
    options: { requireZeroPassedWork?: boolean } = {},
  ): Promise<boolean> {
    return retryQuery(async () => db.transaction(async (tx) => {
      const ownerHintResult = await tx.execute(sql`
        SELECT d.user_session_id
        FROM sessions s
        JOIN public_run_debits d ON d.claim_id = s.public_run_claim_id
        WHERE s.id = ${sessionId}
      `);
      const ownerHint = Number((ownerHintResult.rows[0] as { user_session_id?: number } | undefined)?.user_session_id);
      if (!Number.isSafeInteger(ownerHint) || ownerHint <= 0) return false;
      const ownerLock = await tx.execute(sql`
        SELECT id FROM user_sessions WHERE id = ${ownerHint} FOR UPDATE
      `);
      if (ownerLock.rows.length !== 1) return false;
      const debitResult = await tx.execute(sql`
        SELECT d.claim_id, d.user_session_id, d.source, d.account_id,
               d.invite_code_id, d.amount, d.status, d.session_id,
               d.comparison_group_id, d.expected_session_count,
               d.binding_complete
        FROM sessions s
        JOIN public_run_debits d
          ON d.claim_id = s.public_run_claim_id
        WHERE s.id = ${sessionId}
        FOR UPDATE OF d
      `);
      const debit = debitResult.rows[0] as {
        claim_id: string;
        user_session_id: number;
        source: string;
        account_id: number | null;
        invite_code_id: number | null;
        amount: number;
        status: string;
        session_id: number | null;
        comparison_group_id: string | null;
        expected_session_count: number | null;
        binding_complete: boolean;
      } | undefined;
      if (
        !debit
        || debit.status !== "claimed"
        || !debit.binding_complete
        || Number(debit.user_session_id) !== ownerHint
      ) return false;

      const sessionRows = debit.comparison_group_id
        ? await tx.execute(sql`
            SELECT s.id, s.user_session_id, s.status, s.publication_state,
                   s.public_run_claim_id,
                   EXISTS (
                     SELECT 1 FROM publication_records pub
                     WHERE pub.session_id = s.id AND pub.is_active = TRUE
                       AND pub.publication_state IN ('certified', 'advisory')
                   ) AS has_active_positive_publication
            FROM sessions s
            WHERE s.comparison_group_id = ${debit.comparison_group_id}
            ORDER BY id
            FOR UPDATE
          `)
        : await tx.execute(sql`
            SELECT s.id, s.user_session_id, s.status, s.publication_state,
                   s.public_run_claim_id,
                   EXISTS (
                     SELECT 1 FROM publication_records pub
                     WHERE pub.session_id = s.id AND pub.is_active = TRUE
                       AND pub.publication_state IN ('certified', 'advisory')
                   ) AS has_active_positive_publication
            FROM sessions s
            WHERE s.id = ${debit.session_id}
            FOR UPDATE
          `);
      const boundSessions = sessionRows.rows as Array<{
        id: number;
        user_session_id: number | null;
        status: string;
        publication_state: string | null;
        public_run_claim_id: string | null;
        has_active_positive_publication: boolean;
      }>;
      const expectedCount = debit.comparison_group_id ? Number(debit.expected_session_count) : 1;
      const refundableStatuses = new Set([
        "failed", "knowledge_gap", "hardlocked", "hardlocked_reviewable",
      ]);
      if (
        boundSessions.length !== expectedCount
        || boundSessions.some((session) =>
          Number(session.user_session_id) !== Number(debit.user_session_id)
          || session.public_run_claim_id !== debit.claim_id
          || !refundableStatuses.has(session.status)
          || session.publication_state === "certified"
          || session.publication_state === "advisory"
          || session.has_active_positive_publication
        )
      ) return false;

      if (options.requireZeroPassedWork) {
        const memberIds = boundSessions.map((session) => session.id);
        const passed = await tx.execute(sql`
          SELECT 1
          WHERE EXISTS (
            SELECT 1 FROM phase_dispositions pd
            WHERE pd.session_id IN (${sql.join(memberIds.map((id) => sql`${id}`), sql`, `)})
              AND pd.is_canonical = TRUE
              AND pd.disposition = 'passed'
          )
          OR EXISTS (
            SELECT 1 FROM phase_executions pe
            WHERE pe.session_id IN (${sql.join(memberIds.map((id) => sql`${id}`), sql`, `)})
              AND pe.status = 'passed'
          )
          LIMIT 1
        `);
        if (passed.rows.length > 0) return false;
      }

      const amount = Number(debit.amount);
      const refunded = await tx.execute(sql`
        UPDATE public_run_debits
        SET status = 'refunded', refunded_at = CURRENT_TIMESTAMP, refund_reason = ${reason},
            updated_at = CURRENT_TIMESTAMP
        WHERE claim_id = ${debit.claim_id} AND status = 'claimed' AND binding_complete = TRUE
        RETURNING claim_id
      `);
      if (refunded.rows.length !== 1) return false;

      if (debit.source === "account" && debit.account_id != null) {
        const restored = await tx.execute(sql`
          UPDATE accounts
          SET run_balance = run_balance + ${amount}, updated_at = CURRENT_TIMESTAMP
          WHERE id = ${debit.account_id}
          RETURNING id
        `);
        if (restored.rows.length !== 1) {
          throw new Error(`[SESSION_CREDIT_REFUND_ACCOUNT_MISSING] session=${sessionId}`);
        }
      } else if (debit.source === "invite" && debit.invite_code_id != null) {
        const restored = await tx.execute(sql`
          UPDATE invite_codes
          SET use_count = use_count - ${amount}
          WHERE id = ${debit.invite_code_id} AND use_count >= ${amount}
          RETURNING id
        `);
        if (restored.rows.length !== 1) {
          throw new Error(`[SESSION_CREDIT_REFUND_INVITE_DRIFT] session=${sessionId}`);
        }
      } else {
        throw new Error(`[SESSION_CREDIT_REFUND_SOURCE_INVALID] session=${sessionId}`);
      }

      // Only clear the token if this claim is still active. A newer run may
      // already own has_run under a different claim; refunding this debit must
      // never unmark or otherwise mutate that run.
      await tx.execute(sql`
        UPDATE user_sessions
        SET has_run = FALSE, reserved_run_balance = NULL, active_run_claim_id = NULL
        WHERE id = ${debit.user_session_id} AND active_run_claim_id = ${debit.claim_id}
      `);

      const [receipt] = await tx.insert(auditLogs).values({
        sessionId,
        action: "session_credit_refund_committed",
        details: {
          receiptVersion: "public-run-debit-v1",
          claimId: debit.claim_id,
          logicalRun: debit.comparison_group_id ? "comparison_group" : "single_session",
          comparisonGroupId: debit.comparison_group_id,
          userSessionId: debit.user_session_id,
          source: debit.source,
          accountId: debit.account_id,
          inviteCodeId: debit.invite_code_id,
          amount,
          reason,
        },
      }).onConflictDoNothing().returning({ id: auditLogs.id });
      if (!receipt) throw new Error(`[SESSION_CREDIT_REFUND_AUDIT_CONFLICT] session=${sessionId}`);

      console.log(
        `[credit-restore] claim=${debit.claim_id} session=${sessionId} source=${debit.source} amount=${amount}`,
      );
      return true;
    }), 3, `restoreSessionCredits(${sessionId})`);
  }

  async reconcilePublicRunDebitReceipts(
    options: { expireUnboundBefore?: Date } = {},
  ): Promise<{ examined: number; refunded: number; cancelled: number; errors: number }> {
    const expireBefore = options.expireUnboundBefore ?? new Date(Date.now() - 15 * 60_000);
    const unbound = await db.execute(sql`
      SELECT d.claim_id
      FROM public_run_debits d
      WHERE d.status IN ('reserved', 'claimed')
        AND d.binding_complete = FALSE
        AND d.created_at < ${expireBefore.toISOString()}
        AND NOT EXISTS (
          SELECT 1 FROM sessions s WHERE s.public_run_claim_id = d.claim_id
        )
      ORDER BY d.created_at, d.claim_id
      LIMIT 500
    `);
    const refundable = await db.execute(sql`
      SELECT d.claim_id, min(s.id)::int AS representative_session_id
      FROM public_run_debits d
      JOIN sessions s ON s.public_run_claim_id = d.claim_id
      WHERE d.status = 'claimed' AND d.binding_complete = TRUE
      GROUP BY d.claim_id, d.expected_session_count
      HAVING count(*) = d.expected_session_count
         AND bool_and(s.status IN ('failed', 'knowledge_gap', 'hardlocked', 'hardlocked_reviewable'))
         AND bool_and(s.publication_state NOT IN ('certified', 'advisory'))
         AND NOT EXISTS (
           SELECT 1
           FROM sessions member
           JOIN publication_records pub
             ON pub.session_id = member.id AND pub.is_active = TRUE
           WHERE member.public_run_claim_id = d.claim_id
             AND pub.publication_state IN ('certified', 'advisory')
         )
      ORDER BY min(s.id)
      LIMIT 500
    `);
    let cancelled = 0;
    let refunded = 0;
    let errors = 0;
    for (const raw of unbound.rows as unknown[]) {
      const claimId = String((raw as { claim_id: string }).claim_id);
      try {
        if (await this.cancelPublicRunDebit(claimId, "stale_unbound_public_run_debit")) cancelled++;
      } catch (err) {
        errors++;
        console.error(`[PUBLIC-RUN-DEBIT] Failed stale unbound cancellation claim=${claimId}:`, err);
      }
    }
    for (const raw of refundable.rows as unknown[]) {
      const sessionId = Number((raw as { representative_session_id: number }).representative_session_id);
      try {
        if (await this.restoreSessionCredits(sessionId, "reconciled_terminal_non_delivery")) refunded++;
      } catch (err) {
        errors++;
        console.error(`[PUBLIC-RUN-DEBIT] Failed terminal refund reconciliation session=${sessionId}:`, err);
      }
    }
    return { examined: unbound.rows.length + refundable.rows.length, refunded, cancelled, errors };
  }

  async markSessionFailedWithRetry(
    sessionId: number,
    phaseIndex: number,
    errorMessage?: string,
    maxRetries: number = 3,
  ): Promise<boolean> {
    const bound = normalizeLoopBound(maxRetries, { safeMin: 1 });
    if (bound.wasNormalized) {
      console.warn(
        `[markSessionFailedWithRetry-NORMALIZED] Session ${sessionId}: invalid maxRetries ` +
        `(type=${bound.originalType} value=${bound.originalSerialized}); using ${bound.normalized}`,
      );
    }
    const failureReason = errorMessage || "Session failed";
    for (let attempt = 0; attempt < bound.normalized; attempt++) {
      try {
        const receipt = await this.persistNonDeliveryTerminalDecision({
          sessionId,
          publicationState: "failed",
          failureReason,
          source: "storage.markSessionFailedWithRetry",
          ...(phaseIndex >= 0 ? { currentPhaseIndex: phaseIndex } : {}),
          ...(errorMessage ? { standardError: errorMessage } : {}),
        });
        const emptyBodySha256 = createHash("sha256").update("", "utf8").digest("hex");
        if (
          !isSuccessfulTerminalTruthWriteReceipt(receipt) ||
          receipt.sessionId !== sessionId ||
          receipt.selectedBodySha256 !== emptyBodySha256
        ) {
          console.warn(
            `[markSessionFailedWithRetry] Session ${sessionId}: canonical terminal conflict ` +
            `(${receipt.disposition === "conflict" ? receipt.conflictReason : "invalid_receipt_identity"}); ` +
            `no phase mutation or success side effects emitted`,
          );
          return false;
        }

        const [durable] = await db.select({
          status: sessions.status,
          publicationState: sessions.publicationState,
          terminalDecisionId: sessions.terminalDecisionId,
          terminalDecisionBodySha256: sessions.terminalDecisionBodySha256,
        }).from(sessions).where(eq(sessions.id, sessionId));
        if (
          durable?.status !== "failed" ||
          durable.publicationState !== "failed" ||
          durable.terminalDecisionId !== receipt.canonicalPublicationDecisionId ||
          durable.terminalDecisionBodySha256 !== receipt.selectedBodySha256
        ) {
          console.warn(
            `[markSessionFailedWithRetry] Session ${sessionId}: successful receipt did not match ` +
            `the durable terminal tuple; no phase mutation or success side effects emitted`,
          );
          return false;
        }

        if (receipt.disposition === "committed") {
          await db
            .update(phaseExecutions)
            .set({ status: "failed", updatedAt: sql`CURRENT_TIMESTAMP` })
            .where(and(
              eq(phaseExecutions.sessionId, sessionId),
              sql`status IN ('executing','retrying','running')`,
            ));
        }
        return true;
      } catch (error) {
        console.error(
          `[markSessionFailedWithRetry] Session ${sessionId} attempt ${attempt + 1}/${bound.normalized} failed:`,
          error,
        );
        if (attempt < bound.normalized - 1) {
          await new Promise((resolve) => setTimeout(resolve, 500 * Math.pow(2, attempt)));
        }
      }
    }
    console.error(
      `[CRITICAL] Failed to mark session ${sessionId} as failed after ${bound.normalized} attempts`,
    );
    return false;
  }

  // Task #1611 — Batch-repair null publication_state on terminal sessions.
  // Called exclusively by the post-v2-null-publication-scanner background
  // worker. Each repair is guarded by `publication_state IS NULL` in the
  // WHERE clause so concurrent canonical writes are never overwritten.
  // Returns the count of rows actually updated.
  async repairNullPublicationStates(
    repairs: Array<{ id: number; targetPublicationState: string }>,
  ): Promise<number> {
    // Migration 0103 validated the full terminal tuple + receipt constraint.
    // Runtime repair is therefore diagnostic-only: mutating one column would
    // bypass the canonical decision/body receipt and could manufacture an
    // answer authority that never existed.
    for (const repair of repairs) {
      const row = await this.getSession(repair.id).catch(() => undefined);
      if (!row || row.publicationState !== null) continue;
      await this.createAuditLog({
        sessionId: repair.id,
        action: "terminal_receipt_invariant_violation_detected",
        details: {
          writer: "repairNullPublicationStates",
          status: row.status,
          requestedPublicationState: repair.targetPublicationState,
          mutationApplied: false,
          requiredAction: "operator_migration_or_canonical_reexecution",
        },
      }).catch(() => {});
      console.error(
        `[repairNullPublicationStates][P0] Session ${repair.id}: terminal publication state is null; ` +
        `runtime mutation refused because only persistTerminalTruthAtomic may create terminal authority`,
      );
    }
    return 0;
  }
  async createPhaseExecution(
    execution: Omit<PhaseExecution, "id" | "createdAt" | "updatedAt">,
    capturedGeneration?: number,
  ): Promise<PhaseExecution> {
    capturedGeneration ??= this.recoveryFenceFor(execution.sessionId);
    if (capturedGeneration !== undefined) {
      return db.transaction(async (tx: TransactionDB) => {
        const fence = await tx.execute(sql`
          SELECT id FROM sessions
           WHERE id = ${execution.sessionId}
             AND route_execution_generation = ${capturedGeneration}
             AND status IN ('in_progress', 'running')
           FOR SHARE
        `);
        if ((fence.rows?.length ?? 0) === 0) {
          throw new SessionExecutionFenceLostError(
            execution.sessionId,
            capturedGeneration,
            "storage.createPhaseExecution",
          );
        }
        const [created] = await tx.insert(phaseExecutions).values({
          ...execution,
          updatedAt: new Date(),
        }).onConflictDoUpdate({
          target: [phaseExecutions.sessionId, phaseExecutions.phaseId],
          set: {
            status: execution.status, retries: execution.retries,
            externalConstraintRetries: execution.externalConstraintRetries,
            infrastructureRetries: execution.infrastructureRetries,
            stepHash: execution.stepHash, stepHashTimestamp: execution.stepHashTimestamp,
            phaseInputHash: execution.phaseInputHash, phaseOutputHash: execution.phaseOutputHash,
            proofVersion: execution.proofVersion, providerUsed: execution.providerUsed,
            executionUnitId: execution.executionUnitId, executionMode: execution.executionMode,
            phaseAttemptId: execution.phaseAttemptId, executionRunId: execution.executionRunId,
            attemptOrdinal: execution.attemptOrdinal, supersededByAttemptId: execution.supersededByAttemptId,
            terminalAttemptStatus: execution.terminalAttemptStatus, updatedAt: new Date(),
          },
        }).returning();
        return created;
      });
    }
    const [created] = await db.insert(phaseExecutions).values({
      ...execution,
      updatedAt: new Date(),
    }).onConflictDoUpdate({
      target: [phaseExecutions.sessionId, phaseExecutions.phaseId],
      set: {
        status: execution.status,
        retries: execution.retries,
        externalConstraintRetries: execution.externalConstraintRetries,
        infrastructureRetries: execution.infrastructureRetries,
        stepHash: execution.stepHash,
        stepHashTimestamp: execution.stepHashTimestamp,
        phaseInputHash: execution.phaseInputHash,
        phaseOutputHash: execution.phaseOutputHash,
        proofVersion: execution.proofVersion,
        providerUsed: execution.providerUsed,
        executionUnitId: execution.executionUnitId,
        executionMode: execution.executionMode,
        phaseAttemptId: execution.phaseAttemptId,
        executionRunId: execution.executionRunId,
        attemptOrdinal: execution.attemptOrdinal,
        supersededByAttemptId: execution.supersededByAttemptId,
        terminalAttemptStatus: execution.terminalAttemptStatus,
        updatedAt: new Date(),
      },
    }).returning();
    return created;
  }

  async updatePhaseExecution(id: number, status: string, retries: number, externalConstraintRetries?: number, stepHash?: string, stepHashTimestamp?: string, phaseInputHash?: string, phaseOutputHash?: string, proofVersion?: number, providerUsed?: string, infrastructureRetries?: number, coherenceScore?: number | null, semanticVerdict?: string, terminalAttemptStatus?: "canonical" | "superseded" | null, capturedGeneration?: number): Promise<PhaseExecution> {
    if (capturedGeneration === undefined) {
      const [phase] = await db.select({ sessionId: phaseExecutions.sessionId })
        .from(phaseExecutions).where(eq(phaseExecutions.id, id));
      if (phase) capturedGeneration = this.recoveryFenceFor(phase.sessionId);
    }
    // A terminal-looking executor status is provisional until semantic rerun /
    // verification and phase completion have settled.  Callers must explicitly
    // mark the winning attempt canonical (or an earlier attempt superseded);
    // storage must never infer that disposition from `status` alone.
    const setData: Record<string, unknown> = { status, retries, updatedAt: new Date() };
    if (terminalAttemptStatus !== undefined) {
      setData.terminalAttemptStatus = terminalAttemptStatus;
    }
    if (externalConstraintRetries !== undefined) {
      setData.externalConstraintRetries = externalConstraintRetries;
    }
    if (infrastructureRetries !== undefined) {
      setData.infrastructureRetries = infrastructureRetries;
    }
    if (stepHash !== undefined) {
      setData.stepHash = stepHash;
    }
    if (stepHashTimestamp !== undefined) {
      setData.stepHashTimestamp = stepHashTimestamp;
    }
    if (phaseInputHash !== undefined) {
      setData.phaseInputHash = phaseInputHash;
    }
    if (phaseOutputHash !== undefined) {
      setData.phaseOutputHash = phaseOutputHash;
    }
    if (proofVersion !== undefined) {
      setData.proofVersion = proofVersion;
    }
    if (providerUsed !== undefined) {
      setData.providerUsed = providerUsed;
    }
    if (coherenceScore !== undefined) {
      setData.coherenceScore = coherenceScore;
    }
    if (semanticVerdict !== undefined) {
      setData.semanticVerdict = semanticVerdict;
    }
    if (capturedGeneration === undefined) {
      const [updated] = await db.update(phaseExecutions)
        .set(setData)
        .where(eq(phaseExecutions.id, id))
        .returning();
      if (!updated) {
        throw new Error(`[storage.updatePhaseExecution] phase execution ${id} not found`);
      }
      return updated;
    }

    // Serialize the phase-attempt write against canonical terminal persistence.
    // The shared row lock means either the worker wins first and commits its
    // provisional attempt before terminalization, or the terminal writer wins
    // and this transaction observes the advanced generation/terminal status and
    // refuses the late write.  A snapshot-only EXISTS check is insufficient
    // because it can race an uncommitted terminal UPDATE in another process.
    return db.transaction(async (tx: TransactionDB) => {
      const fence = await tx.execute(sql`
        SELECT id
          FROM sessions
         WHERE id = (
           SELECT session_id FROM phase_executions WHERE id = ${id}
         )
           AND route_execution_generation = ${capturedGeneration}
           AND status IN ('in_progress', 'running')
         FOR SHARE
      `);
      if ((fence.rows?.length ?? 0) === 0) {
        const existing = await tx.select({ sessionId: phaseExecutions.sessionId })
          .from(phaseExecutions)
          .where(eq(phaseExecutions.id, id))
          .limit(1);
        throw new SessionExecutionFenceLostError(
          existing[0]?.sessionId ?? -1,
          capturedGeneration,
          `storage.updatePhaseExecution:${id}`,
        );
      }

      const [updated] = await tx.update(phaseExecutions)
        .set(setData)
        .where(eq(phaseExecutions.id, id))
        .returning();
      if (!updated) {
        throw new Error(`[storage.updatePhaseExecution] phase execution ${id} not found`);
      }
      return updated;
    });
  }

  async getPhaseExecutions(sessionId: number): Promise<PhaseExecution[]> {
    return await db.select().from(phaseExecutions)
      .where(eq(phaseExecutions.sessionId, sessionId))
      .orderBy(desc(phaseExecutions.createdAt));
  }

  /**
   * Append one terminal attempt to the phase-disposition ledger and make it
   * canonical for the exact (session, plan revision, generation, phase) scope.
   *
   * The sessions row is locked while the generation/plan fence is checked and
   * the old canonical row is superseded. This makes duplicate calls idempotent,
   * serializes competing attempts, and prevents a late worker from recording a
   * disposition for a superseded route generation or execution plan.
   */
  async persistPhaseDisposition(
    params: PersistPhaseDispositionParams,
  ): Promise<PersistPhaseDispositionResult> {
    const allowed: ReadonlySet<string> = new Set([
      "passed", "degraded", "timed_out", "failed", "blocked",
      "skipped", "inapplicable", "cancelled",
    ]);
    if (!allowed.has(params.disposition)) {
      throw new Error(`[storage.persistPhaseDisposition] invalid disposition '${params.disposition}'`);
    }
    if (!params.planId.trim() || !params.phaseId.trim() || params.planRevision < 1) {
      throw new Error("[storage.persistPhaseDisposition] planId, phaseId, and positive planRevision are required");
    }

    const details = sanitizePhaseDispositionDetails(params.details);
    return db.transaction(async (tx: TransactionDB) => {
      const fence = await tx.execute(sql`
        SELECT
          status AS "actualStatus",
          route_execution_generation AS "actualGeneration",
          adaptive_intelligence #>> '{executionPlan,planId}' AS "actualPlanId",
          COALESCE(
            (adaptive_intelligence #>> '{executionPlan,planRevision}')::integer,
            CASE WHEN adaptive_intelligence #>> '{executionPlan,planId}' IS NOT NULL THEN 1 ELSE NULL END
          ) AS "actualPlanRevision"
        FROM sessions
        WHERE id = ${params.sessionId}
        FOR UPDATE
      `);
      const live = (fence.rows?.[0] ?? null) as {
        actualStatus?: string | null;
        actualGeneration?: number | string | null;
        actualPlanId?: string | null;
        actualPlanRevision?: number | string | null;
      } | null;
      const actualGeneration = live?.actualGeneration == null
        ? null
        : Number(live.actualGeneration);
      if (live?.actualStatus && PROTECTED_TERMINAL_STATUS_SET.has(live.actualStatus as TerminalStatus)) {
        return {
          status: "stale_generation" as const,
          expectedGeneration: params.routeExecutionGeneration,
          actualGeneration: null,
        };
      }
      if (actualGeneration !== params.routeExecutionGeneration) {
        return {
          status: "stale_generation" as const,
          expectedGeneration: params.routeExecutionGeneration,
          actualGeneration,
        };
      }

      const actualPlanId = live?.actualPlanId ?? null;
      const actualPlanRevision = live?.actualPlanRevision == null
        ? null
        : Number(live.actualPlanRevision);
      if (actualPlanId !== params.planId || actualPlanRevision !== params.planRevision) {
        return {
          status: "stale_plan" as const,
          expectedPlanId: params.planId,
          actualPlanId,
          expectedPlanRevision: params.planRevision,
          actualPlanRevision,
        };
      }

      let execution: PhaseExecution | undefined;
      if (params.phaseExecutionId != null) {
        [execution] = await tx.select().from(phaseExecutions)
          .where(and(
            eq(phaseExecutions.id, params.phaseExecutionId),
            eq(phaseExecutions.sessionId, params.sessionId),
            eq(phaseExecutions.phaseId, params.phaseId),
          ))
          .limit(1);
      } else {
        [execution] = await tx.select().from(phaseExecutions)
          .where(and(
            eq(phaseExecutions.sessionId, params.sessionId),
            eq(phaseExecutions.phaseId, params.phaseId),
          ))
          .limit(1);
      }

      const attemptId = params.attemptId?.trim()
        || execution?.phaseAttemptId?.trim()
        || `${params.source}:${params.phaseId}:${params.disposition}`;
      const scopePredicate = and(
        eq(phaseDispositions.sessionId, params.sessionId),
        eq(phaseDispositions.planId, params.planId),
        eq(phaseDispositions.planRevision, params.planRevision),
        eq(phaseDispositions.routeExecutionGeneration, params.routeExecutionGeneration),
        eq(phaseDispositions.phaseId, params.phaseId),
      );

      const [existingAttempt] = await tx.select().from(phaseDispositions)
        .where(and(scopePredicate, eq(phaseDispositions.attemptId, attemptId)))
        .limit(1);
      if (existingAttempt) {
        if (existingAttempt.disposition === params.disposition) {
          return { status: "already_committed" as const, disposition: existingAttempt };
        }
        const [canonical] = await tx.select().from(phaseDispositions)
          .where(and(scopePredicate, eq(phaseDispositions.isCanonical, true)))
          .limit(1);
        return {
          status: "attempt_conflict" as const,
          canonical: canonical ?? existingAttempt,
        };
      }

      const [canonical] = await tx.select().from(phaseDispositions)
        .where(and(scopePredicate, eq(phaseDispositions.isCanonical, true)))
        .limit(1);
      // A semantically accepted repair is the sole settlement authority for
      // this phase scope. Completion signals emitted after the repair (including
      // restart recovery) describe the old execution checkpoint and must not
      // supersede the repaired disposition.
      if (canonical?.source === "semantic_repair") {
        return { status: "already_committed" as const, disposition: canonical };
      }
      const maxOrdinalRows = await tx.select({ maxOrdinal: sql<number>`COALESCE(MAX(${phaseDispositions.attemptOrdinal}), 0)` })
        .from(phaseDispositions)
        .where(scopePredicate);
      const maxOrdinal = Number(maxOrdinalRows[0]?.maxOrdinal ?? 0);
      const requestedOrdinal = params.attemptOrdinal == null
        ? maxOrdinal + 1
        : Math.trunc(params.attemptOrdinal);
      if (requestedOrdinal < 1 || (canonical && requestedOrdinal <= canonical.attemptOrdinal)) {
        return {
          status: "attempt_conflict" as const,
          canonical: canonical!,
        };
      }

      if (canonical) {
        await tx.update(phaseDispositions)
          .set({ isCanonical: false, supersededAt: new Date() })
          .where(eq(phaseDispositions.id, canonical.id));
      }
      const [created] = await tx.insert(phaseDispositions).values({
        sessionId: params.sessionId,
        planId: params.planId,
        planRevision: params.planRevision,
        routeExecutionGeneration: params.routeExecutionGeneration,
        phaseId: params.phaseId,
        phaseExecutionId: params.phaseExecutionId ?? execution?.id ?? null,
        attemptId,
        attemptOrdinal: requestedOrdinal,
        disposition: params.disposition,
        isCanonical: true,
        source: params.source,
        reason: params.reason ?? null,
        details,
      }).returning();
      return { status: "committed" as const, disposition: created };
    });
  }

  /**
   * Atomically commit a semantically validated repair without mutating the
   * original phase_executions checkpoint.  The session row lock is deliberately
   * held across every fence, receipt, disposition, and audit write.
   */
  async commitSemanticRepairAttempt(
    params: CommitSemanticRepairAttemptParams,
  ): Promise<CommitSemanticRepairAttemptResult> {
    if (
      !params.planId.trim() || !params.phaseId.trim() || !params.repairAttemptId.trim() ||
      params.planRevision < 1 || !SHA256_HEX.test(params.originalPhaseOutputHash) ||
      !SHA256_HEX.test(params.repairOutputHash)
    ) {
      throw new Error("[storage.commitSemanticRepairAttempt] plan, phase, repair attempt, positive revision, and SHA-256 hashes are required");
    }
    if (createHash("sha256").update(params.repairContent, "utf8").digest("hex") !== params.repairOutputHash) {
      throw new Error("[storage.commitSemanticRepairAttempt] repairContent does not match repairOutputHash");
    }
    for (const [field, value] of Object.entries({
      repairProof: params.repairProof,
      validator: params.validator,
      provenance: params.provenance,
      safeMetadata: params.safeMetadata,
    })) assertSafeSemanticReceiptJson(value, field);

    return db.transaction(async (tx: TransactionDB) => {
      const fence = await tx.execute(sql`
        SELECT
          status AS "actualStatus",
          route_execution_generation AS "actualGeneration",
          adaptive_intelligence #>> '{executionPlan,planId}' AS "actualPlanId",
          COALESCE(
            (adaptive_intelligence #>> '{executionPlan,planRevision}')::integer,
            CASE WHEN adaptive_intelligence #>> '{executionPlan,planId}' IS NOT NULL THEN 1 ELSE NULL END
          ) AS "actualPlanRevision"
        FROM sessions
        WHERE id = ${params.sessionId}
        FOR UPDATE
      `);
      const live = (fence.rows?.[0] ?? null) as {
        actualStatus?: string | null; actualGeneration?: number | string | null;
        actualPlanId?: string | null; actualPlanRevision?: number | string | null;
      } | null;
      const actualGeneration = live?.actualGeneration == null ? null : Number(live.actualGeneration);
      if (!live || !live.actualStatus || !["in_progress", "running"].includes(live.actualStatus) ||
          actualGeneration !== params.routeExecutionGeneration) {
        throw new SessionExecutionFenceLostError(
          params.sessionId, params.routeExecutionGeneration, "storage.commitSemanticRepairAttempt",
        );
      }
      const actualPlanRevision = live.actualPlanRevision == null ? null : Number(live.actualPlanRevision);
      if (live.actualPlanId !== params.planId || actualPlanRevision !== params.planRevision) {
        throw new Error(
          `[storage.commitSemanticRepairAttempt] execution plan fence lost for session ${params.sessionId}: ` +
          `expected ${params.planId}@${params.planRevision}, got ${live.actualPlanId ?? "<none>"}@${actualPlanRevision ?? "<none>"}`,
        );
      }

      const [execution] = await tx.select().from(phaseExecutions).where(and(
        eq(phaseExecutions.id, params.phaseExecutionId),
        eq(phaseExecutions.sessionId, params.sessionId),
        eq(phaseExecutions.phaseId, params.phaseId),
      )).limit(1);
      if (!execution || execution.phaseOutputHash !== params.originalPhaseOutputHash) {
        throw new Error("[storage.commitSemanticRepairAttempt] original phase execution output hash fence lost");
      }

      const receiptScope = and(
        eq(semanticRepairAttempts.sessionId, params.sessionId),
        eq(semanticRepairAttempts.planId, params.planId),
        eq(semanticRepairAttempts.planRevision, params.planRevision),
        eq(semanticRepairAttempts.routeExecutionGeneration, params.routeExecutionGeneration),
        eq(semanticRepairAttempts.phaseId, params.phaseId),
        eq(semanticRepairAttempts.repairAttemptId, params.repairAttemptId),
      );
      const [existing] = await tx.select().from(semanticRepairAttempts).where(receiptScope).limit(1);
      const dispositionAttemptId = `semantic-repair:${params.repairAttemptId}`;
      if (existing) {
        const samePayload =
          existing.phaseExecutionId === params.phaseExecutionId &&
          existing.originalPhaseOutputHash === params.originalPhaseOutputHash &&
          existing.repairContent === params.repairContent &&
          existing.repairOutputHash === params.repairOutputHash &&
          stableReceiptJson(existing.repairProof) === stableReceiptJson(params.repairProof) &&
          stableReceiptJson(existing.validator) === stableReceiptJson(params.validator) &&
          stableReceiptJson(existing.provenance) === stableReceiptJson(params.provenance) &&
          stableReceiptJson(existing.safeMetadata) === stableReceiptJson(params.safeMetadata);
        if (!samePayload) {
          throw new Error("[storage.commitSemanticRepairAttempt] conflicting payload for existing repair attempt");
        }
        const [disposition] = await tx.select().from(phaseDispositions).where(and(
          eq(phaseDispositions.sessionId, params.sessionId),
          eq(phaseDispositions.planId, params.planId),
          eq(phaseDispositions.planRevision, params.planRevision),
          eq(phaseDispositions.routeExecutionGeneration, params.routeExecutionGeneration),
          eq(phaseDispositions.phaseId, params.phaseId),
          eq(phaseDispositions.attemptId, dispositionAttemptId),
        )).limit(1);
        if (!disposition) throw new Error("[storage.commitSemanticRepairAttempt] existing repair receipt has no disposition");
        return { status: "already_committed", repairAttempt: existing, disposition };
      }

      const dispositionScope = and(
        eq(phaseDispositions.sessionId, params.sessionId),
        eq(phaseDispositions.planId, params.planId),
        eq(phaseDispositions.planRevision, params.planRevision),
        eq(phaseDispositions.routeExecutionGeneration, params.routeExecutionGeneration),
        eq(phaseDispositions.phaseId, params.phaseId),
      );
      const [canonical] = await tx.select().from(phaseDispositions)
        .where(and(dispositionScope, eq(phaseDispositions.isCanonical, true))).limit(1);
      if (canonical?.source === "semantic_repair") {
        // A concurrent generator lost the race. Return the existing canonical
        // receipt so its caller can rehydrate those exact bytes rather than
        // retaining or publishing its competing candidate.
        const [accepted] = await tx.select().from(semanticRepairAttempts).where(and(
          eq(semanticRepairAttempts.sessionId, params.sessionId),
          eq(semanticRepairAttempts.planId, params.planId),
          eq(semanticRepairAttempts.planRevision, params.planRevision),
          eq(semanticRepairAttempts.routeExecutionGeneration, params.routeExecutionGeneration),
          eq(semanticRepairAttempts.phaseId, params.phaseId),
          eq(semanticRepairAttempts.originalPhaseOutputHash, params.originalPhaseOutputHash),
        )).limit(1);
        if (!accepted) throw new Error("[storage.commitSemanticRepairAttempt] semantic-repair disposition lacks receipt");
        return { status: "already_committed", repairAttempt: accepted, disposition: canonical };
      }
      const ordinalRows = await tx.select({
        maxOrdinal: sql<number>`COALESCE(MAX(${phaseDispositions.attemptOrdinal}), 0)`,
      }).from(phaseDispositions).where(dispositionScope);
      if (canonical) {
        await tx.update(phaseDispositions).set({ isCanonical: false, supersededAt: new Date() })
          .where(eq(phaseDispositions.id, canonical.id));
      }
      const [repairAttempt] = await tx.insert(semanticRepairAttempts).values({
        sessionId: params.sessionId, planId: params.planId, planRevision: params.planRevision,
        routeExecutionGeneration: params.routeExecutionGeneration, phaseId: params.phaseId,
        phaseExecutionId: params.phaseExecutionId, repairAttemptId: params.repairAttemptId,
        originalPhaseOutputHash: params.originalPhaseOutputHash, repairContent: params.repairContent,
        repairOutputHash: params.repairOutputHash, repairProof: params.repairProof,
        validator: params.validator, provenance: params.provenance, safeMetadata: params.safeMetadata,
      }).returning();
      const [disposition] = await tx.insert(phaseDispositions).values({
        sessionId: params.sessionId, planId: params.planId, planRevision: params.planRevision,
        routeExecutionGeneration: params.routeExecutionGeneration, phaseId: params.phaseId,
        phaseExecutionId: params.phaseExecutionId, attemptId: dispositionAttemptId,
        attemptOrdinal: Number(ordinalRows[0]?.maxOrdinal ?? 0) + 1, disposition: "passed",
        isCanonical: true, source: "semantic_repair",
        reason: "semantic repair independently validated",
        details: {
          repairAttemptId: params.repairAttemptId,
          originalPhaseOutputHash: params.originalPhaseOutputHash,
          repairOutputHash: params.repairOutputHash,
        },
      }).returning();
      await tx.insert(auditLogs).values({
        sessionId: params.sessionId, phaseExecutionId: params.phaseExecutionId, action: "phase_passed",
        details: {
          phaseId: params.phaseId, repairAttemptId: params.repairAttemptId,
          semanticRepair: true, originalPhaseOutputHash: params.originalPhaseOutputHash,
          repairOutputHash: params.repairOutputHash, ...params.safeMetadata,
        },
      });
      return { status: "committed", repairAttempt, disposition };
    });
  }

  async resolveCanonicalSemanticRepairAttempt(
    scope: PhaseDispositionScope & { phaseId: string; originalPhaseOutputHash: string },
  ): Promise<CanonicalSemanticRepairResolution> {
    if (!SHA256_HEX.test(scope.originalPhaseOutputHash)) {
      return { status: "invalid", reason: "original_hash_invalid" };
    }
    const [receipt] = await db.select().from(semanticRepairAttempts).where(and(
      eq(semanticRepairAttempts.sessionId, scope.sessionId),
      eq(semanticRepairAttempts.planId, scope.planId),
      eq(semanticRepairAttempts.planRevision, scope.planRevision),
      eq(semanticRepairAttempts.routeExecutionGeneration, scope.routeExecutionGeneration),
      eq(semanticRepairAttempts.phaseId, scope.phaseId),
      eq(semanticRepairAttempts.originalPhaseOutputHash, scope.originalPhaseOutputHash),
    )).orderBy(desc(semanticRepairAttempts.id)).limit(1);
    if (!receipt) return { status: "missing" };
    if (createHash("sha256").update(receipt.repairContent, "utf8").digest("hex") !== receipt.repairOutputHash) {
      return { status: "invalid", reason: "repair_content_hash_mismatch" };
    }
    const proof = receipt.repairProof as Record<string, unknown> | null;
    const provenance = receipt.provenance as Record<string, unknown> | null;
    if (
      proof?.verifierVerdict !== "pass" ||
      proof?.originalManifestHash == null ||
      proof?.candidateManifestHash == null ||
      (receipt.validator as Record<string, unknown> | null)?.passed !== true ||
      provenance?.candidateOutputHash !== receipt.repairOutputHash
    ) {
      return { status: "invalid", reason: "repair_provenance_binding_invalid" };
    }
    return { status: "found", repairAttempt: receipt };
  }

  async getPhaseDispositionsForPlan(
    scope: PhaseDispositionScope,
  ): Promise<PhaseDisposition[]> {
    const rows = await db.select().from(phaseDispositions)
      .where(and(
        eq(phaseDispositions.sessionId, scope.sessionId),
        eq(phaseDispositions.planId, scope.planId),
        eq(phaseDispositions.planRevision, scope.planRevision),
        eq(phaseDispositions.routeExecutionGeneration, scope.routeExecutionGeneration),
        eq(phaseDispositions.isCanonical, true),
      ))
      .orderBy(asc(phaseDispositions.id));
    return rows.map((row) => ({
      ...row,
      details: sanitizePhaseDispositionDetails(row.details),
    }));
  }

  /**
   * Backfill the current sealed-plan scope from every durable predecessor,
   * then return the canonical ledger snapshot.  The audit fallback is an
   * explicit uncapped DB query over terminal actions; it exists only to
   * migrate pre-ledger sessions and can never lose early receipts to the
   * getAuditLogs latest-N cap that caused session 45602.
   */
  async reconcilePhaseDispositionsForPlan(
    params: ReconcilePhaseDispositionsParams,
  ): Promise<ReconcilePhaseDispositionsResult> {
    const live = await this.getSession(params.sessionId);
    const actualGeneration = live?.routeExecutionGeneration ?? null;
    if (actualGeneration !== params.routeExecutionGeneration) {
      return {
        status: "stale_generation",
        expectedGeneration: params.routeExecutionGeneration,
        actualGeneration,
      };
    }
    const liveAI = (live?.adaptiveIntelligence ?? null) as Record<string, unknown> | null;
    const livePlan = (liveAI?.executionPlan ?? null) as Record<string, unknown> | null;
    const actualPlanId = typeof livePlan?.planId === "string" ? livePlan.planId : null;
    const actualPlanRevision = typeof livePlan?.planRevision === "number"
      ? livePlan.planRevision
      : actualPlanId ? 1 : null;
    if (actualPlanId !== params.planId || actualPlanRevision !== params.planRevision) {
      return {
        status: "stale_plan",
        expectedPlanId: params.planId,
        actualPlanId,
        expectedPlanRevision: params.planRevision,
        actualPlanRevision,
      };
    }

    const plannedIds = [...new Set(params.plannedPhases.map((phase) => phase.phaseId.trim()).filter(Boolean))];
    if (plannedIds.length === 0) {
      return {
        status: "reconciled",
        dispositions: [],
        importedFromPriorPlan: 0,
        importedFromAudit: 0,
        importedFromExecutions: 0,
        declaredInapplicable: 0,
      };
    }

    const alreadySettled = await this.getPhaseDispositionsForPlan(params);
    const alreadySettledIds = new Set(alreadySettled.map((row) => row.phaseId));
    if (plannedIds.every((phaseId) => alreadySettledIds.has(phaseId))) {
      return {
        status: "reconciled",
        dispositions: alreadySettled,
        importedFromPriorPlan: 0,
        importedFromAudit: 0,
        importedFromExecutions: 0,
        declaredInapplicable: 0,
      };
    }

    let importedFromPriorPlan = 0;
    let importedFromAudit = 0;
    let importedFromExecutions = 0;
    let declaredInapplicable = 0;
    const persist = async (
      input: Omit<PersistPhaseDispositionParams, keyof PhaseDispositionScope>,
    ): Promise<ReconcilePhaseDispositionsResult | null> => {
      const result = await this.persistPhaseDisposition({ ...params, ...input });
      if (result.status === "stale_generation" || result.status === "stale_plan") return result;
      return null;
    };

    const priorPlanRows = await db.select().from(phaseDispositions)
      .where(and(
        eq(phaseDispositions.sessionId, params.sessionId),
        eq(phaseDispositions.routeExecutionGeneration, params.routeExecutionGeneration),
        eq(phaseDispositions.isCanonical, true),
        inArray(phaseDispositions.phaseId, plannedIds),
      ))
      .orderBy(asc(phaseDispositions.id));
    for (const row of priorPlanRows) {
      if (
        alreadySettledIds.has(row.phaseId) ||
        (row.planId === params.planId && row.planRevision === params.planRevision)
      ) continue;
      const fenceLoss = await persist({
        phaseId: row.phaseId,
        disposition: row.disposition as PhaseDispositionValue,
        source: "plan_revision_reconciliation",
        reason: `copied from superseded plan ${row.planId}@${row.planRevision}`,
        details: { predecessorDispositionId: row.id },
        phaseExecutionId: row.phaseExecutionId,
        attemptId: `plan-reconciliation:${row.id}`,
      });
      if (fenceLoss) return fenceLoss;
      importedFromPriorPlan += 1;
    }

    const terminalAuditActions = [
      "phase_passed", "phase_degraded", "phase_failed",
      "phase_skipped_psych_irrelevant", "phase_skipped_irrelevant",
      "phase_skipped_sufficiency", "route_contamination_blocked",
      "phase_completion_signal", "phase_plan_amended", "terminal_exit_triggered",
    ];
    const legacyEvents = await db.select().from(auditLogs)
      .where(and(
        eq(auditLogs.sessionId, params.sessionId),
        inArray(auditLogs.action, terminalAuditActions),
      ))
      .orderBy(asc(auditLogs.id));
    for (const event of legacyEvents) {
      const details = (event.details ?? null) as Record<string, unknown> | null;
      const scopeMatches = legacyPhaseEvidenceMatchesScope(params, {
        planId: details?.planId ?? details?.executionPlanId,
        planRevision: details?.planRevision ?? details?.executionPlanRevision,
        routeExecutionGeneration:
          details?.routeExecutionGeneration ?? details?.capturedGeneration,
      });
      if (!scopeMatches) continue;
      const aggregatePhaseIds = event.action === "phase_plan_amended"
        ? details?.removedPhaseIds
        : event.action === "terminal_exit_triggered"
          ? details?.remainingPhasesSkipped
          : null;
      if (Array.isArray(aggregatePhaseIds)) {
        for (const aggregatePhaseId of aggregatePhaseIds) {
          if (
            typeof aggregatePhaseId !== "string" ||
            !plannedIds.includes(aggregatePhaseId) ||
            alreadySettledIds.has(aggregatePhaseId)
          ) continue;
          const aggregateDisposition: PhaseDispositionValue = event.action === "phase_plan_amended"
            ? "inapplicable"
            : "skipped";
          const fenceLoss = await persist({
            phaseId: aggregatePhaseId,
            disposition: aggregateDisposition,
            source: "legacy_aggregate_skip_reconciliation",
            reason: `uncapped aggregate phase disposition import (${event.action})`,
            details: { auditLogId: event.id, auditAction: event.action },
            attemptId: `legacy-audit:${event.id}:${aggregatePhaseId}`,
          });
          if (fenceLoss) return fenceLoss;
          importedFromAudit += 1;
        }
        continue;
      }
      const phaseId = typeof details?.phaseId === "string" ? details.phaseId : null;
      if (!phaseId || !plannedIds.includes(phaseId) || alreadySettledIds.has(phaseId)) continue;
      let disposition: PhaseDispositionValue | null = null;
      if (event.action === "phase_passed") disposition = "passed";
      else if (event.action === "phase_degraded") disposition = "degraded";
      else if (event.action === "phase_failed") disposition = "failed";
      else if (event.action === "phase_skipped_psych_irrelevant" || event.action === "route_contamination_blocked") disposition = "inapplicable";
      else if (event.action === "phase_skipped_irrelevant" || event.action === "phase_skipped_sufficiency") disposition = "skipped";
      else if (event.action === "phase_completion_signal") {
        const status = typeof details?.status === "string" ? details.status.toUpperCase() : "";
        disposition = status === "PASS" ? "passed"
          : status === "PARTIAL" ? "degraded"
          : status === "BLOCKED" ? "blocked"
          : status === "FAILED" ? "failed"
          : null;
      }
      if (!disposition) continue;
      const fenceLoss = await persist({
        phaseId,
        disposition,
        source: "legacy_audit_reconciliation",
        reason: `uncapped terminal audit import (${event.action})`,
        details: { auditLogId: event.id, auditAction: event.action },
        attemptId: `legacy-audit:${event.id}`,
      });
      if (fenceLoss) return fenceLoss;
      importedFromAudit += 1;
    }

    const executions = await this.getPhaseExecutions(params.sessionId);
    for (const execution of executions) {
      if (
        !legacyPhaseEvidenceMatchesScope(params, null) ||
        alreadySettledIds.has(execution.phaseId) ||
        !plannedIds.includes(execution.phaseId) ||
        execution.terminalAttemptStatus !== "canonical"
      ) continue;
      const normalized = execution.status === "passed" ? "passed"
        : execution.status === "degraded" ? "degraded"
        : execution.status === "timed_out" ? "timed_out"
        : execution.status === "failed" ? "failed"
        : execution.status === "blocked" ? "blocked"
        : execution.status === "cancelled" ? "cancelled"
        : null;
      if (!normalized) continue;
      const fenceLoss = await persist({
        phaseId: execution.phaseId,
        disposition: normalized,
        source: "canonical_phase_execution_reconciliation",
        reason: "legacy mutable execution snapshot imported into scoped ledger",
        details: { phaseExecutionStatus: execution.status },
        phaseExecutionId: execution.id,
        attemptId: `legacy-phase-execution:${execution.id}:${execution.status}`,
      });
      if (fenceLoss) return fenceLoss;
      importedFromExecutions += 1;
    }

    const planInapplicablePhaseIds = derivePlanInapplicablePhaseIds(params.plannedPhases);
    for (const planned of params.plannedPhases) {
      const phaseId = planned.phaseId.trim();
      if (!planInapplicablePhaseIds.has(phaseId)) continue;
      const declaredDirectly = planned.eligibility === "inapplicable";
      const fenceLoss = await persist({
        phaseId,
        disposition: "inapplicable",
        source: declaredDirectly
          ? "sealed_execution_plan"
          : "sealed_execution_plan_prerequisite_cascade",
        reason: declaredDirectly
          ? "phase declared inapplicable by sealed plan"
          : "all declared prerequisites are inapplicable in sealed plan",
        details: declaredDirectly
          ? null
          : {
              prerequisitePhaseIds: planned.prerequisitePhaseIds ?? [],
              cascadeRule: "all_prerequisites_inapplicable",
            },
        attemptId: `sealed-plan-inapplicable:${params.planId}:${params.planRevision}:${phaseId}`,
      });
      if (fenceLoss) return fenceLoss;
      declaredInapplicable += 1;
    }

    return {
      status: "reconciled",
      dispositions: await this.getPhaseDispositionsForPlan(params),
      importedFromPriorPlan,
      importedFromAudit,
      importedFromExecutions,
      declaredInapplicable,
    };
  }

  async getAuditLogs(sessionId?: number, limit?: number): Promise<AuditLog[]> {
    const cap = Math.min(limit ?? 1000, 5000);
    return retryQuery(async () => {
      let query = db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).$dynamic();
      if (sessionId) {
        query = query.where(eq(auditLogs.sessionId, sessionId));
      }
      query = query.limit(cap);
      const rows = await query as AuditLog[];
      return rows;
    }, 3, `getAuditLogs(${sessionId ?? "all"})`);
  }

  async getAuditLogsBatch(sessionIds: number[], sinceMinutes: number = 60): Promise<Map<number, AuditLog[]>> {
    const result = new Map<number, AuditLog[]>();
    if (sessionIds.length === 0) return result;
    const cutoff = new Date(Date.now() - sinceMinutes * 60 * 1000);
    return retryQuery(async () => {
      const rows = await db.select().from(auditLogs)
        .where(and(
          sql`${auditLogs.sessionId} IN (${sql.join(sessionIds.map(id => sql`${id}`), sql`, `)})`,
          gte(auditLogs.createdAt, cutoff),
        ))
        .orderBy(desc(auditLogs.createdAt)) as AuditLog[];
      for (const row of rows) {
        if (row.sessionId == null) continue;
        const arr = result.get(row.sessionId);
        if (arr) {
          arr.push(row);
        } else {
          result.set(row.sessionId, [row]);
        }
      }
      return result;
    }, 3, `getAuditLogsBatch(${sessionIds.length} sessions)`);
  }

  async createAuditLog(log: Pick<AuditLog, "sessionId" | "action"> & Partial<Omit<AuditLog, "id" | "createdAt">>): Promise<AuditLog> {
    const recoveryGeneration = log.sessionId == null ? undefined : this.recoveryFenceFor(log.sessionId);
    if (recoveryGeneration !== undefined && log.sessionId != null) {
      const result = await this.createAuditLogIfGenerationMatches(
        log.sessionId,
        recoveryGeneration,
        (() => {
          const { sessionId: _sessionId, ...audit } = log;
          return audit;
        })(),
        true,
      );
      if (!result.written) {
        throw new SessionExecutionFenceLostError(log.sessionId, recoveryGeneration, "storage.createAuditLog");
      }
      // The caller only uses this value for observability; preserve the legacy
      // return shape without a second, unfenced lookup/write.
      return { ...log, id: 0, createdAt: new Date() } as AuditLog;
    }
    return retryQuery(async () => {
      const [created] = await db.insert(auditLogs).values(log as typeof auditLogs.$inferInsert).returning();
      return created as AuditLog;
    }, 3, `createAuditLog(${log.sessionId}, ${log.action})`);
  }

  // Task #1026 — diagnostic-only Runtime Attribution Audit.
  async createRuntimeAttributionRecord(
    record: InsertRuntimeAttributionRecord,
  ): Promise<RuntimeAttributionRecord> {
    return retryQuery(async () => {
      const [created] = await db
        .insert(runtimeAttributionRecords)
        .values(record as typeof runtimeAttributionRecords.$inferInsert)
        .returning();
      return created as RuntimeAttributionRecord;
    }, 3, `createRuntimeAttributionRecord(${record.sessionId})`);
  }

  async getRuntimeAttributionRecords(
    opts: { sinceMinutes?: number; limit?: number } = {},
  ): Promise<RuntimeAttributionRecord[]> {
    const { sinceMinutes, limit } = opts;
    return retryQuery(async () => {
      let query = db.select().from(runtimeAttributionRecords)
        .orderBy(desc(runtimeAttributionRecords.createdAt))
        .$dynamic();
      if (sinceMinutes && sinceMinutes > 0) {
        const cutoff = new Date(Date.now() - sinceMinutes * 60 * 1000);
        query = query.where(gte(runtimeAttributionRecords.createdAt, cutoff));
      }
      if (limit && limit > 0) {
        query = query.limit(limit);
      }
      return await query as RuntimeAttributionRecord[];
    }, 3, `getRuntimeAttributionRecords()`);
  }

  // ─────────────────────────────────────────────────────────────────────
  // Task #1103 — synthesis_attempts lease + heartbeat ledger.
  //
  // Per-rung row that the synthesizer's `runLadderRung` writes (acquire on
  // entry, heartbeat every 15s, complete on success, fail on exception)
  // and that the watchdog reaps when the heartbeat goes silent for longer
  // than the rung's expectedTimeoutMs + grace. This is the single source
  // of truth that fixes the production-#93 hang: the legacy heartbeat
  // ticked on a wall clock and could not tell a wedged provider call from
  // a healthy one, so the watchdog never intervened.
  // ─────────────────────────────────────────────────────────────────────
  async acquireSynthesisAttempt(input: {
    sessionId: number;
    attemptId: string;
    ladderStep: string;
    expectedTimeoutMs: number;
  }): Promise<SynthesisAttempt> {
    return retryQuery(async () => {
      const [row] = await db.insert(synthesisAttempts).values({
        sessionId: input.sessionId,
        attemptId: input.attemptId,
        ladderStep: input.ladderStep,
        expectedTimeoutMs: input.expectedTimeoutMs,
        status: "running",
      } as typeof synthesisAttempts.$inferInsert).returning();
      return row as SynthesisAttempt;
    }, 3, `acquireSynthesisAttempt(${input.sessionId}, ${input.ladderStep})`);
  }

  async heartbeatSynthesisAttempt(attemptId: string): Promise<void> {
    // Heartbeat is best-effort, so a single retry is fine — we'd rather
    // miss one beat than block the synthesizer's progress. The watchdog's
    // grace window absorbs occasional misses.
    await retryQuery(async () => {
      await db.update(synthesisAttempts)
        .set({ lastHeartbeatAt: new Date() })
        .where(and(
          eq(synthesisAttempts.attemptId, attemptId),
          eq(synthesisAttempts.status, "running"),
        ));
    }, 1, `heartbeatSynthesisAttempt(${attemptId})`);
  }

  async completeSynthesisAttempt(attemptId: string, providerCallId: string | null): Promise<void> {
    await retryQuery(async () => {
      await db.update(synthesisAttempts)
        .set({
          status: "succeeded",
          providerCallId: providerCallId ?? null,
          completedAt: new Date(),
        })
        // Only transition from "running" — a watchdog-reaped row in
        // "stalled" must not be silently overwritten if a late success
        // arrives after the abort has already escalated.
        .where(and(
          eq(synthesisAttempts.attemptId, attemptId),
          eq(synthesisAttempts.status, "running"),
        ));
    }, 3, `completeSynthesisAttempt(${attemptId})`);
  }

  async failSynthesisAttempt(attemptId: string, reason: string): Promise<void> {
    await retryQuery(async () => {
      await db.update(synthesisAttempts)
        .set({
          status: "failed",
          abortReason: reason.slice(0, 1000),
          completedAt: new Date(),
        })
        .where(and(
          eq(synthesisAttempts.attemptId, attemptId),
          eq(synthesisAttempts.status, "running"),
        ));
    }, 3, `failSynthesisAttempt(${attemptId})`);
  }

  async reapStalledSynthesisAttempts(graceMs: number): Promise<SynthesisAttempt[]> {
    // A row is stalled iff it's still 'running' AND
    //   now - last_heartbeat_at > expected_timeout_ms + graceMs.
    // We do the transition in a single UPDATE ... RETURNING so two watchdog
    // ticks racing each other can't both claim the same row — Postgres
    // serializes the row updates and the loser sees zero affected rows.
    return retryQuery(async () => {
      const rows = await db.execute(sql`
        UPDATE synthesis_attempts
           SET status = 'stalled',
               abort_reason = COALESCE(abort_reason,
                 'synthesis_stalled_no_heartbeat'),
               completed_at = NOW()
         WHERE status = 'running'
           AND last_heartbeat_at <
               NOW() - (
                 (expected_timeout_ms + ${graceMs}) * INTERVAL '1 millisecond'
               )
         RETURNING *
      `);
      const list = (rows as unknown as { rows?: unknown[] }).rows
        ?? (rows as unknown as unknown[]);
      return (list as SynthesisAttempt[]) ?? [];
    }, 3, `reapStalledSynthesisAttempts(grace=${graceMs}ms)`);
  }

  async getActiveSynthesisAttempts(sessionId: number): Promise<SynthesisAttempt[]> {
    return retryQuery(async () => {
      const rows = await db.select().from(synthesisAttempts)
        .where(and(
          eq(synthesisAttempts.sessionId, sessionId),
          eq(synthesisAttempts.status, "running"),
        ))
        .orderBy(desc(synthesisAttempts.startedAt)) as SynthesisAttempt[];
      return rows;
    }, 3, `getActiveSynthesisAttempts(${sessionId})`);
  }

  // ─────────────────────────────────────────────────────────────────────
  // Task #1103 — explicit baseline lifecycle.
  //
  // The original baseline IIFE in routes.ts wrote outcome only into
  // `baselineError` (text) on failure, with no machine-readable status, no
  // retry counter, and no way for a manual retry route to know whether the
  // last attempt was a transient 5xx versus a hard logical failure. These
  // helpers are the single writers the new `runBaselineWithLifecycle`
  // helper and the `POST /baseline/retry` route call.
  // ─────────────────────────────────────────────────────────────────────
  async setBaselineStatus(
    sessionId: number,
    status: "pending" | "running" | "retrying" | "succeeded" | "failed" | "timed_out" | "credits_exhausted" | "failed_over" | "unavailable",
    opts: {
      retryAvailable?: boolean;
      lastError?: string | null;
      bumpAttemptAt?: boolean;
      errorCode?: string | null;
      completedAt?: Date | null;
    } = {},
  ): Promise<void> {
    await retryQuery(async () => {
      const patch: Record<string, unknown> = { baselineStatus: status };
      if (opts.retryAvailable !== undefined) patch.baselineRetryAvailable = opts.retryAvailable;
      if (opts.lastError !== undefined) patch.baselineLastError = opts.lastError;
      if (opts.bumpAttemptAt) patch.baselineLastAttemptAt = new Date();
      if (opts.errorCode !== undefined) patch.baselineErrorCode = opts.errorCode;
      if (opts.completedAt !== undefined) patch.baselineCompletedAt = opts.completedAt;
      await db.update(sessions).set(patch as typeof sessions.$inferInsert).where(eq(sessions.id, sessionId));
    }, 3, `setBaselineStatus(${sessionId}, ${status})`);
  }

  async incrementBaselineRetryCount(sessionId: number): Promise<{ count: number }> {
    return retryQuery(async () => {
      const rows = await db.execute(sql`
        UPDATE sessions
           SET baseline_retry_count = baseline_retry_count + 1
         WHERE id = ${sessionId}
         RETURNING baseline_retry_count
      `);
      const list = (rows as unknown as { rows?: Array<{ baseline_retry_count: number }> }).rows
        ?? (rows as unknown as Array<{ baseline_retry_count: number }>);
      const first = (list as Array<{ baseline_retry_count: number }>)?.[0];
      return { count: first?.baseline_retry_count ?? 0 };
    }, 3, `incrementBaselineRetryCount(${sessionId})`);
  }

  async createAuditLogIfAbsent(log: Pick<AuditLog, "sessionId" | "action"> & Partial<Omit<AuditLog, "id" | "createdAt">>): Promise<boolean> {
    return retryQuery(async () => {
      const rows = await db
        .insert(auditLogs)
        .values(log as typeof auditLogs.$inferInsert)
        .onConflictDoNothing()
        .returning({ id: auditLogs.id });
      return rows.length > 0;
    }, 3, `createAuditLogIfAbsent(${log.sessionId}, ${log.action})`);
  }

  async updateAuditLogDetails(id: number, details: Record<string, unknown>): Promise<void> {
    await retryQuery(async () => {
      await db.update(auditLogs).set({ details }).where(eq(auditLogs.id, id));
    }, 3, `updateAuditLogDetails(${id})`);
  }

  async listFinishedSessionsOlderThan(
    cutoff: Date,
    terminalStatuses: string[],
  ): Promise<{ id: number; updatedAt: Date | null; status: string }[]> {
    if (!Array.isArray(terminalStatuses) || terminalStatuses.length === 0) return [];
    return retryQuery(async () => {
      const rows = await db
        .select({ id: sessions.id, updatedAt: sessions.updatedAt, status: sessions.status })
        .from(sessions)
        .where(and(
          lt(sessions.updatedAt, cutoff),
          sql`${sessions.status} IN (${sql.join(terminalStatuses.map(s => sql`${s}`), sql`, `)})`,
        ))
        .orderBy(asc(sessions.id));
      return rows as { id: number; updatedAt: Date | null; status: string }[];
    }, 3, `listFinishedSessionsOlderThan(${cutoff.toISOString()})`);
  }

  async getSessionFailureReasons(sessionIds: number[]): Promise<Record<number, string>> {
    if (sessionIds.length === 0) return {};

    const romanNumerals = ["I","II","III","IV","V","VI","VII","VIII","IX","X","XI","XII","XIII","XIV","XV","XVI","XVII","XVIII","XIX","XX","XXI","XXII","XXIII","XXIV"];
    const phaseLabel = (phaseId: string | undefined): string => {
      if (!phaseId) return "Unknown phase";
      const match = phaseId.match(/(\d+)/);
      if (!match) return phaseId;
      const num = parseInt(match[1], 10);
      return `Phase ${romanNumerals[num - 1] || String(num)}`;
    };

    const logs = await db.select().from(auditLogs)
      .where(and(
        sql`${auditLogs.sessionId} IN (${sql.join(sessionIds.map(id => sql`${id}`), sql`, `)})`,
        sql`(${auditLogs.action} IN ('hardlock_triggered', 'phase_failed') OR (${auditLogs.action} = 'telemetry_event' AND ${auditLogs.details}::jsonb->>'event' = 'retry_exhausted'))`
      ))
      .orderBy(desc(auditLogs.createdAt));

    const reasons: Record<number, string> = {};
    for (const log of logs) {
      const sid = log.sessionId;
      if (sid === null || reasons[sid]) continue;
      const details = log.details as Record<string, unknown> | null;
      if (!details) continue;

      if (log.action === "hardlock_triggered") {
        const breach = typeof details.breachType === "string" ? details.breachType : "unknown";
        const reason = typeof details.reason === "string" ? details.reason
          : typeof details.hardlockReason === "string" ? details.hardlockReason
          : "unknown violation";
        reasons[sid] = `${breach}: ${reason}`;
      } else if (log.action === "phase_failed") {
        const label = phaseLabel(typeof details.phaseId === "string" ? details.phaseId : undefined);
        if (typeof details.hardlockReason === "string") {
          reasons[sid] = `${label}: ${details.hardlockReason}`;
        } else {
          const validatorResults = details.validatorResults;
          let failedNames = "";
          if (Array.isArray(validatorResults)) {
            failedNames = validatorResults
              .filter((v): v is Record<string, unknown> => v != null && typeof v === "object" && !("passed" in v && v.passed))
              .map(v => (typeof v.name === "string" ? v.name : typeof v.validator === "string" ? v.validator : ""))
              .filter(Boolean)
              .join(", ");
          }
          reasons[sid] = `${label}: ${failedNames || "validation failed"}`;
        }
      } else if (log.action === "telemetry_event" && details.event === "retry_exhausted") {
        const moduleId = typeof details.module_id === "string" ? details.module_id : undefined;
        const label = phaseLabel(moduleId);
        reasons[sid] = `${label}: retry limit exhausted`;
      }
    }

    for (const sid of sessionIds) {
      if (!reasons[sid]) {
        reasons[sid] = "Stale session cleanup";
      }
    }

    return reasons;
  }

  async submitFeedback(data: InsertFeedback): Promise<Feedback> {
    const [created] = await db.insert(feedback).values(data).returning();
    return created;
  }

  async listFeedback(filters: { publicationStatus?: "pending" | "published" | "hidden" } = {}): Promise<Feedback[]> {
    const where = filters.publicationStatus
      ? eq(feedback.publicationStatus, filters.publicationStatus)
      : undefined;
    return await db.select().from(feedback).where(where).orderBy(desc(feedback.createdAt));
  }

  async updateFeedbackModeration(
    id: number,
    data: { publicationStatus: "pending" | "published" | "hidden"; moderatedAt: Date },
  ): Promise<Feedback | undefined> {
    const [updated] = await db
      .update(feedback)
      .set(data)
      .where(eq(feedback.id, id))
      .returning();
    return updated;
  }

  async createUserReport(data: InsertUserReport): Promise<UserReport> {
    const [row] = await db.insert(userReports).values(data).returning();
    return row;
  }

  async listUserReports(filters: { status?: string; category?: string; limit?: number; offset?: number } = {}): Promise<{ reports: UserReport[]; total: number }> {
    const conditions: ReturnType<typeof eq>[] = [];
    if (filters.status) conditions.push(eq(userReports.status, filters.status));
    if (filters.category) conditions.push(eq(userReports.category, filters.category));
    const lim = filters.limit ?? 50;
    const off = filters.offset ?? 0;
    const where = conditions.length > 0 ? and(...conditions) : undefined;
    const [reports, totalResult] = await Promise.all([
      db.select().from(userReports).where(where).orderBy(desc(userReports.createdAt)).limit(lim).offset(off),
      db.select({ cnt: sql<number>`count(*)` }).from(userReports).where(where),
    ]);
    return { reports, total: Number(totalResult[0]?.cnt ?? 0) };
  }

  async getUserReport(id: number): Promise<UserReport | undefined> {
    const [row] = await db.select().from(userReports).where(eq(userReports.id, id));
    return row;
  }

  async updateUserReport(id: number, data: Partial<Pick<UserReport, "status" | "adminNote" | "resolvedAt">>): Promise<UserReport> {
    const updateData: Record<string, unknown> = { ...data };
    if (data.status === "resolved" && !data.resolvedAt) {
      updateData.resolvedAt = new Date();
    }
    const [row] = await db.update(userReports).set(updateData).where(eq(userReports.id, id)).returning();
    return row;
  }

  async countUserReportsByStatus(): Promise<{ open: number; investigating: number; resolved: number; dismissed: number }> {
    const rows = await db.select({ status: userReports.status, cnt: sql<number>`count(*)` }).from(userReports).groupBy(userReports.status);
    const m: Record<string, number> = {};
    for (const r of rows) m[r.status] = Number(r.cnt);
    return { open: m.open ?? 0, investigating: m.investigating ?? 0, resolved: m.resolved ?? 0, dismissed: m.dismissed ?? 0 };
  }

  async countRecentSessionsByIp(ip: string, windowMinutes: number): Promise<number> {
    const since = new Date(Date.now() - windowMinutes * 60 * 1000);
    const [result] = await db.select({ total: count() }).from(sessions)
      .where(and(eq(sessions.clientIp, ip), gte(sessions.createdAt, since)));
    return result?.total ?? 0;
  }

  async countRecentHardlocksByIp(ip: string, windowMinutes: number): Promise<number> {
    const since = new Date(Date.now() - windowMinutes * 60 * 1000);
    const [result] = await db.select({ total: count() }).from(sessions)
      .where(and(eq(sessions.clientIp, ip), eq(sessions.status, "hardlocked"), gte(sessions.createdAt, since)));
    return result?.total ?? 0;
  }

  async getIpBan(ip: string): Promise<IpBan | undefined> {
    // Task #1202 Phase A — auto-expire bans whose `expires_at` is set and in
    // the past. NULL `expires_at` = legacy permanent (pre-#1202 rows) so the
    // existing semantics for those rows are preserved.
    const [ban] = await db.select().from(ipBans).where(eq(ipBans.ip, ip));
    if (!ban) return undefined;
    if (ban.expiresAt && ban.expiresAt.getTime() <= Date.now()) {
      return undefined;
    }
    return ban;
  }

  async recordIpOffense(ip: string): Promise<IpBan> {
    // Task #1202 Phase A — tiered expiry: 1st offense 1h, 2nd 6h, "permanent"
    // (3+) decays in 7 days. Computed in SQL using the new offense_count so
    // the value is set in the same UPDATE that increments the counter.
    const HOUR_MS = 60 * 60 * 1000;
    const firstExpiry = new Date(Date.now() + HOUR_MS);
    const [result] = await db.insert(ipBans)
      .values({ ip, offenseCount: 1, isPermanent: false, expiresAt: firstExpiry })
      .onConflictDoUpdate({
        target: ipBans.ip,
        set: {
          offenseCount: sql`${ipBans.offenseCount} + 1`,
          isPermanent: sql`(${ipBans.offenseCount} + 1) >= 3`,
          updatedAt: new Date(),
          expiresAt: sql`now() + (
            CASE
              WHEN (${ipBans.offenseCount} + 1) >= 3 THEN interval '7 days'
              WHEN (${ipBans.offenseCount} + 1) = 2 THEN interval '6 hours'
              ELSE interval '1 hour'
            END
          )`,
        },
      })
      .returning();
    return result;
  }

  async listIpBans(): Promise<IpBan[]> {
    return await db.select().from(ipBans).orderBy(desc(ipBans.bannedAt));
  }

  async removeIpBan(ip: string): Promise<void> {
    await db.delete(ipBans).where(eq(ipBans.ip, ip));
  }

  async createInviteCode(label?: string, maxUses: number = 1, customCode?: string, adaptiveCalibrationEnabled: boolean = true, runMode?: string | null, creditGrant: number = 0, expiresAt?: Date): Promise<InviteCode> {
    const code = (customCode?.trim() || generateCode()).toUpperCase();
    const resolvedExpiresAt = expiresAt ?? new Date(Date.now() + 5 * 24 * 60 * 60 * 1000);
    const resolvedMaxUses = creditGrant > 0 ? creditGrant : maxUses;
    const [created] = await db.insert(inviteCodes).values({ code, label: label || null, maxUses: resolvedMaxUses, expiresAt: resolvedExpiresAt, adaptiveCalibrationEnabled, runMode: runMode ?? null, creditGrant }).returning();
    return created;
  }

  async updateInviteCodeForBenchmark(id: number, expiresAt: Date, maxUses: number): Promise<void> {
    await db.update(inviteCodes)
      .set({ expiresAt, maxUses })
      .where(eq(inviteCodes.id, id));
  }

  async listInviteCodes(): Promise<InviteCode[]> {
    return await db.select().from(inviteCodes).orderBy(desc(inviteCodes.createdAt));
  }

  async updateInviteCodeRunMode(id: number, runMode: string | null, creditGrant: number): Promise<InviteCode | null> {
    const [existing] = await db.select().from(inviteCodes).where(eq(inviteCodes.id, id));
    if (!existing) return null;
    const newMaxUses = creditGrant > 0 ? creditGrant : existing.maxUses;
    const [updated] = await db.update(inviteCodes)
      .set({ runMode, creditGrant, maxUses: newMaxUses })
      .where(eq(inviteCodes.id, id))
      .returning();
    return updated ?? null;
  }

  async getSetting(key: string): Promise<string | null> {
    const [row] = await db.select().from(appSettings).where(eq(appSettings.key, key));
    return row ? row.value : null;
  }

  async setSetting(key: string, value: string): Promise<void> {
    await db.insert(appSettings)
      .values({ key, value })
      .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedAt: sql`CURRENT_TIMESTAMP` } });
  }

  async getLogSessions(): Promise<LogSession[]> {
    return await db.select().from(logSessions).orderBy(asc(logSessions.startDate)).limit(1000);
  }

  async createLogSession(data: InsertLogSession): Promise<LogSession> {
    const [created] = await db.insert(logSessions).values(data).returning();
    return created;
  }

  async deleteLogSession(id: number): Promise<void> {
    await db.delete(logSessions).where(eq(logSessions.id, id));
  }

  async cleanupStaleSessions(): Promise<number> {
    // Candidate selection remains coarse and index-friendly, but a candidate is
    // never terminalized from timestamps alone.  Every row is re-read and
    // evaluated against the same durable heartbeat/progress lease used by the
    // runtime watchdogs immediately before the terminal claim.
    const USER_STALE_MS = 15 * 60 * 1000;
    const TEST_STALE_MS = 30 * 60 * 1000;
    const SEQUENTIAL_TEST_STALE_MS = 8 * 60 * 60 * 1000;
    const progressCutoff = new Date(Date.now() - USER_STALE_MS);
    const testCutoff = new Date(Date.now() - TEST_STALE_MS);
    const seqCutoff = new Date(Date.now() - SEQUENTIAL_TEST_STALE_MS);

    const staleUserSessions = await db.select({ id: sessions.id })
      .from(sessions)
      .where(and(
        eq(sessions.status, "in_progress"),
        sql`route_profile NOT IN ('test_mode', 'sequential_test')`,
        sql`NOT COALESCE(benchmark_eligible, FALSE)`,
        sql`COALESCE(last_phase_completed_at, created_at) < ${progressCutoff.toISOString()}`
      ));

    const staleTestSessions = await db.select({ id: sessions.id })
      .from(sessions)
      .where(and(
        eq(sessions.status, "in_progress"),
        lt(sessions.updatedAt, testCutoff),
        sql`route_profile = 'test_mode'`
      ));

    const staleSeqSessions = await db.select({ id: sessions.id })
      .from(sessions)
      .where(and(
        eq(sessions.status, "in_progress"),
        lt(sessions.updatedAt, seqCutoff),
        sql`route_profile = 'sequential_test'`
      ));

    const uniqueIds = new Set<number>();
    for (const candidate of [...staleUserSessions, ...staleTestSessions, ...staleSeqSessions]) {
      uniqueIds.add(candidate.id);
    }

    const { isSessionActive } = await import("./lib/runtime/session-tracker");
    let cleanedCount = 0;

    for (const id of uniqueIds) {
      try {
        if (isSessionActive(id)) {
          console.log(`[stale-cleanup] Skipping session ${id} — currently active in session-tracker`);
          continue;
        }

        const live = await this.getSession(id);
        if (!live || live.status !== "in_progress") continue;
        const routeProfile = live.routeProfile ?? null;
        const staleAfterMs = routeProfile === "test_mode"
          ? TEST_STALE_MS
          : routeProfile === "sequential_test"
            ? SEQUENTIAL_TEST_STALE_MS
            : USER_STALE_MS;
        const nowMs = Date.now();
        const recentAuditLogs = await this.getAuditLogs(id, 500).catch(() => []);
        const latest = getLatestSessionLiveness(
          recentAuditLogs as unknown as Array<{ action?: unknown; createdAt?: unknown }>,
          nowMs,
        );
        const liveness = evaluateSessionLiveness({
          status: live.status,
          sessionAgeMs: Math.max(0, nowMs - new Date(live.createdAt).getTime()),
          latest,
          staleAfterMs,
        });
        if (!liveness.shouldTerminate) {
          await this.createAuditLog({
            sessionId: id,
            action: "stale_cleanup_live_session_skipped",
            details: {
              livenessState: liveness.state,
              livenessReason: liveness.reason,
              latestLivenessAction: latest?.action ?? null,
              latestLivenessAt: latest?.at ?? null,
              latestLivenessAgeMs: latest?.ageMs ?? null,
              staleAfterMs,
            },
          }).catch(() => {});
          continue;
        }

        // Claim stale ownership with a NON-terminal transition. If this process
        // dies after the claim, the normal finalization watchdog can recover the
        // row. The actual terminal tuple is committed later by the receipt writer.
        const claimed = await db.transaction(async (tx) => {
          const claimedRows = await tx.update(sessions)
            .set({
              status: "finalizing",
              standardError: "WATCHDOG_STUCK_SESSION",
              routeExecutionGeneration: sql`${sessions.routeExecutionGeneration} + 1`,
              updatedAt: new Date(),
            })
            .where(and(
              eq(sessions.id, id),
              eq(sessions.status, "in_progress"),
              // OCC guard: routeExecutionGeneration is incremented by every terminal write
              // via _afterAtomicTerminalCommit, so a concurrent terminal write always bumps
              // it. updatedAt is intentionally omitted: Drizzle round-trips JS Date at
              // millisecond precision while Postgres stores microseconds, so the equality
              // check would silently fail on every session regardless of concurrent writes.
              eq(sessions.routeExecutionGeneration, live.routeExecutionGeneration ?? 0),
              notExists(
                tx.select({ id: auditLogs.id })
                  .from(auditLogs)
                  .where(and(
                    eq(auditLogs.sessionId, id),
                    inArray(auditLogs.action, Array.from(SESSION_LIVENESS_ACTIONS)),
                    gte(auditLogs.createdAt, new Date(nowMs - staleAfterMs)),
                  )),
              ),
            ))
            .returning({ id: sessions.id });

          if (claimedRows.length === 0) return false;

          await tx.insert(auditLogs).values({
            sessionId: id,
            action: "watchdog_terminal_claimed",
            details: {
              reason: "WATCHDOG_STUCK_SESSION",
              humanReason: liveness.reason,
              source: "cleanupStaleSessions",
              priorStatus: "in_progress",
              priorPublicationState: live.publicationState ?? null,
              latestLivenessAction: latest?.action ?? null,
              latestLivenessAt: latest?.at ?? null,
              latestLivenessAgeMs: latest?.ageMs ?? null,
              staleAfterMs,
            },
          });

          return true;
        });

        if (!claimed) continue;

        const terminalCommitted = await this.markSessionFailedWithRetry(
          id,
          live.currentPhaseIndex ?? -1,
          "WATCHDOG_STUCK_SESSION",
          1,
        );
        if (!terminalCommitted) {
          await this.createAuditLog({
            sessionId: id,
            action: "watchdog_terminal_commit_rejected",
            details: {
              reason: "canonical_terminal_receipt_not_confirmed",
              creditsRestored: false,
              successAuditEmitted: false,
            },
          }).catch(() => {});
          continue;
        }

        await this.createAuditLog({
          sessionId: id,
          action: "WATCHDOG_CANONICAL_FAILURE_CLOSURE",
          details: {
            reason: "WATCHDOG_STUCK_SESSION",
            humanReason: liveness.reason,
            source: "cleanupStaleSessions",
            priorStatus: "in_progress",
            priorPublicationState: live.publicationState ?? null,
          },
        }).catch(() => {});

        await this.restoreSessionCredits(id).catch((creditErr: unknown) => {
          console.error(`[stale-cleanup] Failed to restore credits for session ${id}:`, creditErr instanceof Error ? creditErr.message : String(creditErr));
        });

        cleanedCount += 1;
        console.log(`[stale-cleanup] Cleaned up stale session ${id}`);
      } catch (cleanupErr) {
        console.error(`[stale-cleanup] Failed to clean up session ${id}:`, cleanupErr instanceof Error ? cleanupErr.message : String(cleanupErr));
      }
    }

    // Repair already-terminal phase rows only. This is not a liveness decision.
    const oldTerminalCutoff = new Date(Date.now() - 30 * 60 * 1000);
    await db.update(phaseExecutions)
      .set({ status: "failed", updatedAt: sql`CURRENT_TIMESTAMP` })
      .where(sql`status IN ('executing','retrying') AND session_id IN (
        SELECT id FROM sessions
        WHERE status IN ('failed','completed','hardlocked')
        AND updated_at < ${oldTerminalCutoff.toISOString()}
      )`);

    return cleanedCount;
  }

  async cleanupStaleInviteCodes(): Promise<number> {
    const now = new Date();
    const cutoff = new Date(now.getTime() - 24 * 60 * 60 * 1000);

    // Identify codes that are single-use, fully consumed, older than 24h, 
    // and have no referencing accounts.
    const staleCodes = await db.select({ id: inviteCodes.id })
      .from(inviteCodes)
      .where(and(
        eq(inviteCodes.maxUses, 1),
        gte(inviteCodes.useCount, inviteCodes.maxUses),
        lt(inviteCodes.createdAt, cutoff),
        notExists(
          db.select()
            .from(accounts)
            .where(eq(accounts.inviteCodeId, inviteCodes.id))
        )
      ));

    let deletedCount = 0;
    for (const { id } of staleCodes) {
      try {
        await this.deleteInviteCode(id);
        deletedCount++;
        console.log(`[invite-cleanup] Deleted fully-used single-use code ${id}`);
      } catch (err) {
        if ((err as { code?: string })?.code === "INVITE_FINANCIAL_DELETE_FORBIDDEN") {
          console.warn(`[invite-cleanup] Preserved invite ${id}: immutable public-run debit authority exists.`);
          continue;
        }
        throw err;
      }
    }

    return deletedCount;
  }

  async detectAndMarkInterruptedSessions(recencyCutoff?: Date): Promise<Session[]> {
    const inProgressSessions = await db.select().from(sessions)
      .where(and(
        sql`status IN ('in_progress', 'running')`,
        sql`route_profile NOT IN ('test_mode')`
      ))
      .orderBy(asc(sessions.createdAt))
      .limit(500);
    if (inProgressSessions.length === 500) console.warn("[RECOVERY] detectAndMarkInterruptedSessions hit 500-row limit — oldest sessions processed first, run again to sweep remainder");

    const interrupted: Session[] = [];
    for (const s of inProgressSessions) {
      // Recency guard: skip sessions with recent activity — they may belong to a process
      // still draining. Only apply when a cutoff is supplied (startup sweep context).
      if (recencyCutoff && s.updatedAt && s.updatedAt > recencyCutoff) {
        continue;
      }

      let hasProgress = s.currentPhaseIndex > 0;

      if (!hasProgress) {
        const execs = await db.select().from(phaseExecutions)
          .where(and(
            eq(phaseExecutions.sessionId, s.id),
            sql`${phaseExecutions.status} IN ('passed', 'degraded')`
          ));
        hasProgress = execs.length > 0;
      }

      if (!hasProgress) {
        const resumeLog = await db.select({ id: auditLogs.id }).from(auditLogs)
          .where(and(
            eq(auditLogs.sessionId, s.id),
            eq(auditLogs.action, "session_resumed")
          ))
          .limit(1);
        hasProgress = resumeLog.length > 0;
      }

      if (hasProgress) {
        // Conditional write: only transition if still in a live state.
        // Idempotent under duplicate startup sweeps — returns nothing if already transitioned.
        const [updated] = await db.update(sessions)
          .set({ status: "interrupted", updatedAt: new Date() })
          .where(and(eq(sessions.id, s.id), sql`status IN ('in_progress', 'running')`))
          .returning();
        if (updated) {
          interrupted.push(updated);
        }
      }
    }
    return interrupted;
  }

  async detectStuckSessions(inactivityMinutes: number = 15): Promise<Session[]> {
    return retryQuery(async () => {
      const cutoff = new Date(Date.now() - inactivityMinutes * 60 * 1000);

      const watchdogActionsList = [
        "stuck_session_detected",
        "stuck_session_auto_failed",
        "stuck_session_escalated_fail",
        "phase_timeout",
        "session_aborted",
        "session_failed_timeout",
      ];

      return db.select().from(sessions)
        .where(and(
          sql`${sessions.status} IN ('in_progress', 'running', 'finalizing')`,
          // Exclude zombies: a different code path (e.g. baseline-on-complete
          // downgrade or completed_with_errors mapping) already wrote a
          // terminal final_status/output_status without updating the live
          // status column. Re-failing these violates the canonical state
          // machine ("failed" requires finalStatus="failed") and the watchdog
          // would otherwise loop forever, spamming logs and failing alarms.
          sql`(${sessions.finalStatus} IS NULL OR ${sessions.finalStatus} NOT IN ('degraded', 'failed', 'completed', 'completed_with_errors', 'hardlocked', 'hardlocked_reviewable', 'knowledge_gap', 'cancelled'))`,
          sql`(${sessions.outputStatus} IS NULL OR ${sessions.outputStatus} NOT IN ('degraded', 'failed', 'completed', 'completed_with_errors', 'hardlocked', 'hardlocked_reviewable', 'knowledge_gap', 'cancelled'))`,
          sql`(${sessions.createdAt} IS NULL OR ${sessions.createdAt} <= ${cutoff})`,
          sql`NOT EXISTS (
            SELECT 1 FROM audit_logs al
            WHERE al.session_id = ${sessions.id}
              AND al.created_at >= ${cutoff}
              AND al.action NOT IN (${sql.join(watchdogActionsList.map(a => sql`${a}`), sql`, `)})
          )`
        ));
    }, 3, `detectStuckSessions(${inactivityMinutes})`);
  }

  async findRecentInterruptedSession(userSessionId: number): Promise<Session | undefined> {
    const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const [row] = await db.select().from(sessions)
      .where(and(
        eq(sessions.status, "interrupted"),
        eq(sessions.userSessionId, userSessionId),
        gte(sessions.createdAt, cutoff),
      ))
      .orderBy(desc(sessions.createdAt))
      .limit(1);
    return row;
  }

  async findActiveSessionByUserSession(userSessionId: number): Promise<Session | undefined> {
    const [row] = await db.select().from(sessions)
      .where(and(
        eq(sessions.userSessionId, userSessionId),
        sql`status IN ('in_progress', 'running', 'finalizing')`
      ))
      .orderBy(desc(sessions.createdAt))
      .limit(1);
    return row;
  }

  async findRecentSessionByUserSession(userSessionId: number): Promise<Session | undefined> {
    const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const [row] = await db.select().from(sessions)
      .where(and(
        eq(sessions.userSessionId, userSessionId),
        gte(sessions.createdAt, cutoff),
      ))
      .orderBy(desc(sessions.createdAt))
      .limit(1);
    return row;
  }

  async findRecentSessionByPromptHashForUser(userSessionId: number, promptHash: string, windowHours: number): Promise<Session | undefined> {
    // Returns the most recent session (any status) matching the prompt hash within the window.
    // Caller is responsible for eligibility determination:
    //   - terminal + publication_state in (certified, advisory) → dedup with same_prompt_hash_recent_session
    //   - active (in_progress/running/finalizing)               → dedup with same_prompt_hash_active_session
    //   - failed/hardlocked/knowledge_gap/withheld              → no dedup (allow fresh run)
    const cutoff = new Date(Date.now() - windowHours * 60 * 60 * 1000);
    const [row] = await db.select().from(sessions)
      .where(and(
        eq(sessions.userSessionId, userSessionId),
        sql`${sessions.adaptiveIntelligence} ->> 'promptHash' = ${promptHash}`,
        gte(sessions.createdAt, cutoff),
      ))
      .orderBy(desc(sessions.createdAt))
      .limit(1);
    return row;
  }

  async findRecentInterruptedSessionByInviteCode(inviteCodeId: number): Promise<Session | undefined> {
    const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const [row] = await db.select().from(sessions)
      .where(and(
        eq(sessions.status, "interrupted"),
        eq(sessions.inviteCodeId, inviteCodeId),
        gte(sessions.createdAt, cutoff),
      ))
      .orderBy(desc(sessions.createdAt))
      .limit(1);
    return row;
  }

  async getSessionByVerificationId(verificationId: string): Promise<Session | undefined> {
    const [row] = await db.select().from(sessions)
      .where(eq(sessions.verificationId, verificationId))
      .limit(1);
    return row;
  }

  async setSessionVerificationId(sessionId: number, verificationId: string): Promise<void> {
    await db.update(sessions)
      .set({ verificationId })
      .where(eq(sessions.id, sessionId));
  }

  // Task #766: per-session public visibility for /v/:verificationId.
  async setSessionIsPublic(sessionId: number, isPublic: boolean): Promise<void> {
    await db.update(sessions)
      .set({ isPublic, updatedAt: new Date() })
      .where(eq(sessions.id, sessionId));
  }

  // Task #766: per-session prompt-privacy gate. When false, the public payload
  // and OG previews suppress the user's prompt even if the session is public.
  async setSessionPublicShowPrompt(sessionId: number, publicShowPrompt: boolean): Promise<void> {
    await db.update(sessions)
      .set({ publicShowPrompt, updatedAt: new Date() })
      .where(eq(sessions.id, sessionId));
  }

  // Task #766: account-wide default for sessions.isPublic on new sessions.
  async getAccountDefaultSessionPublic(accountId: number): Promise<boolean> {
    const [acct] = await db
      .select({ defaultSessionPublic: accounts.defaultSessionPublic })
      .from(accounts)
      .where(eq(accounts.id, accountId));
    return acct?.defaultSessionPublic ?? true;
  }

  async setAccountDefaultSessionPublic(accountId: number, isPublic: boolean): Promise<void> {
    await db.update(accounts)
      .set({ defaultSessionPublic: isPublic, updatedAt: new Date() })
      .where(eq(accounts.id, accountId));
  }

  async redeemInviteCode(code: string): Promise<{ token: string; remainingUses: number; expired?: boolean; fullyUsed?: boolean } | null> {
    return await db.transaction(async (tx) => {
      const lockedRows = await tx.select().from(inviteCodes)
        .where(eq(inviteCodes.code, code.toUpperCase()))
        .for("update");
      const invite = lockedRows[0];
      if (!invite) return null;

      if (invite.expiresAt && new Date(invite.expiresAt).getTime() < Date.now()) {
        return { token: "", remainingUses: 0, expired: true };
      }

      // Return existing un-run session so re-redeeming the same code yields the same token
      const [existingUnused] = await tx.select().from(userSessions)
        .where(and(
          eq(userSessions.inviteCodeId, invite.id),
          eq(userSessions.hasRun, false),
          eq(userSessions.isAdmin, false),
          sql`${userSessions.sessionToken} NOT LIKE 'revoked:%'`,
        ));

      if (existingUnused) {
        return { token: existingUnused.sessionToken, remainingUses: invite.maxUses - invite.useCount };
      }

      // Count pending (hasRun=false) sessions already issued for this code.
      // useCount tracks runs that have been started (incremented only at run start, not here).
      // A slot is available when started-runs + pending-sessions < maxUses.
      const [pendingRow] = await tx.select({ cnt: sql<number>`count(*)::int` })
        .from(userSessions)
        .where(and(
          eq(userSessions.inviteCodeId, invite.id),
          eq(userSessions.hasRun, false),
          eq(userSessions.isAdmin, false),
          sql`${userSessions.sessionToken} NOT LIKE 'revoked:%'`,
        ));
      const pendingCount = pendingRow?.cnt ?? 0;

      if (invite.useCount + pendingCount >= invite.maxUses) {
        return { token: "", remainingUses: 0, fullyUsed: true };
      }

      const token = randomUUID();
      await tx.insert(userSessions).values({ inviteCodeId: invite.id, sessionToken: token, termsAcceptedAt: new Date() });

      return { token, remainingUses: invite.maxUses - invite.useCount - pendingCount - 1 };
    });
  }

  async incrementInviteCodeUseCount(inviteCodeId: number, amount: number = 1): Promise<boolean> {
    void inviteCodeId; void amount;
    throw new Error("[RAW_PUBLIC_RUN_CLAIM_RETIRED] Use atomicClaimInviteRun.");
  }

  async deductInviteCodeCredits(inviteCodeId: number, creditCost: number): Promise<boolean> {
    void inviteCodeId; void creditCost;
    throw new Error("[RAW_PUBLIC_RUN_CLAIM_RETIRED] Use atomicClaimInviteRun.");
  }

  async restoreInviteCodeCredits(inviteCodeId: number, creditCost: number): Promise<void> {
    void inviteCodeId; void creditCost;
    throw new Error("[RAW_PUBLIC_RUN_REFUND_RETIRED] Use restoreSessionCredits/cancelPublicRunDebit.");
  }

  // Task #2268: extraCreditCost restores the additional reasoning-escalation
  // charge (if any) alongside the base 1-credit/1-use run cost, in the same
  // call, so a session that was charged the escalation extra is never
  // under-refunded on failure.
  async restoreRunCredits(inviteCodeId: number, _sessionRunMode?: string | null, extraCreditCost: number = 0): Promise<void> {
    void inviteCodeId; void extraCreditCost;
    throw new Error("[RAW_PUBLIC_RUN_REFUND_RETIRED] Use restoreSessionCredits/cancelPublicRunDebit.");
  }

  async getAccountRunBalance(accountId: number): Promise<number> {
    const [acct] = await db.select({ runBalance: accounts.runBalance }).from(accounts).where(eq(accounts.id, accountId));
    return acct?.runBalance ?? 0;
  }

  async addAccountRunBalance(accountId: number, runs: number): Promise<void> {
    void accountId; void runs;
    throw new Error("[RAW_PUBLIC_RUN_REFUND_RETIRED] Use restoreSessionCredits/cancelPublicRunDebit.");
  }

  async deductAccountRun(accountId: number, amount: number = 1): Promise<boolean> {
    void accountId; void amount;
    throw new Error("[RAW_PUBLIC_RUN_CLAIM_RETIRED] Use atomicClaimSessionToken.");
  }

  async atomicReserveAccountRun(accountId: number, token: string, amount: number): Promise<{ ok: boolean; reason?: string; newBalance?: number }> {
    void accountId; void token; void amount;
    throw new Error("[RAW_PUBLIC_RUN_CLAIM_RETIRED] Use prepareNewRun plus atomicClaimSessionToken.");
  }

  // Claim the session token for an account-based run at run-start.
  //
  // Two-path behavior controlled by userSessions.reservedRunBalance:
  //
  //  NON-NULL (normal path): prepareNewRun ran first and already deducted the
  //   account balance. This method only claims the token (hasRun=true) and
  //   clears the reservation. No second deduction occurs, preventing
  //   double-charging.
  //
  //  NULL (bypass path): the client hit /api/public/run directly without
  //   calling /api/public/prepare-new-run. This method deducts the balance and
  //   claims the token in the same transaction, preserving billing integrity.
  //
  // IMPORTANT: This method is account-only. Invite-backed runs use the sibling
  // atomicClaimInviteRun receipt writer; all legacy raw token/credit mutators
  // are hard-retired below.
  async atomicClaimSessionToken(token: string, accountId: number, amount: number, expectedSessionCount: number = 1): Promise<{ ok: boolean; reason?: string; claimId?: string }> {
    if (!Number.isSafeInteger(amount) || amount <= 0 || !Number.isSafeInteger(expectedSessionCount) || expectedSessionCount <= 0) {
      return { ok: false, reason: "Invalid logical-run member count." };
    }
    return db.transaction(async (tx) => {
      // Lock the userSessions row to serialize concurrent run-start attempts
      // for the same token.
      const [session] = await tx.select({
        id: userSessions.id,
        accountId: userSessions.accountId,
        hasRun: userSessions.hasRun,
        reservedRunBalance: userSessions.reservedRunBalance,
        activeRunClaimId: userSessions.activeRunClaimId,
      }).from(userSessions)
        .where(eq(userSessions.sessionToken, token))
        .for("update");

      if (!session) return { ok: false, reason: "Invalid session." };
      if (Number(session.accountId) !== accountId) {
        return { ok: false, reason: "Session account does not match debit authority." };
      }
      if (session.hasRun) return { ok: false, reason: "This access code has already been used for a run." };

      if (session.reservedRunBalance !== null) {
        if (!session.activeRunClaimId) {
          return { ok: false, reason: "Reserved run is missing its durable debit claim." };
        }
        const claimResult = await tx.execute(sql`
          SELECT claim_id, user_session_id, source, account_id, amount, status,
                 expected_session_count
          FROM public_run_debits
          WHERE claim_id = ${session.activeRunClaimId}
          FOR UPDATE
        `);
        const claim = claimResult.rows[0] as {
          claim_id: string;
          user_session_id: number;
          source: string;
          account_id: number | null;
          amount: number;
          status: string;
          expected_session_count: number | null;
        } | undefined;
        if (
          !claim
          || Number(claim.user_session_id) !== session.id
          || claim.source !== "account"
          || Number(claim.account_id) !== accountId
          || Number(claim.amount) !== session.reservedRunBalance
          || claim.status !== "reserved"
        ) {
          return { ok: false, reason: "Reserved run debit claim does not match the account reservation." };
        }
        // Normal path: prepareNewRun pre-deducted the account balance.
        // Validate that the reserved amount covers the actual run cost.
        // Escalation cost may differ between prepare and run if the client
        // changed settings between calls; deduct any shortfall now.
        const shortfall = amount - session.reservedRunBalance;
        if (shortfall > 0) {
          // Run costs more than what was reserved (e.g. escalation enabled
          // at run-start but not at prepare-time). Lock accounts and deduct
          // the difference to close the undercharge gap.
          const [acct] = await tx.select({ runBalance: accounts.runBalance })
            .from(accounts)
            .where(eq(accounts.id, accountId))
            .for("update");
          if (!acct) return { ok: false, reason: "Account not found." };
          if (acct.runBalance < shortfall) {
            return {
              ok: false,
              reason: `Not enough runs remaining for the additional reasoning escalation cost (needs ${shortfall} more). Purchase a run pack to continue.`,
            };
          }
          const [extra] = await tx.update(accounts)
            .set({ runBalance: sql`${accounts.runBalance} - ${shortfall}`, updatedAt: sql`CURRENT_TIMESTAMP` })
            .where(and(eq(accounts.id, accountId), gte(accounts.runBalance, shortfall)))
            .returning({ newBalance: accounts.runBalance });
          if (!extra) return { ok: false, reason: "Insufficient run balance." };
        } else if (shortfall < 0) {
          // prepareNewRun reserved for a more expensive configuration than
          // the one actually claimed. Return the exact surplus in this same
          // transaction; clearing reservedRunBalance without this credit would
          // silently retain quota for work that never ran.
          const surplus = -shortfall;
          const [returned] = await tx.update(accounts)
            .set({ runBalance: sql`${accounts.runBalance} + ${surplus}`, updatedAt: sql`CURRENT_TIMESTAMP` })
            .where(eq(accounts.id, accountId))
            .returning({ id: accounts.id });
          if (!returned) return { ok: false, reason: "Account not found." };
        }
        // Claim the token and clear the reservation.
        const [claimed] = await tx.update(userSessions)
          .set({ hasRun: true, reservedRunBalance: null, activeRunClaimId: session.activeRunClaimId })
          .where(and(eq(userSessions.sessionToken, token), eq(userSessions.hasRun, false)))
          .returning({ id: userSessions.id });
        if (!claimed) {
          throw new Error(`[PUBLIC_RUN_TOKEN_CLAIM_CONFLICT] token=${token}`);
        }
        const claimedDebit = await tx.execute(sql`
          UPDATE public_run_debits
          SET amount = ${amount}, status = 'claimed', claimed_at = CURRENT_TIMESTAMP,
              expected_session_count = ${expectedSessionCount}, updated_at = CURRENT_TIMESTAMP
          WHERE claim_id = ${session.activeRunClaimId} AND status = 'reserved'
          RETURNING claim_id
        `);
        if (claimedDebit.rows.length !== 1) {
          throw new Error(`[PUBLIC_RUN_DEBIT_CLAIM_CONFLICT] claim=${session.activeRunClaimId}`);
        }
        return { ok: true, claimId: session.activeRunClaimId };
      }

      // Bypass path: prepareNewRun was not called. Deduct the account balance
      // now so billing integrity is preserved regardless of whether the client
      // followed the expected prepare → run flow.
      const [acct] = await tx.select({ runBalance: accounts.runBalance })
        .from(accounts)
        .where(eq(accounts.id, accountId))
        .for("update");

      if (!acct) return { ok: false, reason: "Account not found." };
      if (acct.runBalance < amount) {
        return {
          ok: false,
          reason: amount > 1
            ? `No runs remaining for this run (requires ${amount}). Purchase a run pack to continue.`
            : "No runs remaining. Purchase a run pack to continue.",
        };
      }

      const [deducted] = await tx.update(accounts)
        .set({ runBalance: sql`${accounts.runBalance} - ${amount}`, updatedAt: sql`CURRENT_TIMESTAMP` })
        .where(and(eq(accounts.id, accountId), gte(accounts.runBalance, amount)))
        .returning({ newBalance: accounts.runBalance });

      if (!deducted) return { ok: false, reason: "Insufficient run balance." };

      const claimId = randomUUID();
      await tx.execute(sql`
        INSERT INTO public_run_debits (
          claim_id, user_session_id, source, account_id, amount, status, claimed_at,
          expected_session_count
        ) VALUES (
          ${claimId}, ${session.id}, 'account', ${accountId}, ${amount}, 'claimed', CURRENT_TIMESTAMP,
          ${expectedSessionCount}
        )
      `);
      const [claimed] = await tx.update(userSessions)
        .set({ hasRun: true, reservedRunBalance: null, activeRunClaimId: claimId })
        .where(and(eq(userSessions.sessionToken, token), eq(userSessions.hasRun, false)))
        .returning({ id: userSessions.id });

      if (!claimed) {
        throw new Error(`[PUBLIC_RUN_TOKEN_CLAIM_CONFLICT] token=${token}`);
      }

      return { ok: true, claimId };
    });
  }

  async atomicClaimInviteRun(token: string, inviteCodeId: number, amount: number, expectedSessionCount: number = 1): Promise<{ ok: boolean; reason?: string; claimId?: string }> {
    if (!Number.isSafeInteger(amount) || amount <= 0 || !Number.isSafeInteger(expectedSessionCount) || expectedSessionCount <= 0) {
      return { ok: false, reason: "Invalid invite debit amount." };
    }
    return db.transaction(async (tx) => {
      const sessionResult = await tx.execute(sql`
        SELECT id, invite_code_id, has_run, active_run_claim_id
        FROM user_sessions
        WHERE session_token = ${token}
        FOR UPDATE
      `);
      const session = sessionResult.rows[0] as { id: number; invite_code_id: number; has_run: boolean; active_run_claim_id: string | null } | undefined;
      if (!session || Number(session.invite_code_id) !== inviteCodeId) {
        return { ok: false, reason: "Invalid session or invite code." };
      }
      if (session.has_run) {
        return { ok: false, reason: "This access code has already been used for a run." };
      }
      if (session.active_run_claim_id) {
        const priorResult = await tx.execute(sql`
          SELECT status FROM public_run_debits
          WHERE claim_id = ${session.active_run_claim_id}
          FOR UPDATE
        `);
        const priorStatus = (priorResult.rows[0] as { status: string } | undefined)?.status;
        if (priorStatus !== "refunded") {
          return { ok: false, reason: "A prior run debit is still active or requires reconciliation." };
        }
      }
      const inviteResult = await tx.execute(sql`
        SELECT id, use_count, max_uses
        FROM invite_codes
        WHERE id = ${inviteCodeId}
        FOR UPDATE
      `);
      const invite = inviteResult.rows[0] as { id: number; use_count: number; max_uses: number } | undefined;
      if (!invite || Number(invite.use_count) + amount > Number(invite.max_uses)) {
        return { ok: false, reason: "This access code does not have enough remaining uses or credits." };
      }
      const claimId = randomUUID();
      await tx.execute(sql`
        UPDATE invite_codes
        SET use_count = use_count + ${amount}
        WHERE id = ${inviteCodeId}
      `);
      await tx.execute(sql`
        INSERT INTO public_run_debits (
          claim_id, user_session_id, source, invite_code_id, amount, status, claimed_at,
          expected_session_count
        ) VALUES (
          ${claimId}, ${session.id}, 'invite', ${inviteCodeId}, ${amount}, 'claimed', CURRENT_TIMESTAMP,
          ${expectedSessionCount}
        )
      `);
      const claimed = await tx.execute(sql`
        UPDATE user_sessions
        SET has_run = TRUE, reserved_run_balance = NULL, active_run_claim_id = ${claimId}
        WHERE id = ${session.id} AND has_run = FALSE
        RETURNING id
      `);
      if (claimed.rows.length !== 1) {
        throw new Error(`[PUBLIC_RUN_INVITE_CLAIM_CONFLICT] userSession=${session.id}`);
      }
      return { ok: true, claimId };
    });
  }

  async bindPublicRunDebit(
    claimId: string,
    binding: { sessionId?: number; comparisonGroupId?: string; expectedSessionCount?: number },
  ): Promise<boolean> {
    const hasSession = Number.isSafeInteger(binding.sessionId) && Number(binding.sessionId) > 0;
    const hasGroup = typeof binding.comparisonGroupId === "string" && binding.comparisonGroupId.trim().length > 0;
    if (hasSession === hasGroup) return false;
    return db.transaction(async (tx) => {
      const ownerHintResult = await tx.execute(sql`
        SELECT user_session_id FROM public_run_debits WHERE claim_id = ${claimId}
      `);
      const ownerHint = Number((ownerHintResult.rows[0] as { user_session_id?: number } | undefined)?.user_session_id);
      if (!Number.isSafeInteger(ownerHint) || ownerHint <= 0) return false;
      const ownerLock = await tx.execute(sql`
        SELECT id FROM user_sessions WHERE id = ${ownerHint} FOR UPDATE
      `);
      if (ownerLock.rows.length !== 1) return false;
      const debitResult = await tx.execute(sql`
        SELECT claim_id, user_session_id, status, session_id, comparison_group_id,
               expected_session_count, binding_complete
        FROM public_run_debits
        WHERE claim_id = ${claimId}
        FOR UPDATE
      `);
      const debit = debitResult.rows[0] as {
        user_session_id: number;
        status: string;
        session_id: number | null;
        comparison_group_id: string | null;
        expected_session_count: number | null;
        binding_complete: boolean;
      } | undefined;
      if (!debit || debit.status !== "claimed" || Number(debit.user_session_id) !== ownerHint) return false;

      if (debit.binding_complete) {
        if (hasSession) {
          const target = await tx.execute(sql`
            SELECT user_session_id, comparison_group_id, public_run_claim_id
            FROM sessions WHERE id = ${binding.sessionId} FOR UPDATE
          `);
          const row = target.rows[0] as {
            user_session_id: number | null;
            comparison_group_id: string | null;
            public_run_claim_id: string | null;
          } | undefined;
          return Number(debit.session_id) === Number(binding.sessionId)
            && debit.comparison_group_id == null
            && Number(debit.expected_session_count) === 1
            && row?.public_run_claim_id === claimId
            && Number(row.user_session_id) === Number(debit.user_session_id)
            && row.comparison_group_id == null;
        }
        const expected = Number(binding.expectedSessionCount);
        const members = await tx.execute(sql`
          SELECT user_session_id, public_run_claim_id
          FROM sessions
          WHERE comparison_group_id = ${binding.comparisonGroupId}
          ORDER BY id
          FOR UPDATE
        `);
        return debit.session_id == null
          && debit.comparison_group_id === binding.comparisonGroupId
          && Number(debit.expected_session_count) === expected
          && members.rows.length === expected
          && members.rows.every((member: unknown) => {
            const row = member as { user_session_id: number | null; public_run_claim_id: string | null };
            return row.public_run_claim_id === claimId
              && Number(row.user_session_id) === Number(debit.user_session_id);
          });
      }
      if (debit.session_id != null || debit.comparison_group_id != null) return false;

      if (hasSession) {
        const target = await tx.execute(sql`
          SELECT id, user_session_id, comparison_group_id, public_run_claim_id
          FROM sessions
          WHERE id = ${binding.sessionId}
          FOR UPDATE
        `);
        const row = target.rows[0] as { id: number; user_session_id: number | null; comparison_group_id: string | null; public_run_claim_id: string | null } | undefined;
        if (
          !row
          || row.public_run_claim_id !== claimId
          || Number(row.user_session_id) !== Number(debit.user_session_id)
          || row.comparison_group_id != null
        ) {
          return false;
        }
        const bound = await tx.execute(sql`
          UPDATE public_run_debits
          SET session_id = ${binding.sessionId}, expected_session_count = 1,
              binding_complete = TRUE, updated_at = CURRENT_TIMESTAMP
          WHERE claim_id = ${claimId} AND status = 'claimed' AND binding_complete = FALSE
          RETURNING claim_id
        `);
        return bound.rows.length === 1;
      }

      const expected = Number(binding.expectedSessionCount);
      if (!Number.isSafeInteger(expected) || expected <= 0) return false;
      const members = await tx.execute(sql`
        SELECT id, user_session_id, public_run_claim_id
        FROM sessions
        WHERE comparison_group_id = ${binding.comparisonGroupId}
        ORDER BY id
        FOR UPDATE
      `);
      if (
        members.rows.length !== expected
        || members.rows.some((member: unknown) => {
          const row = member as { user_session_id: number | null; public_run_claim_id: string | null };
          return row.public_run_claim_id !== claimId
            || Number(row.user_session_id) !== Number(debit.user_session_id);
        })
      ) return false;
      const bound = await tx.execute(sql`
        UPDATE public_run_debits
        SET comparison_group_id = ${binding.comparisonGroupId},
            expected_session_count = ${expected},
            binding_complete = TRUE,
            updated_at = CURRENT_TIMESTAMP
        WHERE claim_id = ${claimId} AND status = 'claimed' AND binding_complete = FALSE
        RETURNING claim_id
      `);
      return bound.rows.length === 1;
    });
  }

  async cancelPublicRunDebit(claimId: string, reason: string): Promise<boolean> {
    return db.transaction(async (tx) => {
      const ownerHintResult = await tx.execute(sql`
        SELECT user_session_id FROM public_run_debits WHERE claim_id = ${claimId}
      `);
      const ownerHint = Number((ownerHintResult.rows[0] as { user_session_id?: number } | undefined)?.user_session_id);
      if (!Number.isSafeInteger(ownerHint) || ownerHint <= 0) return false;
      const ownerLock = await tx.execute(sql`
        SELECT id FROM user_sessions WHERE id = ${ownerHint} FOR UPDATE
      `);
      if (ownerLock.rows.length !== 1) return false;
      const debitResult = await tx.execute(sql`
        SELECT claim_id, user_session_id, source, account_id, invite_code_id, amount,
               status, session_id, comparison_group_id, binding_complete
        FROM public_run_debits
        WHERE claim_id = ${claimId}
        FOR UPDATE
      `);
      const debit = debitResult.rows[0] as {
        user_session_id: number;
        source: string;
        account_id: number | null;
        invite_code_id: number | null;
        amount: number;
        status: string;
        session_id: number | null;
        comparison_group_id: string | null;
        binding_complete: boolean;
      } | undefined;
      if (
        !debit
        || Number(debit.user_session_id) !== ownerHint
        || !["reserved", "claimed"].includes(debit.status)
        || debit.session_id != null
        || debit.comparison_group_id != null
        || debit.binding_complete
      ) return false;
      const associatedResult = await tx.execute(sql`
        SELECT s.id, s.user_session_id, s.status, s.publication_state,
               s.public_run_claim_id,
               EXISTS (
                 SELECT 1 FROM publication_records pub
                 WHERE pub.session_id = s.id AND pub.is_active = TRUE
                   AND pub.publication_state IN ('certified', 'advisory')
               ) AS has_active_positive_publication
        FROM sessions s
        WHERE s.public_run_claim_id = ${claimId}
        ORDER BY id
        FOR UPDATE
      `);
      const associated = associatedResult.rows as Array<{
        id: number;
        user_session_id: number | null;
        status: string;
        publication_state: string | null;
        public_run_claim_id: string | null;
        has_active_positive_publication: boolean;
      }>;
      const refundableStatuses = new Set([
        "failed", "knowledge_gap", "hardlocked", "hardlocked_reviewable",
      ]);
      if (associated.some((session) =>
        Number(session.user_session_id) !== Number(debit.user_session_id)
        || session.public_run_claim_id !== claimId
        || !refundableStatuses.has(session.status)
        || session.publication_state === "certified"
        || session.publication_state === "advisory"
        || session.has_active_positive_publication
      )) return false;
      const amount = Number(debit.amount);
      if (debit.source === "account" && debit.account_id != null) {
        const restored = await tx.execute(sql`
          UPDATE accounts SET run_balance = run_balance + ${amount}, updated_at = CURRENT_TIMESTAMP
          WHERE id = ${debit.account_id} RETURNING id
        `);
        if (restored.rows.length !== 1) throw new Error(`[PUBLIC_RUN_CANCEL_ACCOUNT_MISSING] claim=${claimId}`);
      } else if (debit.source === "invite" && debit.invite_code_id != null) {
        const restored = await tx.execute(sql`
          UPDATE invite_codes SET use_count = use_count - ${amount}
          WHERE id = ${debit.invite_code_id} AND use_count >= ${amount}
          RETURNING id
        `);
        if (restored.rows.length !== 1) throw new Error(`[PUBLIC_RUN_CANCEL_INVITE_DRIFT] claim=${claimId}`);
      } else {
        throw new Error(`[PUBLIC_RUN_CANCEL_SOURCE_INVALID] claim=${claimId}`);
      }
      await tx.execute(sql`
        UPDATE public_run_debits
        SET status = 'refunded', refunded_at = CURRENT_TIMESTAMP, refund_reason = ${reason},
            updated_at = CURRENT_TIMESTAMP
        WHERE claim_id = ${claimId}
      `);
      await tx.execute(sql`
        UPDATE user_sessions
        SET has_run = FALSE, reserved_run_balance = NULL, active_run_claim_id = NULL
        WHERE id = ${debit.user_session_id} AND active_run_claim_id = ${claimId}
      `);
      return true;
    });
  }

  async validateSessionToken(token: string): Promise<boolean> {
    if (token.startsWith("revoked:")) return false;
    const [row] = await db.select({ id: userSessions.id })
      .from(userSessions)
      .where(eq(userSessions.sessionToken, token));
    return !!row;
  }

  async invalidateSessionToken(token: string): Promise<void> {
    // Financial receipts retain a RESTRICT reference to the principal row.
    // Revoke the credential in place instead of deleting immutable debit
    // authority (or letting that FK turn logout into a silent no-op).
    if (token.startsWith("revoked:")) return;
    const [principal] = await db.select({ activeRunClaimId: userSessions.activeRunClaimId })
      .from(userSessions)
      .where(eq(userSessions.sessionToken, token));
    if (principal?.activeRunClaimId) {
      // Exact cancellation succeeds only for an unbound reservation/claim;
      // bound live work and historical receipts are never inferred/refunded.
      await this.cancelPublicRunDebit(principal.activeRunClaimId, "credential_revoked_before_session_bind");
    }
    await db.update(userSessions)
      .set({ sessionToken: `revoked:${randomUUID()}`, isAdmin: false })
      .where(eq(userSessions.sessionToken, token));
  }

  async markSessionTokenUsed(token: string): Promise<void> {
    void token;
    throw new Error("[RAW_PUBLIC_RUN_CLAIM_RETIRED] Use atomicClaimSessionToken/atomicClaimInviteRun.");
  }

  async tryMarkSessionTokenUsed(token: string): Promise<boolean> {
    void token;
    throw new Error("[RAW_PUBLIC_RUN_CLAIM_RETIRED] Use atomicClaimSessionToken/atomicClaimInviteRun.");
  }

  async unmarkSessionTokenUsed(token: string): Promise<void> {
    void token;
    throw new Error("[RAW_PUBLIC_RUN_REFUND_RETIRED] Use restoreSessionCredits/cancelPublicRunDebit.");
  }

  async tryUnmarkSessionTokenUsed(token: string): Promise<boolean> {
    void token;
    throw new Error("[RAW_PUBLIC_RUN_REFUND_RETIRED] Use restoreSessionCredits/cancelPublicRunDebit.");
  }

  async hasActiveSessionForToken(token: string): Promise<boolean> {
    const userSession = await this.getUserSessionByToken(token);
    if (!userSession) return false;
    const activeSessions = await db.select({ id: sessions.id }).from(sessions)
      .where(and(
        eq(sessions.userSessionId, userSession.id),
        sql`status IN ('in_progress', 'running', 'finalizing')`
      ))
      .limit(1);
    return activeSessions.length > 0;
  }

  // Task #2268: extraCreditCost is the additional reasoning-escalation charge
  // (0 when the user has not opted in). It is folded into the SAME balance
  // check and reported back as `reasoningEscalationCost` so the caller can
  // charge both amounts atomically at run-creation time rather than issuing
  // a second, separately-failable deduction.
  async prepareNewRun(token: string, requiredUses: number = 1, _runMode?: string, extraCreditCost: number = 0): Promise<{ ok: boolean; reason?: string; viewOnly?: boolean; creditBalance?: number; creditCost?: number; reasoningEscalationCost?: number }> {
    return await db.transaction(async (tx) => {
      const [userSession] = await tx.select().from(userSessions)
        .where(eq(userSessions.sessionToken, token))
        .for("update");
      if (!userSession) return { ok: false, reason: "Invalid session." };
      // userSession.isAdmin is a session-level flag that NEVER authorizes access to admin API routes.
      // Admin API access is exclusively gated by requireAdminToken/requireAdminAccount (account.role === "admin").
      // This flag is used here for an operational purpose: bypassing the per-invite usage throttle
      // for admin-linked sessions. It does NOT grant elevated privileges on any API endpoint.
      if (userSession.isAdmin) return { ok: true };

      if (userSession.activeRunClaimId) {
        const activeDebitResult = await tx.execute(sql`
          SELECT status, source, account_id, amount, session_id, comparison_group_id,
                 expected_session_count, binding_complete
          FROM public_run_debits
          WHERE claim_id = ${userSession.activeRunClaimId}
          FOR UPDATE
        `);
        const activeDebit = activeDebitResult.rows[0] as {
          status: string;
          source: string;
          account_id: number | null;
          amount: number;
          session_id: number | null;
          comparison_group_id: string | null;
          expected_session_count: number | null;
          binding_complete: boolean;
        } | undefined;
        if (!activeDebit) {
          return { ok: false, reason: "Active run debit claim is missing; manual reconciliation is required." };
        }
        if (activeDebit.status === "reserved") {
          if (
            userSession.accountId
            && activeDebit.source === "account"
            && Number(activeDebit.account_id) === Number(userSession.accountId)
            && userSession.reservedRunBalance !== null
            && Number(activeDebit.amount) === Number(userSession.reservedRunBalance)
            && Number(activeDebit.amount) === 1 + extraCreditCost
          ) {
            // Exact idempotent retry of a committed prepare. The debit remains
            // reserved for atomicClaimSessionToken; no second deduction occurs.
            return { ok: true };
          }
          return { ok: false, reason: "Reserved run debit authority does not match this session; manual reconciliation is required." };
        }
        if (activeDebit.status === "claimed" && !activeDebit.binding_complete) {
          return { ok: false, reason: "A run debit is still being prepared or bound. Please retry shortly." };
        }
        if (activeDebit.status === "claimed") {
          const boundSessions = activeDebit.comparison_group_id
            ? await tx.execute(sql`
                SELECT status FROM sessions
                WHERE comparison_group_id = ${activeDebit.comparison_group_id}
                FOR SHARE
              `)
            : await tx.execute(sql`
                SELECT status FROM sessions
                WHERE id = ${activeDebit.session_id}
                FOR SHARE
              `);
          const expected = activeDebit.comparison_group_id ? Number(activeDebit.expected_session_count) : 1;
          const terminalStatuses = new Set([
            "failed", "completed", "completed_with_errors", "knowledge_gap",
            "hardlocked", "hardlocked_reviewable", "cancelled",
          ]);
          if (
            boundSessions.rows.length !== expected
            || boundSessions.rows.some((row: unknown) => !terminalStatuses.has(String((row as { status: string }).status)))
          ) {
            return { ok: false, reason: "A prior run is still active or recoverable for this session." };
          }
        }
      }

      const activeSessions = await tx.select({ id: sessions.id }).from(sessions)
        .where(and(
          eq(sessions.userSessionId, userSession.id),
          sql`status NOT IN ('failed', 'completed', 'completed_with_errors', 'knowledge_gap', 'hardlocked', 'hardlocked_reviewable', 'cancelled')`
        ))
        .limit(1);
      if (activeSessions.length > 0) {
        return { ok: false, reason: "A run is still in progress for this session." };
      }

      if (userSession.accountId) {
        // LOCK ORDER: userSessions (FOR UPDATE) first, then accounts (FOR UPDATE).
        // This must match atomicClaimSessionToken's bypass-path lock order
        // (userSessions → accounts) to prevent deadlock when a concurrent
        // prepare and run interact on the same account/session simultaneously.
        //
        // Locking userSessions first also enables idempotency: if the row
        // already carries a non-null reservedRunBalance, a prior prepareNewRun
        // call already deducted the account balance and we must not deduct again.
        const [lockedSession] = await tx.select({
          id: userSessions.id,
          hasRun: userSessions.hasRun,
          reservedRunBalance: userSessions.reservedRunBalance,
          activeRunClaimId: userSessions.activeRunClaimId,
        }).from(userSessions)
          .where(eq(userSessions.sessionToken, token))
          .for("update");

        if (!lockedSession) return { ok: false, reason: "Session not found." };

        // Idempotent: a prior prepareNewRun call already stamped a reservation.
        // The balance was deducted in that call; do not deduct again. The
        // run-start atomicClaimSessionToken will consume the existing reservation.
        if (lockedSession.reservedRunBalance !== null) {
          if (!lockedSession.activeRunClaimId) {
            return { ok: false, reason: "Legacy account reservation has no exact debit receipt; manual reconciliation is required." };
          }
          return { ok: true };
        }

        // Lock accounts second (consistent order: userSessions → accounts).
        const [acct] = await tx.select({ runBalance: accounts.runBalance })
          .from(accounts)
          .where(eq(accounts.id, userSession.accountId))
          .for("update");
        if (!acct) return { ok: false, reason: "Account not found." };
        const requiredRunBalance = 1 + extraCreditCost;
        if (acct.runBalance < requiredRunBalance) {
          // Pre-flight block: balance insufficient; deduction has NOT occurred.
          const reason = extraCreditCost > 0
            ? `This run needs ${requiredRunBalance} runs (1 base + ${extraCreditCost} for deeper reasoning escalation), but only ${acct.runBalance} remain. No runs were used for this attempt.`
            : "No runs remaining. Purchase a run pack to continue. No run was used for this attempt.";
          return { ok: false, reason, viewOnly: true };
        }
        // Deduct within the same transaction while the FOR UPDATE lock is held.
        // This closes the concurrent-approval gap: the second caller, after
        // acquiring the row lock, reads the post-deduction balance and is
        // rejected. The WHERE clause is a defensive floor guard (should not
        // fail under the lock, but guards against any unexpected re-entrancy).
        const [deducted] = await tx.update(accounts)
          .set({ runBalance: sql`${accounts.runBalance} - ${requiredRunBalance}`, updatedAt: sql`CURRENT_TIMESTAMP` })
          .where(and(eq(accounts.id, userSession.accountId), gte(accounts.runBalance, requiredRunBalance)))
          .returning({ newBalance: accounts.runBalance });
        if (!deducted) {
          return { ok: false, reason: "Insufficient run balance.", viewOnly: true };
        }
        // Reset hasRun and stamp the reservation so atomicClaimSessionToken knows
        // the balance was already deducted here. reservedRunBalance is the
        // "receipt" that proves prepareNewRun ran: when non-null, run-start only
        // claims the token and does not deduct again. When null (bypass case),
        // run-start performs the deduction itself to preserve billing integrity.
        const claimId = randomUUID();
        await tx.execute(sql`
          INSERT INTO public_run_debits (
            claim_id, user_session_id, source, account_id, amount, status
          ) VALUES (
            ${claimId}, ${lockedSession.id}, 'account', ${userSession.accountId},
            ${requiredRunBalance}, 'reserved'
          )
        `);
        await tx.update(userSessions)
          .set({ hasRun: false, reservedRunBalance: requiredRunBalance, activeRunClaimId: claimId })
          .where(eq(userSessions.sessionToken, token));
        return { ok: true, creditBalance: deducted.newBalance, creditCost: 1, ...(extraCreditCost > 0 ? { reasoningEscalationCost: extraCreditCost } : {}) };
      }

      const [invite] = await tx.select().from(inviteCodes)
        .where(eq(inviteCodes.id, userSession.inviteCodeId));
      if (!invite) return { ok: false, reason: "Invite code not found." };

      const creditCost = 1;
      const remaining = invite.maxUses - invite.useCount;

      if (invite.creditGrant > 0) {
        if (remaining < creditCost) {
          // Pre-flight block. The use is NOT deducted because the request never reached the run pipeline.
          return { ok: false, reason: "Not enough credits remaining on this invite code. No credits were taken for this attempt.", viewOnly: remaining === 0 };
        }
        const requiredCredits = requiredUses * creditCost + extraCreditCost;
        if (remaining < requiredCredits) {
          return {
            ok: false,
            // Multi-credit prompts (e.g. comparison / multi-question runs) cost
            // more than 1 credit. When a user has fewer credits than the run
            // needs, the request is rejected before any deduction — surface
            // that explicitly so users know their balance is unchanged.
            reason: extraCreditCost > 0
              ? `This run needs ${requiredCredits} credits (${requiredUses} sub-runs at ${creditCost} each + ${extraCreditCost} for deeper reasoning escalation), but only ${remaining} remain on your invite code. No credits were taken — you can retry without the escalation option, with a smaller run, or obtain a new invite code.`
              : `This run needs ${requiredCredits} credits (${requiredUses} sub-runs at ${creditCost} each), but only ${remaining} remain on your invite code. No credits were taken — you can retry with a smaller run or obtain a new invite code.`,
            viewOnly: remaining < creditCost,
          };
        }
        await tx.update(userSessions)
          .set({ hasRun: false, activeRunClaimId: null, reservedRunBalance: null })
          .where(eq(userSessions.sessionToken, token));
        return { ok: true, creditBalance: remaining, creditCost, ...(extraCreditCost > 0 ? { reasoningEscalationCost: extraCreditCost } : {}) };
      }

      const requiredTotalUses = requiredUses + extraCreditCost;
      if (remaining <= 0) {
        return { ok: false, reason: "No remaining uses on this invite code. No use was taken for this attempt.", viewOnly: true };
      }
      if (remaining < requiredTotalUses) {
        return {
          ok: false,
          // Multi-use prompts (e.g. comparison / multi-question runs) consume
          // multiple uses. When the invite code lacks enough remaining uses,
          // the request is rejected before any deduction — surface that
          // explicitly so users know their balance is unchanged.
          reason: extraCreditCost > 0
            ? `This run needs ${requiredTotalUses} uses (${requiredUses} for the run + ${extraCreditCost} for deeper reasoning escalation), but only ${remaining} remain on your invite code. No uses were taken — retry without the escalation option or obtain a new invite code.`
            : `This run needs ${requiredUses} uses (multi-question/comparison run), but only ${remaining} remain on your invite code. No uses were taken — disable the comparison/multi-question option or obtain a new invite code.`,
          viewOnly: remaining === 0,
        };
      }

      await tx.update(userSessions)
        .set({ hasRun: false, activeRunClaimId: null, reservedRunBalance: null })
        .where(eq(userSessions.sessionToken, token));
      return { ok: true, creditBalance: remaining, creditCost, ...(extraCreditCost > 0 ? { reasoningEscalationCost: extraCreditCost } : {}) };
    });
  }

  async decrementInviteCodeUseCount(inviteCodeId: number, amount: number = 1): Promise<boolean> {
    void inviteCodeId; void amount;
    throw new Error("[RAW_PUBLIC_RUN_REFUND_RETIRED] Use restoreSessionCredits/cancelPublicRunDebit.");
  }

  async updateInviteCodeMaxUses(id: number, maxUses: number): Promise<InviteCode | null> {
    const [updated] = await db
      .update(inviteCodes)
      .set({ maxUses })
      .where(eq(inviteCodes.id, id))
      .returning();
    return updated ?? null;
  }

  async deleteInviteCode(id: number): Promise<void> {
    await db.transaction(async (tx) => {
      const locked = await tx.execute(sql`
        SELECT id FROM invite_codes WHERE id = ${id} FOR UPDATE
      `);
      if (locked.rows.length === 0) return;
      const immutable = await tx.execute(sql`
        SELECT 1
        FROM public_run_debits d
        WHERE d.invite_code_id = ${id}
           OR d.user_session_id IN (
             SELECT us.id FROM user_sessions us WHERE us.invite_code_id = ${id}
           )
        LIMIT 1
      `);
      if (immutable.rows.length > 0) {
        throw Object.assign(
          new Error(`[INVITE_FINANCIAL_DELETE_FORBIDDEN] Invite ${id} has immutable public-run debit authority.`),
          { code: "INVITE_FINANCIAL_DELETE_FORBIDDEN" },
        );
      }
      await tx.delete(personalizedInvites).where(eq(personalizedInvites.inviteCodeId, id));
      await tx.delete(userSessions).where(eq(userSessions.inviteCodeId, id));
      await tx.delete(inviteCodes).where(eq(inviteCodes.id, id));
    });
  }

  async createPersonalizedInvite(data: InsertPersonalizedInvite): Promise<PersonalizedInvite> {
    const [created] = await db.insert(personalizedInvites).values(data).returning();
    return created;
  }

  async getPersonalizedInviteByCodeId(inviteCodeId: number): Promise<PersonalizedInvite | undefined> {
    const [row] = await db.select().from(personalizedInvites).where(eq(personalizedInvites.inviteCodeId, inviteCodeId));
    return row;
  }

  // ─── Task #1527 — NDA Enforcement & Acceptance Audit System ───────────────

  async createNdaAgreement(data: InsertNdaAgreement): Promise<NdaAgreement> {
    const [row] = await db.insert(ndaAgreements).values(data).returning();
    return row;
  }

  async listNdaAgreements(): Promise<NdaAgreement[]> {
    return await db.select().from(ndaAgreements).orderBy(desc(ndaAgreements.createdAt));
  }

  async getNdaAgreement(id: number): Promise<NdaAgreement | undefined> {
    const [row] = await db.select().from(ndaAgreements).where(eq(ndaAgreements.id, id));
    return row;
  }

  async setNdaAgreementActive(id: number, isActive: boolean): Promise<NdaAgreement> {
    const [row] = await db.update(ndaAgreements)
      .set({ isActive, updatedAt: new Date() })
      .where(eq(ndaAgreements.id, id))
      .returning();
    return row;
  }

  async createNdaVersion(data: InsertNdaVersion): Promise<NdaVersion> {
    const [row] = await db.insert(ndaVersions).values(data).returning();
    return row;
  }

  async listNdaVersions(agreementId?: number): Promise<NdaVersion[]> {
    if (agreementId != null) {
      return await db.select().from(ndaVersions)
        .where(eq(ndaVersions.agreementId, agreementId))
        .orderBy(desc(ndaVersions.createdAt));
    }
    return await db.select().from(ndaVersions).orderBy(desc(ndaVersions.createdAt));
  }

  async getNdaVersion(id: number): Promise<NdaVersion | undefined> {
    const [row] = await db.select().from(ndaVersions).where(eq(ndaVersions.id, id));
    return row;
  }

  async revokeNdaVersion(id: number, reason: string): Promise<NdaVersion> {
    // Verify no acceptance records prevent revocation (they don't — revocation only prevents future use)
    const [row] = await db.update(ndaVersions)
      .set({ isRevoked: true, revokedAt: new Date(), revokedReason: reason })
      .where(eq(ndaVersions.id, id))
      .returning();
    return row;
  }

  async updateInviteCodeNda(id: number, opts: { ndaRequired: boolean; ndaVersionId: number | null; ndaAccessTier: string; ndaBlockBeforeAccess: boolean }): Promise<InviteCode> {
    const [row] = await db.update(inviteCodes)
      .set({
        ndaRequired: opts.ndaRequired,
        ndaVersionId: opts.ndaVersionId,
        ndaAccessTier: opts.ndaAccessTier,
        ndaBlockBeforeAccess: opts.ndaBlockBeforeAccess,
      })
      .where(eq(inviteCodes.id, id))
      .returning();
    return row;
  }

  async createNdaAcceptanceEvent(data: InsertNdaAcceptanceEvent): Promise<NdaAcceptanceEvent> {
    // Acceptance events are immutable — insert only, never update.
    const [row] = await db.insert(ndaAcceptanceEvents).values(data).returning();
    return row;
  }

  async getNdaAcceptanceBySession(userSessionId: number): Promise<NdaAcceptanceEvent | undefined> {
    const [row] = await db.select().from(ndaAcceptanceEvents)
      .where(eq(ndaAcceptanceEvents.userSessionId, userSessionId))
      .orderBy(desc(ndaAcceptanceEvents.acceptedAt))
      .limit(1);
    return row;
  }

  async getNdaAcceptanceByInvite(inviteCodeId: number, ndaVersionId: number): Promise<NdaAcceptanceEvent | undefined> {
    const [row] = await db.select().from(ndaAcceptanceEvents)
      .where(and(
        eq(ndaAcceptanceEvents.inviteCodeId, inviteCodeId),
        eq(ndaAcceptanceEvents.ndaVersionId, ndaVersionId),
      ))
      .orderBy(desc(ndaAcceptanceEvents.acceptedAt))
      .limit(1);
    return row;
  }

  async listNdaAcceptanceEvents(opts?: { inviteCodeId?: number; ndaVersionId?: number; limit?: number }): Promise<NdaAcceptanceEvent[]> {
    const conditions = [];
    if (opts?.inviteCodeId != null) conditions.push(eq(ndaAcceptanceEvents.inviteCodeId, opts.inviteCodeId));
    if (opts?.ndaVersionId != null) conditions.push(eq(ndaAcceptanceEvents.ndaVersionId, opts.ndaVersionId));

    const query = db.select().from(ndaAcceptanceEvents)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(ndaAcceptanceEvents.acceptedAt));

    if (opts?.limit) {
      return await query.limit(opts.limit);
    }
    return await query;
  }

  async getNdaAcceptanceEventById(id: number): Promise<NdaAcceptanceEvent | undefined> {
    const [row] = await db.select().from(ndaAcceptanceEvents).where(eq(ndaAcceptanceEvents.id, id)).limit(1);
    return row;
  }

  async checkNdaAcceptance(inviteCodeId: number, userSessionId: number): Promise<{ required: boolean; accepted: boolean; versionId: number | null; accessTier: string | null; blockBeforeAccess: boolean; acceptanceEventId: string | null; acceptedAt: string | null }> {
    const [invite] = await db.select({
      ndaRequired: inviteCodes.ndaRequired,
      ndaVersionId: inviteCodes.ndaVersionId,
      ndaAccessTier: inviteCodes.ndaAccessTier,
      ndaBlockBeforeAccess: inviteCodes.ndaBlockBeforeAccess,
    }).from(inviteCodes).where(eq(inviteCodes.id, inviteCodeId));

    if (!invite || !invite.ndaRequired) {
      return { required: false, accepted: true, versionId: null, accessTier: null, blockBeforeAccess: false, acceptanceEventId: null, acceptedAt: null };
    }
    if (!invite.ndaVersionId) {
      return { required: true, accepted: false, versionId: null, accessTier: invite.ndaAccessTier ?? null, blockBeforeAccess: invite.ndaBlockBeforeAccess ?? true, acceptanceEventId: null, acceptedAt: null };
    }

    // Task #1527 — Exact version match: acceptance must be for the invite's currently
    // configured ndaVersionId. If admin updates the invite to require a new version,
    // users must accept that specific version. Historical acceptances of prior versions
    // are preserved in the audit log but do not satisfy the current gate.
    const [acceptance] = await db.select({
      id: ndaAcceptanceEvents.id,
      acceptanceEventId: ndaAcceptanceEvents.acceptanceEventId,
      acceptedAt: ndaAcceptanceEvents.acceptedAt,
    })
      .from(ndaAcceptanceEvents)
      .where(and(
        eq(ndaAcceptanceEvents.userSessionId, userSessionId),
        eq(ndaAcceptanceEvents.ndaVersionId, invite.ndaVersionId),
        eq(ndaAcceptanceEvents.inviteCodeId, inviteCodeId),
      ))
      .limit(1);

    return {
      required: true,
      accepted: !!acceptance,
      versionId: invite.ndaVersionId,
      accessTier: invite.ndaAccessTier ?? null,
      blockBeforeAccess: invite.ndaBlockBeforeAccess ?? true,
      acceptanceEventId: acceptance?.acceptanceEventId ?? null,
      acceptedAt: acceptance?.acceptedAt ? new Date(acceptance.acceptedAt).toISOString() : null,
    };
  }

  async getNdaVersionAcceptanceCount(ndaVersionId: number): Promise<number> {
    const [row] = await db.select({ cnt: count() }).from(ndaAcceptanceEvents)
      .where(eq(ndaAcceptanceEvents.ndaVersionId, ndaVersionId));
    return row?.cnt ?? 0;
  }

  async createSymbolExtraction(data: InsertSymbolExtraction): Promise<SymbolExtraction> {
    const [row] = await db.insert(symbolExtractions).values(data).returning();
    return row;
  }

  async getSymbolExtractionsBySession(sessionId: number): Promise<SymbolExtraction[]> {
    return await db.select().from(symbolExtractions)
      .where(eq(symbolExtractions.sessionId, sessionId))
      .orderBy(asc(symbolExtractions.lens));
  }

  async getSymbolFrequency(): Promise<{ symbol: string; count: number; sessions: number }[]> {
    const rows = await db.select({
      sessionId: symbolExtractions.sessionId,
      symbols: symbolExtractions.symbols,
    }).from(symbolExtractions);

    const symbolMap = new Map<string, { count: number; sessions: Set<number> }>();
    for (const row of rows) {
      for (const sym of row.symbols) {
        const key = sym.toLowerCase().trim();
        if (!key || key.length < 2) continue;
        if (!symbolMap.has(key)) symbolMap.set(key, { count: 0, sessions: new Set() });
        const entry = symbolMap.get(key)!;
        entry.count++;
        entry.sessions.add(row.sessionId);
      }
    }

    return Array.from(symbolMap.entries())
      .map(([symbol, { count, sessions }]) => ({ symbol, count, sessions: sessions.size }))
      .filter(e => e.count > 0)
      .sort((a, b) => b.count - a.count)
      .slice(0, 200);
  }

  async getAllCreatorInsights(): Promise<{ inviteCodeId: number; code: string; label: string | null; sessionCount: number; dominantSymbols: string[]; lensProfile: Record<string, number>; lastActive: string | null }[]> {
    const codes = await db.select().from(inviteCodes).orderBy(asc(inviteCodes.id));
    const results = [];

    for (const code of codes) {
      // Get user sessions for this invite code
      const uSessions = await db.select({ sessionToken: userSessions.sessionToken })
        .from(userSessions)
        .where(eq(userSessions.inviteCodeId, code.id));

      // Get all sessions created by these users via the sessions table
      const sessionTokenSet = new Set(uSessions.map(u => u.sessionToken));
      const allSessions = sessionTokenSet.size > 0
        ? await db.select({ id: sessions.id, createdAt: sessions.createdAt })
            .from(sessions)
            .orderBy(desc(sessions.createdAt))
        : [];

      const allSymbols: string[] = [];
      const lensCount: Record<string, number> = {};
      let lastActive: string | null = null;

      if (allSessions.length > 0) {
        const sessionIds = allSessions.map(s => s.id);
        if (sessionIds.length > 0) {
          // Get all symbol extractions for these sessions
          const extractions = await db.select({
            lens: symbolExtractions.lens,
            symbols: symbolExtractions.symbols,
            sessionId: symbolExtractions.sessionId,
          }).from(symbolExtractions);

          const relevantExtractions = extractions.filter(e => sessionIds.includes(e.sessionId));

          for (const e of relevantExtractions) {
            allSymbols.push(...e.symbols);
            lensCount[e.lens] = (lensCount[e.lens] ?? 0) + 1;
          }

          if (allSessions[0]?.createdAt) {
            lastActive = allSessions[0].createdAt.toISOString();
          }
        }
      }

      const freq = new Map<string, number>();
      allSymbols.forEach(s => freq.set(s, (freq.get(s) || 0) + 1));
      const dominantSymbols = Array.from(freq.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([s]) => s);

      results.push({
        inviteCodeId: code.id,
        code: code.code,
        label: code.label,
        sessionCount: uSessions.length,
        dominantSymbols,
        lensProfile: lensCount,
        lastActive,
      });
    }
    return results;
  }

  async updateSessionStandardOutput(sessionId: number, output: string, sourceType: string = "raw", request?: Record<string, unknown>): Promise<void> {
    // Misbinding guard: canonical block markers are synthesis-specific — they must never appear
    // in raw baseline (standardOutput). Presence indicates standardOutput is being written with
    // processed/synthesized derivative content, which violates the baseline field contract.
    const SYNTHESIS_MARKERS = ["<!-- BLOCK_CORE_READ -->", "<!-- BLOCK_EXECUTIVE_BRIEF -->", "<!-- BLOCK_FULL_ANALYSIS -->", "<!-- BLOCK_CONFIDENCE -->", "<!-- BLOCK_DEEP_VIEW -->"];
    const misbindingMarker = SYNTHESIS_MARKERS.find(m => output.includes(m));
    if (misbindingMarker) {
      console.error(`[BASELINE-CONTRACT] Session ${sessionId}: display_source_mismatch — standardOutput contains synthesis marker "${misbindingMarker}". Field is being written with processed derivative content.`);
      // display_source_mismatch: canonical warning event for raw-labeled field bound to processed content.
      // Emitted here at the write boundary so health monitoring can detect contamination early.
      this.createAuditLog({
        sessionId,
        action: "display_source_mismatch",
        details: {
          cause: "standard_output_written_with_synthesis_markers",
          detectedMarker: misbindingMarker,
          outputLength: output.length,
          severity: "error",
        },
      }).catch((e: unknown) => console.warn(`[STORAGE] Audit log write failed for display_source_mismatch (session ${sessionId}):`, e instanceof Error ? e.message : String(e)));
    }

    // Sanitize at the write boundary — defense-in-depth so all read paths are safe
    // regardless of whether the route handler sanitizes. Mirrors the pattern in
    // updateSessionSynthesizedOutput. If the sanitizer returns null (< 20 chars after
    // stripping zero-width chars and internal headers), log a warning and write an
    // empty string rather than the raw value.
    const sanitized = sanitizeProtocolOutput(output);
    let outputToWrite: string;
    if (sanitized === null) {
      console.warn(`[BASELINE-CONTRACT] Session ${sessionId}: sanitizeProtocolOutput returned null for standardOutput (raw length=${output.length}) — writing empty string`);
      outputToWrite = "";
    } else {
      outputToWrite = sanitized;
    }

    // Task #660: persist baselineSourceType so the UI can label displayed content honestly,
    // and baselineRequest so operators can audit the exact outbound call.
    const updatePayload: { standardOutput: string; baselineSourceType: string; baselineRequest?: Record<string, unknown> } = {
      standardOutput: outputToWrite,
      baselineSourceType: sourceType,
    };
    if (request) updatePayload.baselineRequest = request;

    await db.update(sessions)
      .set(updatePayload)
      .where(eq(sessions.id, sessionId));
    // Write-then-read validation: confirm sanitized baseline persisted correctly.
    // standardOutput is the persistence contract anchor — mismatch here breaks the entire
    // downstream integrity chain (synthesis input, report assembly, display source binding).
    try {
      const [readback] = await db.select({ standardOutput: sessions.standardOutput })
        .from(sessions).where(eq(sessions.id, sessionId));
      const stored = readback?.standardOutput ?? "";
      if (stored !== outputToWrite) {
        console.error(`[BASELINE-CONTRACT] Session ${sessionId}: standardOutput write-then-read mismatch — written ${outputToWrite.length} chars, stored ${stored.length} chars`);
        await this.createAuditLog({
          sessionId,
          action: "state_write_readback_failure",
          details: {
            field: "standardOutput",
            writtenLength: outputToWrite.length,
            storedLength: stored.length,
            severity: "error",
          },
        });
      }
    } catch (verifyErr) {
      console.warn(`[BASELINE-CONTRACT] Session ${sessionId}: standardOutput read-back check failed:`, verifyErr instanceof Error ? verifyErr.message : String(verifyErr));
    }
  }

  async updateSessionSynthesizedOutput(sessionId: number, output: string, capturedGeneration?: number): Promise<{ written: boolean }> {
    capturedGeneration ??= this.recoveryFenceFor(sessionId);
    // Task #834: tail-cleanup at synthesizer→storage boundary. Pure, idempotent,
    // conservative pass that strips stop-token residue (e.g. <|endoftext|>) and
    // trailing assistant-style coda lines ("I hope this helps.", etc.) from the
    // very end of the document. Runs BEFORE the existing internal-section strip
    // so the chokepoint covers every code path that writes synthesized output.
    if (capturedGeneration !== undefined) {
      const generationCurrent = await this.checkRouteExecutionGeneration(sessionId, capturedGeneration);
      if (!generationCurrent) {
        throw new SessionExecutionFenceLostError(
          sessionId,
          capturedGeneration,
          "storage.updateSessionSynthesizedOutput.preflight",
        );
      }
    }
    const tailCleaned = cleanOutputTail(output);
    const clean = stripInternalCritique(tailCleaned);
    if (clean === null) {
      // Stripped output is < 100 chars — read current row to decide fallback path.
      const [row] = await db.select({
        synthesizedOutput: sessions.synthesizedOutput,
        standardOutput: sessions.standardOutput,
      }).from(sessions).where(eq(sessions.id, sessionId));

      if (!row) return { written: false };

      if (row.synthesizedOutput !== null && row.synthesizedOutput.trim().length > 0) {
        // Case B: prior good output exists — preserve it, do not overwrite.
        return { written: false };
      }

      // Case C / D: synthesized_output is null — attempt standard_output fallback.
      const fallback = row.standardOutput;
      const fallbackValid =
        fallback !== null &&
        fallback.trim().length >= 100 &&
        !containsInternalArtifacts(fallback);

      if (fallbackValid) {
        // Task #1215 (F-002 — Baseline Authority Lock): the legacy
        // BASELINE-CONTRACT fallback that copied `standardOutput` into
        // `synthesizedOutput` has been NEUTRALIZED. Baseline is
        // comparison-only and may never become the synthesized /
        // protocol / proof answer through any path — including
        // upstream storage writers. The fallback is now a no-op write
        // with a structured log so integrity scans can still observe
        // how often the legacy path would have fired.
        console.warn(
          `[BASELINE-CONTRACT-BLOCKED] Session ${sessionId}: legacy ` +
            `standardOutput→synthesizedOutput fallback BLOCKED under ` +
            `Task #1215 baseline-authority-lock. Raw baseline length=` +
            `${fallback!.length}. synthesizedOutput remains null; the ` +
            `terminal-outcome resolver will publish the canonical ` +
            `withhold envelope. Baseline stays available on the ` +
            `session for comparison rendering only.`,
        );
      }
      // Case D / Case-blocked: synthesizedOutput stays null. The
      // terminal-outcome resolver (Task #1168) publishes the canonical
      // withhold envelope when both gate slots are empty.
      return { written: false };
    }
    let written = false;
    await retryQuery(async () => {
      const whereCondition = capturedGeneration === undefined
        ? eq(sessions.id, sessionId)
        : and(
            eq(sessions.id, sessionId),
            eq(sessions.routeExecutionGeneration, capturedGeneration),
            inArray(sessions.status, ["in_progress", "running", "synthesizing", "finalizing"]),
          );
      const rows = await db.update(sessions)
        // pipeline-verifier-allow: Task #834 synthesizer→storage chokepoint writer. This is the upstream synth-output write that records the synthesizer's raw output BEFORE the truth-integrity gate (Task #1168) decides whether the published body should come from synth or recovery. Task #1215 (F-002 — Baseline Authority Lock): baseline is no longer a gate slot; chosenSource is `synth | recovery | none`. The chosenSource/synthMode gating lives in persistTerminalTruthAtomic (line ~3102) which runs AFTER this writer; this method is called from the synthesizer pipeline itself.
        .set({ synthesizedOutput: clean })
        .where(whereCondition)
        .returning({ id: sessions.id });
      written = rows.length > 0;
    }, 3, `updateSessionSynthesizedOutput(${sessionId})`);
    if (!written && capturedGeneration !== undefined) {
      throw new SessionExecutionFenceLostError(
        sessionId,
        capturedGeneration,
        "storage.updateSessionSynthesizedOutput.commit",
      );
    }
    return { written };
  }

  async writeOutputFinalizationLedger(sessionId: number, data: Record<string, unknown>): Promise<void> {
    const payload = JSON.stringify(data);
    await retryQuery(async () => {
      // Atomic JSONB merge rather than read/modify/write or whole-document
      // replacement. Finalization writes synthesis/terminal evidence while the
      // publication boundary writes the exact frozen public-body evidence. The
      // two writers may overlap after the terminal tuple becomes visible.
      //
      // Use node-postgres directly with explicit parameter types. This is the
      // same fail-safe pattern used by the finalization-lease heartbeat writer:
      // drizzle's tagged-template preprocessing has previously produced
      // PostgreSQL 42P18/parameter-cast failures on polymorphic JSONB paths.
      // `$1::jsonb` makes the payload type unambiguous and the single UPDATE is
      // row-lock serialized by PostgreSQL, so concurrent disjoint merges cannot
      // clobber each other.
      await (db.$client as {
        query: (text: string, values: unknown[]) => Promise<unknown>;
      }).query(
        `UPDATE sessions
         SET output_finalization_ledger =
               COALESCE(output_finalization_ledger, '{}'::jsonb) || $1::jsonb,
             updated_at = NOW()
         WHERE id = $2::integer`,
        [payload, sessionId],
      );
    }, 2, `writeOutputFinalizationLedger(${sessionId})`);
  }

  async updateSessionStandardError(sessionId: number, error: string): Promise<void> {
    await db.update(sessions)
      .set({ standardError: error })
      .where(eq(sessions.id, sessionId));
  }

  // Task #854: persist publication-state columns explicitly so client surfaces
  // never have to infer publication outcome from a tuple of legacy flags.
  async updateSessionPublicationState(sessionId: number, fields: {
    publicationState: string;
    publicationReasonCode: string;
    r6OutcomeReason: string | null;
    synthValidationState: string;
    advisoryReason?: string | null;
    withholdReason?: string | null;
    extractionFailed?: boolean;
  }): Promise<PublicationStateWriteReceipt> {
    await this.createAuditLog({
      sessionId,
      action: "terminal_write_rejected",
      details: {
        writer: "updateSessionPublicationState",
        attemptedPublicationState: fields.publicationState,
        mutationApplied: false,
      },
    }).catch(() => {});
    throw new Error(
      `[STORAGE-GUARD][P0] updateSessionPublicationState(${sessionId}) is retired. ` +
      `Publication state may only commit inside persistTerminalTruthAtomic.`,
    );
  }
  // ── Task #2215 — Additive capability composition single-column writer ──
  // Mirrors updateSessionWebGrounding: a direct, targeted single-column write
  // performed ONCE at finalization. Does NOT touch adaptiveIntelligence,
  // publication state, or any other column.
  async updateSessionMergedCapabilityDocument(
    sessionId: number,
    document: MergedCapabilityDocument,
  ): Promise<void> {
    await db.update(sessions)
      .set({
        mergedCapabilityDocument: document as unknown as Record<string, unknown>,
      })
      .where(eq(sessions.id, sessionId));
  }

  async compareAndSetSessionMergedCapabilityDocument(
    sessionId: number,
    expectedRouteExecutionGeneration: number,
    document: MergedCapabilityDocument,
  ): Promise<boolean> {
    const updated = await db.update(sessions)
      .set({
        mergedCapabilityDocument: document as unknown as Record<string, unknown>,
      })
      .where(and(
        eq(sessions.id, sessionId),
        eq(sessions.routeExecutionGeneration, expectedRouteExecutionGeneration),
        isNull(sessions.mergedCapabilityDocument),
      ))
      .returning({ id: sessions.id });
    return updated.length === 1;
  }

  // ── Task #1048 — V2 atomic terminal-truth writer ─────────────────────
  // All writes (publication-state columns + synthesized output +
  // finalization status + status + AI mirror) inside ONE db.transaction.
  // Throws on any guard violation or DB error; partial state is
  // impossible because the entire tx rolls back.
  //
  // Mirror-drift guard: incoming.mirror.publicationState (if present)
  // must equal the just-written column publicationState. The check runs
  // inside the same tx so the column write is observable.
  //
  // Canonical-state-machine guard: targetStatus must form a legal tuple
  // with the just-written finalStatus/outputStatus. Reuses the
  // private `assertCanonicalCombination` helper above.
  //
  // Strict withhold-code whitelist (Task #995): enforced inline.
  async persistTerminalTruthAtomic(payload: {
    sessionId: number;
    publicationState: string;
    publicationReasonCode: string;
    synthValidationState: string;
    advisoryReason: string | null;
    withholdReason: string | null;
    finalAnswer: string | null;
    finalStatus: string;
    outputStatus: string;
    failureReason: string | null;
    targetStatus: string;
    mirror: Record<string, unknown>;
    synthesizedOutputMode?: "overwrite" | "preserve_and_mark_stale";
    hasBypassBug?: boolean;
    /** Task #1404 — canonical R6 outcome reason; null for legacy callers. */
    r6OutcomeReason?: string | null;
    /** BUG-008 — 6 provenance fields, written atomically in Step 1 so a crash
     *  between the terminal write and a subsequent UPDATE cannot lose them. */
    synthesisRoute?: string | null;
    recommendationDirection?: string | null;
    recommendationStrength?: string | null;
    recommendationPosition?: string | null;
    advisoryRecoveryTriggered?: boolean | null;
    publicationRecoveryTriggered?: boolean | null;
    /** Stable identity/hash of the exact terminal decision and public bytes. */
    canonicalPublicationDecisionId: string;
    selectedBodySha256: string;
    terminalCommitSource?: string;
    currentPhaseIndex?: number;
    standardError?: string;
  }): Promise<TerminalTruthWriteReceipt> {
    const recoveryGeneration = this.recoveryFenceFor(payload.sessionId);
    const ctx = `persistTerminalTruthAtomic(${payload.sessionId})`;
    const decisionId = payload.canonicalPublicationDecisionId.trim();
    if (!decisionId) {
      throw new Error(`[storage:${ctx}] write rejected: canonicalPublicationDecisionId is required`);
    }
    if (!/^[0-9a-f]{64}$/.test(payload.selectedBodySha256)) {
      throw new Error(`[storage:${ctx}] write rejected: selectedBodySha256 must be 64 lowercase hex chars`);
    }
    const exactPublicBody = payload.finalAnswer ?? "";
    const isDeliverablePublication =
      payload.publicationState === "certified" || payload.publicationState === "advisory";
    if (isDeliverablePublication && exactPublicBody.trim().length === 0) {
      throw new Error(`[storage:${ctx}] write rejected: deliverable publication requires exact public body bytes`);
    }
    if (!isDeliverablePublication && exactPublicBody.length > 0) {
      throw new Error(
        `[storage:${ctx}] write rejected: ${payload.publicationState} terminal decision cannot persist public answer bytes`,
      );
    }
    const actualBodySha256 = createHash("sha256").update(exactPublicBody, "utf8").digest("hex");
    if (actualBodySha256 !== payload.selectedBodySha256) {
      throw new Error(
        `[storage:${ctx}] write rejected: selected body hash mismatch ` +
        `(expected=${payload.selectedBodySha256}, actual=${actualBodySha256})`,
      );
    }
    const expectedMirrorBody: string | null = isDeliverablePublication ? exactPublicBody : null;
    const terminalOutcomeMirror = payload.mirror.terminalOutcome && typeof payload.mirror.terminalOutcome === "object"
      ? payload.mirror.terminalOutcome as Record<string, unknown>
      : null;
    const publicResponseMirror = payload.mirror.publicResponse && typeof payload.mirror.publicResponse === "object"
      ? payload.mirror.publicResponse as Record<string, unknown>
      : null;
    const mirroredBodies: Array<[string, unknown]> = [
      ["finalPublicAnswer", payload.mirror.finalPublicAnswer],
      ["terminalOutcome.finalAnswer", terminalOutcomeMirror?.finalAnswer],
      ["publicResponse.finalAnswer", publicResponseMirror?.finalAnswer],
    ];
    for (const [field, value] of mirroredBodies) {
      if (value !== undefined && value !== expectedMirrorBody) {
        throw new Error(`[storage:${ctx}] write rejected: ${field} differs from exact selected body`);
      }
    }
    for (const [field, value] of [
      ["selectedBodySha256", payload.mirror.selectedBodySha256],
      ["finalPublicAnswerSha256", payload.mirror.finalPublicAnswerSha256],
      ["terminalOutcome.proofHash", terminalOutcomeMirror?.proofHash],
    ] as Array<[string, unknown]>) {
      if (value !== undefined && value !== null && value !== payload.selectedBodySha256) {
        throw new Error(`[storage:${ctx}] write rejected: ${field} differs from selectedBodySha256`);
      }
    }

    // Pre-tx validation — fail fast before opening a transaction.
    // V2 publicationReasonCode whitelist (Task #1048): assert the incoming
    // code is in the V2 vocabulary AND matches its publicationState bucket.
    // This rejects junk codes like 'WITHHELD_GARBAGE' or cross-bucket
    // confusion ('WITHHELD_*' under publicationState='advisory'), which the
    // legacy `assertStrictWithholdCodeForWrite` whitelist (4 non-WITHHELD_
    // codes) cannot enforce because V2 emits its own 7-code WITHHELD_* enum.
    if (!isTerminalOutcomePublicationState(payload.publicationState)) {
      throw new Error(
        `[storage:${ctx}] write rejected: '${payload.publicationState}' is not a V2 publicationState`,
      );
    }
    try {
      assertTerminalOutcomeReasonCodeForWrite(
        payload.publicationState,
        payload.publicationReasonCode,
      );
    } catch (e) {
      throw new Error(
        `[storage:${ctx}] write rejected: ${e instanceof Error ? e.message : String(e)}`,
      );
    }

    // BUG-001 — Certification/publication tuple integrity gate.
    //
    // A `synthValidationState` of "CERTIFIED" is semantically incompatible
    // with a `publicationState` of "withheld" or "failed". If this combination
    // reaches the atomic write (possible when upstream synthesis marks output
    // as certified but a downstream gate then withholds/fails the publication),
    // persisting it creates a permanently contradictory row that cert-generator
    // and public-response readers cannot safely interpret.
    //
    // Rule: normalize synthValidationState from "CERTIFIED" to "ADVISORY" when
    // publicationState is withheld or failed. "ADVISORY" is the correct semantic
    // — the session produced potentially valid output that was ultimately blocked,
    // not a certified publication. If the contradiction is detected, emit a
    // structured warning so operators can trace the upstream producer.
    //
    // This is an in-transaction normalization, not a hard throw: the write still
    // succeeds (the publication authority is already correctly set to withheld/
    // failed), but the certificationStatus column is kept honest. If a hard
    // enforcement is preferred later, the only change needed is replacing the
    // normalization with a throw() here.
    // BUG-001: use the pure normalization helper (testable without DB).
    // isPublicationTupleContradictory drives the warning; normalizeSynthValidationStateTuple
    // computes the safe value for the DB write.
    if (isPublicationTupleContradictory(payload.publicationState, payload.synthValidationState)) {
      console.warn(
        `[BUG-001][TUPLE-INTEGRITY] session=${payload.sessionId}: ` +
        `synthValidationState=CERTIFIED conflicts with publicationState=${payload.publicationState}. ` +
        `Normalizing to ADVISORY before atomic write. ` +
        `Upstream producer should not emit CERTIFIED when publication gate withholds/fails.`,
      );
    }

    const _safeValidationState = normalizeSynthValidationStateTuple(
      payload.publicationState,
      payload.synthValidationState,
    );

    // Canonical terminal commits are also durable execution-fence commits.
    // Advancing the generation in the SAME transaction invalidates every worker
    // that captured the prior generation before it can persist another phase,
    // heartbeat, completion signal, or coordinator update.
    const _terminalFenceAppliedAt = new Date().toISOString();
    const _terminalCommittedAt = new Date();
    const writeReceipt = await db.transaction(async (tx): Promise<TerminalTruthWriteReceipt> => {
      const [locked] = await tx
        .select({
          status: sessions.status,
          finalStatus: sessions.finalStatus,
          outputStatus: sessions.outputStatus,
          publicationState: sessions.publicationState,
          publicationReasonCode: sessions.publicationReasonCode,
          terminalDecisionId: sessions.terminalDecisionId,
          terminalDecisionBodySha256: sessions.terminalDecisionBodySha256,
          terminalCommittedAt: sessions.terminalCommittedAt,
          routeExecutionGeneration: sessions.routeExecutionGeneration,
          outputFinalizationLedger: sessions.outputFinalizationLedger,
        })
        .from(sessions)
        .where(eq(sessions.id, payload.sessionId))
        .for("update");
      if (!locked) throw new Error(`[storage:${ctx}] session does not exist`);
      // The terminal tuple is a write, not a harmless idempotency probe.  A
      // recovery that lost its generation may not publish/withhold on behalf of
      // the replacement owner, even when its proposed tuple happens to match.
      if (
        recoveryGeneration !== undefined &&
        (locked.routeExecutionGeneration ?? 0) !== recoveryGeneration
      ) {
        throw new SessionExecutionFenceLostError(
          payload.sessionId,
          recoveryGeneration,
          "storage.persistTerminalTruthAtomic",
        );
      }

      if (locked.terminalDecisionId) {
        const sameDecision = locked.terminalDecisionId === decisionId;
        const sameHash = locked.terminalDecisionBodySha256 === payload.selectedBodySha256;
        const sameTuple =
          locked.status === payload.targetStatus &&
          locked.finalStatus === payload.finalStatus &&
          locked.outputStatus === payload.outputStatus &&
          locked.publicationState === payload.publicationState &&
          locked.publicationReasonCode === payload.publicationReasonCode;
        if (sameDecision && sameHash && sameTuple) {
          const [existingPublication] = await tx
            .select()
            .from(publicationRecords)
            .where(and(
              eq(publicationRecords.sessionId, payload.sessionId),
              eq(publicationRecords.isActive, true),
            ))
            .limit(1);
          const publicationIdentityValid = isDeliverablePublication
            ? Boolean(
              existingPublication &&
              existingPublication.publicationId === decisionId &&
              existingPublication.renderedBody === exactPublicBody &&
              existingPublication.renderedBodyHash === payload.selectedBodySha256 &&
              existingPublication.internalBodyHash === payload.selectedBodySha256 &&
              existingPublication.publicationState === payload.publicationState
            )
            : !existingPublication;
          if (!publicationIdentityValid) {
            return {
              disposition: "conflict",
              committed: false,
              sessionId: payload.sessionId,
              canonicalPublicationDecisionId: decisionId,
              selectedBodySha256: payload.selectedBodySha256,
              conflictReason: "publication_record_differs",
              existingCanonicalPublicationDecisionId: locked.terminalDecisionId,
              existingSelectedBodySha256: locked.terminalDecisionBodySha256,
            };
          }
          return {
            disposition: "already_committed_same_decision",
            committed: false,
            sessionId: payload.sessionId,
            canonicalPublicationDecisionId: decisionId,
            selectedBodySha256: payload.selectedBodySha256,
            terminalCommittedAt: (locked.terminalCommittedAt ?? _terminalCommittedAt).toISOString(),
            routeExecutionGeneration: locked.routeExecutionGeneration,
          };
        }
        return {
          disposition: "conflict",
          committed: false,
          sessionId: payload.sessionId,
          canonicalPublicationDecisionId: decisionId,
          selectedBodySha256: payload.selectedBodySha256,
          conflictReason: !sameDecision
            ? "existing_decision_differs"
            : !sameHash
              ? "existing_body_hash_differs"
              : "existing_decision_differs",
          existingCanonicalPublicationDecisionId: locked.terminalDecisionId,
          existingSelectedBodySha256: locked.terminalDecisionBodySha256,
        };
      }

      const canonicalTerminalStatuses = new Set([
        "failed", "completed", "completed_with_errors",
        "knowledge_gap", "hardlocked", "hardlocked_reviewable",
      ]);
      if (canonicalTerminalStatuses.has(locked.status)) {
        return {
          disposition: "conflict",
          committed: false,
          sessionId: payload.sessionId,
          canonicalPublicationDecisionId: decisionId,
          selectedBodySha256: payload.selectedBodySha256,
          conflictReason: "existing_terminal_tuple_without_receipt",
          existingCanonicalPublicationDecisionId: null,
          existingSelectedBodySha256: locked.terminalDecisionBodySha256,
        };
      }

      // ── Step 1 — publication-state columns. ───────────────────────
      // BUG-001: Use _safeValidationState (normalized) instead of payload.synthValidationState.
      // When publicationState is withheld/failed, _safeValidationState is "ADVISORY" regardless
      // of what the upstream caller passed. The normalization guard above logs the correction.
      await tx
        .update(sessions)
        .set({
          publicationState: payload.publicationState,
          publicationReasonCode: payload.publicationReasonCode,
          r6OutcomeReason: payload.r6OutcomeReason ?? null,
          synthValidationState: _safeValidationState,
          advisoryReason: payload.advisoryReason,
          withholdReason: payload.withholdReason,
          // BUG-008: 6 provenance fields written in the same tx so a process crash
          // after the terminal write cannot lose them in a separate UPDATE.
          synthesisRouteColumn: payload.synthesisRoute ?? null,
          recommendationDirection: payload.recommendationDirection ?? null,
          recommendationStrength: payload.recommendationStrength ?? null,
          recommendationPosition: payload.recommendationPosition ?? null,
          advisoryRecoveryTriggered: payload.advisoryRecoveryTriggered ?? null,
          publicationRecoveryTriggered: payload.publicationRecoveryTriggered ?? null,
        })
        .where(eq(sessions.id, payload.sessionId));

      // ── Step 2 — synthesized output (scoped rule). ────────────────
      // Task #1048 (round 3) established the unconditional-overwrite
      // baseline: writing synthesizedOutput on every terminal write
      // prevents stale output from a previous run from leaking into a
      // withheld/failed terminal.
      //
      // Task #1168 refines the rule for the truth-integrity-gate path:
      // when the gate's `chosenSource` is NOT `synth` (baseline /
      // recovery / none), the published body did not come from synth and
      // overwriting the column would silently destroy the original
      // synth payload (admin / debug surfaces still need to see what
      // synth produced). In that case we leave the synth column untouched
      // AND set `synthesized_output_stale = true` so downstream readers
      // know not to trust it as the published body. Callers without the
      // gate (failure path, legacy callers) keep the prior overwrite
      // behaviour — the default mode.
      const synthMode = payload.synthesizedOutputMode ?? "overwrite";
      if (synthMode === "preserve_and_mark_stale") {
        await tx
          .update(sessions)
          .set({ synthesizedOutputStale: true })
          .where(eq(sessions.id, payload.sessionId));
      } else {
        await tx
          .update(sessions)
          .set({
            synthesizedOutput:
              payload.finalAnswer && payload.finalAnswer.length > 0
                ? payload.finalAnswer
                : null,
            synthesizedOutputStale: false,
          })
          .where(eq(sessions.id, payload.sessionId));
      }

      // Task #1168 — `hasBypassBug` marker. The in-process V2 caller
      // always passes `false` (the bypass is fixed forward-only). The
      // column exists so a future controlled migration can flag
      // historical sessions that were persisted by the legacy direct-
      // build path without retro-rewriting their bodies.
      if (payload.hasBypassBug === true) {
        await tx
          .update(sessions)
          .set({ hasBypassBug: true })
          .where(eq(sessions.id, payload.sessionId));
      }

      // ── Step 3 — finalization status columns. ─────────────────────
      await tx
        .update(sessions)
        .set({
          finalStatus: payload.finalStatus,
          outputStatus: payload.outputStatus,
          failureReason: payload.failureReason,
        })
        .where(eq(sessions.id, payload.sessionId));

      // ── Step 4 — sessions.status (canonical state machine). ───────
      // Re-read inside the tx to validate the tuple now visible after
      // step 3. assertCanonicalCombination throws on illegal tuples
      // → tx rolls back.
      // Task #1842: also validate publicationState to catch forbidden
      // combinations like certified+failed before any DB write.
      assertCanonicalCombination(
        ctx,
        payload.targetStatus,
        payload.finalStatus,
        payload.outputStatus,
        payload.publicationState,
      );
      const [_terminalStatusRow] = await tx
        .update(sessions)
        .set({
          status: payload.targetStatus,
          terminalDecisionId: decisionId,
          terminalDecisionBodySha256: payload.selectedBodySha256,
          terminalCommittedAt: _terminalCommittedAt,
          terminalCommitSource: payload.terminalCommitSource ?? "storage.persistTerminalTruthAtomic",
          ...(payload.currentPhaseIndex !== undefined
            ? { currentPhaseIndex: payload.currentPhaseIndex }
            : {}),
          ...(payload.standardError !== undefined
            ? { standardError: payload.standardError }
            : {}),
          routeExecutionGeneration: sql`${sessions.routeExecutionGeneration} + 1`,
          updatedAt: new Date(),
        })
        .where(eq(sessions.id, payload.sessionId))
        .returning({ routeExecutionGeneration: sessions.routeExecutionGeneration });
      if (!_terminalStatusRow) {
        throw new Error(`[storage:${ctx}] terminal status/fence write affected no row`);
      }
      // ── Step 5 — AI-envelope mirror with drift guard. ─────────────
      // Read the row back inside the tx to confirm the column write is
      // observable, then enforce mirror.publicationState === column.
      const [row] = await tx
        .select()
        .from(sessions)
        .where(eq(sessions.id, payload.sessionId));
      if (!row) {
        throw new Error(`[storage:${ctx}] session row vanished mid-tx`);
      }
      const existing =
        row.adaptiveIntelligence && typeof row.adaptiveIntelligence === "object"
          ? (row.adaptiveIntelligence as AdaptiveIntelligenceShape)
          : {};
      const _producerExecutionGeneration =
        typeof existing.routeExecutionGeneration === "number"
          ? existing.routeExecutionGeneration
          : Math.max(0, row.routeExecutionGeneration - 1);
      const incoming: Record<string, unknown> = {
        ...payload.mirror,
        // Do NOT advance the AI-envelope routeExecutionGeneration here.  That
        // value identifies the execution generation that produced the DDC and
        // other terminal artifacts.  The sessions row generation is advanced
        // atomically above to fence live workers; terminalExecutionFence records
        // both values without invalidating a generation-valid delivery body.
        routeExecutionGeneration: _producerExecutionGeneration,
        terminalExecutionFence: {
          generation: row.routeExecutionGeneration,
          executionGeneration: _producerExecutionGeneration,
          invalidatedGeneration: row.routeExecutionGeneration,
          appliedAt: _terminalFenceAppliedAt,
          source: "storage.persistTerminalTruthAtomic",
          targetStatus: payload.targetStatus,
          publicationState: payload.publicationState,
        },
      };
      if (typeof incoming.publicationState === "string") {
        const columnPub =
          (row as { publicationState?: string | null }).publicationState ?? null;
        if (columnPub !== incoming.publicationState) {
          throw new Error(
            `[storage:${ctx}] publication-state mirror rejected: ` +
              `column='${columnPub ?? "<null>"}' incoming='${incoming.publicationState}'`,
          );
        }
      }
      const merged = { ...existing, ...incoming };
      await tx
        .update(sessions)
        .set({ adaptiveIntelligence: merged })
        .where(eq(sessions.id, payload.sessionId));

      // ── Step 6 — durable public record for the exact same bytes. ──
      // There is no lazy second authority: a positive terminal tuple and its
      // active publication record commit or roll back together.
      const [activePublication] = await tx
        .select()
        .from(publicationRecords)
        .where(and(
          eq(publicationRecords.sessionId, payload.sessionId),
          eq(publicationRecords.isActive, true),
        ))
        .limit(1);
      if (isDeliverablePublication) {
        const selectedArtifactId = (() => {
          const raw = payload.mirror.canonicalPublicationDecision;
          if (!raw || typeof raw !== "object") return decisionId;
          const candidate = (raw as Record<string, unknown>).selectedArtifactId;
          return typeof candidate === "string" && candidate.trim().length > 0
            ? candidate
            : decisionId;
        })();
        if (activePublication) {
          const identical =
            activePublication.publicationId === decisionId &&
            activePublication.renderedBody === exactPublicBody &&
            activePublication.renderedBodyHash === payload.selectedBodySha256 &&
            activePublication.internalBodyHash === payload.selectedBodySha256 &&
            activePublication.publicationState === payload.publicationState;
          if (!identical) {
            throw new Error(
              `[storage:${ctx}] publication record conflicts with terminal decision ` +
              `(existing=${activePublication.publicationId}, attempted=${decisionId})`,
            );
          }
        } else {
          await tx.insert(publicationRecords).values({
            sessionId: payload.sessionId,
            publicationId: decisionId,
            selectedArtifactId,
            internalBodyHash: payload.selectedBodySha256,
            renderedBody: exactPublicBody,
            renderedBodyHash: payload.selectedBodySha256,
            publicationTransforms: {
              source: "storage.persistTerminalTruthAtomic",
              bodyTransformed: false,
              selectedBodySha256: payload.selectedBodySha256,
            },
            publicationState: payload.publicationState,
            publicationVersion: 1,
            isActive: true,
          });
        }
      } else if (activePublication) {
        throw new Error(
          `[storage:${ctx}] non-delivery terminal decision conflicts with active publication ` +
          `(publicationId=${activePublication.publicationId})`,
        );
      }

      // ── Step 7 — immutable output-provenance receipt. ────────────
      // Seal the exact public-body proof in the same transaction that owns the
      // terminal tuple and publication record.  Request-time publication is a
      // read-only projection and must never become a second ledger writer.
      // Merging preserves any earlier synthesis/finalization diagnostics while
      // binding the public hash, length, identity, and state to this commit.
      const existingOutputLedger =
        locked.outputFinalizationLedger !== null &&
        typeof locked.outputFinalizationLedger === "object" &&
        !Array.isArray(locked.outputFinalizationLedger)
          ? locked.outputFinalizationLedger
          : {};
      await tx
        .update(sessions)
        .set({
          outputFinalizationLedger: {
            ...existingOutputLedger,
            final_public_body_sha256: payload.selectedBodySha256,
            final_public_body_len: Buffer.byteLength(exactPublicBody, "utf8"),
            final_public_body_source: isDeliverablePublication
              ? "publication_records.rendered_body"
              : "canonical_non_delivery",
            publication_id: isDeliverablePublication ? decisionId : null,
            publication_ledger_sealed_at: _terminalCommittedAt.toISOString(),
            "publication_state": payload.publicationState,
            "publication_reason_code": payload.publicationReasonCode,
          },
        })
        .where(eq(sessions.id, payload.sessionId));

      return {
        disposition: "committed",
        committed: true,
        sessionId: payload.sessionId,
        canonicalPublicationDecisionId: decisionId,
        selectedBodySha256: payload.selectedBodySha256,
        terminalCommittedAt: _terminalCommittedAt.toISOString(),
        routeExecutionGeneration: _terminalStatusRow.routeExecutionGeneration,
      };
    });

    // Post-commit shutdown is centralized here so EVERY terminal writer — CPA,
    // watchdog, legacy compatibility, invariant reroute, and failure envelope —
    // receives the same local-controller abort and durable generation fence.
    // This hook is deliberately non-throwing: terminal truth already committed.
    if (writeReceipt.disposition !== "committed") return writeReceipt;
    try {
      const { afterCanonicalTerminalCommit } = await import(
        "./lib/runtime/terminal-commit-effects"
      );
      await afterCanonicalTerminalCommit(this, {
        sessionId: payload.sessionId,
        source: "storage.persistTerminalTruthAtomic",
        targetStatus: payload.targetStatus,
        publicationState: payload.publicationState,
      });
    } catch (error) {
      console.warn(
        `[TERMINAL-EXECUTION-FENCE] session=${payload.sessionId}: post-commit abort/audit failed (terminal truth already committed):`,
        error instanceof Error ? error.message : String(error),
      );
    }
    return writeReceipt;
  }

  async updateSessionExecutionPath(sessionId: number, executionPath: string): Promise<void> {
    await db.update(sessions)
      .set({ executionPath })
      .where(eq(sessions.id, sessionId));
  }

  async updateSessionRuntimeLayers(sessionId: number, layers: any): Promise<void> {
    await db.update(sessions)
      .set({ runtimeLayers: layers })
      .where(eq(sessions.id, sessionId));
  }

  async updateSessionObjectiveScores(sessionId: number, scores: any): Promise<void> {
    await db.update(sessions)
      .set({ objectiveScores: scores })
      .where(eq(sessions.id, sessionId));
  }

  async updateSessionFinalizationStatus(
    sessionId: number,
    finalStatus: string,
    outputStatus: string,
    failureReason: string | null,
  ): Promise<void> {
    await this.createAuditLog({
      sessionId,
      action: "terminal_write_rejected",
      details: {
        writer: "updateSessionFinalizationStatus",
        attemptedFinalStatus: finalStatus,
        attemptedOutputStatus: outputStatus,
        attemptedFailureReason: failureReason,
        mutationApplied: false,
      },
    }).catch(() => {});
    throw new Error(
      `[STORAGE-GUARD][P0] updateSessionFinalizationStatus(${sessionId}) is retired. ` +
      `Final/output status may only commit inside persistTerminalTruthAtomic.`,
    );
  }
  async updateSessionTerminalAssessment(
    sessionId: number,
    assessment: import("@shared/delivery-tier").TerminalAssessment,
  ): Promise<void> {
    // Task #924 — persist the canonical assessment so /status and /view
    // can read it directly. updatedAt intentionally NOT bumped: this is a
    // derived-cache write, not a content change.
    await db.update(sessions)
      .set({ terminalAssessment: assessment })
      .where(eq(sessions.id, sessionId));
  }

  async getAdesMonitorData(days: number = 7): Promise<{
    repeatAlerts: Array<{ id: number; sessionId: number | null; inviteCodeId: number; withholdCount: number; windowMinutes: number; createdAt: string }>;
    inviteCodeStats: Array<{ inviteCodeId: number; code: string; label: string | null; withheldCount: number; alertCount: number }>;
    checkFailureCounts: Array<{ check: string; count: number }>;
    totalWithheld: number;
    totalAlerts: number;
  }> {
    const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

    // 1. Fetch repeat-trigger alert events
    const alertRows = await db
      .select({
        id: auditLogs.id,
        sessionId: auditLogs.sessionId,
        details: auditLogs.details,
        createdAt: auditLogs.createdAt,
      })
      .from(auditLogs)
      .where(and(
        eq(auditLogs.action, "ades_repeat_trigger_alert"),
        gte(auditLogs.createdAt, cutoff),
      ))
      .orderBy(desc(auditLogs.createdAt))
      .limit(200);

    const repeatAlerts = alertRows.map(r => {
      const d = (r.details as Record<string, unknown>) ?? {};
      return {
        id: r.id,
        sessionId: r.sessionId,
        inviteCodeId: Number(d.inviteCodeId ?? 0),
        withholdCount: Number(d.withholdCount ?? 0),
        windowMinutes: Number(d.windowMinutes ?? 60),
        createdAt: r.createdAt.toISOString(),
      };
    });

    // 2. Fetch withheld sessions by invite code
    const withheldRows = await db
      .select({
        inviteCodeId: sessions.inviteCodeId,
        withheldCount: sql<number>`COUNT(*)::int`,
      })
      .from(sessions)
      .where(and(
        eq(sessions.outputStatus, "withheld"),
        eq(sessions.finalStatus, "knowledge_gap"),
        gte(sessions.updatedAt, cutoff),
        isNotNull(sessions.inviteCodeId),
      ))
      .groupBy(sessions.inviteCodeId);

    // Fetch invite codes for the ids we have
    const inviteCodeIds = [
      ...new Set([
        ...withheldRows.map(r => r.inviteCodeId!).filter(Boolean),
        ...repeatAlerts.map(r => r.inviteCodeId).filter(Boolean),
      ]),
    ];
    let codeMap: Map<number, { code: string; label: string | null }> = new Map();
    if (inviteCodeIds.length > 0) {
      const codeRows = await db
        .select({ id: inviteCodes.id, code: inviteCodes.code, label: inviteCodes.label })
        .from(inviteCodes)
        .where(sql`${inviteCodes.id} IN (${sql.join(inviteCodeIds.map(id => sql`${id}`), sql`, `)})`);
      for (const row of codeRows) {
        codeMap.set(row.id, { code: row.code, label: row.label });
      }
    }

    // Alert counts per invite code
    const alertCountByCode: Map<number, number> = new Map();
    for (const a of repeatAlerts) {
      alertCountByCode.set(a.inviteCodeId, (alertCountByCode.get(a.inviteCodeId) ?? 0) + 1);
    }

    const inviteCodeStats = withheldRows.map(r => {
      const id = r.inviteCodeId!;
      const info = codeMap.get(id);
      return {
        inviteCodeId: id,
        code: info?.code ?? `#${id}`,
        label: info?.label ?? null,
        withheldCount: r.withheldCount,
        alertCount: alertCountByCode.get(id) ?? 0,
      };
    }).sort((a, b) => b.withheldCount - a.withheldCount);

    // 3. Aggregate C1-C7 failure counts from ades_enforcement_result logs
    const enforcementRows = await db
      .select({ details: auditLogs.details })
      .from(auditLogs)
      .where(and(
        eq(auditLogs.action, "ades_enforcement_result"),
        gte(auditLogs.createdAt, cutoff),
        sql`(${auditLogs.details}::jsonb->>'passed')::boolean = false`,
      ))
      .limit(5000);

    const checkCounts: Record<string, number> = {};
    for (const row of enforcementRows) {
      const d = (row.details as Record<string, unknown>) ?? {};
      const failed = d.failedChecks;
      if (Array.isArray(failed)) {
        for (const chk of failed) {
          if (typeof chk === "string") {
            checkCounts[chk] = (checkCounts[chk] ?? 0) + 1;
          }
        }
      }
    }

    const ADES_CHECKS = ["C1", "C2", "C3", "C4", "C5", "C6", "C7"];
    const checkFailureCounts = ADES_CHECKS.map(c => ({ check: c, count: checkCounts[c] ?? 0 }))
      .sort((a, b) => b.count - a.count);

    const totalWithheld = withheldRows.reduce((s, r) => s + r.withheldCount, 0);

    return {
      repeatAlerts,
      inviteCodeStats,
      checkFailureCounts,
      totalWithheld,
      totalAlerts: repeatAlerts.length,
    };
  }

  async countRecentWithheldSessionsByInviteCode(inviteCodeId: number, cutoff: Date): Promise<number> {
    // DB-filtered count of ADES-specific withheld sessions for an inviteCode within the time window.
    // Filters on BOTH outputStatus="withheld" AND finalStatus="knowledge_gap" to count only
    // deliberate ADES-enforcement withholds — not hard-withhold-utils withholds (FAILED_PHASE_GATE,
    // FAILED_INTEGRITY_GATE) which have different finalStatus values.
    //
    // Uses updatedAt (terminalization time) rather than createdAt (submission time) so that
    // long-running sessions that were submitted before the window but reached ADES withhold
    // within it are correctly included in the abuse-pattern count.
    //
    // Scoping note: alert is keyed by inviteCodeId rather than a strict user identity key.
    // If invite codes are 1-per-user, this is equivalent. If codes can be shared (multi-user
    // invite), this is "per-invite" semantics — which matches the product intent of rate-limiting
    // abuse per access code, not per registered identity.
    const [row] = await db
      .select({ count: sql<number>`COUNT(*)::int` })
      .from(sessions)
      .where(and(
        eq(sessions.inviteCodeId, inviteCodeId),
        eq(sessions.outputStatus, "withheld"),
        eq(sessions.finalStatus, "knowledge_gap"),
        sql`${sessions.updatedAt} >= ${cutoff}`
      ));
    return row?.count ?? 0;
  }

  // Task #650: Terminal Truth Contract
  async persistTerminalTruthSnapshot(sessionId: number, snapshot: Record<string, unknown>): Promise<void> {
    await db.update(sessions)
      .set({ terminalTruthSnapshot: snapshot, updatedAt: new Date() })
      .where(eq(sessions.id, sessionId));
  }

  async persistTerminalTruthSnapshotAtomic(sessionId: number, snapshot: Record<string, unknown>): Promise<boolean> {
    // Atomic conditional write: only writes if terminal_truth_snapshot IS NULL.
    // Returns true if the write succeeded (this process owns the snapshot).
    // Returns false if another process already wrote it (concurrent race — caller must use existing snapshot).
    const result = await db.update(sessions)
      .set({ terminalTruthSnapshot: snapshot, snapshotStatus: "created", updatedAt: new Date() })
      .where(and(eq(sessions.id, sessionId), sql`terminal_truth_snapshot IS NULL`))
      .returning({ id: sessions.id });
    return result.length > 0;
  }

  async getTerminalTruthSnapshot(sessionId: number): Promise<Record<string, unknown> | null> {
    const row = await db.select({ terminalTruthSnapshot: sessions.terminalTruthSnapshot })
      .from(sessions)
      .where(eq(sessions.id, sessionId))
      .limit(1);
    const snap = row[0]?.terminalTruthSnapshot;
    if (!snap || typeof snap !== "object") return null;
    return snap as Record<string, unknown>;
  }

  async updateSnapshotStatus(sessionId: number, status: "pending" | "created" | "failed"): Promise<void> {
    await db.update(sessions)
      .set({ snapshotStatus: status, updatedAt: new Date() })
      .where(eq(sessions.id, sessionId));
  }

  async atomicCorrectTerminalTruthSnapshot(
    sessionId: number,
    supersededSnapshot: Record<string, unknown>,
    correctionMeta: {
      correctionReason: string;
      correctedBy: string;
      correctedAt: number;
      chainDepth: number;
      originalSnapshotId: string | undefined;
    },
    corrected: Record<string, unknown>,
  ): Promise<void> {
    await db.transaction(async (tx) => {
      // Step 1: Persist the superseded snapshot to the corrections history table
      // superseded=true marks it as replaced by a later correction
      await tx.insert(sessionSnapshotCorrections).values({
        sessionId,
        snapshotData: supersededSnapshot,
        correctionReason: correctionMeta.correctionReason,
        correctedBy: correctionMeta.correctedBy,
        correctedAt: correctionMeta.correctedAt,
        chainDepth: correctionMeta.chainDepth,
        originalSnapshotId: correctionMeta.originalSnapshotId,
        superseded: true,
      });
      // Step 2: Write the corrected snapshot as the new active canonical truth
      await tx.update(sessions)
        .set({ terminalTruthSnapshot: corrected, updatedAt: new Date() })
        .where(eq(sessions.id, sessionId));
    });
  }

  async getSnapshotCorrectionHistory(sessionId: number): Promise<SessionSnapshotCorrection[]> {
    return db.select()
      .from(sessionSnapshotCorrections)
      .where(eq(sessionSnapshotCorrections.sessionId, sessionId))
      .orderBy(desc(sessionSnapshotCorrections.correctedAt));
  }

  async updateSessionDisplayMode(sessionId: number, displayMode: string): Promise<void> {
    await db.update(sessions)
      .set({ displayMode })
      .where(eq(sessions.id, sessionId));
  }

  async updateSessionCompressionMetadata(sessionId: number, metadata: {
    displayMode: string;
    renderedCompressionLevel: string;
    hasExpandableDeepView: boolean;
    decisiveReasoningElements: any;
    compressionIntegrityPass: boolean;
  }): Promise<void> {
    await db.update(sessions)
      .set({
        displayMode: metadata.displayMode,
        renderedCompressionLevel: metadata.renderedCompressionLevel,
        hasExpandableDeepView: metadata.hasExpandableDeepView,
        decisiveReasoningElements: metadata.decisiveReasoningElements,
        compressionIntegrityPass: metadata.compressionIntegrityPass,
      })
      .where(eq(sessions.id, sessionId));
  }

  async updateUserSessionDisplayModePreference(userSessionId: number, preference: string): Promise<void> {
    await db.update(userSessions)
      .set({ displayModePreference: preference })
      .where(eq(userSessions.id, userSessionId));
  }

  async getAuthAttempt(ip: string): Promise<AdminAuthAttempt | undefined> {
    const [row] = await db.select().from(adminAuthAttempts).where(eq(adminAuthAttempts.ip, ip));
    return row;
  }

  async upsertAuthAttempt(ip: string, count: number, resetAt: Date): Promise<void> {
    await db.insert(adminAuthAttempts)
      .values({ ip, count, resetAt })
      .onConflictDoUpdate({ target: adminAuthAttempts.ip, set: { count, resetAt } });
  }

  async clearAuthAttempt(ip: string): Promise<void> {
    await db.delete(adminAuthAttempts).where(eq(adminAuthAttempts.ip, ip));
  }

  async createGeneratedAsset(data: InsertGeneratedAsset): Promise<GeneratedAsset> {
    const [row] = await db.insert(generatedAssets).values(data).returning();
    return row;
  }

  async getGeneratedAssetBySession(sessionId: number): Promise<GeneratedAsset | undefined> {
    const [row] = await db.select().from(generatedAssets)
      .where(eq(generatedAssets.sessionId, sessionId))
      .orderBy(desc(generatedAssets.createdAt))
      .limit(1);
    return row;
  }

  async deleteGeneratedAsset(sessionId: number): Promise<void> {
    await db.delete(generatedAssets).where(eq(generatedAssets.sessionId, sessionId));
  }

  async createSourceDocument(data: InsertSourceDocument): Promise<SourceDocument> {
    const [row] = await db.insert(sourceDocuments).values(data).returning();
    return row;
  }

  async getSourceDocument(id: number): Promise<SourceDocument | undefined> {
    const [row] = await db.select().from(sourceDocuments).where(eq(sourceDocuments.id, id));
    return row;
  }

  async getSourceDocumentBySession(sessionId: number): Promise<SourceDocument | undefined> {
    const [row] = await db.select().from(sourceDocuments)
      .where(eq(sourceDocuments.sessionId, sessionId))
      .orderBy(desc(sourceDocuments.uploadedAt))
      .limit(1);
    return row;
  }

  async linkSourceDocumentToSession(documentId: number, sessionId: number): Promise<void> {
    await db.update(sourceDocuments)
      .set({ sessionId })
      .where(eq(sourceDocuments.id, documentId));
  }

  async updateSourceDocumentIngestion(documentId: number, chunkCount: number, ingestionStatus: string): Promise<void> {
    await db.update(sourceDocuments)
      .set({ chunkCount, ingestionStatus })
      .where(eq(sourceDocuments.id, documentId));
  }

  async insertDocumentChunks(chunks: InsertDocumentChunk[]): Promise<DocumentChunk[]> {
    if (chunks.length === 0) return [];
    return await db.insert(documentChunks).values(chunks).onConflictDoNothing().returning();
  }

  async insertDocumentChunksAndFinalize(documentId: number, chunks: InsertDocumentChunk[], chunkCount: number): Promise<DocumentChunk[]> {
    if (chunks.length === 0) {
      await db.update(sourceDocuments)
        .set({ chunkCount: 0, ingestionStatus: "chunked" })
        .where(eq(sourceDocuments.id, documentId));
      return [];
    }
    return await db.transaction(async (tx) => {
      const inserted = await tx.insert(documentChunks).values(chunks).onConflictDoNothing().returning();
      await tx.update(sourceDocuments)
        .set({ chunkCount, ingestionStatus: "chunked" })
        .where(eq(sourceDocuments.id, documentId));
      return inserted;
    });
  }

  async getChunksBySourceDocument(sourceDocumentId: number): Promise<DocumentChunk[]> {
    return await db.select().from(documentChunks)
      .where(eq(documentChunks.sourceDocumentId, sourceDocumentId))
      .orderBy(asc(documentChunks.chunkIndex));
  }

  async getUserSessionByToken(token: string | undefined): Promise<UserSession | undefined> {
    if (!token || token.startsWith("revoked:")) return undefined;
    const [row] = await db.select().from(userSessions)
      .where(eq(userSessions.sessionToken, token));
    return row;
  }

  async getUserSessionById(id: number): Promise<UserSession | undefined> {
    const [row] = await db.select().from(userSessions)
      .where(eq(userSessions.id, id));
    return row;
  }

  async getSessionsByInviteCode(inviteCodeId: number): Promise<Session[]> {
    return await db.select().from(sessions)
      .where(eq(sessions.inviteCodeId, inviteCodeId))
      .orderBy(desc(sessions.createdAt));
  }

  async getTotalSessionCount(): Promise<number> {
    const [result] = await db.select({ total: count() }).from(sessions);
    return result?.total ?? 0;
  }

  async getSessionsByProfile(routeProfile: string): Promise<Session[]> {
    return await db.select().from(sessions)
      .where(eq(sessions.routeProfile, routeProfile))
      .orderBy(desc(sessions.createdAt));
  }

  async getActiveTestRunsByExecutionMode(executionMode: string): Promise<Session[]> {
    return await db.select().from(sessions)
      .where(and(
        eq(sessions.routeProfile, "test_mode"),
        eq(sessions.executionMode, executionMode),
        sql`status IN ('in_progress', 'running')`
      ));
  }

  async getInviteCodeByCode(code: string): Promise<InviteCode | undefined> {
    const [row] = await db.select().from(inviteCodes)
      .where(eq(inviteCodes.code, code.toUpperCase()));
    return row;
  }

  async getInviteCodeById(id: number): Promise<InviteCode | undefined> {
    const [row] = await db.select().from(inviteCodes)
      .where(eq(inviteCodes.id, id));
    return row;
  }

  async createOutputBundle(data: InsertOutputBundle): Promise<OutputBundleRecord> {
    const [row] = await db.insert(outputBundles).values(data).returning();
    return row;
  }

  async getOutputBundleBySession(sessionId: number): Promise<OutputBundleRecord | undefined> {
    const [row] = await db.select().from(outputBundles)
      .where(eq(outputBundles.sessionId, sessionId));
    return row;
  }

  async deleteOutputBundleBySession(sessionId: number): Promise<void> {
    await db.delete(outputBundles).where(eq(outputBundles.sessionId, sessionId));
  }

  async createEmergentFunction(data: InsertEmergentFunction): Promise<EmergentFunction> {
    const [row] = await db.insert(emergentFunctions).values(data).returning();
    return row;
  }

  async getEmergentFunctions(filters?: { status?: string; bucket?: string; detectionClass?: string }): Promise<EmergentFunction[]> {
    let query = db.select().from(emergentFunctions).$dynamic();
    const conditions = [];
    if (filters?.status) conditions.push(eq(emergentFunctions.approvalStatus, filters.status));
    if (filters?.bucket) conditions.push(eq(emergentFunctions.registryBucket, filters.bucket));
    if (filters?.detectionClass) conditions.push(eq(emergentFunctions.detectionClass, filters.detectionClass));
    if (conditions.length > 0) query = query.where(and(...conditions));
    return await query.orderBy(desc(emergentFunctions.createdAt));
  }

  async getEmergentFunction(efId: string): Promise<EmergentFunction | undefined> {
    const [row] = await db.select().from(emergentFunctions).where(eq(emergentFunctions.efId, efId));
    return row;
  }

  async getEmergentFunctionByHash(hash: string): Promise<EmergentFunction | undefined> {
    const [row] = await db.select().from(emergentFunctions).where(eq(emergentFunctions.signatureHash, hash));
    return row;
  }

  async updateEmergentFunction(efId: string, updates: Partial<Omit<EmergentFunction, "id" | "createdAt" | "updatedAt">>): Promise<EmergentFunction> {
    const [row] = await db.update(emergentFunctions)
      .set({ ...updates, updatedAt: new Date() })
      .where(eq(emergentFunctions.efId, efId))
      .returning();
    if (!row) throw new Error(`EmergentFunction ${efId} not found`);
    return row;
  }

  async getEmergentFunctionStats(): Promise<{ total: number; byStatus: Record<string,number>; byBucket: Record<string,number>; byClass: Record<string,number>; avgEcs: number; highRiskCount: number; seedHits: number; totalCompletedSessions: number }> {
    const all = await db.select().from(emergentFunctions).where(eq(emergentFunctions.isSeed, false));
    const byStatus: Record<string,number> = {};
    const byBucket: Record<string,number> = {};
    const byClass: Record<string,number> = {};
    let ecsSum = 0;
    let highRiskCount = 0;
    let seedHits = 0;
    for (const ef of all) {
      byStatus[ef.approvalStatus] = (byStatus[ef.approvalStatus] ?? 0) + 1;
      byBucket[ef.registryBucket] = (byBucket[ef.registryBucket] ?? 0) + 1;
      byClass[ef.detectionClass] = (byClass[ef.detectionClass] ?? 0) + 1;
      ecsSum += ef.emergenceConfidenceScore;
      if (ef.riskClassification === "High" || ef.riskClassification === "Critical") highRiskCount++;
      if (ef.seedMatch) seedHits++;
    }
    const [sessionsRow] = await db.select({ cnt: count() }).from(sessions).where(eq(sessions.status, "completed"));
    return {
      total: all.length,
      byStatus,
      byBucket,
      byClass,
      avgEcs: all.length > 0 ? Math.round(ecsSum / all.length) : 0,
      highRiskCount,
      seedHits,
      totalCompletedSessions: sessionsRow?.cnt ?? 0,
    };
  }

  async getNextEfId(): Promise<string> {
    const [row] = await db.select({ cnt: count() }).from(emergentFunctions).where(eq(emergentFunctions.isSeed, false));
    const next = (row?.cnt ?? 0) + 1;
    return `EF-${String(next).padStart(4, "0")}`;
  }

  async getSeededEFs(): Promise<EmergentFunction[]> {
    return await db.select().from(emergentFunctions)
      .where(eq(emergentFunctions.isSeed, true))
      .orderBy(asc(emergentFunctions.efId));
  }

  async createStressRun(data: InsertEmergentStressRun): Promise<EmergentStressRun> {
    const [row] = await db.insert(emergentStressRuns).values(data).returning();
    return row;
  }

  async getStressRun(runId: string): Promise<EmergentStressRun | undefined> {
    const [row] = await db.select().from(emergentStressRuns).where(eq(emergentStressRuns.runId, runId));
    return row;
  }

  async getLatestStressRun(): Promise<EmergentStressRun | undefined> {
    const [row] = await db.select().from(emergentStressRuns)
      .orderBy(desc(emergentStressRuns.createdAt))
      .limit(1);
    return row;
  }

  async updateStressRun(runId: string, updates: Partial<Omit<EmergentStressRun, "id" | "createdAt">>): Promise<EmergentStressRun> {
    const [row] = await db.update(emergentStressRuns)
      .set(updates)
      .where(eq(emergentStressRuns.runId, runId))
      .returning();
    if (!row) throw new Error(`StressRun ${runId} not found`);
    return row;
  }

  async getNextStressRunId(): Promise<string> {
    const [row] = await db.select({ cnt: count() }).from(emergentStressRuns);
    const next = (row?.cnt ?? 0) + 1;
    return `STRESS-${String(next).padStart(3, "0")}`;
  }

  async getRuntimeStats(): Promise<{
    tiers: { tier: string; p50: number; p90: number; sampleCount: number }[];
  }> {
    // Minimum clean samples required before a tier row is included in the response.
    const RUNTIME_STATS_MIN_SAMPLE = 20;
    // Exclude sessions with implausible durations (≤0 or above this cap in minutes).
    // 120 minutes is a generous upper bound covering all known protocol budgets.
    const MAX_DURATION_MINUTES = 120;

    // No protocol_tier column exists on sessions; use route_profile as the best
    // available proxy, mapped to the two public tiers:
    //   focused       = route_profile = 'express'
    //   full_protocol = route_profile IN ('analysis', 'creative', 'full', 'psych') or others
    const FULL_PROTOCOL_PROFILES = new Set(["analysis", "creative", "full", "psych"]);
    const EXPRESS_PROFILE = "express";

    const rows = await db
      .select({
        createdAt: sessions.createdAt,
        updatedAt: sessions.updatedAt,
        routeProfile: sessions.routeProfile,
      })
      .from(sessions)
      .where(
        and(
          eq(sessions.status, "completed"),
          sql`${sessions.publicationState} IN ('certified', 'advisory')`,
          eq(sessions.benchmarkEligible, false),
          isNotNull(sessions.updatedAt),
          // Exclude sessions belonging to admin user sessions
          sql`NOT EXISTS (
            SELECT 1 FROM user_sessions us
            WHERE us.id = ${sessions.userSessionId}
            AND us.is_admin = true
          )`
        )
      );

    const focusedDurations: number[] = [];
    const fullProtocolDurations: number[] = [];

    for (const row of rows) {
      const diffMs = new Date(row.updatedAt).getTime() - new Date(row.createdAt).getTime();
      const diffMin = diffMs / 60000;
      // Exclude pathological durations
      if (diffMin <= 0 || diffMin > MAX_DURATION_MINUTES) continue;
      const mins = Math.round(diffMin);

      const profile = row.routeProfile ?? "";
      if (profile === EXPRESS_PROFILE) {
        focusedDurations.push(mins);
      } else if (FULL_PROTOCOL_PROFILES.has(profile)) {
        fullProtocolDurations.push(mins);
      }
    }

    const result: { tier: string; p50: number; p90: number; sampleCount: number }[] = [];

    for (const [tier, durations] of [
      ["focused", focusedDurations],
      ["full_protocol", fullProtocolDurations],
    ] as [string, number[]][]) {
      if (durations.length < RUNTIME_STATS_MIN_SAMPLE) continue;
      durations.sort((a, b) => a - b);
      const n = durations.length;
      const p50 = durations[Math.floor(n * 0.5)];
      const p90 = durations[Math.min(Math.floor(n * 0.9), n - 1)];
      result.push({ tier, p50, p90, sampleCount: n });
    }

    return { tiers: result };
  }

  async getSessionsByComparisonGroup(groupId: string): Promise<Session[]> {
    return await db.select().from(sessions)
      .where(eq(sessions.comparisonGroupId, groupId))
      .orderBy(asc(sessions.provider));
  }

  async createOrganization(data: InsertOrganization): Promise<Organization> {
    const [row] = await db.insert(organizations).values(data).returning();
    return row;
  }

  async getOrganization(id: number): Promise<Organization | undefined> {
    const [row] = await db.select().from(organizations).where(eq(organizations.id, id));
    return row;
  }

  async getOrgByUserSessionId(userSessionId: number): Promise<Organization | undefined> {
    const [row] = await db.select().from(organizations)
      .where(eq(organizations.userSessionId, userSessionId))
      .limit(1);
    return row ?? undefined;
  }

  async listOrganizations(): Promise<Organization[]> {
    return await db.select().from(organizations);
  }

  async updateOrganizationSubscription(orgId: number, updates: {
    subscriptionPlanSlug?: string | null;
    termsAcceptedAt?: Date | null;
    paypalSubscriptionId?: string | null;
    monthlyCreditsUsed?: number;
    currentPeriodStart?: Date | null;
    currentPeriodEnd?: Date | null;
    overageChargesAccrued?: string;
    billingMode?: string | null;
    paypalOrderId?: string | null;
    passExpiresAt?: Date | null;
    autoOverageEnabled?: boolean;
    approvedVaultToken?: string | null;
    creditsGrantedAt?: Date | null;
  }): Promise<Organization> {
    const [row] = await db.update(organizations).set(updates).where(eq(organizations.id, orgId)).returning();
    return row;
  }

  async getOrganizationSubscriptionStatus(orgId: number): Promise<{
    org: Organization;
    plan: import("@shared/schema").SubscriptionPlan | null;
    creditsBalance: number;
    monthlyCreditsUsed: number;
    overageChargesAccrued: string;
  } | null> {
    const org = await this.getOrganization(orgId);
    if (!org) return null;
    let plan = null;
    if (org.subscriptionPlanSlug) {
      plan = await this.getSubscriptionPlanBySlug(org.subscriptionPlanSlug) ?? null;
    }
    const creditsBalance = await this.getApiCreditsBalance(orgId);
    return {
      org,
      plan,
      creditsBalance,
      monthlyCreditsUsed: org.monthlyCreditsUsed,
      overageChargesAccrued: org.overageChargesAccrued,
    };
  }

  async createApiKey(data: InsertApiKey): Promise<ApiKey> {
    const [row] = await db.insert(apiKeys).values(data).returning();
    return row;
  }

  async getApiKeyByHash(hash: string): Promise<ApiKey | undefined> {
    const [row] = await db.select().from(apiKeys).where(and(eq(apiKeys.keyHash, hash), eq(apiKeys.isActive, true)));
    return row;
  }

  async deactivateApiKey(id: number): Promise<void> {
    await db.update(apiKeys).set({ isActive: false }).where(eq(apiKeys.id, id));
  }

  async touchApiKey(id: number): Promise<void> {
    await db.update(apiKeys).set({ lastUsedAt: new Date() }).where(eq(apiKeys.id, id));
  }

  async getApiProtocolTiers(): Promise<ApiProtocolTier[]> {
    return await db.select().from(apiProtocolTiers).orderBy(asc(apiProtocolTiers.id));
  }

  async getApiProtocolTier(id: number): Promise<ApiProtocolTier | undefined> {
    const [row] = await db.select().from(apiProtocolTiers).where(eq(apiProtocolTiers.id, id));
    return row;
  }

  async getProtocolTierBySlug(slug: string): Promise<ApiProtocolTier | undefined> {
    const [row] = await db.select().from(apiProtocolTiers).where(eq(apiProtocolTiers.slug, slug));
    return row;
  }

  async upsertApiProtocolTier(data: InsertApiProtocolTier): Promise<ApiProtocolTier> {
    const [row] = await db.insert(apiProtocolTiers)
      .values(data)
      .onConflictDoUpdate({ target: apiProtocolTiers.slug, set: { name: data.name, phaseRange: data.phaseRange, creditCost: data.creditCost } })
      .returning();
    return row;
  }

  async upsertProtocolTier(data: { slug: string; name: string; phaseRange: string; creditCost: number; description?: string }): Promise<ProtocolTier> {
    const [row] = await db.insert(protocolTiers)
      .values(data)
      .onConflictDoUpdate({ target: protocolTiers.slug, set: { name: data.name, phaseRange: data.phaseRange, creditCost: data.creditCost, description: data.description ?? null } })
      .returning();
    return row;
  }

  async deleteProtocolTiersBySlugs(slugs: string[]): Promise<void> {
    if (slugs.length === 0) return;
    await db.delete(protocolTiers)
      .where(sql`${protocolTiers.slug} = ANY(ARRAY[${sql.join(slugs.map(s => sql`${s}`), sql`, `)}])`);
  }

  async createEntitlement(data: InsertEntitlement): Promise<Entitlement> {
    const [row] = await db.insert(entitlements).values(data).returning();
    return row;
  }

  async getActiveEntitlement(orgId: number): Promise<Entitlement | undefined> {
    const [row] = await db.select().from(entitlements)
      .where(and(eq(entitlements.orgId, orgId), eq(entitlements.isActive, true)))
      .orderBy(desc(entitlements.createdAt))
      .limit(1);
    return row;
  }

  async addApiCredits(data: InsertApiCreditsLedger): Promise<ApiCreditsLedgerEntry> {
    if (
      process.env.NODE_ENV !== "test"
      || data.type !== "test_grant"
      || data.parseRunId != null
      || data.reversesLedgerId != null
    ) {
      throw new Error(
        "[V1_API_CREDIT_WRITER_RETIRED] Only isolated positive test grants are permitted.",
      );
    }
    if (!Number.isFinite(Number(data.amount)) || Number(data.amount) <= 0) {
      throw new Error("[V1_NEGATIVE_LIVE_CREDIT_ADJUSTMENT_DISABLED]");
    }
    const [row] = await db.insert(apiCreditsLedger).values(data).returning();
    return row;
  }

  async addCredits(orgId: number, amount: string, reason: string): Promise<CreditsLedgerEntry> {
    const parsedAmount = Number(amount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      throw new Error("[V1_NEGATIVE_LIVE_CREDIT_ADJUSTMENT_DISABLED]");
    }
    const [entry] = await db.insert(creditsLedger).values({
      orgId,
      amount: String(parsedAmount),
      type: "credit",
      description: reason,
    }).returning();
    return entry;
  }

  async getApiCreditsBalance(orgId: number): Promise<number> {
    const [row] = await db.select({ total: sum(apiCreditsLedger.amount) })
      .from(apiCreditsLedger)
      .where(eq(apiCreditsLedger.orgId, orgId));
    return Number(row?.total ?? 0);
  }

  async getApiLedgerEntries(orgId: number, limit?: number): Promise<ApiCreditsLedgerEntry[]> {
    let query = db.select().from(apiCreditsLedger)
      .where(eq(apiCreditsLedger.orgId, orgId))
      .orderBy(desc(apiCreditsLedger.createdAt))
      .$dynamic();
    if (limit) query = query.limit(limit);
    return await query;
  }

  async createParseRun(data: InsertParseRun): Promise<ParseRun> {
    void data;
    throw new Error(
      "[V1_PARSE_RUN_CREATE_RETIRED] Parse runs must be created atomically with their exact reservation.",
    );
  }

  async getParseRun(id: number): Promise<ParseRun | undefined> {
    const [row] = await db.select().from(parseRuns).where(eq(parseRuns.id, id));
    return row;
  }

  async getParseRunByIdempotencyKey(orgId: number, idempotencyKey: string): Promise<ParseRun | undefined> {
    const [row] = await db.select().from(parseRuns)
      .where(and(eq(parseRuns.orgId, orgId), eq(parseRuns.idempotencyKey, idempotencyKey)));
    return row;
  }

  async updateParseRun(id: number, updates: Partial<Omit<ParseRun, "id" | "createdAt">>): Promise<ParseRun> {
    void id;
    void updates;
    throw new Error(
      "[V1_PARSE_RUN_TERMINAL_WRITER_RETIRED] Generic parse-run mutation is forbidden; use a fenced lifecycle authority.",
    );
  }

  async countActiveParseRuns(orgId: number): Promise<number> {
    const [row] = await db.select({ total: count() }).from(parseRuns)
      .where(and(eq(parseRuns.orgId, orgId), sql`status IN ('pending', 'running')`));
    return row?.total ?? 0;
  }

  async createParsePhaseEvent(data: InsertParsePhaseEvent): Promise<ParsePhaseEvent> {
    const [row] = await db.insert(parsePhaseEvents).values(data).returning();
    return row;
  }

  async getPhaseP90(phaseId: string): Promise<{ p90: number | null; p99: number | null; sampleCount: number }> {
    const results = await db
      .select({
        durationMs: parsePhaseEvents.durationMs,
      })
      .from(parsePhaseEvents)
      .where(
        and(
          eq(parsePhaseEvents.phaseId, phaseId),
          eq(parsePhaseEvents.status, "passed"),
          isNotNull(parsePhaseEvents.durationMs)
        )
      );

    if (results.length === 0) {
      return { p90: null, p99: null, sampleCount: 0 };
    }

    const durations = results
      .map((r) => r.durationMs!)
      .sort((a, b) => a - b);

    const p90Index = Math.min(durations.length - 1, Math.floor(durations.length * 0.9));
    const p99Index = Math.min(durations.length - 1, Math.floor(durations.length * 0.99));
    const p90 = durations[p90Index];
    const p99 = durations[p99Index];

    return {
      p90,
      p99,
      sampleCount: durations.length,
    };
  }

  async createApiBillingEvent(data: InsertApiBillingEvent): Promise<ApiBillingEvent | null> {
    void data;
    throw new Error(
      "[V1_BILLING_WRITER_RETIRED] Use the parse-run settlement authority; generic billing receipts are forbidden.",
    );
  }

  async getApiBillingEventByParseRun(parseRunId: number): Promise<ApiBillingEvent | undefined> {
    const [row] = await db.select().from(apiBillingEvents).where(eq(apiBillingEvents.parseRunId, parseRunId));
    return row;
  }

  async createApiAccessRequest(data: InsertApiAccessRequest): Promise<ApiAccessRequest> {
    const [row] = await db.insert(apiAccessRequests).values(data).returning();
    return row;
  }

  async getApiAccessRequests(status?: string): Promise<ApiAccessRequest[]> {
    if (status) {
      return await db.select().from(apiAccessRequests)
        .where(eq(apiAccessRequests.status, status))
        .orderBy(desc(apiAccessRequests.createdAt));
    }
    return await db.select().from(apiAccessRequests).orderBy(desc(apiAccessRequests.createdAt));
  }

  async getApiAccessRequest(id: number): Promise<ApiAccessRequest | undefined> {
    const [row] = await db.select().from(apiAccessRequests).where(eq(apiAccessRequests.id, id));
    return row;
  }

  async updateApiAccessRequest(id: number, updates: Partial<Omit<ApiAccessRequest, "id" | "createdAt">>): Promise<ApiAccessRequest> {
    const [row] = await db.update(apiAccessRequests).set(updates).where(eq(apiAccessRequests.id, id)).returning();
    if (!row) throw new Error(`ApiAccessRequest ${id} not found`);
    return row;
  }

  async createAccessRequest(data: InsertAccessRequest): Promise<AccessRequest> {
    const [row] = await db.insert(accessRequests).values(data).returning();
    return row;
  }

  async getAccessRequests(status?: string): Promise<AccessRequest[]> {
    if (status) {
      return await db.select().from(accessRequests)
        .where(eq(accessRequests.status, status))
        .orderBy(desc(accessRequests.createdAt));
    }
    return await db.select().from(accessRequests).orderBy(desc(accessRequests.createdAt));
  }

  async getAccessRequest(id: number): Promise<AccessRequest | undefined> {
    const [row] = await db.select().from(accessRequests).where(eq(accessRequests.id, id));
    return row;
  }

  async updateAccessRequest(id: number, updates: Partial<Omit<AccessRequest, "id" | "createdAt">>): Promise<AccessRequest> {
    const [row] = await db.update(accessRequests).set(updates).where(eq(accessRequests.id, id)).returning();
    if (!row) throw new Error(`AccessRequest ${id} not found`);
    return row;
  }

  async getEmailForSession(sessionId: number): Promise<string | null> {
    const session = await this.getSession(sessionId);
    if (!session) return null;

    if (session.inviteCodeId) {
      const allAccessReqs = await db.select().from(accessRequests)
        .where(eq(accessRequests.inviteCodeId, session.inviteCodeId))
        .orderBy(desc(accessRequests.createdAt));
      if (allAccessReqs.length > 0 && allAccessReqs[0].email) {
        return allAccessReqs[0].email;
      }

      const allApiAccessReqs = await db.select().from(apiAccessRequests)
        .where(eq(apiAccessRequests.inviteCodeId, session.inviteCodeId))
        .orderBy(desc(apiAccessRequests.createdAt));
      if (allApiAccessReqs.length > 0 && allApiAccessReqs[0].email) {
        return allApiAccessReqs[0].email;
      }
    }

    if (session.userSessionId) {
      const orgs = await db.select().from(organizations)
        .where(eq(organizations.userSessionId, session.userSessionId));
      if (orgs.length > 0 && orgs[0].contactEmail) {
        return orgs[0].contactEmail;
      }
    }

    return null;
  }

  async getPaypalCustomerByInviteCode(inviteCodeId: number): Promise<PaypalCustomer | undefined> {
    const [row] = await db.select().from(paypalCustomers)
      .where(eq(paypalCustomers.inviteCodeId, inviteCodeId));
    return row;
  }

  async getPaypalCustomerByPayerId(paypalPayerId: string): Promise<PaypalCustomer | undefined> {
    const [row] = await db.select().from(paypalCustomers)
      .where(eq(paypalCustomers.paypalPayerId, paypalPayerId));
    return row;
  }

  async createPaypalCustomer(data: InsertPaypalCustomer): Promise<PaypalCustomer> {
    const [row] = await db.insert(paypalCustomers).values(data).returning();
    return row;
  }

  async updatePaypalCustomer(id: number, updates: Partial<Omit<PaypalCustomer, "id" | "createdAt" | "updatedAt">>): Promise<PaypalCustomer> {
    const [row] = await db.update(paypalCustomers)
      .set({ ...updates, updatedAt: new Date() })
      .where(eq(paypalCustomers.id, id))
      .returning();
    if (!row) throw new Error(`PaypalCustomer ${id} not found`);
    return row;
  }

  async deletePaypalCustomer(id: number): Promise<void> {
    await db.delete(paypalCustomers).where(eq(paypalCustomers.id, id));
  }

  async listPaypalCustomers(): Promise<PaypalCustomer[]> {
    return await db.select().from(paypalCustomers).orderBy(desc(paypalCustomers.createdAt));
  }

  async getPaypalWebhookEvent(eventId: string): Promise<PaypalWebhookEvent | undefined> {
    const [row] = await db.select().from(paypalWebhookEvents)
      .where(eq(paypalWebhookEvents.eventId, eventId));
    return row;
  }

  async createPaypalWebhookEvent(data: InsertPaypalWebhookEvent): Promise<PaypalWebhookEvent> {
    const [row] = await db.insert(paypalWebhookEvents).values(data).returning();
    return row;
  }

  async upsertPaypalWebhookEvent(data: InsertPaypalWebhookEvent): Promise<{ row: PaypalWebhookEvent; isNew: boolean }> {
    const existing = await this.getPaypalWebhookEvent(data.eventId);
    if (existing) {
      return { row: existing, isNew: false };
    }
    try {
      const [row] = await db.insert(paypalWebhookEvents)
        .values(data)
        .onConflictDoNothing({ target: paypalWebhookEvents.eventId })
        .returning();
      if (!row) {
        const found = await this.getPaypalWebhookEvent(data.eventId);
        return { row: found!, isNew: false };
      }
      return { row, isNew: true };
    } catch (e) {
      console.warn("[storage] PayPal webhook upsert failed, retrying lookup:", e);
      const found = await this.getPaypalWebhookEvent(data.eventId);
      if (found) return { row: found, isNew: false };
      throw new Error(`Failed to upsert webhook event ${data.eventId}`);
    }
  }

  async markPaypalWebhookEventProcessed(eventId: string): Promise<void> {
    await db.update(paypalWebhookEvents)
      .set({ processed: true })
      .where(eq(paypalWebhookEvents.eventId, eventId));
  }
  async listBillingOrgs(): Promise<BillingOrganization[]> {
    return await db.select().from(billingOrganizations).orderBy(desc(billingOrganizations.createdAt));
  }

  async getBillingOrg(id: number): Promise<BillingOrganization | undefined> {
    const [org] = await db.select().from(billingOrganizations).where(eq(billingOrganizations.id, id));
    return org;
  }

  async createBillingOrg(data: InsertBillingOrg): Promise<BillingOrganization> {
    const [created] = await db.insert(billingOrganizations).values(data).returning();
    return created;
  }

  async updateBillingOrg(id: number, data: Partial<InsertBillingOrg>): Promise<BillingOrganization> {
    const [updated] = await db.update(billingOrganizations)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(billingOrganizations.id, id))
      .returning();
    return updated;
  }

  async listBillingApiKeys(orgId?: number): Promise<BillingApiKey[]> {
    if (orgId !== undefined) {
      return await db.select().from(billingApiKeys)
        .where(eq(billingApiKeys.orgId, orgId))
        .orderBy(desc(billingApiKeys.createdAt));
    }
    return await db.select().from(billingApiKeys).orderBy(desc(billingApiKeys.createdAt));
  }

  async createBillingApiKey(orgId: number, label?: string, scopes?: string[]): Promise<{ key: BillingApiKey; plaintext: string }> {
    const plaintext = `uwp_${randomBytes(24).toString("hex")}`;
    const keyHash = createHash("sha256").update(plaintext).digest("hex");
    const keyPrefix = plaintext.slice(0, 8);
    const [key] = await db.insert(billingApiKeys).values({
      orgId,
      keyHash,
      keyPrefix,
      label: label || null,
      scopes: scopes || ["parse"],
      status: "active",
    }).returning();
    return { key, plaintext };
  }

  async revokeBillingApiKey(id: number): Promise<BillingApiKey> {
    const [updated] = await db.update(billingApiKeys)
      .set({ status: "revoked" })
      .where(eq(billingApiKeys.id, id))
      .returning();
    return updated;
  }

  async listProtocolTiers(): Promise<ProtocolTier[]> {
    return await db.select().from(protocolTiers).orderBy(asc(protocolTiers.id));
  }

  async listCreditPacks(): Promise<import("@shared/schema").CreditPack[]> {
    return await db.select().from(creditPacks).orderBy(asc(creditPacks.displayOrder));
  }

  async getCreditPack(id: number): Promise<import("@shared/schema").CreditPack | undefined> {
    const [row] = await db.select().from(creditPacks).where(eq(creditPacks.id, id));
    return row;
  }

  async upsertCreditPack(data: import("@shared/schema").InsertCreditPack): Promise<import("@shared/schema").CreditPack> {
    const [row] = await db.insert(creditPacks)
      .values(data)
      .onConflictDoUpdate({ target: creditPacks.slug, set: { ...data, updatedAt: sql`CURRENT_TIMESTAMP` } })
      .returning();
    return row;
  }

  async updateCreditPack(id: number, data: Partial<import("@shared/schema").InsertCreditPack>): Promise<import("@shared/schema").CreditPack> {
    const [row] = await db.update(creditPacks)
      .set({ ...data, updatedAt: sql`CURRENT_TIMESTAMP` })
      .where(eq(creditPacks.id, id))
      .returning();
    return row;
  }

  async deleteCreditPack(id: number): Promise<void> {
    await db.delete(creditPacks).where(eq(creditPacks.id, id));
  }

  async createBillingEvent(data: InsertBillingEvent): Promise<BillingEvent> {
    void data;
    throw new Error(
      "[V1_BILLING_WRITER_RETIRED] Use the parse-run settlement authority; generic billing receipts are forbidden.",
    );
  }

  async listBillingEvents(orgId?: number, limit?: number): Promise<BillingEvent[]> {
    const conditions = orgId !== undefined ? eq(billingEvents.orgId, orgId) : undefined;
    const baseQuery = db.select().from(billingEvents)
      .where(conditions)
      .orderBy(desc(billingEvents.createdAt));
    if (limit) {
      return await baseQuery.limit(limit);
    }
    return await baseQuery;
  }

  async listCreditsLedger(orgId: number, limit = 100): Promise<CreditsLedgerEntry[]> {
    return await db.select().from(creditsLedger)
      .where(eq(creditsLedger.orgId, orgId))
      .orderBy(desc(creditsLedger.createdAt))
      .limit(limit);
  }

  async listSubscriptionPlans(activeOnly = false): Promise<SubscriptionPlan[]> {
    const conditions = activeOnly ? eq(subscriptionPlans.isActive, true) : undefined;
    return await db.select().from(subscriptionPlans).where(conditions).orderBy(asc(subscriptionPlans.displayOrder));
  }

  async getSubscriptionPlan(id: number): Promise<SubscriptionPlan | undefined> {
    const [row] = await db.select().from(subscriptionPlans).where(eq(subscriptionPlans.id, id)).limit(1);
    return row;
  }

  async getSubscriptionPlanBySlug(slug: string): Promise<SubscriptionPlan | undefined> {
    const [row] = await db.select().from(subscriptionPlans).where(eq(subscriptionPlans.slug, slug)).limit(1);
    return row;
  }

  async createSubscriptionPlan(data: InsertSubscriptionPlan): Promise<SubscriptionPlan> {
    const [created] = await db.insert(subscriptionPlans).values(data).returning();
    return created;
  }

  async updateSubscriptionPlan(id: number, updates: Partial<InsertSubscriptionPlan>): Promise<SubscriptionPlan> {
    const [updated] = await db.update(subscriptionPlans).set({ ...updates, updatedAt: new Date() }).where(eq(subscriptionPlans.id, id)).returning();
    return updated;
  }

  async upsertSubscriptionPlan(data: InsertSubscriptionPlan): Promise<SubscriptionPlan> {
    const [row] = await db.insert(subscriptionPlans).values(data).onConflictDoUpdate({
      target: subscriptionPlans.slug,
      set: {
        name: data.name,
        monthlyCredits: data.monthlyCredits,
        allowedTiers: data.allowedTiers,
        rateLimitPerMinute: data.rateLimitPerMinute,
        maxConcurrency: data.maxConcurrency,
        overageRate: data.overageRate,
        monthlyPrice: data.monthlyPrice,
        description: data.description,
        features: data.features,
        isActive: data.isActive,
        displayOrder: data.displayOrder,
        updatedAt: new Date(),
      },
    }).returning();
    return row;
  }

  async getExecutiveSummary(sessionId: number): Promise<ExecutiveSummary | undefined> {
    const [row] = await db.select().from(executiveSummaries).where(eq(executiveSummaries.sessionId, sessionId)).limit(1);
    return row;
  }

  async saveExecutiveSummary(data: InsertExecutiveSummary): Promise<ExecutiveSummary> {
    const [row] = await db.insert(executiveSummaries).values(data).onConflictDoUpdate({
      target: executiveSummaries.sessionId,
      set: {
        riskLevel: data.riskLevel,
        keyFindings: data.keyFindings,
        emergentFlags: data.emergentFlags,
        recommendations: data.recommendations,
        executionTimeMs: data.executionTimeMs,
        modelUsed: data.modelUsed,
        summaryText: data.summaryText,
      },
    }).returning();
    return row;
  }

  async createCrossRunPattern(data: InsertCrossRunPattern): Promise<CrossRunPattern> {
    const [created] = await db.insert(crossRunPatterns).values(data).returning();
    return created;
  }

  async getCrossRunPatterns(filters?: { status?: string; type?: string; runId?: number }): Promise<CrossRunPattern[]> {
    const conditions = [];
    if (filters?.status) conditions.push(eq(crossRunPatterns.canonizationStatus, filters.status));
    if (filters?.type) conditions.push(eq(crossRunPatterns.patternType, filters.type));
    if (filters?.runId) conditions.push(sql`${filters.runId} = ANY(${crossRunPatterns.matchedRunIds})`);
    const where = conditions.length > 0 ? and(...conditions) : undefined;
    return await db.select().from(crossRunPatterns).where(where).orderBy(desc(crossRunPatterns.updatedAt));
  }

  async getCrossRunPattern(id: number): Promise<CrossRunPattern | undefined> {
    const [row] = await db.select().from(crossRunPatterns).where(eq(crossRunPatterns.id, id));
    return row;
  }

  async getCrossRunPatternBySignature(signature: string): Promise<CrossRunPattern | undefined> {
    const [row] = await db.select().from(crossRunPatterns).where(eq(crossRunPatterns.patternSignature, signature));
    return row;
  }

  async updateCrossRunPattern(id: number, updates: Partial<CrossRunPattern>): Promise<CrossRunPattern> {
    const [updated] = await db.update(crossRunPatterns)
      .set({ ...updates, updatedAt: new Date() })
      .where(eq(crossRunPatterns.id, id))
      .returning();
    return updated;
  }

  async getCrossRunPatternsBySession(sessionId: number): Promise<CrossRunPattern[]> {
    return await db.select().from(crossRunPatterns)
      .where(sql`${sessionId} = ANY(${crossRunPatterns.matchedRunIds})`)
      .orderBy(desc(crossRunPatterns.confidenceScore));
  }

  async getCrossRunPatternSummary(): Promise<{ candidates: number; recurring: number; canonGrade: number; driftWarnings: number }> {
    const all = await db.select().from(crossRunPatterns);
    let candidates = 0, recurring = 0, canonGrade = 0, driftWarnings = 0;
    for (const p of all) {
      if (p.canonizationStatus === "candidate_pattern") candidates++;
      else if (p.canonizationStatus === "recurring_pattern") recurring++;
      else if (p.canonizationStatus === "canon_grade_motif") canonGrade++;
      if (p.driftWarnings && Array.isArray(p.driftWarnings) && p.driftWarnings.length > 0) driftWarnings++;
    }
    return { candidates, recurring, canonGrade, driftWarnings };
  }

  async createBehavioralEvent(data: InsertBehavioralEvent): Promise<BehavioralEvent> {
    const [row] = await db.insert(behavioralEvents).values(data).returning();
    return row;
  }

  async createBehavioralEvents(data: InsertBehavioralEvent[]): Promise<BehavioralEvent[]> {
    if (data.length === 0) return [];
    return await db.insert(behavioralEvents).values(data).returning();
  }

  async getBehavioralEventsBySession(sessionId: number): Promise<BehavioralEvent[]> {
    return await db.select().from(behavioralEvents)
      .where(eq(behavioralEvents.sessionId, sessionId))
      .orderBy(desc(behavioralEvents.createdAt));
  }

  async createResearchCitation(data: InsertResearchCitation): Promise<ResearchCitation> {
    const [row] = await db.insert(researchCitations).values(data).returning();
    return row;
  }

  async updateResearchCitationStatus(citationId: number, status: string): Promise<void> {
    await db.update(researchCitations)
      .set({ citationStatus: status })
      .where(eq(researchCitations.id, citationId));
  }

  async markResearchCitationInjected(citationId: number): Promise<void> {
    await db.update(researchCitations)
      .set({ wasInjected: true, citationStatus: "injected" })
      .where(eq(researchCitations.id, citationId));
  }

  async getResearchCitationsBySession(sessionId: number): Promise<ResearchCitation[]> {
    return await db.select().from(researchCitations)
      .where(eq(researchCitations.sessionId, sessionId))
      .orderBy(desc(researchCitations.relevanceScore));
  }

  async getRecentResearchCitations(limit: number = 50): Promise<ResearchCitation[]> {
    return await db.select().from(researchCitations)
      .orderBy(desc(researchCitations.createdAt))
      .limit(limit);
  }

  async createBehavioralResonanceScore(data: InsertBehavioralResonanceScore): Promise<BehavioralResonanceScore> {
    const [row] = await db.insert(behavioralResonanceScores).values(data).returning();
    return row;
  }

  async getBehavioralResonanceScore(sessionId: number): Promise<BehavioralResonanceScore | undefined> {
    const [row] = await db.select().from(behavioralResonanceScores)
      .where(eq(behavioralResonanceScores.sessionId, sessionId));
    return row;
  }

  async updateBehavioralResonanceScore(sessionId: number, updates: Partial<BehavioralResonanceScore>): Promise<BehavioralResonanceScore> {
    const [updated] = await db.update(behavioralResonanceScores)
      .set({ ...updates, updatedAt: new Date() })
      .where(eq(behavioralResonanceScores.sessionId, sessionId))
      .returning();
    return updated;
  }

  async getAllBehavioralResonanceScores(): Promise<BehavioralResonanceScore[]> {
    return await db.select().from(behavioralResonanceScores)
      .orderBy(desc(behavioralResonanceScores.combinedScore));
  }

  async createBehavioralPattern(data: InsertBehavioralPatternArchive): Promise<BehavioralPatternArchiveEntry> {
    const [row] = await db.insert(behavioralPatternArchive).values(data).returning();
    return row;
  }

  async getBehavioralPatternByPatternId(patternId: string): Promise<BehavioralPatternArchiveEntry | undefined> {
    const [row] = await db.select().from(behavioralPatternArchive)
      .where(eq(behavioralPatternArchive.patternId, patternId));
    return row;
  }

  async updateBehavioralPattern(patternId: string, updates: Partial<BehavioralPatternArchiveEntry>): Promise<BehavioralPatternArchiveEntry> {
    const [updated] = await db.update(behavioralPatternArchive)
      .set({ ...updates, updatedAt: new Date() })
      .where(eq(behavioralPatternArchive.patternId, patternId))
      .returning();
    return updated;
  }

  async getBehavioralPatterns(filters?: { emergentOnly?: boolean }): Promise<BehavioralPatternArchiveEntry[]> {
    if (filters?.emergentOnly) {
      return await db.select().from(behavioralPatternArchive)
        .where(eq(behavioralPatternArchive.isEmergent, true))
        .orderBy(desc(behavioralPatternArchive.confidence));
    }
    return await db.select().from(behavioralPatternArchive)
      .orderBy(desc(behavioralPatternArchive.confidence));
  }

  async getBehavioralResonanceSummary(): Promise<{ totalSessions: number; avgCombinedScore: number; emergentPatterns: number; totalCitations: number }> {
    const scores = await db.select().from(behavioralResonanceScores);
    const patterns = await db.select().from(behavioralPatternArchive).where(eq(behavioralPatternArchive.isEmergent, true));
    const [citCount] = await db.select({ cnt: count() }).from(researchCitations);
    const totalSessions = scores.length;
    const avgCombinedScore = totalSessions > 0
      ? Math.round(scores.reduce((s, r) => s + r.combinedScore, 0) / totalSessions)
      : 0;
    return {
      totalSessions,
      avgCombinedScore,
      emergentPatterns: patterns.length,
      totalCitations: citCount?.cnt ?? 0,
    };
  }

  async createResonancePattern(data: InsertResonancePattern): Promise<ResonancePattern> {
    const [created] = await db.insert(resonancePatterns).values(data).returning();
    return created;
  }

  async getResonancePatterns(filters?: { status?: string; minConfidence?: number; minOccurrences?: number }): Promise<ResonancePattern[]> {
    const conditions = [];
    if (filters?.status) conditions.push(eq(resonancePatterns.status, filters.status));
    if (filters?.minConfidence !== undefined) conditions.push(gte(resonancePatterns.confidence, String(filters.minConfidence)));
    if (filters?.minOccurrences !== undefined) conditions.push(gte(resonancePatterns.occurrenceCount, filters.minOccurrences));
    const where = conditions.length > 0 ? and(...conditions) : undefined;
    return await db.select().from(resonancePatterns).where(where).orderBy(desc(resonancePatterns.confidence));
  }

  async getResonancePattern(id: number): Promise<ResonancePattern | undefined> {
    const [row] = await db.select().from(resonancePatterns).where(eq(resonancePatterns.id, id));
    return row;
  }

  async updateResonancePattern(id: number, updates: Partial<ResonancePattern>): Promise<ResonancePattern> {
    const [updated] = await db.update(resonancePatterns)
      .set({ ...updates, updatedAt: new Date() })
      .where(eq(resonancePatterns.id, id))
      .returning();
    return updated;
  }

  async getEmergentResonanceStructures(): Promise<ResonancePattern[]> {
    return await db.select().from(resonancePatterns)
      .where(and(
        eq(resonancePatterns.status, "emergent"),
        gte(resonancePatterns.occurrenceCount, 10),
        gte(resonancePatterns.confidence, "0.8")
      ))
      .orderBy(desc(resonancePatterns.confidence));
  }

  async getTopResonancePatterns(limit = 20): Promise<ResonancePattern[]> {
    return await db.select().from(resonancePatterns)
      .where(ne(resonancePatterns.status, "inactive"))
      .orderBy(desc(resonancePatterns.confidence))
      .limit(limit);
  }

  async createPatternEvolutionLog(data: InsertPatternEvolutionLog): Promise<PatternEvolutionLog> {
    const [created] = await db.insert(patternEvolutionLog).values(data).returning();
    return created;
  }

  async getPatternEvolutionLogs(patternId: number, limit = 50): Promise<PatternEvolutionLog[]> {
    return await db.select().from(patternEvolutionLog)
      .where(eq(patternEvolutionLog.patternId, patternId))
      .orderBy(desc(patternEvolutionLog.createdAt))
      .limit(limit);
  }

  async getAllPatternEvolutionLogs(limit = 100): Promise<PatternEvolutionLog[]> {
    return await db.select().from(patternEvolutionLog)
      .orderBy(desc(patternEvolutionLog.createdAt))
      .limit(limit);
  }

  async createEvidenceItem(data: InsertEvidenceItem): Promise<EvidenceItem> {
    const [created] = await db.insert(evidenceItems).values(data).returning();
    return created;
  }

  async getEvidenceItemsBySession(sessionId: number): Promise<EvidenceItem[]> {
    return await db.select().from(evidenceItems)
      .where(eq(evidenceItems.sessionId, sessionId))
      .orderBy(desc(evidenceItems.createdAt));
  }

  async updateEvidenceItemMemoryStatus(id: number, memoryStatus: string): Promise<void> {
    await db.update(evidenceItems).set({ memoryStatus }).where(eq(evidenceItems.id, id));
  }

  async updateEvidenceItemEliminationPrivilege(id: number, eliminationPrivilege: boolean): Promise<void> {
    await db.update(evidenceItems).set({ eliminationPrivilege }).where(eq(evidenceItems.id, id));
  }

  async clearEvidenceBySession(sessionId: number): Promise<void> {
    await db.delete(evidenceQuarantine).where(eq(evidenceQuarantine.sessionId, sessionId));
    await db.delete(claimWeightAdjustments).where(eq(claimWeightAdjustments.sessionId, sessionId));
    await db.delete(evidenceDecisionOutcomes).where(eq(evidenceDecisionOutcomes.sessionId, sessionId));
    await db.delete(evidenceConflicts).where(eq(evidenceConflicts.sessionId, sessionId));
    await db.delete(broadTermDefinitions).where(eq(broadTermDefinitions.sessionId, sessionId));
    await db.delete(credibilityDimensionScores).where(eq(credibilityDimensionScores.sessionId, sessionId));
    await db.delete(evidenceClaims).where(eq(evidenceClaims.sessionId, sessionId));
    await db.delete(evidenceItems).where(eq(evidenceItems.sessionId, sessionId));
  }

  async clearEcreDataBySession(sessionId: number): Promise<void> {
    await db.delete(evidenceQuarantine).where(eq(evidenceQuarantine.sessionId, sessionId));
    await db.delete(claimWeightAdjustments).where(eq(claimWeightAdjustments.sessionId, sessionId));
    await db.delete(evidenceConflicts).where(eq(evidenceConflicts.sessionId, sessionId));
  }

  async createEvidenceClaim(data: InsertEvidenceClaim): Promise<EvidenceClaim> {
    const [created] = await db.insert(evidenceClaims).values(data).returning();
    return created;
  }

  async getEvidenceClaimsBySession(sessionId: number): Promise<EvidenceClaim[]> {
    return await db.select().from(evidenceClaims)
      .where(eq(evidenceClaims.sessionId, sessionId))
      .orderBy(desc(evidenceClaims.createdAt));
  }

  async createCredibilityDimensionScore(data: InsertCredibilityDimensionScore): Promise<CredibilityDimensionScore> {
    const [created] = await db.insert(credibilityDimensionScores).values(data).returning();
    return created;
  }

  async getCredibilityScoresBySession(sessionId: number): Promise<CredibilityDimensionScore[]> {
    return await db.select().from(credibilityDimensionScores)
      .where(eq(credibilityDimensionScores.sessionId, sessionId))
      .orderBy(desc(credibilityDimensionScores.createdAt));
  }

  async createEvidenceConflict(data: InsertEvidenceConflict): Promise<EvidenceConflict> {
    const [created] = await db.insert(evidenceConflicts).values(data).returning();
    return created;
  }

  async getEvidenceConflictsBySession(sessionId: number): Promise<EvidenceConflict[]> {
    return await db.select().from(evidenceConflicts)
      .where(eq(evidenceConflicts.sessionId, sessionId))
      .orderBy(desc(evidenceConflicts.createdAt));
  }

  async createBroadTermDefinition(data: InsertBroadTermDefinition): Promise<BroadTermDefinition> {
    const [created] = await db.insert(broadTermDefinitions).values(data).returning();
    return created;
  }

  async getBroadTermDefinitionsBySession(sessionId: number): Promise<BroadTermDefinition[]> {
    return await db.select().from(broadTermDefinitions)
      .where(eq(broadTermDefinitions.sessionId, sessionId))
      .orderBy(desc(broadTermDefinitions.createdAt));
  }

  async createEvidenceDecisionOutcome(data: InsertEvidenceDecisionOutcome): Promise<EvidenceDecisionOutcome> {
    const [created] = await db.insert(evidenceDecisionOutcomes).values(data).returning();
    return created;
  }

  async updateEvidenceDecisionOutcomePermissions(id: number, canEnterMemory: boolean, canEliminateModels: boolean): Promise<void> {
    await db.update(evidenceDecisionOutcomes).set({ canEnterMemory, canEliminateModels }).where(eq(evidenceDecisionOutcomes.id, id));
  }

  async getEvidenceDecisionOutcomesBySession(sessionId: number): Promise<EvidenceDecisionOutcome[]> {
    return await db.select().from(evidenceDecisionOutcomes)
      .where(eq(evidenceDecisionOutcomes.sessionId, sessionId))
      .orderBy(desc(evidenceDecisionOutcomes.createdAt));
  }

  async getEvidenceCredibilityReport(sessionId: number): Promise<{
    items: EvidenceItem[];
    claims: EvidenceClaim[];
    scores: CredibilityDimensionScore[];
    conflicts: EvidenceConflict[];
    broadTerms: BroadTermDefinition[];
    decisions: EvidenceDecisionOutcome[];
  }> {
    const [items, claims, scores, conflicts, broadTerms, decisions] = await Promise.all([
      this.getEvidenceItemsBySession(sessionId),
      this.getEvidenceClaimsBySession(sessionId),
      this.getCredibilityScoresBySession(sessionId),
      this.getEvidenceConflictsBySession(sessionId),
      this.getBroadTermDefinitionsBySession(sessionId),
      this.getEvidenceDecisionOutcomesBySession(sessionId),
    ]);
    return { items, claims, scores, conflicts, broadTerms, decisions };
  }

  async createEvidenceObject(data: InsertEvidenceObject): Promise<EvidenceObject> {
    const [created] = await db.insert(evidenceObjects).values(data).returning();
    return created;
  }

  async getEvidenceObject(id: number): Promise<EvidenceObject | undefined> {
    const [row] = await db.select().from(evidenceObjects).where(eq(evidenceObjects.id, id));
    return row;
  }

  async getEvidenceObjectsBySession(sessionId: number): Promise<EvidenceObject[]> {
    return await db.select().from(evidenceObjects)
      .where(eq(evidenceObjects.sessionId, sessionId))
      .orderBy(desc(evidenceObjects.createdAt));
  }

  async getEvidenceObjectsByRunId(runId: string): Promise<EvidenceObject[]> {
    return await db.select().from(evidenceObjects)
      .where(eq(evidenceObjects.runId, runId))
      .orderBy(desc(evidenceObjects.createdAt));
  }

  async listEvidenceObjects(limit = 100): Promise<EvidenceObject[]> {
    return await db.select().from(evidenceObjects)
      .orderBy(desc(evidenceObjects.createdAt))
      .limit(limit);
  }

  async updateEvidenceObject(id: number, updates: Partial<EvidenceObject>): Promise<EvidenceObject> {
    const [updated] = await db.update(evidenceObjects)
      .set({ ...updates, updatedAt: new Date() })
      .where(eq(evidenceObjects.id, id))
      .returning();
    return updated;
  }

  async createClaimObject(data: InsertClaimObject): Promise<ClaimObject> {
    const [created] = await db.insert(claimObjects).values(data).returning();
    return created;
  }

  async getClaimObject(id: number): Promise<ClaimObject | undefined> {
    const [row] = await db.select().from(claimObjects).where(eq(claimObjects.id, id));
    return row;
  }

  async getClaimsByEvidence(evidenceId: number): Promise<ClaimObject[]> {
    return await db.select().from(claimObjects)
      .where(eq(claimObjects.evidenceId, evidenceId))
      .orderBy(desc(claimObjects.createdAt));
  }

  async updateClaimObject(id: number, updates: Partial<ClaimObject>): Promise<ClaimObject> {
    const [updated] = await db.update(claimObjects)
      .set(updates)
      .where(eq(claimObjects.id, id))
      .returning();
    return updated;
  }

  async upsertCredibilityScore(data: InsertCredibilityScore & { claimId: number }): Promise<CredibilityScore> {
    const newHistory = Array.isArray(data.scoringHistory) ? data.scoringHistory : [data.scoringHistory];
    const [row] = await db.insert(credibilityScores)
      .values(data)
      .onConflictDoUpdate({
        target: credibilityScores.claimId,
        set: {
          ...data,
          scoringHistory: sql`(
            SELECT jsonb_agg(elem)
            FROM (
              SELECT jsonb_array_elements(
                COALESCE(${credibilityScores.scoringHistory}::jsonb, '[]'::jsonb)
              ) AS elem
              UNION ALL
              SELECT jsonb_array_elements(${JSON.stringify(newHistory)}::jsonb) AS elem
            ) sub
          )`,
          updatedAt: new Date(),
        },
      })
      .returning();
    return row;
  }

  async getCredibilityScore(claimId: number): Promise<CredibilityScore | undefined> {
    const [row] = await db.select().from(credibilityScores).where(eq(credibilityScores.claimId, claimId));
    return row;
  }

  async upsertReasoningWeight(data: InsertReasoningWeight & { claimId: number }): Promise<ReasoningWeight> {
    const existing = await this.getReasoningWeight(data.claimId);
    if (existing) {
      const [updated] = await db.update(reasoningWeights)
        .set({ ...data, updatedAt: new Date() })
        .where(eq(reasoningWeights.claimId, data.claimId))
        .returning();
      return updated;
    }
    const [created] = await db.insert(reasoningWeights).values(data).returning();
    return created;
  }

  async getReasoningWeight(claimId: number): Promise<ReasoningWeight | undefined> {
    const [row] = await db.select().from(reasoningWeights).where(eq(reasoningWeights.claimId, claimId));
    return row;
  }

  async createEcpePatternMemory(data: InsertEcpePatternMemory): Promise<EcpePatternMemory> {
    const [created] = await db.insert(ecpePatternMemory).values(data).returning();
    return created;
  }

  async getEcpePatternMemory(claimId: number): Promise<EcpePatternMemory | undefined> {
    const [row] = await db.select().from(ecpePatternMemory).where(eq(ecpePatternMemory.claimId, claimId));
    return row;
  }

  async listEcpePatternMemory(limit = 100): Promise<EcpePatternMemory[]> {
    return await db.select().from(ecpePatternMemory)
      .orderBy(desc(ecpePatternMemory.createdAt))
      .limit(limit);
  }

  async quarantineEvidence(id: number, reason: string): Promise<EvidenceObject> {
    const [updated] = await db.update(evidenceObjects)
      .set({ isQuarantined: true, quarantineReason: reason, updatedAt: new Date() })
      .where(eq(evidenceObjects.id, id))
      .returning();
    if (!updated) {
      throw new Error(`Evidence object ${id} not found`);
    }
    await this.createAuditLog({
      sessionId: updated.sessionId,
      action: "ecpe_evidence_quarantined",
      details: { evidenceId: id, reason },
    });
    return updated;
  }

  async overrideCredibilityScore(claimId: number, overrideData: { score: number; reason: string; adminUser: string }): Promise<CredibilityScore> {
    const existing = await this.getCredibilityScore(claimId);
    if (!existing) {
      throw new Error(`Credibility score for claim ${claimId} not found`);
    }
    const previousScore = existing.baseCredibilityScore;
    const existingHistory = Array.isArray(existing.scoringHistory) ? existing.scoringHistory : [];
    const overrideEntry = { type: "admin_override", previousScore, newScore: overrideData.score, reason: overrideData.reason, adminUser: overrideData.adminUser, timestamp: new Date().toISOString() };
    const mergedHistory = [...existingHistory, overrideEntry];
    const [updated] = await db.update(credibilityScores)
      .set({
        baseCredibilityScore: overrideData.score,
        scoringHistory: mergedHistory,
        updatedAt: new Date(),
      })
      .where(eq(credibilityScores.claimId, claimId))
      .returning();

    const existingWeight = await this.getReasoningWeight(claimId);
    if (existingWeight) {
      const newReasoningWeight = overrideData.score * existingWeight.strengthScore;
      const EPSILON = 1e-9;
      const eliminationEligible = overrideData.score >= 0.70 - EPSILON && newReasoningWeight >= 0.50 - EPSILON;
      const memoryEligible = overrideData.score >= 0.70 - EPSILON && newReasoningWeight >= 0.50 - EPSILON;
      const memoryIneligibleReason = !memoryEligible
        ? (overrideData.score < 0.70 ? `Override credibility ${overrideData.score.toFixed(3)} below 0.70` : `Reasoning weight ${newReasoningWeight.toFixed(3)} below 0.50`)
        : null;
      await db.update(reasoningWeights)
        .set({
          reasoningWeight: newReasoningWeight,
          eliminationEligible,
          eliminationCondition: eliminationEligible ? "Condition A (admin override)" : null,
          memoryEligible,
          memoryIneligibleReason,
          updatedAt: new Date(),
        })
        .where(eq(reasoningWeights.claimId, claimId));
      await db.update(claimObjects)
        .set({
          isMemoryEligible: memoryEligible,
          memoryIneligibleReason,
        })
        .where(eq(claimObjects.id, claimId));
    }

    await this.createAuditLog({
      sessionId: null,
      action: "ecpe_credibility_override",
      details: {
        claim_id: claimId,
        previous_score: previousScore,
        new_score: overrideData.score,
        reason: overrideData.reason,
        admin_user: overrideData.adminUser,
        recomputed_weight: existingWeight ? overrideData.score * existingWeight.strengthScore : null,
      },
    });
    return updated;
  }

  async flagAdversarialEvidence(id: number): Promise<EvidenceObject> {
    const [updated] = await db.update(evidenceObjects)
      .set({ isFlaggedAdversarial: true, updatedAt: new Date() })
      .where(eq(evidenceObjects.id, id))
      .returning();
    if (!updated) {
      throw new Error(`Evidence object ${id} not found`);
    }
    await this.createAuditLog({
      sessionId: updated.sessionId,
      action: "ecpe_evidence_flagged_adversarial",
      details: { evidenceId: id },
    });
    return updated;
  }

  async removeCorruptedPattern(memoryId: number, reason: string): Promise<void> {
    const pattern = await db.select().from(ecpePatternMemory).where(eq(ecpePatternMemory.id, memoryId));
    if (pattern.length > 0) {
      await db.update(ecpePatternMemory)
        .set({ memoryStatus: "REMOVED", updatedAt: new Date() })
        .where(eq(ecpePatternMemory.id, memoryId));
      await this.createAuditLog({
        sessionId: null,
        action: "ecpe_pattern_removed",
        details: { memoryId, reason, claimId: pattern[0].claimId },
      });
    }
  }

  async updateEvidenceConflict(id: number, updates: Partial<Omit<EvidenceConflict, "id" | "createdAt">>): Promise<EvidenceConflict> {
    const [updated] = await db.update(evidenceConflicts).set(updates).where(eq(evidenceConflicts.id, id)).returning();
    return updated;
  }

  async createClaimWeightAdjustment(data: InsertClaimWeightAdjustment): Promise<ClaimWeightAdjustment> {
    const [created] = await db.insert(claimWeightAdjustments).values(data).returning();
    return created;
  }

  async getClaimWeightAdjustmentsBySession(sessionId: number): Promise<ClaimWeightAdjustment[]> {
    return await db.select().from(claimWeightAdjustments)
      .where(eq(claimWeightAdjustments.sessionId, sessionId))
      .orderBy(desc(claimWeightAdjustments.createdAt));
  }

  async updateClaimWeightAdjustment(id: number, updates: Partial<Omit<ClaimWeightAdjustment, "id" | "createdAt">>): Promise<ClaimWeightAdjustment> {
    const [updated] = await db.update(claimWeightAdjustments).set(updates).where(eq(claimWeightAdjustments.id, id)).returning();
    return updated;
  }

  async createEvidenceQuarantine(data: InsertEvidenceQuarantine): Promise<EvidenceQuarantineEntry> {
    const [created] = await db.insert(evidenceQuarantine).values(data).returning();
    return created;
  }

  async getEvidenceQuarantineBySession(sessionId: number): Promise<EvidenceQuarantineEntry[]> {
    return await db.select().from(evidenceQuarantine)
      .where(eq(evidenceQuarantine.sessionId, sessionId))
      .orderBy(desc(evidenceQuarantine.createdAt));
  }

  async updateEvidenceQuarantine(id: number, updates: Partial<Omit<EvidenceQuarantineEntry, "id" | "createdAt">>): Promise<EvidenceQuarantineEntry> {
    const [updated] = await db.update(evidenceQuarantine).set(updates).where(eq(evidenceQuarantine.id, id)).returning();
    return updated;
  }

  async getConflictMatrix(sessionId: number): Promise<EvidenceConflict[]> {
    return await db.select().from(evidenceConflicts)
      .where(eq(evidenceConflicts.sessionId, sessionId))
      .orderBy(asc(evidenceConflicts.claimIdA), asc(evidenceConflicts.claimIdB));
  }

  async getPatternSafetyChecksBySession(sessionId: number): Promise<{ patternId: number; blocked: boolean; reason: string }[]> {
    const conflicts = await this.getEvidenceConflictsBySession(sessionId);
    const quarantined = await this.getEvidenceQuarantineBySession(sessionId);
    const hasUnresolved = conflicts.some(c => c.conflictType === "unresolved_conflict" || c.conflictType === "strong_conflict");
    const hasQuarantined = quarantined.some(q => q.quarantineStatus === "active");

    if (!hasUnresolved && !hasQuarantined) return [];

    const patterns = await this.getResonancePatterns();
    const results: { patternId: number; blocked: boolean; reason: string }[] = [];
    for (const p of patterns) {
      if (p.sessionIds.includes(sessionId)) {
        const reason = hasUnresolved
          ? "Support evidence has unresolved conflicts"
          : "Support evidence is quarantined";
        results.push({ patternId: p.id, blocked: true, reason });
      }
    }
    return results;
  }

  async purgeSession(sessionId: number): Promise<void> {
    const sid = sessionId;
    const startedAt = Date.now();

    // Best-effort audit emitter — purge progress is logged at sessionId=null so
    // these records survive after the session row is deleted and are never
    // caught by the per-session audit_logs cleanup in TX-2.
    const audit = async (action: string, details: Record<string, unknown>): Promise<void> => {
      try {
        await this.createAuditLog({ sessionId: null, action, details });
      } catch {
        // Best-effort: audit failures must never abort a purge in progress.
      }
    };

    await audit("purge_session_started", { sessionId: sid, timestamp: new Date().toISOString() });

    // ── TX-1: Evidence tree — leaf-to-root ──────────────────────────────────
    // Deletes dependents of evidence_objects first (ecpe_pattern_memory,
    // reasoning_weights, credibility_scores, claim_objects) then the root rows.
    // All DELETEs are idempotent: re-running after a partial failure is safe.
    await audit("purge_tx_1_started", { sessionId: sid, step: "evidence_tree" });
    try {
      await db.transaction(async (tx) => {
        // Hold the parent row through every purge mutation. A concurrent
        // parse-run session link needs an FK key-share lock and therefore
        // cannot slip a financial row in after this check. Any parse-linked
        // ledger/event is immutable accounting authority, including legacy
        // rows: deleting it would change spendable balance or erase audit.
        const lockedSession = await tx.execute(sql`
          SELECT id FROM sessions WHERE id = ${sid} FOR UPDATE
        `);
        if (lockedSession.rows.length === 0) return;
        const financialRows = await tx.execute(sql`
          SELECT 1
          WHERE EXISTS (
            SELECT 1
            FROM parse_runs pr
            WHERE pr.session_id = ${sid}
              AND (
                EXISTS (
                  SELECT 1 FROM credits_ledger cl
                  WHERE cl.parse_run_id = pr.id
                )
                OR EXISTS (
                  SELECT 1 FROM billing_events be
                  WHERE be.parse_run_id = pr.id
                )
              )
          )
          OR EXISTS (
            SELECT 1 FROM audit_logs al
            WHERE al.session_id = ${sid}
              AND al.action = 'session_credit_refund_committed'
          )
          OR EXISTS (
            SELECT 1
            FROM public_run_debits prd
            JOIN sessions target ON target.id = ${sid}
            WHERE prd.claim_id = target.public_run_claim_id
               OR prd.session_id = target.id
               OR (
                 target.comparison_group_id IS NOT NULL
                 AND prd.comparison_group_id = target.comparison_group_id
               )
          )
        `);
        if (financialRows.rows.length > 0) {
          throw Object.assign(
            new Error(
              `[SESSION_FINANCIAL_PURGE_FORBIDDEN] Session ${sid} has immutable parse-run financial records.`,
            ),
            { code: "SESSION_FINANCIAL_PURGE_FORBIDDEN" },
          );
        }

        await tx.execute(sql`
          DELETE FROM ecpe_pattern_memory WHERE claim_id IN (
            SELECT co.id FROM claim_objects co
            JOIN evidence_objects eo ON co.evidence_id = eo.id
            WHERE eo.session_id = ${sid}
          )
        `);
        await tx.execute(sql`
          DELETE FROM reasoning_weights WHERE claim_id IN (
            SELECT co.id FROM claim_objects co
            JOIN evidence_objects eo ON co.evidence_id = eo.id
            WHERE eo.session_id = ${sid}
          )
        `);
        await tx.execute(sql`
          DELETE FROM credibility_scores WHERE claim_id IN (
            SELECT co.id FROM claim_objects co
            JOIN evidence_objects eo ON co.evidence_id = eo.id
            WHERE eo.session_id = ${sid}
          )
        `);
        await tx.execute(sql`
          DELETE FROM claim_objects WHERE evidence_id IN (
            SELECT id FROM evidence_objects WHERE session_id = ${sid}
          )
        `);
        await tx.execute(sql`DELETE FROM evidence_objects WHERE session_id = ${sid}`);

    // ── TX-2: Parse tree + all session-direct child tables ──────────────────
    // COLLAPSE NOTE (task 1990G): Once FK cascades are confirmed active on all
    // child tables, this entire transaction body can be replaced with a single:
    //   await tx.execute(sql`DELETE FROM sessions WHERE id = ${sid}`);
    // and TX-4 removed. TX-1 (evidence tree) and TX-3 (cross-run arrays) are
    // unaffected by the collapse — they reference sessions only via subselects
    // or array values, not via direct session FK, so cascades would not cover
    // them anyway. No further refactoring of this function is required.
        // Parse tree leaf-to-root
        await tx.execute(sql`
          DELETE FROM parse_phase_events WHERE parse_run_id IN (
            SELECT id FROM parse_runs WHERE session_id = ${sid}
          )
        `);
        await tx.execute(sql`
          DELETE FROM billing_events WHERE parse_run_id IN (
            SELECT id FROM parse_runs WHERE session_id = ${sid}
          )
        `);
        await tx.execute(sql`
          DELETE FROM credits_ledger WHERE parse_run_id IN (
            SELECT id FROM parse_runs WHERE session_id = ${sid}
          )
        `);
        await tx.execute(sql`DELETE FROM parse_runs WHERE session_id = ${sid}`);

        // Session-direct child tables (all have session_id FK)
        await tx.execute(sql`DELETE FROM audit_logs WHERE session_id = ${sid}`);
        await tx.execute(sql`DELETE FROM phase_executions WHERE session_id = ${sid}`);
        await tx.execute(sql`DELETE FROM feedback WHERE session_id = ${sid}`);
        await tx.execute(sql`DELETE FROM symbol_extractions WHERE session_id = ${sid}`);
        await tx.execute(sql`DELETE FROM generated_assets WHERE session_id = ${sid}`);
        await tx.execute(sql`DELETE FROM output_bundles WHERE session_id = ${sid}`);
        await tx.execute(sql`DELETE FROM executive_summaries WHERE session_id = ${sid}`);
        await tx.execute(sql`DELETE FROM behavioral_events WHERE session_id = ${sid}`);
        await tx.execute(sql`DELETE FROM research_citations WHERE session_id = ${sid}`);
        await tx.execute(sql`DELETE FROM behavioral_resonance_scores WHERE session_id = ${sid}`);
        await tx.execute(sql`DELETE FROM pattern_evolution_log WHERE session_id = ${sid}`);
        await tx.execute(sql`DELETE FROM claim_weight_adjustments WHERE session_id = ${sid}`);
        await tx.execute(sql`DELETE FROM evidence_quarantine WHERE session_id = ${sid}`);
        await tx.execute(sql`DELETE FROM evidence_decision_outcomes WHERE session_id = ${sid}`);
        await tx.execute(sql`DELETE FROM credibility_dimension_scores WHERE session_id = ${sid}`);
        await tx.execute(sql`DELETE FROM evidence_conflicts WHERE session_id = ${sid}`);
        await tx.execute(sql`DELETE FROM evidence_claims WHERE session_id = ${sid}`);
        await tx.execute(sql`DELETE FROM evidence_items WHERE session_id = ${sid}`);
        await tx.execute(sql`DELETE FROM broad_term_definitions WHERE session_id = ${sid}`);
        // Task #2227 (Step 6) — certificate / proof / public-verify rows.
        // decision_certificates and decision_proof_objects carry a NOT-NULL
        // session_id FK WITHOUT ON DELETE CASCADE, so leaving them would (a)
        // block the TX-4 sessions row delete and (b) leave a live, publicly
        // verifiable certificate/proof pointing at a purged session. shared_records
        // (the /verify public record) does cascade, but we delete it explicitly
        // to match this function's "delete every child, never rely on cascade"
        // contract and to keep purge deterministic if the cascade is absent.
        // All three are idempotent no-ops when the session produced no such rows.
        await tx.execute(sql`DELETE FROM decision_certificates WHERE session_id = ${sid}`);
        await tx.execute(sql`DELETE FROM decision_proof_objects WHERE session_id = ${sid}`);
        await tx.execute(sql`DELETE FROM shared_records WHERE session_id = ${sid}`);

    // ── TX-3: Cross-run table array-column UPDATEs ──────────────────────────
    // These tables hold session_id values inside array columns or as nullable
    // FK columns. array_remove is a no-op when the value is absent, so these
    // statements are idempotent on re-run.
        await tx.execute(sql`
          UPDATE cross_run_patterns SET first_seen_run_id = NULL
          WHERE first_seen_run_id = ${sid}
        `);
        await tx.execute(sql`
          UPDATE cross_run_patterns SET latest_seen_run_id = NULL
          WHERE latest_seen_run_id = ${sid}
        `);
        await tx.execute(sql`
          UPDATE cross_run_patterns
          SET matched_run_ids = array_remove(matched_run_ids, ${sid})
          WHERE ${sid} = ANY(matched_run_ids)
        `);

        await tx.execute(sql`
          UPDATE emergent_functions SET first_seen_session_id = NULL
          WHERE first_seen_session_id = ${sid}
        `);
        await tx.execute(sql`
          UPDATE emergent_functions SET last_seen_session_id = NULL
          WHERE last_seen_session_id = ${sid}
        `);
        await tx.execute(sql`
          UPDATE emergent_functions
          SET seen_in_session_ids = array_remove(seen_in_session_ids, ${sid})
          WHERE ${sid} = ANY(seen_in_session_ids)
        `);

        await tx.execute(sql`
          UPDATE emergent_stress_runs
          SET branch_session_ids = array_remove(branch_session_ids, ${sid})
          WHERE ${sid} = ANY(branch_session_ids)
        `);

        await tx.execute(sql`
          UPDATE behavioral_pattern_archive
          SET matched_session_ids = array_remove(matched_session_ids, ${sid})
          WHERE ${sid} = ANY(matched_session_ids)
        `);

        await tx.execute(sql`
          UPDATE resonance_patterns
          SET session_ids = array_remove(session_ids, ${sid})
          WHERE ${sid} = ANY(session_ids)
        `);

    // ── TX-4: Final sessions row delete ─────────────────────────────────────
    // All child rows are gone; deleting the sessions row is now safe.
    // This is intentionally the last operation so that a re-run of purgeSession
    // after any earlier failure can complete without orphaned state.
        await tx.execute(sql`DELETE FROM sessions WHERE id = ${sid}`);
      });
    } catch (err) {
      await audit("purge_session_failed", {
        sessionId: sid,
        transactionStep: "atomic",
        failedGroup: "session_and_all_children",
        error: String(err),
        remainingRetrySafe: true,
      });
      throw err;
    }

    const durationMs = Date.now() - startedAt;
    await audit("purge_session_completed", {
      sessionId: sid,
      durationMs,
      timestamp: new Date().toISOString(),
    });
  }

  async checkAndIncrementRateLimit(key: string, limit: number, windowMs: number): Promise<{ allowed: boolean; current: number; resetAt: Date }> {
    const now = new Date();
    const expiresAt = new Date(now.getTime() + windowMs);

    const result = await db.execute(sql`
      WITH cleaned AS (
        DELETE FROM rate_limits WHERE key = ${key} AND expires_at <= ${now}
      ),
      upserted AS (
        INSERT INTO rate_limits (key, count, window_ms, expires_at)
        VALUES (${key}, 1, ${windowMs}, ${expiresAt})
        ON CONFLICT (key) DO UPDATE
          SET count = CASE
            WHEN rate_limits.expires_at <= ${now} THEN 1
            ELSE rate_limits.count + 1
          END,
          expires_at = CASE
            WHEN rate_limits.expires_at <= ${now} THEN ${expiresAt}
            ELSE rate_limits.expires_at
          END,
          window_ms = CASE
            WHEN rate_limits.expires_at <= ${now} THEN ${windowMs}
            ELSE rate_limits.window_ms
          END
        RETURNING count, expires_at
      )
      SELECT count, expires_at FROM upserted
    `);

    const rows = result.rows as { count: number; expires_at: string | Date }[];
    const row = rows[0];
    const currentCount = Number(row.count);
    const resetAtDate = new Date(row.expires_at);

    if (currentCount > limit) {
      return { allowed: false, current: currentCount, resetAt: resetAtDate };
    }
    return { allowed: true, current: currentCount, resetAt: resetAtDate };
  }

  async clearRateLimit(key: string): Promise<void> {
    await db.delete(rateLimits).where(eq(rateLimits.key, key));
  }

  async cleanupExpiredRateLimits(): Promise<number> {
    const now = new Date();
    const result = await db.delete(rateLimits).where(lt(rateLimits.expiresAt, now)).returning();
    return result.length;
  }

  async createGoalValidationResult(data: InsertGoalValidationResult): Promise<GoalValidationResult> {
    const [created] = await db.insert(goalValidationResults).values(data).returning();
    return created;
  }

  async getGoalValidationResult(sessionId: number): Promise<GoalValidationResult | undefined> {
    const [result] = await db.select().from(goalValidationResults).where(eq(goalValidationResults.sessionId, sessionId));
    return result;
  }

  async updateGoalValidationResult(id: number, updates: Partial<InsertGoalValidationResult>): Promise<GoalValidationResult> {
    const [updated] = await db.update(goalValidationResults).set(updates).where(eq(goalValidationResults.id, id)).returning();
    return updated;
  }

  async deleteGoalValidationResult(id: number): Promise<void> {
    await db.delete(goalValidationResults).where(eq(goalValidationResults.id, id));
  }

  async createAdaptiveMemoryEntry(data: InsertAdaptiveMemoryEntry): Promise<AdaptiveMemoryEntry> {
    const [created] = await db.insert(adaptiveMemoryEntries).values(data).returning();
    return created;
  }

  async getAdaptiveMemoryEntries(userSessionId: number): Promise<AdaptiveMemoryEntry[]> {
    return await db.select().from(adaptiveMemoryEntries)
      .where(eq(adaptiveMemoryEntries.userSessionId, userSessionId))
      .orderBy(desc(adaptiveMemoryEntries.impactWeight));
  }

  async getAdaptiveMemoryEntry(id: number): Promise<AdaptiveMemoryEntry | undefined> {
    const [entry] = await db.select().from(adaptiveMemoryEntries).where(eq(adaptiveMemoryEntries.id, id));
    return entry;
  }

  async updateAdaptiveMemoryEntry(id: number, updates: Partial<AdaptiveMemoryEntry>): Promise<AdaptiveMemoryEntry> {
    const [updated] = await db.update(adaptiveMemoryEntries)
      .set({ ...updates, updatedAt: new Date() })
      .where(eq(adaptiveMemoryEntries.id, id))
      .returning();
    return updated;
  }

  async deleteAdaptiveMemoryEntry(id: number): Promise<void> {
    await db.delete(adaptiveMemoryEntries).where(eq(adaptiveMemoryEntries.id, id));
  }

  // ── Psych Hypothesis Model ──────────────────────────────────────────────
  // upsertPsychHypothesis is INSERT-ONLY. It uses ON CONFLICT DO NOTHING so a
  // concurrent first-write race never overwrites existing evidence arrays.
  // All updates to existing rows (corroboration, contradiction, confidence changes)
  // must go through updatePsychHypothesisIfVersion which uses an optimistic-lock
  // CAS to safely merge evidence state without clobbering concurrent writes.
  // Returns the inserted row, or the existing row if already present.

  async upsertPsychHypothesis(data: InsertPsychHypothesis): Promise<PsychHypothesis> {
    const [inserted] = await db
      .insert(psychHypotheses)
      .values({
        ...data,
        updatedAt: new Date(),
      })
      .onConflictDoNothing({
        target: [psychHypotheses.accountId, psychHypotheses.familyKey],
      })
      .returning();

    if (inserted) return inserted;

    // Row already existed — fetch and return the current row (do not modify it;
    // callers that need to update must use updatePsychHypothesisIfVersion).
    const [existing] = await db
      .select()
      .from(psychHypotheses)
      .where(and(
        eq(psychHypotheses.accountId, data.accountId),
        eq(psychHypotheses.familyKey, data.familyKey),
      ));
    return existing;
  }

  async getPsychHypothesesForAccount(accountId: number): Promise<PsychHypothesis[]> {
    return await db
      .select()
      .from(psychHypotheses)
      .where(eq(psychHypotheses.accountId, accountId))
      .orderBy(desc(psychHypotheses.confidence));
  }

  async findPsychHypothesisByFamilyKey(accountId: number, familyKey: string): Promise<PsychHypothesis | undefined> {
    const [row] = await db
      .select()
      .from(psychHypotheses)
      .where(and(eq(psychHypotheses.accountId, accountId), eq(psychHypotheses.familyKey, familyKey)));
    return row;
  }

  async retirePsychHypothesis(id: number): Promise<void> {
    await db
      .update(psychHypotheses)
      .set({ status: "retired", updatedAt: new Date(), version: sql`${psychHypotheses.version} + 1` })
      .where(eq(psychHypotheses.id, id));
  }

  async updatePsychHypothesisIfVersion(
    id: number,
    expectedVersion: number,
    data: Partial<Omit<InsertPsychHypothesis, "accountId" | "familyKey">>,
  ): Promise<PsychHypothesis | null> {
    const rows = await db
      .update(psychHypotheses)
      .set({
        ...data,
        version: sql`${psychHypotheses.version} + 1`,
        updatedAt: new Date(),
      })
      .where(and(eq(psychHypotheses.id, id), eq(psychHypotheses.version, expectedVersion)))
      .returning();
    return rows[0] ?? null;
  }

  async updateSessionAdaptiveIntelligence(sessionId: number, data: Partial<AdaptiveIntelligenceShape>, capturedGeneration?: number): Promise<void> {
    capturedGeneration ??= this.recoveryFenceFor(sessionId);
    const [session] = await db.select().from(sessions).where(eq(sessions.id, sessionId));
    if (!session) return;
    const existing = (session.adaptiveIntelligence && typeof session.adaptiveIntelligence === "object")
      ? session.adaptiveIntelligence as AdaptiveIntelligenceShape
      : {};
    // lockedRouteFamily is a legacy field name for stable output/certification
    // policy. Reject divergent rewrites once classification persists it, but do
    // not treat this field as phase-membership or scheduler authority.
    const incoming = { ...data };

    // Task #1031: column is the single decision authority for
    // publicationState. Any AI-envelope mirror write of publicationState
    // MUST agree with the persisted sessions.publicationState column. If
    // it does not, the caller bypassed the canonical column-write path —
    // reject the mirror, emit an audit log, and surface the violation.
    // Task #1255 §3 — Legacy V1-writer kill at the storage boundary.
    // Once a V2 envelope is persisted, the V1 mirror fields are owned by
    // `persistTerminalOutcome` (via `persistTerminalTruthAtomic`, which
    // does NOT go through this method). Any other caller that still
    // writes them here is a legacy writer; reject divergent attempts and
    // drop idempotent ones. See `checkV1MirrorLegacyWriter` for the
    // pure decision and `tests/unit/v1-mirror-legacy-writer-guard.test.ts`
    // for the contract.
    while (true) {
      const decision = checkV1MirrorLegacyWriter(existing as unknown as Record<string, unknown>, incoming as unknown as Record<string, unknown>);
      if (decision.action === "allow") break;
      if (decision.action === "noop_idempotent") {
        delete (incoming as Record<string, unknown>)[decision.field];
        continue;
      }
      // reject
      console.error(
        `[V2-AUTHORITY] Session ${sessionId}: rejected legacy V1 mirror write of ` +
          `'${decision.field}' — V2 persisted='${decision.persisted ?? "<null>"}' ` +
          `incoming='${decision.attempted ?? "<null>"}'. Once a V2 outcome exists, ` +
          `only persistTerminalOutcome may set this field.`,
      );
      try {
        await this.createAuditLog({
          sessionId,
          action: "v1_mirror_legacy_writer_blocked",
          details: {
            task: 1255,
            field: decision.field,
            persisted: decision.persisted,
            attempted: decision.attempted,
          },
        });
      } catch (auditErr: unknown) {
        console.error(
          `[storage] createAuditLog failed for action="v1_mirror_legacy_writer_blocked" sessionId=${sessionId}:`,
          auditErr instanceof Error ? auditErr.message : String(auditErr),
        );
      }
      throw new Error(
        `[storage:updateSessionAdaptiveIntelligence] V1 mirror legacy writer blocked for session ${sessionId}: ` +
          `field='${decision.field}' persisted='${decision.persisted ?? "<null>"}' incoming='${decision.attempted ?? "<null>"}'`,
      );
    }

    if (typeof incoming.publicationState === "string") {
      const columnPub =
        (session as { publicationState?: string | null }).publicationState ?? null;
      // Mirror writes must follow a successful updateSessionPublicationState
      // for the SAME state. Reject in two cases:
      //   (a) column carries a different publicationState (drift), and
      //   (b) column is null while the mirror is being set (caller bypassed
      //       the column-write path entirely).
      if (columnPub !== incoming.publicationState) {
        const violation = {
          task: 1031,
          attemptedMirrorPublicationState: incoming.publicationState,
          columnPublicationState: columnPub,
          mode: columnPub == null ? "column_null" : "column_mismatch",
        };
        console.error(
          `[PUBLICATION-STATE-MIRROR] Session ${sessionId}: rejected AI-envelope mirror — ` +
            `column='${columnPub ?? "<null>"}' incoming='${incoming.publicationState}'. ` +
            `Mirror writes must follow a successful updateSessionPublicationState for the SAME state.`,
        );
        try {
          await this.createAuditLog({
            sessionId,
            action: "publication_state_mirror_drift_blocked",
            details: violation,
          });
        } catch (auditErr: unknown) {
          console.error(
            `[storage] createAuditLog failed for action="publication_state_mirror_drift_blocked" sessionId=${sessionId}:`,
            auditErr instanceof Error ? auditErr.message : String(auditErr),
          );
        }
        // Task #1033 — page on-call. Lazy-required to avoid a circular
        // import (alerts → email-service → storage). Fire-and-forget.
        try {
          const { dispatchMirrorDriftAlert } = require("./lib/alerts/mirror-drift-alert");
          const { sendOpsAlert } = require("./lib/email-service");
          void dispatchMirrorDriftAlert(
            {
              sessionId,
              kind: "publication_state_mirror_drift_blocked",
              columnPublicationState: columnPub,
              mirrorPublicationState: incoming.publicationState,
              extra: { mode: violation.mode },
            },
            { storage: this, sendOpsAlert },
          );
        } catch (err: unknown) { console.warn('[STORAGE] non-fatal operation failed:', err instanceof Error ? err.message : String(err)); }
        throw new Error(
          `[storage:updateSessionAdaptiveIntelligence] publication-state mirror rejected for session ${sessionId}: ` +
            `column='${columnPub ?? "<null>"}' incoming='${incoming.publicationState}'`,
        );
      }
    }
    if (
      typeof existing.lockedRouteFamily === "string" &&
      existing.lockedRouteFamily.length > 0 &&
      typeof incoming.lockedRouteFamily === "string" &&
      incoming.lockedRouteFamily !== existing.lockedRouteFamily
    ) {
      console.warn(`[OUTPUT-CONTRACT] Rejected attempt to mutate lockedRouteFamily for session ${sessionId}: ` +
        `existing='${existing.lockedRouteFamily}', rejected='${incoming.lockedRouteFamily}'`);
      // Task #1036: previously this guard only console.warn'd and silently
      // stripped the offending field. Persist a `route_lock_violation_attempted`
      // audit row so the rejection is observable, and page on-call via the
      // generalized invariant-guard alert helper. The audit row carries both
      // the persisted lock and the rejected attempt for the runbook diff.
      const existingLockedRouteFamily = existing.lockedRouteFamily;
      const rejectedLockedRouteFamily = incoming.lockedRouteFamily;
      try {
        await this.createAuditLog({
          sessionId,
          action: "route_lock_violation_attempted",
          details: {
            task: 607,
            existing: existingLockedRouteFamily,
            rejected: rejectedLockedRouteFamily,
          },
        });
      } catch (err) {
        console.warn(
          `[OUTPUT-CONTRACT] Failed to persist legacy route_lock_violation_attempted audit log for session ${sessionId}:`,
          err instanceof Error ? err.message : String(err),
        );
      }
      try {
        const { dispatchInvariantGuardAlert } = require("./lib/alerts/mirror-drift-alert");
        const { sendOpsAlert } = require("./lib/email-service");
        void dispatchInvariantGuardAlert(
          {
            sessionId,
            kind: "route_lock_violation_attempted",
            shortLabel: "lockedRouteFamily mutation rejected",
            description:
              "A caller attempted to mutate the stable output-contract family on " +
              "an adaptiveIntelligence write. The classifier sets this policy value " +
              "once; it does not own collective phase membership. The mutation was " +
              "stripped from the patch (legacy audit action name retained).",
            consequence:
              "The persisted output contract is preserved. Any phase-membership " +
              "change must instead use an evidence-bearing collective-plan revision.",
            runbookPath: "docs/runbooks/publication-state-mirror-drift.md",
            diff: [
              { label: "Existing locked routeFamily", value: String(existingLockedRouteFamily) },
              { label: "Rejected attempt",            value: String(rejectedLockedRouteFamily) },
            ],
            taskId: 607,
          },
          { storage: this, sendOpsAlert },
        );
      } catch (err: unknown) { console.warn('[STORAGE] non-fatal operation failed:', err instanceof Error ? err.message : String(err)); }
      delete incoming.lockedRouteFamily;
    }

    // Task #1022: executionCoverage is immutable once persisted. Task #1021
    // routed both write sites through `computeAndPersistExecutionCoverage`,
    // but any other caller passing `executionCoverage` could still silently
    // mutate the canonical record. Treat the persisted record as a lock:
    // identical re-writes are dropped as idempotent no-ops; divergent
    // writes are rejected and recorded via a `coverage_overwrite_attempted`
    // audit log so the divergence is observable.
    const coverageDecision = checkExecutionCoverageOverwrite(existing as unknown as Record<string, unknown>, incoming as unknown as Record<string, unknown>);
    let coverageOverwriteAudit:
      | { existing: unknown; rejected: unknown }
      | null = null;
    if (coverageDecision.action === "reject") {
      console.warn(
        `[COVERAGE-LOCK] Rejected attempt to mutate executionCoverage for session ${sessionId}`,
      );
      coverageOverwriteAudit = {
        existing: coverageDecision.existing,
        rejected: coverageDecision.rejected,
      };
      delete incoming.executionCoverage;
    } else if (coverageDecision.action === "noop_idempotent") {
      // Drop the field — it equals the persisted record, so we have
      // nothing to write for it.
      delete incoming.executionCoverage;
    }

    // If the guard stripped the only field in the patch, short-circuit
    // so we don't churn `updatedAt` for a true no-op.
    if (Object.keys(incoming).length === 0 && !coverageOverwriteAudit) {
      return;
    }

    // Task #1485: Use DB-level atomic JSONB merge instead of application-level
    // read-modify-write to eliminate lost-update races under concurrent load.
    //
    // The previous `{ ...existing, ...incoming }` pattern reads the blob at T=0,
    // then writes back at T=N. Any concurrent write that lands between T=0 and T=N
    // (e.g. the domain-audit IIFE in routes.ts) would be silently overwritten,
    // erasing fields like lockedRouteFamily that were written concurrently.
    //
    // `COALESCE(adaptive_intelligence, '{}')::jsonb || $incoming::jsonb` merges
    // directly in the database. Right-side (incoming) values win for duplicate
    // keys; absent keys in incoming are preserved from the current DB state.
    // This is atomic: no application-level read is involved in the final write,
    // so no concurrent write can be lost.
    //
    // The guards above still use `existing` (read at method entry) for validation
    // only. The `existing` object is intentionally NOT used in the final write —
    // the DB-level merge reads the current blob at write time instead.
    // Cast back to ::json to match the column type (adaptive_intelligence is json, not jsonb).
    // The `||` operator requires jsonb operands; jsonb_set (used in the narrow-field writer)
    // does the same cast. The final ::json ensures the column type is preserved on write.
    const writeResult = capturedGeneration === undefined
      ? await db.execute(sql`
          UPDATE sessions
          SET adaptive_intelligence = (COALESCE(adaptive_intelligence::jsonb, '{}'::jsonb) || ${JSON.stringify(incoming)}::jsonb)::json,
              updated_at = NOW()
          WHERE id = ${sessionId}
          RETURNING id
        `)
      : await db.execute(sql`
          UPDATE sessions
          SET adaptive_intelligence = (COALESCE(adaptive_intelligence::jsonb, '{}'::jsonb) || ${JSON.stringify(incoming)}::jsonb)::json,
              updated_at = NOW()
          WHERE id = ${sessionId}
            AND route_execution_generation = ${capturedGeneration}
            AND status IN ('in_progress', 'running', 'synthesizing', 'finalizing')
          RETURNING id
        `);
    if (capturedGeneration !== undefined && (writeResult.rows?.length ?? 0) === 0) {
      throw new SessionExecutionFenceLostError(
        sessionId,
        capturedGeneration,
        "storage.updateSessionAdaptiveIntelligence",
      );
    }

    if (coverageOverwriteAudit) {
      try {
        await this.createAuditLog({
          sessionId,
          action: "coverage_overwrite_attempted",
          details: {
            task: 1022,
            existing: coverageOverwriteAudit.existing,
            rejected: coverageOverwriteAudit.rejected,
          },
        });
      } catch (err) {
        console.warn(
          `[COVERAGE-LOCK] Failed to persist coverage_overwrite_attempted audit log for session ${sessionId}:`,
          err instanceof Error ? err.message : String(err),
        );
      }
      // Task #1036 — page on-call. Same dedup-per-(session, kind) semantics
      // as the publication-state mirror-drift alert: a chatty caller looping
      // a divergent overwrite still pages once per process lifetime.
      try {
        const { dispatchInvariantGuardAlert } = require("./lib/alerts/mirror-drift-alert");
        const { sendOpsAlert } = require("./lib/email-service");
        const safeJson = (v: unknown) => {
          try { return JSON.stringify(v); } catch { return String(v); }
        };
        void dispatchInvariantGuardAlert(
          {
            sessionId,
            kind: "coverage_overwrite_attempted",
            shortLabel: "executionCoverage overwrite rejected",
            description:
              "A caller attempted to overwrite the persisted executionCoverage " +
              "record with a divergent payload. executionCoverage is immutable " +
              "once written (Task #1022); the mutation was stripped and the " +
              "canonical record preserved.",
            consequence:
              "The canonical coverage record is intact, but a code path is " +
              "writing executionCoverage outside `computeAndPersistExecutionCoverage` " +
              "or producing a divergent payload — almost certainly a regression " +
              "in the coverage-computation pipeline.",
            runbookPath: "docs/runbooks/publication-state-mirror-drift.md",
            diff: [
              { label: "Existing executionCoverage", value: safeJson(coverageOverwriteAudit.existing) },
              { label: "Rejected attempt",           value: safeJson(coverageOverwriteAudit.rejected) },
            ],
            taskId: 1022,
          },
          { storage: this, sendOpsAlert },
        );
      } catch (err: unknown) { console.warn('[STORAGE] non-fatal operation failed:', err instanceof Error ? err.message : String(err)); }
    }
  }

  // T004 — auto-resume safety: re-stamp a session's execution/protocol version
  // columns. Only called by the restart-fresh resume path (server/routes.ts)
  // when a version-drifted interrupted session is being re-run under the
  // currently-running code, so proof-chain hashing/verification stays accurate.
  async updateSessionVersions(sessionId: number, executionVersion: string, protocolVersion: string): Promise<void> {
    await db.update(sessions)
      .set({ executionVersion, protocolVersion })
      .where(eq(sessions.id, sessionId));
  }

  // T004 — auto-resume safety: hard overwrite (not merge) of adaptive_intelligence.
  // Only called by the restart-fresh resume path (server/routes.ts).
  async resetSessionAdaptiveIntelligence(sessionId: number): Promise<void> {
    await db.update(sessions)
      .set({ adaptiveIntelligence: {}, updatedAt: new Date() })
      .where(eq(sessions.id, sessionId));
  }

  // ── Task #1376 Fix-C — TASK521 transactional withhold writer ────────────
  // Single db.transaction that writes synthesized_output + adaptive_intelligence
  // atomically. Prevents the three impossible states (advisory metadata / withheld
  // body / partial candidate clear) that the dual-write code produced.
  async updateSessionWithholdTransactional(
    sessionId: number,
    withheldContent: string,
    aiPatch: Record<string, unknown>,
  ): Promise<void> {
    await this.assertCpaDirectTerminalWriteAllowed(sessionId, "storage.updateSessionWithholdTransactional");
    const GUARDED_FIELDS = ["lockedRouteFamily", "executionCoverage", "publicationState"];
    for (const gf of GUARDED_FIELDS) {
      if (gf in aiPatch) {
        throw new Error(
          `[storage:updateSessionWithholdTransactional] guarded field '${gf}' must ` +
          `not appear in aiPatch — use the canonical column writer for that field`,
        );
      }
    }
  // Atomic: read + merge + write inside a single transaction with a row lock.
  // FOR UPDATE locks the row so no concurrent write can clobber our merge.
  await db.transaction(async (tx) => {
    const [session] = await tx
      .select({ adaptiveIntelligence: sessions.adaptiveIntelligence })
      .from(sessions)
      .where(eq(sessions.id, sessionId))
      .for("update");
    if (!session) return;
    const existing = (session.adaptiveIntelligence && typeof session.adaptiveIntelligence === "object")
      ? session.adaptiveIntelligence as AdaptiveIntelligenceShape
      : {};
    const merged = { ...existing, ...aiPatch };
    await tx.update(sessions)
      .set({
        // pipeline-verifier-allow:truth-integrity-gate-derived legacy/resumed withhold mirror; CPA blocks new sessions and public delivery never reads synthesized_output
        synthesizedOutput: withheldContent,
        adaptiveIntelligence: merged,
        updatedAt: new Date(),
      })
      .where(eq(sessions.id, sessionId));
  });
  }

  /**
   * Performance Sweep Phase 2 (Task #1187, Step 2) — atomic narrow-field
   * write to `adaptive_intelligence`.
   *
   * Two simultaneous narrow writes to DIFFERENT keys both persist because
   * Postgres takes a row lock for the duration of each `UPDATE` and the
   * second `jsonb_set` operates on the post-commit value of the first. No
   * read-modify-write cycle in JS, no clobbering, no `updated_at` churn
   * from a wider blob rewrite.
   */
  async incrementSessionPhaseGateFailCount(sessionId: number): Promise<number> {
    const result = await db.execute(sql`
      UPDATE sessions
      SET adaptive_intelligence = jsonb_set(
            COALESCE(adaptive_intelligence::jsonb, '{}'::jsonb),
            ARRAY['phaseGateFailCount']::text[],
            (COALESCE((COALESCE(adaptive_intelligence::jsonb, '{}'::jsonb)->>'phaseGateFailCount')::int, 0) + 1)::text::jsonb,
            true
          )::json,
          updated_at = NOW()
      WHERE id = ${sessionId}
      RETURNING adaptive_intelligence->>'phaseGateFailCount' as count
    `);
    const count = parseInt(result.rows[0]?.count as string || "0");
    return count;
  }

  async updateSessionAdaptiveIntelligenceField(
    sessionId: number,
    field: string,
    value: unknown,
  ): Promise<void> {
    if (!ADAPTIVE_INTELLIGENCE_NARROW_FIELDS.has(field)) {
      throw new Error(
        `[storage:updateSessionAdaptiveIntelligenceField] field '${field}' is not in the narrow allow-list. ` +
          `Use updateSessionAdaptiveIntelligence(...) for guarded fields (publicationState, lockedRouteFamily, executionCoverage).`,
      );
    }
    // Cast to jsonb for the merge, write back as json (column type is `json`).
    // Using a parameter for the field name is unsafe with `jsonb_set`'s
    // text[] path argument, so we hard-validate the field against the
    // allow-list above.
    const jsonValue = JSON.stringify(value === undefined ? null : value);
    await db.execute(sql`
      UPDATE sessions
      SET adaptive_intelligence = jsonb_set(
            COALESCE(adaptive_intelligence::jsonb, '{}'::jsonb),
            ARRAY[${field}]::text[],
            ${jsonValue}::jsonb,
            true
          )::json,
          updated_at = NOW()
      WHERE id = ${sessionId}
    `);
  }

  // Task #1915 — atomic nested JSONB merge for routingDecisionTrace sub-object.
  // Uses a pure SQL expression: no application-level read-modify-write, so
  // concurrent callers cannot race. The outer || merges at the top level of
  // adaptive_intelligence; the inner || merges within the routingDecisionTrace
  // sub-object, creating it from '{}' if it does not yet exist.
  async mergeRoutingDecisionTrace(sessionId: number, fields: Record<string, unknown>): Promise<void> {
    const jsonFields = JSON.stringify(fields);
    await db.execute(sql`
      UPDATE sessions
      SET adaptive_intelligence = (
            COALESCE(adaptive_intelligence::jsonb, '{}'::jsonb)
            || jsonb_build_object(
                 'routingDecisionTrace',
                 COALESCE(
                   (COALESCE(adaptive_intelligence::jsonb, '{}'::jsonb))->'routingDecisionTrace',
                   '{}'::jsonb
                 ) || ${jsonFields}::jsonb
               )
          )::json,
          updated_at = NOW()
      WHERE id = ${sessionId}
    `);
  }

  async mergeAdaptiveSubsystemEntry(sessionId: number, subsystem: string, key: string, value: unknown): Promise<void> {
    const jsonValue = JSON.stringify(value === undefined ? null : value);
    // jsonb_build_object is variadic/polymorphic.  Untyped bind parameters used
    // as object keys can therefore fail with PostgreSQL 42P18 ("could not
    // determine data type of parameter") on the exact degradation-persistence
    // path.  Cast both dynamic keys to text and the payload to jsonb explicitly.
    await db.execute(sql`
      UPDATE sessions
      SET adaptive_intelligence = (
            COALESCE(adaptive_intelligence::jsonb, '{}'::jsonb)
            || jsonb_build_object(
                 ${subsystem}::text,
                 COALESCE(
                   (COALESCE(adaptive_intelligence::jsonb, '{}'::jsonb))->(${subsystem}::text),
                   '{}'::jsonb
                 )
                 || jsonb_build_object(${key}::text, ${jsonValue}::jsonb)
               )
          )::json,
          updated_at = NOW()
      WHERE id = ${sessionId}
    `);
  }

  // Task #961: persist the typed ArtifactDocument and its discrete
  // falsifiability fields atomically. Idempotent: callers may invoke this
  // repeatedly with identical content; the row simply re-writes.
  //
  // Task #2258: this write never touches (status, finalStatus, outputStatus,
  // publicationState) itself, but it is still a raw `db.update(sessions)`
  // write against the same row the canonical-combination matrix protects, so
  // it is brought under the same guard as every other sessions writer
  // (server/storage.ts:201) rather than being a silent, undisclosed side
  // door. Since the write doesn't change those fields, the check here is a
  // defense-in-depth read-then-verify: it confirms the row's existing
  // combination is still canonical before attaching the artifact document,
  // so this path cannot be used to "launder" a write onto an already-corrupt
  // row without anyone noticing.
  async updateSessionArtifactDocument(
    sessionId: number,
    document: import("./../shared/artifact-contract").ArtifactDocument,
    falsifiability: { condition: string | null; timeframe: string | null; conclusionId: string | null },
  ): Promise<void> {
    const [current] = await db
      .select({
        status: sessions.status,
        finalStatus: sessions.finalStatus,
        outputStatus: sessions.outputStatus,
        publicationState: sessions.publicationState,
      })
      .from(sessions)
      .where(eq(sessions.id, sessionId));

    if (current) {
      assertCanonicalCombination(
        `updateSessionArtifactDocument(${sessionId})`,
        current.status,
        current.finalStatus,
        current.outputStatus,
        current.publicationState,
      );
    }

    await db.update(sessions).set({
      artifactDocument: document,
      falsifiabilityCondition: falsifiability.condition,
      falsifiabilityTimeframe: falsifiability.timeframe,
      falsifiabilityConclusionId: falsifiability.conclusionId,
      updatedAt: new Date(),
    }).where(eq(sessions.id, sessionId));
  }

  async getMemoryProfile(inviteCodeId: number): Promise<UserMemoryProfile | undefined> {
    const [profile] = await db.select().from(userMemoryProfiles).where(eq(userMemoryProfiles.inviteCodeId, inviteCodeId));
    return profile;
  }

  async upsertMemoryProfile(inviteCodeId: number, updates: Partial<InsertUserMemoryProfile>): Promise<UserMemoryProfile> {
    const [row] = await db
      .insert(userMemoryProfiles)
      .values({ inviteCodeId, ...updates })
      .onConflictDoUpdate({
        target: userMemoryProfiles.inviteCodeId,
        set: { ...updates, updatedAt: new Date() },
      })
      .returning();
    return row;
  }

  async createMemoryEntry(data: InsertMemoryEntry): Promise<MemoryEntry> {
    const [created] = await db.insert(memoryEntries).values(data).returning();
    return created;
  }

  async getMemoryEntries(inviteCodeId: number, activeOnly = true): Promise<MemoryEntry[]> {
    const conditions = [eq(memoryEntries.inviteCodeId, inviteCodeId)];
    if (activeOnly) conditions.push(eq(memoryEntries.active, true));
    return await db.select().from(memoryEntries)
      .where(and(...conditions))
      .orderBy(desc(memoryEntries.createdAt));
  }

  async getMemoryEntry(id: number): Promise<MemoryEntry | undefined> {
    const [entry] = await db.select().from(memoryEntries).where(eq(memoryEntries.id, id));
    return entry;
  }

  async updateMemoryEntry(id: number, updates: Partial<MemoryEntry>): Promise<MemoryEntry> {
    const [updated] = await db.update(memoryEntries)
      .set(updates)
      .where(eq(memoryEntries.id, id))
      .returning();
    return updated;
  }

  async deleteMemoryEntry(id: number): Promise<void> {
    await db.delete(memoryEntries).where(eq(memoryEntries.id, id));
  }

  async deleteAllMemoryEntries(inviteCodeId: number): Promise<number> {
    const result = await db.delete(memoryEntries)
      .where(eq(memoryEntries.inviteCodeId, inviteCodeId))
      .returning();
    return result.length;
  }

  async getMemoryEntriesBySession(sessionId: number): Promise<MemoryEntry[]> {
    return await db.select().from(memoryEntries)
      .where(eq(memoryEntries.sourceSessionId, sessionId))
      .orderBy(desc(memoryEntries.createdAt));
  }

  async getMemoryStats(): Promise<{ totalEntries: number; totalProfiles: number; avgImpactScore: number; topUsers: { inviteCodeId: number; entryCount: number }[] }> {
    const [entryCount] = await db.select({ count: count() }).from(memoryEntries).where(eq(memoryEntries.active, true));
    const [profileCount] = await db.select({ count: count() }).from(userMemoryProfiles);
    const [avgResult] = await db.select({ avg: sql<string>`COALESCE(AVG(${memoryEntries.impactScore}), 0)` }).from(memoryEntries).where(eq(memoryEntries.active, true));

    const topUsersResult = await db.select({
      inviteCodeId: memoryEntries.inviteCodeId,
      entryCount: count(),
    }).from(memoryEntries)
      .where(eq(memoryEntries.active, true))
      .groupBy(memoryEntries.inviteCodeId)
      .orderBy(desc(count()))
      .limit(10);

    return {
      totalEntries: entryCount.count,
      totalProfiles: profileCount.count,
      avgImpactScore: parseFloat(avgResult.avg || "0"),
      topUsers: topUsersResult.map(r => ({ inviteCodeId: r.inviteCodeId, entryCount: Number(r.entryCount) })),
    };
  }

  async checkMembershipByInviteCode(inviteCodeId: number): Promise<boolean> {
    const [customer] = await db.select().from(paypalCustomers)
      .where(and(
        eq(paypalCustomers.inviteCodeId, inviteCodeId),
        eq(paypalCustomers.status, "ACTIVE")
      ));
    return !!customer;
  }

  async updateUserSessionMemoryEnabled(userSessionId: number, enabled: boolean): Promise<void> {
    await db.update(userSessions)
      .set({ memoryEnabled: enabled })
      .where(eq(userSessions.id, userSessionId));
  }

  async createAccount(account: InsertAccount): Promise<Account> {
    const [created] = await db.insert(accounts).values(account).returning();
    return created;
  }

  async getAccountById(id: number): Promise<Account | undefined> {
    const [account] = await db.select().from(accounts).where(eq(accounts.id, id));
    return account;
  }

  async getAccountByEmail(email: string): Promise<Account | undefined> {
    const [account] = await db.select().from(accounts).where(eq(accounts.email, email.toLowerCase()));
    return account;
  }

  async getAccountByOAuth(provider: string, providerId: string): Promise<Account | undefined> {
    const [account] = await db.select().from(accounts).where(
      and(eq(accounts.oauthProvider, provider), eq(accounts.oauthProviderId, providerId))
    );
    return account;
  }

  async updateAccount(id: number, data: Partial<InsertAccount & { emailVerificationToken: string | null; emailVerificationExpires: Date | null; totpSecret: string | null }>): Promise<Account | undefined> {
    const sensitive = data.passwordHash !== undefined
      || data.role !== undefined
      || data.email !== undefined
      || (data as any).deactivated !== undefined;
    return db.transaction(async (tx) => {
      if (sensitive) {
        // Public-run money paths lock principal → debit → source account.
        // Acquire every principal first so a password/email/role change cannot
        // deadlock a concurrent exact claim/refund by taking account first.
        await tx.execute(sql`
          SELECT id FROM user_sessions
          WHERE account_id = ${id}
          ORDER BY id
          FOR UPDATE
        `);
        const unbound = await tx.execute(sql`
          SELECT d.claim_id, d.user_session_id, d.source, d.account_id,
                 d.invite_code_id, d.amount
          FROM public_run_debits d
          JOIN user_sessions us ON us.id = d.user_session_id
          WHERE us.account_id = ${id}
            AND us.active_run_claim_id = d.claim_id
            AND d.status IN ('reserved', 'claimed')
            AND d.binding_complete = FALSE
            AND NOT EXISTS (
              SELECT 1 FROM sessions s WHERE s.public_run_claim_id = d.claim_id
            )
          ORDER BY d.claim_id
          FOR UPDATE OF d
        `);
        for (const raw of unbound.rows as unknown[]) {
          const debit = raw as {
            claim_id: string;
            user_session_id: number;
            source: string;
            account_id: number | null;
            invite_code_id: number | null;
            amount: number;
          };
          const amount = Number(debit.amount);
          if (debit.source === "account" && Number(debit.account_id) === id) {
            const restored = await tx.execute(sql`
              UPDATE accounts SET run_balance = run_balance + ${amount}, updated_at = CURRENT_TIMESTAMP
              WHERE id = ${id} RETURNING id
            `);
            if (restored.rows.length !== 1) throw new Error(`[ACCOUNT_REVOCATION_REFUND_MISSING] account=${id}`);
          } else if (debit.source === "invite" && debit.invite_code_id != null) {
            const restored = await tx.execute(sql`
              UPDATE invite_codes SET use_count = use_count - ${amount}
              WHERE id = ${debit.invite_code_id} AND use_count >= ${amount}
              RETURNING id
            `);
            if (restored.rows.length !== 1) throw new Error(`[ACCOUNT_REVOCATION_INVITE_REFUND_DRIFT] account=${id}`);
          } else {
            throw new Error(`[ACCOUNT_REVOCATION_DEBIT_SOURCE_INVALID] account=${id} claim=${debit.claim_id}`);
          }
          await tx.execute(sql`
            UPDATE public_run_debits
            SET status = 'refunded', refunded_at = CURRENT_TIMESTAMP,
                refund_reason = 'sensitive_account_credential_revocation',
                updated_at = CURRENT_TIMESTAMP
            WHERE claim_id = ${debit.claim_id} AND status IN ('reserved', 'claimed')
          `);
          await tx.execute(sql`
            UPDATE user_sessions
            SET has_run = FALSE, reserved_run_balance = NULL, active_run_claim_id = NULL
            WHERE id = ${debit.user_session_id} AND active_run_claim_id = ${debit.claim_id}
          `);
        }
      }
      const [updated] = await tx.update(accounts)
        .set({ ...data, updatedAt: new Date() })
        .where(eq(accounts.id, id))
        .returning();
      if (updated && sensitive) {
        const prefix = `revoked:${randomUUID()}:`;
        await tx.update(userSessions)
          .set({
            sessionToken: sql`${prefix} || ${userSessions.id}::text`,
            isAdmin: false,
          })
          .where(eq(userSessions.accountId, id));
      }
      return updated;
    });
  }

  async consumeRecoveryCode(accountId: number, submittedCode: string): Promise<"consumed" | "not_found" | "already_used"> {
    const KNOWN_HASH_PREFIXES = ["$2b$", "$2a$", "$argon2"];

    // Step 1: Pre-read without a row lock. The expensive bcrypt comparisons run
    // here so we don't hold a DB lock during crypto work.
    const [preRow] = await db
      .select({ recoveryCodes: accounts.recoveryCodes })
      .from(accounts)
      .where(eq(accounts.id, accountId));

    if (!preRow) {
      this.createAuditLog({
        sessionId: null,
        action: "totp_recovery_code_failed",
        details: { accountId, reason: "account_not_found" },
      }).catch(() => {});
      return "not_found";
    }

    const preCodes: string[] = (preRow.recoveryCodes as string[]) || [];

    // Legacy plaintext detection: null the entire array and require re-enrollment
    // when any stored string lacks a known hash prefix.
    if (preCodes.length > 0 && preCodes.some((c) => !KNOWN_HASH_PREFIXES.some((p) => c.startsWith(p)))) {
      await db.transaction(async (tx) => {
        const [locked] = await tx
          .select({ recoveryCodes: accounts.recoveryCodes })
          .from(accounts)
          .where(eq(accounts.id, accountId))
          .for("update");
        if (!locked) return;
        const lockedCodes: string[] = (locked.recoveryCodes as string[]) || [];
        if (lockedCodes.length > 0 && lockedCodes.some((c) => !KNOWN_HASH_PREFIXES.some((p) => c.startsWith(p)))) {
          await tx
            .update(accounts)
            .set({ recoveryCodes: null as unknown as string[], updatedAt: new Date() })
            .where(eq(accounts.id, accountId));
        }
      });
      this.createAuditLog({
        sessionId: null,
        action: "legacy_recovery_codes_invalidated",
        details: { accountId },
      }).catch(() => {});
      this.createAuditLog({
        sessionId: null,
        action: "totp_recovery_code_failed",
        details: { accountId, reason: "legacy_codes_invalidated" },
      }).catch(() => {});
      return "not_found";
    }

    // Step 2: Check whether the submitted code matches any hash in the snapshot.
    // If no match here, it's a genuinely wrong code — no need to acquire a lock.
    let preMatchIndex = -1;
    for (let i = 0; i < preCodes.length; i++) {
      if (await compareRecoveryCode(submittedCode, preCodes[i])) {
        preMatchIndex = i;
        break;
      }
    }

    if (preMatchIndex === -1) {
      this.createAuditLog({
        sessionId: null,
        action: "totp_recovery_code_failed",
        details: { accountId, reason: "code_not_found" },
      }).catch(() => {});
      return "not_found";
    }

    // Step 3: Code matched in the pre-read snapshot. Acquire a row lock and
    // consume the code atomically.
    //
    // CAS fingerprint (attempt 0 only): before comparing hashes we verify that
    // the locked row's array length and first hash match the pre-read snapshot.
    // Any difference means another request modified the array between our
    // unlocked read and the lock acquisition — treat that as a conflict and
    // retry once with the fresh locked row (attempt 1, no CAS check).
    //
    // On attempt 1 the CAS is skipped; we work directly from the locked state.
    // If the code is still absent at that point it was definitively consumed
    // by a concurrent request → "already_used".
    const casLength = preCodes.length;
    const casFirstHash = preCodes[0] ?? null;
    let codesRemaining = 0;

    for (let attempt = 0; attempt < 2; attempt++) {
      const consumed = await db.transaction(async (tx) => {
        const [row] = await tx
          .select({ recoveryCodes: accounts.recoveryCodes })
          .from(accounts)
          .where(eq(accounts.id, accountId))
          .for("update");

        if (!row) return false;

        const lockedCodes: string[] = (row.recoveryCodes as string[]) || [];

        // Attempt 0: CAS conflict check — detect any modification since pre-read.
        if (attempt === 0) {
          const lockedFirstHash = lockedCodes[0] ?? null;
          if (lockedCodes.length !== casLength || lockedFirstHash !== casFirstHash) {
            // Array was modified between pre-read and lock.
            // Return false so the loop retries with the fresh locked row.
            return false;
          }
        }

        let matchIndex = -1;
        for (let i = 0; i < lockedCodes.length; i++) {
          if (await compareRecoveryCode(submittedCode, lockedCodes[i])) {
            matchIndex = i;
            break;
          }
        }

        if (matchIndex === -1) {
          // Code not found under lock — concurrent consumption confirmed.
          return false;
        }

        const updated = [...lockedCodes];
        updated.splice(matchIndex, 1);
        await tx
          .update(accounts)
          .set({ recoveryCodes: updated as unknown as string[], updatedAt: new Date() })
          .where(eq(accounts.id, accountId));
        codesRemaining = updated.length;
        return true;
      });

      if (consumed) {
        this.createAuditLog({
          sessionId: null,
          action: "totp_recovery_code_consumed",
          details: { accountId, codesRemaining, timestamp: new Date().toISOString() },
        }).catch(() => {});
        return "consumed";
      }
    }

    // Both the original attempt and the single retry failed to find the code
    // under lock, despite the pre-read finding it. This is a confirmed case
    // of concurrent consumption.
    this.createAuditLog({
      sessionId: null,
      action: "totp_recovery_code_failed",
      details: { accountId, reason: "already_used" },
    }).catch(() => {});
    return "already_used";
  }

  async invalidateSessionsByAccountId(accountId: number): Promise<void> {
    // Password/email/role changes revoke every credential while preserving
    // user-session rows referenced by immutable debit receipts and their
    // session audit. A distinct random token per row preserves the UNIQUE
    // constraint and makes every previous bearer token immediately unusable.
    const prefix = `revoked:${randomUUID()}:`;
    await db.transaction(async (tx) => {
      await tx.update(userSessions)
        .set({
          sessionToken: sql`${prefix} || ${userSessions.id}::text`,
          isAdmin: false,
        })
        .where(eq(userSessions.accountId, accountId));
    });
  }

  async createPasswordResetToken(data: InsertPasswordResetToken): Promise<PasswordResetToken> {
    const [created] = await db.insert(passwordResetTokens).values(data).returning();
    return created;
  }

  async getPasswordResetToken(token: string): Promise<PasswordResetToken | undefined> {
    const [row] = await db.select().from(passwordResetTokens)
      .where(and(eq(passwordResetTokens.token, token), isNull(passwordResetTokens.usedAt)));
    return row;
  }

  async markPasswordResetTokenUsed(id: number): Promise<void> {
    await db.update(passwordResetTokens)
      .set({ usedAt: new Date() })
      .where(eq(passwordResetTokens.id, id));
  }

  async invalidatePasswordResetTokensByAccountId(accountId: number): Promise<void> {
    await db.update(passwordResetTokens)
      .set({ usedAt: new Date() })
      .where(and(eq(passwordResetTokens.accountId, accountId), isNull(passwordResetTokens.usedAt)));
  }

  async consumePasswordResetToken(token: string): Promise<PasswordResetToken | undefined> {
    const now = new Date();
    const [row] = await db.update(passwordResetTokens)
      .set({ usedAt: now })
      .where(and(
        eq(passwordResetTokens.token, token),
        isNull(passwordResetTokens.usedAt),
        sql`${passwordResetTokens.expiresAt} > ${now}`,
      ))
      .returning();
    return row;
  }

  async setSensitiveOpChallenge(accountId: number, token: string, expires: Date): Promise<void> {
    await db.update(accounts)
      .set({ sensitiveOpChallenge: token, sensitiveOpChallengeExpires: expires })
      .where(eq(accounts.id, accountId));
  }

  async consumeSensitiveOpChallenge(accountId: number, token: string): Promise<boolean> {
    const now = new Date();
    const [row] = await db.update(accounts)
      .set({ sensitiveOpChallenge: null, sensitiveOpChallengeExpires: null })
      .where(and(
        eq(accounts.id, accountId),
        eq(accounts.sensitiveOpChallenge, token),
        sql`${accounts.sensitiveOpChallengeExpires} > ${now}`,
      ))
      .returning({ id: accounts.id });
    return !!row;
  }

  async createBenchmark(data: InsertBenchmark): Promise<Benchmark> {
    const [created] = await db.insert(benchmarks).values(data).returning();
    return created;
  }

  async getBenchmark(id: number): Promise<Benchmark | undefined> {
    const [row] = await db.select().from(benchmarks).where(eq(benchmarks.id, id));
    return row;
  }

  async listBenchmarks(): Promise<Benchmark[]> {
    return await db.select().from(benchmarks).orderBy(asc(benchmarks.id));
  }

  async deleteBenchmark(id: number): Promise<void> {
    await db.delete(benchmarkResults).where(eq(benchmarkResults.benchmarkId, id));
    await db.delete(benchmarks).where(eq(benchmarks.id, id));
  }

  async createBenchmarkRun(data: InsertBenchmarkRun): Promise<BenchmarkRun> {
    const [created] = await db.insert(benchmarkRuns).values(data).returning();
    return created;
  }

  async getBenchmarkRun(id: number): Promise<BenchmarkRun | undefined> {
    const [row] = await db.select().from(benchmarkRuns).where(eq(benchmarkRuns.id, id));
    return row;
  }

  async listBenchmarkRuns(): Promise<BenchmarkRun[]> {
    return await db.select().from(benchmarkRuns).orderBy(desc(benchmarkRuns.createdAt));
  }

  async updateBenchmarkRun(id: number, updates: Partial<BenchmarkRun>): Promise<BenchmarkRun> {
    const [updated] = await db.update(benchmarkRuns)
      .set(updates)
      .where(eq(benchmarkRuns.id, id))
      .returning();
    return updated;
  }

  async createBenchmarkPublication(data: InsertBenchmarkPublication): Promise<BenchmarkPublication> {
    const [created] = await db.insert(benchmarkPublications).values(data).returning();
    return created;
  }

  async listBenchmarkPublications(): Promise<BenchmarkPublication[]> {
    return await db.select().from(benchmarkPublications)
      .orderBy(desc(benchmarkPublications.publishedAt));
  }

  async listBenchmarkPublicationsByMetric(metricName: string): Promise<BenchmarkPublication[]> {
    return await db.select().from(benchmarkPublications)
      .where(eq(benchmarkPublications.metricName, metricName))
      .orderBy(desc(benchmarkPublications.publishedAt));
  }

  async getLatestBenchmarkPublications(): Promise<BenchmarkPublication[]> {
    const rows = await db.execute(
      sql`SELECT DISTINCT ON (metric_name) * FROM benchmark_publications ORDER BY metric_name, published_at DESC`
    );
    return (rows.rows ?? rows as unknown as { rows: BenchmarkPublication[] }) as BenchmarkPublication[];
  }

  async createBenchmarkResult(data: InsertBenchmarkResult): Promise<BenchmarkResult> {
    const [created] = await db.insert(benchmarkResults).values(data).returning();
    return created;
  }

  async getBenchmarkResult(id: number): Promise<BenchmarkResult | undefined> {
    const [row] = await db.select().from(benchmarkResults).where(eq(benchmarkResults.id, id));
    return row;
  }

  async getBenchmarkResultsByBenchmark(benchmarkId: number): Promise<BenchmarkResult[]> {
    return await db.select().from(benchmarkResults)
      .where(eq(benchmarkResults.benchmarkId, benchmarkId))
      .orderBy(desc(benchmarkResults.createdAt));
  }

  async getBenchmarkResultsByRun(runId: number): Promise<BenchmarkResult[]> {
    return await db.select().from(benchmarkResults)
      .where(eq(benchmarkResults.runId, runId))
      .orderBy(asc(benchmarkResults.id));
  }

  async listBenchmarkResults(): Promise<BenchmarkResult[]> {
    return await db.select().from(benchmarkResults).orderBy(desc(benchmarkResults.createdAt));
  }

  async updateBenchmarkResult(id: number, updates: Partial<BenchmarkResult>): Promise<BenchmarkResult> {
    const [updated] = await db.update(benchmarkResults)
      .set(updates)
      .where(eq(benchmarkResults.id, id))
      .returning();
    return updated;
  }

  async createBenchmarkCase(data: InsertBenchmarkCase): Promise<BenchmarkCase> {
    const [created] = await db.insert(benchmarkCases).values(data).returning();
    return created;
  }

  async getBenchmarkCase(id: number): Promise<BenchmarkCase | undefined> {
    const [row] = await db.select().from(benchmarkCases).where(eq(benchmarkCases.id, id));
    return row;
  }

  async getBenchmarkCaseBySlug(slug: string): Promise<BenchmarkCase | undefined> {
    const [row] = await db.select().from(benchmarkCases).where(eq(benchmarkCases.slug, slug));
    return row;
  }

  async listBenchmarkCases(): Promise<BenchmarkCase[]> {
    return await db.select().from(benchmarkCases).orderBy(desc(benchmarkCases.createdAt));
  }

  async listApprovedBenchmarkCases(): Promise<BenchmarkCase[]> {
    return await db.select().from(benchmarkCases)
      .where(and(eq(benchmarkCases.approved, true), eq(benchmarkCases.archived, false)))
      .orderBy(desc(benchmarkCases.createdAt));
  }

  async updateBenchmarkCase(id: number, updates: Partial<Omit<BenchmarkCase, "id" | "createdAt">>): Promise<BenchmarkCase> {
    const [updated] = await db.update(benchmarkCases)
      .set({ ...updates, updatedAt: new Date() })
      .where(eq(benchmarkCases.id, id))
      .returning();
    return updated;
  }

  async deleteBenchmarkCase(id: number): Promise<void> {
    await db.delete(benchmarkCases).where(eq(benchmarkCases.id, id));
  }

  async createEvaluationSet(data: InsertEvaluationSet): Promise<EvaluationSet> {
    const [created] = await db.insert(evaluationSets).values(data).returning();
    return created;
  }

  async getEvaluationSet(id: number): Promise<EvaluationSet | undefined> {
    const [row] = await db.select().from(evaluationSets).where(eq(evaluationSets.id, id));
    return row;
  }

  async getEvaluationSetByToken(token: string): Promise<EvaluationSet | undefined> {
    const [row] = await db.select().from(evaluationSets).where(eq(evaluationSets.evaluationToken, token));
    return row;
  }

  async listEvaluationSets(): Promise<EvaluationSet[]> {
    return await db.select().from(evaluationSets).orderBy(desc(evaluationSets.createdAt));
  }

  async deleteEvaluationSet(id: number): Promise<void> {
    await db.delete(evaluationResponses).where(eq(evaluationResponses.evaluationSetId, id));
    await db.delete(evaluationSets).where(eq(evaluationSets.id, id));
  }

  async createEvaluationResponse(data: InsertEvaluationResponse): Promise<EvaluationResponse> {
    const [created] = await db.insert(evaluationResponses).values(data).returning();
    return created;
  }

  async getEvaluationResponsesBySet(evaluationSetId: number): Promise<EvaluationResponse[]> {
    return await db.select().from(evaluationResponses)
      .where(eq(evaluationResponses.evaluationSetId, evaluationSetId))
      .orderBy(desc(evaluationResponses.createdAt));
  }

  async getAllEvaluationResponses(): Promise<EvaluationResponse[]> {
    return await db.select().from(evaluationResponses).orderBy(desc(evaluationResponses.createdAt));
  }

  async getEvaluationResponseCount(evaluationSetId: number): Promise<number> {
    const [result] = await db.select({ count: count() }).from(evaluationResponses)
      .where(eq(evaluationResponses.evaluationSetId, evaluationSetId));
    return result?.count ?? 0;
  }

  async createCalibrationProfile(data: InsertCalibrationProfile): Promise<CalibrationProfile> {
    const [created] = await db.insert(calibrationProfiles).values(data).returning();
    return created;
  }

  async getCalibrationProfileByInviteCode(inviteCodeId: number): Promise<CalibrationProfile | undefined> {
    const [row] = await db.select().from(calibrationProfiles).where(eq(calibrationProfiles.inviteCodeId, inviteCodeId));
    return row;
  }

  async updateCalibrationProfile(id: number, updates: Partial<InsertCalibrationProfile>): Promise<CalibrationProfile> {
    const [updated] = await db.update(calibrationProfiles)
      .set({ ...updates, updatedAt: sql`CURRENT_TIMESTAMP` })
      .where(eq(calibrationProfiles.id, id))
      .returning();
    return updated;
  }

  async updateCalibrationProfileLanding(inviteCodeId: number, landing: { greeting: string; description: string; prompts: { title: string; prompt: string }[] }): Promise<CalibrationProfile | undefined> {
    const [updated] = await db.update(calibrationProfiles)
      .set({ personalizedLanding: landing, updatedAt: sql`CURRENT_TIMESTAMP` })
      .where(eq(calibrationProfiles.inviteCodeId, inviteCodeId))
      .returning();
    return updated;
  }

  async createDecisionProofObject(data: InsertDecisionProofObject): Promise<DecisionProofObjectRecord> {
    const [created] = await db.insert(decisionProofObjects).values(data).returning();
    return created;
  }

  async getDecisionProofObject(sessionId: number): Promise<DecisionProofObjectRecord | undefined> {
    const [row] = await db.select().from(decisionProofObjects).where(eq(decisionProofObjects.sessionId, sessionId));
    return row;
  }

  async createEnterpriseAuditEntry(data: InsertEnterpriseAuditEntry): Promise<EnterpriseAuditEntry> {
    const [created] = await db.insert(enterpriseAuditEntries).values(data).returning();
    return created;
  }

  async getEnterpriseAuditEntries(sessionId: number): Promise<EnterpriseAuditEntry[]> {
    return await db.select()
      .from(enterpriseAuditEntries)
      .where(eq(enterpriseAuditEntries.sessionId, sessionId))
      .orderBy(desc(enterpriseAuditEntries.createdAt));
  }

  async getEnterpriseAuditEntriesPaginated(options?: { sessionId?: number; limit?: number; offset?: number }): Promise<EnterpriseAuditEntry[]> {
    const lim = options?.limit ?? 50;
    const off = options?.offset ?? 0;
    let query = db.select().from(enterpriseAuditEntries).orderBy(desc(enterpriseAuditEntries.createdAt)).limit(lim).offset(off);
    if (options?.sessionId) {
      return await db.select().from(enterpriseAuditEntries)
        .where(eq(enterpriseAuditEntries.sessionId, options.sessionId))
        .orderBy(desc(enterpriseAuditEntries.createdAt))
        .limit(lim)
        .offset(off);
    }
    return await query;
  }

  async createDecisionCertificate(data: InsertDecisionCertificate): Promise<DecisionCertificate> {
    const [created] = await db.insert(decisionCertificates).values(data).returning();
    return created;
  }

  async getDecisionCertificateBySession(sessionId: number): Promise<DecisionCertificate | undefined> {
    const [row] = await db.select().from(decisionCertificates).where(eq(decisionCertificates.sessionId, sessionId));
    return row;
  }

  async getDecisionCertificateByHash(certificateHash: string): Promise<DecisionCertificate | undefined> {
    const [row] = await db.select().from(decisionCertificates).where(eq(decisionCertificates.certificateHash, certificateHash));
    return row;
  }

  async listDecisionCertificates(limit: number = 50, offset: number = 0): Promise<DecisionCertificate[]> {
    return await db.select().from(decisionCertificates)
      .orderBy(desc(decisionCertificates.generatedAt))
      .limit(limit)
      .offset(offset);
  }

  async getRewardsClaimed(inviteCodeId: number): Promise<RewardClaimed[]> {
    return await db.select().from(rewardsClaimed)
      .where(eq(rewardsClaimed.inviteCodeId, inviteCodeId))
      .orderBy(desc(rewardsClaimed.grantedAt));
  }

  async getRewardClaimed(inviteCodeId: number, rewardType: string): Promise<RewardClaimed | undefined> {
    const [row] = await db.select().from(rewardsClaimed)
      .where(and(eq(rewardsClaimed.inviteCodeId, inviteCodeId), eq(rewardsClaimed.rewardType, rewardType)));
    return row;
  }

  async createRewardClaimed(data: InsertRewardClaimed): Promise<RewardClaimed> {
    const [row] = await db.insert(rewardsClaimed).values(data).returning();
    return row;
  }

  async createReferral(data: InsertReferral): Promise<Referral> {
    const [row] = await db.insert(referrals).values(data).returning();
    return row;
  }

  async getReferralByAccessRequest(accessRequestId: number): Promise<Referral | undefined> {
    const [row] = await db.select().from(referrals)
      .where(eq(referrals.referredAccessRequestId, accessRequestId));
    return row;
  }

  async getReferralByReferredInviteCode(inviteCodeId: number): Promise<Referral | undefined> {
    const [row] = await db.select().from(referrals)
      .where(eq(referrals.referredInviteCodeId, inviteCodeId));
    return row;
  }

  async updateReferral(id: number, updates: Partial<Omit<Referral, "id" | "createdAt">>): Promise<Referral> {
    const [row] = await db.update(referrals).set(updates).where(eq(referrals.id, id)).returning();
    if (!row) throw new Error(`Referral ${id} not found`);
    return row;
  }

  async getInviteCodeByReferralSlug(slug: string): Promise<InviteCode | undefined> {
    const [row] = await db.select().from(inviteCodes)
      .where(eq(inviteCodes.referralSlug, slug));
    return row;
  }

  async setInviteCodeReferralSlug(id: number, slug: string): Promise<InviteCode | undefined> {
    const [row] = await db.update(inviteCodes)
      .set({ referralSlug: slug })
      .where(eq(inviteCodes.id, id))
      .returning();
    return row;
  }

  async createOutcomeFeedback(data: InsertOutcomeFeedback): Promise<OutcomeFeedback> {
    const [row] = await db.insert(outcomeFeedback).values(data).returning();
    return row;
  }

  async getOutcomeFeedbackBySession(sessionId: number): Promise<OutcomeFeedback | undefined> {
    const [row] = await db.select().from(outcomeFeedback)
      .where(eq(outcomeFeedback.sessionId, sessionId));
    return row;
  }

  async getOutcomeFeedbackByAccount(accountId: number): Promise<OutcomeFeedback[]> {
    return await db.select().from(outcomeFeedback)
      .where(eq(outcomeFeedback.accountId, accountId))
      .orderBy(desc(outcomeFeedback.createdAt));
  }

  async getOutcomeFeedbackByInviteCode(inviteCodeId: number): Promise<OutcomeFeedback[]> {
    return await db.select().from(outcomeFeedback)
      .where(eq(outcomeFeedback.inviteCodeId, inviteCodeId))
      .orderBy(desc(outcomeFeedback.createdAt));
  }

  async getOutcomeAccuracyStats(accountId?: number, inviteCodeId?: number): Promise<{ total: number; spotOn: number; partiallyRight: number; missedTheMark: number; tooEarly: number; accuracyRate: number }> {
    const conditions = [];
    if (accountId) conditions.push(eq(outcomeFeedback.accountId, accountId));
    if (inviteCodeId) conditions.push(eq(outcomeFeedback.inviteCodeId, inviteCodeId));

    const whereClause = conditions.length > 0 ? or(...conditions) : undefined;
    const rows = whereClause
      ? await db.select().from(outcomeFeedback).where(whereClause)
      : await db.select().from(outcomeFeedback);

    const spotOn = rows.filter(r => r.rating === "spot_on").length;
    const partiallyRight = rows.filter(r => r.rating === "partially_right").length;
    const missedTheMark = rows.filter(r => r.rating === "missed_the_mark").length;
    const tooEarly = rows.filter(r => r.rating === "too_early").length;
    const ratable = spotOn + partiallyRight + missedTheMark;
    const accuracyRate = ratable > 0 ? Math.round(((spotOn + partiallyRight * 0.5) / ratable) * 100) : 0;

    return { total: rows.length, spotOn, partiallyRight, missedTheMark, tooEarly, accuracyRate };
  }

  async getAggregateOutcomeStats(): Promise<{ total: number; spotOn: number; partiallyRight: number; missedTheMark: number; tooEarly: number; accuracyRate: number; uniqueUsers: number; recentFeedback: { id: number; sessionId: number; rating: string; note: string | null; createdAt: string }[] }> {
    const rows = await db.select().from(outcomeFeedback).orderBy(desc(outcomeFeedback.createdAt));
    const spotOn = rows.filter(r => r.rating === "spot_on").length;
    const partiallyRight = rows.filter(r => r.rating === "partially_right").length;
    const missedTheMark = rows.filter(r => r.rating === "missed_the_mark").length;
    const tooEarly = rows.filter(r => r.rating === "too_early").length;
    const ratable = spotOn + partiallyRight + missedTheMark;
    const accuracyRate = ratable > 0 ? Math.round(((spotOn + partiallyRight * 0.5) / ratable) * 100) : 0;
    const uniqueAccountIds = new Set(rows.filter(r => r.accountId).map(r => r.accountId));
    const uniqueInviteCodeIds = new Set(rows.filter(r => r.inviteCodeId && !r.accountId).map(r => r.inviteCodeId));
    const uniqueUsers = uniqueAccountIds.size + uniqueInviteCodeIds.size;

    const recentFeedback = rows.slice(0, 10).map(r => ({
      id: r.id,
      sessionId: r.sessionId,
      rating: r.rating,
      note: r.note,
      createdAt: r.createdAt ? r.createdAt.toISOString() : new Date().toISOString(),
    }));

    return { total: rows.length, spotOn, partiallyRight, missedTheMark, tooEarly, accuracyRate, uniqueUsers, recentFeedback };
  }

  async createRunHardeningLog(data: InsertRunHardeningLog): Promise<RunHardeningLog> {
    const [row] = await db.insert(runHardeningLogs).values(data).returning();
    return row;
  }

  async getRunHardeningLogs(limit = 100): Promise<RunHardeningLog[]> {
    return await db.select().from(runHardeningLogs)
      .orderBy(desc(runHardeningLogs.createdAt))
      .limit(limit);
  }

  async getRunHardeningLogBySession(sessionId: number): Promise<RunHardeningLog | undefined> {
    const [row] = await db.select().from(runHardeningLogs)
      .where(eq(runHardeningLogs.sessionId, sessionId));
    return row;
  }

  async createHardeningMemoryEntry(data: InsertHardeningMemoryEntry): Promise<HardeningMemoryEntry> {
    const [row] = await db.insert(hardeningMemoryEntries).values(data).returning();
    return row;
  }

  async getHardeningMemoryEntryBySignature(failureCode: string, scenarioSignature: string): Promise<HardeningMemoryEntry | undefined> {
    const [row] = await db.select().from(hardeningMemoryEntries)
      .where(and(
        eq(hardeningMemoryEntries.failureCode, failureCode),
        eq(hardeningMemoryEntries.scenarioSignature, scenarioSignature),
      ));
    return row;
  }

  async updateHardeningMemoryEntry(id: number, updates: Partial<HardeningMemoryEntry>): Promise<HardeningMemoryEntry> {
    const { id: _id, createdAt: _ca, updatedAt: _ua, ...safeUpdates } = updates;
    const [row] = await db.update(hardeningMemoryEntries)
      .set({ ...safeUpdates, updatedAt: new Date() })
      .where(eq(hardeningMemoryEntries.id, id))
      .returning();
    return row;
  }

  async getActiveHardeningRules(): Promise<HardeningMemoryEntry[]> {
    return await db.select().from(hardeningMemoryEntries)
      .where(eq(hardeningMemoryEntries.ruleActivated, true))
      .orderBy(desc(hardeningMemoryEntries.recurrenceCount));
  }

  async getHardeningMemoryEntries(limit = 100): Promise<HardeningMemoryEntry[]> {
    return await db.select().from(hardeningMemoryEntries)
      .orderBy(desc(hardeningMemoryEntries.recurrenceCount))
      .limit(limit);
  }

  async getHardeningStats(): Promise<{ totalLogs: number; passRate: number; failureCodes: Record<string, number>; avgSeverity: number; activeRules: number; driftWarnings: number }> {
    const logs = await db.select().from(runHardeningLogs).orderBy(desc(runHardeningLogs.createdAt)).limit(500);
    const totalLogs = logs.length;
    const passed = logs.filter(l => l.passed).length;
    const passRate = totalLogs > 0 ? Math.round((passed / totalLogs) * 100) : 100;

    const failureCodes: Record<string, number> = {};
    let severitySum = 0;
    for (const log of logs) {
      if (log.primaryFailureCode) {
        failureCodes[log.primaryFailureCode] = (failureCodes[log.primaryFailureCode] || 0) + 1;
      }
      severitySum += log.severityScore;
    }
    const avgSeverity = totalLogs > 0 ? parseFloat((severitySum / totalLogs).toFixed(2)) : 0;

    const memEntries = await db.select().from(hardeningMemoryEntries);
    const activeRules = memEntries.filter(e => e.ruleActivated).length;
    const driftWarnings = memEntries.filter(e => !!e.driftWarning).length;

    return { totalLogs, passRate, failureCodes, avgSeverity, activeRules, driftWarnings };
  }

  // ── Failure-Family Regression Benchmark Harness ─────────────────────────

  async createBenchmarkFamily(data: InsertBenchmarkFamily): Promise<BenchmarkFamily> {
    const [row] = await db.insert(benchmarkFamilies).values(data).returning();
    return row;
  }

  async getBenchmarkFamily(id: number): Promise<BenchmarkFamily | undefined> {
    const [row] = await db.select().from(benchmarkFamilies).where(eq(benchmarkFamilies.id, id));
    return row;
  }

  async getBenchmarkFamilyByKey(familyKey: string): Promise<BenchmarkFamily | undefined> {
    const [row] = await db.select().from(benchmarkFamilies).where(eq(benchmarkFamilies.familyKey, familyKey));
    return row;
  }

  async getBenchmarkFamilies(): Promise<BenchmarkFamily[]> {
    return db.select().from(benchmarkFamilies).orderBy(asc(benchmarkFamilies.familyKey));
  }

  async updateBenchmarkFamily(id: number, updates: Partial<InsertBenchmarkFamily>): Promise<BenchmarkFamily> {
    const [row] = await db.update(benchmarkFamilies).set({ ...updates, updatedAt: new Date() }).where(eq(benchmarkFamilies.id, id)).returning();
    return row;
  }

  async createBenchmarkCaseItem(data: InsertBenchmarkCaseItem): Promise<BenchmarkCaseItem> {
    const [row] = await db.insert(benchmarkCaseItems).values(data).returning();
    return row;
  }

  async getBenchmarkCaseItem(id: number): Promise<BenchmarkCaseItem | undefined> {
    const [row] = await db.select().from(benchmarkCaseItems).where(eq(benchmarkCaseItems.id, id));
    return row;
  }

  async getBenchmarkCaseItemsByFamilyId(familyId: number): Promise<BenchmarkCaseItem[]> {
    return db.select().from(benchmarkCaseItems).where(eq(benchmarkCaseItems.familyId, familyId)).orderBy(asc(benchmarkCaseItems.caseKey));
  }

  async getBenchmarkCaseItemsByFamilyKey(familyKey: string): Promise<BenchmarkCaseItem[]> {
    const family = await this.getBenchmarkFamilyByKey(familyKey);
    if (!family) return [];
    return this.getBenchmarkCaseItemsByFamilyId(family.id);
  }

  async getBenchmarkCaseItems(): Promise<BenchmarkCaseItem[]> {
    return db.select().from(benchmarkCaseItems).orderBy(asc(benchmarkCaseItems.caseKey));
  }

  async updateBenchmarkCaseItem(id: number, updates: Partial<InsertBenchmarkCaseItem>): Promise<BenchmarkCaseItem> {
    const [row] = await db.update(benchmarkCaseItems).set({ ...updates, updatedAt: new Date() }).where(eq(benchmarkCaseItems.id, id)).returning();
    return row;
  }

  async createRegressionBenchmarkRun(data: InsertRegressionBenchmarkRun): Promise<RegressionBenchmarkRun> {
    const [row] = await db.insert(regressionBenchmarkRuns).values(data).returning();
    return row;
  }

  async getRegressionBenchmarkRun(id: number): Promise<RegressionBenchmarkRun | undefined> {
    const [row] = await db.select().from(regressionBenchmarkRuns).where(eq(regressionBenchmarkRuns.id, id));
    return row;
  }

  async listRegressionBenchmarkRuns(limit: number = 50): Promise<RegressionBenchmarkRun[]> {
    return db.select().from(regressionBenchmarkRuns).orderBy(desc(regressionBenchmarkRuns.createdAt)).limit(limit);
  }

  async updateRegressionBenchmarkRun(id: number, updates: Partial<RegressionBenchmarkRun>): Promise<RegressionBenchmarkRun> {
    const [row] = await db.update(regressionBenchmarkRuns).set({ ...updates, updatedAt: new Date() }).where(eq(regressionBenchmarkRuns.id, id)).returning();
    return row;
  }

  async createBenchmarkCaseResult(data: InsertBenchmarkCaseResult): Promise<BenchmarkCaseResult> {
    const [row] = await db.insert(benchmarkCaseResults).values(data).returning();
    return row;
  }

  async getBenchmarkCaseResultsByRun(benchmarkRunId: number): Promise<BenchmarkCaseResult[]> {
    return db.select().from(benchmarkCaseResults).where(eq(benchmarkCaseResults.benchmarkRunId, benchmarkRunId));
  }

  async createBenchmarkFamilyResult(data: InsertBenchmarkFamilyResult): Promise<BenchmarkFamilyResult> {
    const [row] = await db.insert(benchmarkFamilyResults).values(data).returning();
    return row;
  }

  async getBenchmarkFamilyResultsByRun(benchmarkRunId: number): Promise<BenchmarkFamilyResult[]> {
    return db.select().from(benchmarkFamilyResults).where(eq(benchmarkFamilyResults.benchmarkRunId, benchmarkRunId));
  }

  async createPatchImpactReport(data: InsertPatchImpactReport): Promise<PatchImpactReport> {
    const [row] = await db.insert(patchImpactReports).values(data).returning();
    return row;
  }

  async getPatchImpactReport(id: number): Promise<PatchImpactReport | undefined> {
    const [row] = await db.select().from(patchImpactReports).where(eq(patchImpactReports.id, id));
    return row;
  }

  async getPatchImpactReportByRun(benchmarkRunId: number): Promise<PatchImpactReport | undefined> {
    const [row] = await db.select().from(patchImpactReports).where(eq(patchImpactReports.benchmarkRunId, benchmarkRunId));
    return row;
  }

  async listPatchImpactReports(limit: number = 50): Promise<PatchImpactReport[]> {
    return db.select().from(patchImpactReports).orderBy(desc(patchImpactReports.createdAt)).limit(limit);
  }

  async createFailurePromotionRecord(data: InsertFailurePromotionRecord): Promise<FailurePromotionRecord> {
    const [row] = await db.insert(failurePromotionRecords).values(data).returning();
    return row;
  }

  async getFailurePromotionRecordBySignature(signature: string): Promise<FailurePromotionRecord | undefined> {
    const [row] = await db.select().from(failurePromotionRecords).where(eq(failurePromotionRecords.structuralSignature, signature));
    return row;
  }

  async listFailurePromotionRecords(limit: number = 50): Promise<FailurePromotionRecord[]> {
    return db.select().from(failurePromotionRecords).orderBy(desc(failurePromotionRecords.createdAt)).limit(limit);
  }

  async createLongitudinalBenchmarkMetric(data: InsertLongitudinalBenchmarkMetric): Promise<LongitudinalBenchmarkMetric> {
    const [row] = await db.insert(longitudinalBenchmarkMetrics).values(data).returning();
    return row;
  }

  async getLongitudinalMetricsByFamily(familyKey: string, lastN: number = 10): Promise<LongitudinalBenchmarkMetric[]> {
    return db.select().from(longitudinalBenchmarkMetrics)
      .where(eq(longitudinalBenchmarkMetrics.familyKey, familyKey))
      .orderBy(desc(longitudinalBenchmarkMetrics.createdAt))
      .limit(lastN);
  }

  async getLongitudinalMetricsByRun(benchmarkRunId: number): Promise<LongitudinalBenchmarkMetric[]> {
    return db.select().from(longitudinalBenchmarkMetrics)
      .where(eq(longitudinalBenchmarkMetrics.benchmarkRunId, benchmarkRunId));
  }

  // Alias methods for gate/promoter/tracker
  async listBenchmarkFamilies(): Promise<BenchmarkFamily[]> {
    return this.getBenchmarkFamilies();
  }

  async listBenchmarkCaseItemsByFamily(familyId: number): Promise<BenchmarkCaseItem[]> {
    return this.getBenchmarkCaseItemsByFamilyId(familyId);
  }

  async listBenchmarkCaseResultsByRunAndFamily(runId: number, familyKey: string): Promise<BenchmarkCaseResult[]> {
    return db.select().from(benchmarkCaseResults)
      .where(and(
        eq(benchmarkCaseResults.benchmarkRunId, runId),
        eq(benchmarkCaseResults.familyKey, familyKey),
      ));
  }

  async getLastCompletedBenchmarkRunForFamily(familyKey: string, excludeRunId: number): Promise<RegressionBenchmarkRun | null> {
    const runs = await db.select().from(regressionBenchmarkRuns)
      .where(and(
        sql`${regressionBenchmarkRuns.testedFamilyKeys}::text[] @> ARRAY[${familyKey}]::text[]`,
        sql`${regressionBenchmarkRuns.id} != ${excludeRunId}`,
        sql`${regressionBenchmarkRuns.completedAt} IS NOT NULL`,
      ))
      .orderBy(desc(regressionBenchmarkRuns.completedAt))
      .limit(1);
    return runs[0] ?? null;
  }

  async getBenchmarkFamilyResultByRunAndFamily(runId: number, familyKey: string): Promise<BenchmarkFamilyResult | null> {
    const [row] = await db.select().from(benchmarkFamilyResults)
      .where(and(
        eq(benchmarkFamilyResults.benchmarkRunId, runId),
        eq(benchmarkFamilyResults.familyKey, familyKey),
      ));
    return row ?? null;
  }

  async getAllBenchmarkFamilyResultsByFamilyKey(familyKey: string): Promise<BenchmarkFamilyResult[]> {
    return db.select().from(benchmarkFamilyResults)
      .where(eq(benchmarkFamilyResults.familyKey, familyKey))
      .orderBy(benchmarkFamilyResults.createdAt);
  }

  async getAllBenchmarkCaseResultsByFamilyKey(familyKey: string): Promise<BenchmarkCaseResult[]> {
    return db.select().from(benchmarkCaseResults)
      .where(eq(benchmarkCaseResults.familyKey, familyKey))
      .orderBy(benchmarkCaseResults.createdAt);
  }

  async completeBenchmarkRun(runId: number, updates: { testedFamilyKeys: string[]; deploymentRecommendation: string }): Promise<void> {
    await db.update(regressionBenchmarkRuns)
      .set({
        testedFamilyKeys: updates.testedFamilyKeys,
        deploymentRecommendation: updates.deploymentRecommendation,
        completedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(regressionBenchmarkRuns.id, runId));
  }

  async updatePatchImpactReportRecommendation(reportId: number, recommendation: string): Promise<void> {
    await db.update(patchImpactReports)
      .set({ deploymentRecommendation: recommendation })
      .where(eq(patchImpactReports.id, reportId));
  }

  async findFailurePromotionRecordBySignature(signature: string): Promise<FailurePromotionRecord | null> {
    const row = await this.getFailurePromotionRecordBySignature(signature);
    return row ?? null;
  }

  async findBenchmarkCaseByKey(caseKey: string): Promise<BenchmarkCaseItem | null> {
    const [row] = await db.select().from(benchmarkCaseItems)
      .where(eq(benchmarkCaseItems.caseKey, caseKey));
    return row ?? null;
  }

  async createAutoBenchmarkCase(data: InsertAutoBenchmarkCase): Promise<AutoBenchmarkCase> {
    const [row] = await db.insert(autoBenchmarkCases).values(data).returning();
    return row;
  }

  async getAutoBenchmarkCases(filters?: { terminalClass?: string; routeType?: string; since?: Date; until?: Date; limit?: number }): Promise<AutoBenchmarkCase[]> {
    const conditions: ReturnType<typeof eq>[] = [];
    if (filters?.terminalClass) conditions.push(eq(autoBenchmarkCases.terminalClass, filters.terminalClass));
    if (filters?.routeType) conditions.push(eq(autoBenchmarkCases.routeType, filters.routeType));
    if (filters?.since) conditions.push(gte(autoBenchmarkCases.createdAt, filters.since));
    if (filters?.until) conditions.push(lt(autoBenchmarkCases.createdAt, filters.until));
    const q = db.select().from(autoBenchmarkCases)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(autoBenchmarkCases.createdAt))
      .limit(filters?.limit ?? 100);
    return q;
  }

  async getAutoBenchmarkCaseBySession(sessionId: number): Promise<AutoBenchmarkCase | undefined> {
    const [row] = await db.select().from(autoBenchmarkCases).where(eq(autoBenchmarkCases.sessionId, sessionId));
    return row;
  }

  async upsertAnomalyCluster(clusterKey: string, sessionId: number, routeType: string | null, initialCount: number = 3): Promise<AnomalyCluster> {
    const existing = await db.select().from(anomalyClusters).where(eq(anomalyClusters.clusterKey, clusterKey));
    if (existing.length > 0) {
      const prev = existing[0];
      const updatedRoutes = routeType && !prev.affectedRoutes.includes(routeType)
        ? [...prev.affectedRoutes, routeType]
        : prev.affectedRoutes;
      const updatedSessionIds = !prev.sampleSessionIds.includes(sessionId)
        ? [...prev.sampleSessionIds.slice(-49), sessionId]
        : prev.sampleSessionIds;
      const [updated] = await db.update(anomalyClusters)
        .set({
          occurrenceCount: prev.occurrenceCount + 1,
          affectedRoutes: updatedRoutes,
          sampleSessionIds: updatedSessionIds,
          lastSeenAt: new Date(),
        })
        .where(eq(anomalyClusters.clusterKey, clusterKey))
        .returning();
      return updated;
    }
    const [inserted] = await db.insert(anomalyClusters).values({
      clusterKey,
      occurrenceCount: initialCount,
      affectedRoutes: routeType ? [routeType] : [],
      sampleSessionIds: [sessionId],
    }).returning();
    return inserted;
  }

  async getAnomalyCluster(clusterKey: string): Promise<AnomalyCluster | undefined> {
    const [row] = await db.select().from(anomalyClusters).where(eq(anomalyClusters.clusterKey, clusterKey));
    return row;
  }

  async getAnomalyClusters(minOccurrences: number = 1, filters?: { routeType?: string; since?: Date; until?: Date; clusterKeyPrefix?: string }): Promise<AnomalyCluster[]> {
    const conditions = [gte(anomalyClusters.occurrenceCount, minOccurrences)];
    if (filters?.since) {
      conditions.push(gte(anomalyClusters.firstSeenAt, filters.since));
    }
    if (filters?.until) {
      conditions.push(lt(anomalyClusters.lastSeenAt, filters.until));
    }
    const rows = await db.select().from(anomalyClusters)
      .where(and(...conditions))
      .orderBy(desc(anomalyClusters.occurrenceCount));
    let results = rows;
    if (filters?.routeType) {
      results = results.filter(r => r.affectedRoutes.includes(filters.routeType!));
    }
    if (filters?.clusterKeyPrefix) {
      results = results.filter(r => r.clusterKey.startsWith(filters.clusterKeyPrefix!));
    }
    return results;
  }

  async getAnomalyClusterStaging(clusterKey: string): Promise<AnomalyClusterStaging | undefined> {
    const [row] = await db.select().from(anomalyClusterStaging).where(eq(anomalyClusterStaging.clusterKey, clusterKey));
    return row;
  }

  async upsertAnomalyClusterStaging(clusterKey: string, sessionId: number, routeType: string | null): Promise<AnomalyClusterStaging> {
    const existing = await db.select().from(anomalyClusterStaging).where(eq(anomalyClusterStaging.clusterKey, clusterKey));
    if (existing.length > 0) {
      const prev = existing[0];
      const updatedRoutes = routeType && !prev.affectedRoutes.includes(routeType)
        ? [...prev.affectedRoutes, routeType]
        : prev.affectedRoutes;
      const updatedSessionIds = !prev.sampleSessionIds.includes(sessionId)
        ? [...prev.sampleSessionIds.slice(-9), sessionId]
        : prev.sampleSessionIds;
      const [updated] = await db.update(anomalyClusterStaging)
        .set({
          occurrenceCount: prev.occurrenceCount + 1,
          affectedRoutes: updatedRoutes,
          sampleSessionIds: updatedSessionIds,
          lastSeenAt: new Date(),
        })
        .where(eq(anomalyClusterStaging.clusterKey, clusterKey))
        .returning();
      return updated;
    }
    const [inserted] = await db.insert(anomalyClusterStaging).values({
      clusterKey,
      occurrenceCount: 1,
      affectedRoutes: routeType ? [routeType] : [],
      sampleSessionIds: [sessionId],
    }).returning();
    return inserted;
  }

  async deleteAnomalyClusterStaging(clusterKey: string): Promise<void> {
    await db.delete(anomalyClusterStaging).where(eq(anomalyClusterStaging.clusterKey, clusterKey));
  }

  async promoteAnomalyClusterFromStaging(clusterKey: string, sampleSessionIds: number[], affectedRoutes: string[]): Promise<AnomalyCluster> {
    const [inserted] = await db.insert(anomalyClusters).values({
      clusterKey,
      occurrenceCount: 3,
      affectedRoutes,
      sampleSessionIds,
    }).onConflictDoUpdate({
      target: anomalyClusters.clusterKey,
      set: {
        occurrenceCount: sql`${anomalyClusters.occurrenceCount} + 1`,
        lastSeenAt: new Date(),
      },
    }).returning();
    return inserted;
  }

  async upsertSessionReplay(data: InsertSessionReplay): Promise<SessionReplay> {
    const [row] = await db.insert(sessionReplay).values(data)
      .onConflictDoUpdate({
        target: sessionReplay.sessionId,
        set: {
          input: data.input,
          routeType: data.routeType,
          phaseOutputs: data.phaseOutputs,
          finalState: data.finalState,
          terminalTruthSnapshot: data.terminalTruthSnapshot,
        },
      })
      .returning();
    return row;
  }

  async getSessionReplay(sessionId: number): Promise<SessionReplay | undefined> {
    const [row] = await db.select().from(sessionReplay).where(eq(sessionReplay.sessionId, sessionId));
    return row;
  }

  async upsertValidationCampaign(data: InsertValidationCampaign): Promise<ValidationCampaign> {
    const [row] = await db
      .insert(validationCampaigns)
      .values({ ...data, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: validationCampaigns.campaignId,
        set: {
          status: data.status,
          patentReadinessStatus: data.patentReadinessStatus,
          totalPrompts: data.totalPrompts ?? 0,
          completedPrompts: data.completedPrompts ?? 0,
          infrastructureFailure: data.infrastructureFailure ?? false,
          summary: data.summary,
          finishedAt: data.finishedAt ?? null,
          suiteHash: data.suiteHash ?? null,
          updatedAt: new Date(),
        },
      })
      .returning();
    return row;
  }

  async getValidationCampaign(campaignId: string): Promise<ValidationCampaign | undefined> {
    const [row] = await db.select().from(validationCampaigns).where(eq(validationCampaigns.campaignId, campaignId));
    return row;
  }

  async listValidationCampaigns(limit = 50): Promise<ValidationCampaign[]> {
    return db.select().from(validationCampaigns).orderBy(desc(validationCampaigns.startedAt)).limit(limit);
  }

  async upsertValidationArtifact(data: InsertValidationArtifact): Promise<ValidationArtifact> {
    const [row] = await db
      .insert(validationArtifacts)
      .values(data)
      .onConflictDoUpdate({
        target: [validationArtifacts.campaignId, validationArtifacts.promptId],
        set: {
          sessionId: data.sessionId ?? null,
          classification: data.classification,
          failureCategory: data.failureCategory,
          causeTaxonomy: data.causeTaxonomy ?? null,
          isolationMarker: data.isolationMarker,
          artifact: data.artifact,
        },
      })
      .returning();
    return row;
  }

  async getValidationArtifact(campaignId: string, promptId: string): Promise<ValidationArtifact | undefined> {
    const [row] = await db
      .select()
      .from(validationArtifacts)
      .where(and(eq(validationArtifacts.campaignId, campaignId), eq(validationArtifacts.promptId, promptId)));
    return row;
  }

  async listValidationArtifacts(campaignId: string): Promise<ValidationArtifact[]> {
    return db.select().from(validationArtifacts).where(eq(validationArtifacts.campaignId, campaignId));
  }

  async getValidationSuiteHash(suiteId: string, suiteVersion: string): Promise<ValidationSuiteHash | undefined> {
    const [row] = await db
      .select()
      .from(validationSuiteHashes)
      .where(and(eq(validationSuiteHashes.suiteId, suiteId), eq(validationSuiteHashes.suiteVersion, suiteVersion)));
    return row;
  }

  async recordValidationSuiteHash(data: InsertValidationSuiteHash): Promise<ValidationSuiteHash> {
    const [row] = await db
      .insert(validationSuiteHashes)
      .values(data)
      .onConflictDoNothing({ target: [validationSuiteHashes.suiteId, validationSuiteHashes.suiteVersion] })
      .returning();
    if (row) return row;
    // Conflict — fetch the existing row.
    const existing = await this.getValidationSuiteHash(data.suiteId, data.suiteVersion);
    if (existing) return existing;
    throw new Error(`failed to record or fetch suite hash for ${data.suiteId}@${data.suiteVersion}`);
  }

  // ─── Task #966: Falsifiability records ────────────────────────────────
  async createFalsifiabilityRecord(
    data: InsertFalsifiabilityRecord,
  ): Promise<FalsifiabilityRecord | undefined> {
    const [row] = await db
      .insert(falsifiabilityRecords)
      .values(data)
      .onConflictDoNothing({ target: [falsifiabilityRecords.runId, falsifiabilityRecords.statementHash] })
      .returning();
    return row;
  }

  async findPendingFalsifiabilityRecords(
    now: Date,
    limit: number,
    unparseableGraceMs: number = 30 * 24 * 60 * 60 * 1000,
  ): Promise<FalsifiabilityRecord[]> {
    // Spec: a record is "ready for evaluation" when EITHER
    //   (a) evaluation_due_at IS NOT NULL AND evaluation_due_at <= now, OR
    //   (b) evaluation_due_at IS NULL AND created_at <= now - grace_window.
    // Both conditions are filtered at the SQL layer so the worker never
    // pulls (and re-pulls) young null-due rows that are not yet eligible —
    // that earlier behavior would have starved truly-due rows under the
    // batch limit. Ordering by created_at ASC ensures FIFO drain.
    const graceCutoff = new Date(now.getTime() - unparseableGraceMs);
    return db
      .select()
      .from(falsifiabilityRecords)
      .where(and(
        eq(falsifiabilityRecords.status, "PENDING"),
        or(
          and(
            isNotNull(falsifiabilityRecords.evaluationDueAt),
            lte(falsifiabilityRecords.evaluationDueAt, now),
          ),
          and(
            isNull(falsifiabilityRecords.evaluationDueAt),
            lte(falsifiabilityRecords.createdAt, graceCutoff),
          ),
        ),
      ))
      .orderBy(asc(falsifiabilityRecords.createdAt))
      .limit(limit);
  }

  async updateFalsifiabilityRecordStatus(
    id: number,
    status: FalsifiabilityRecordStatus,
    notes: string,
    evaluatedAt: Date,
  ): Promise<void> {
    await db
      .update(falsifiabilityRecords)
      .set({ status, evaluationNotes: notes, evaluatedAt })
      .where(and(
        eq(falsifiabilityRecords.id, id),
        eq(falsifiabilityRecords.status, "PENDING"),
      ));
  }

  async aggregateFalsifiabilityStats(): Promise<{
    totalTracked: number;
    pendingCount: number;
    heldCount: number;
    falsifiedCount: number;
    inconclusiveCount: number;
  }> {
    const rows = await db
      .select({
        status: falsifiabilityRecords.status,
        n: count(),
      })
      .from(falsifiabilityRecords)
      .groupBy(falsifiabilityRecords.status);
    const totals = { totalTracked: 0, pendingCount: 0, heldCount: 0, falsifiedCount: 0, inconclusiveCount: 0 };
    for (const r of rows) {
      const n = Number(r.n) || 0;
      totals.totalTracked += n;
      if (r.status === "PENDING") totals.pendingCount += n;
      else if (r.status === "HELD") totals.heldCount += n;
      else if (r.status === "FALSIFIED") totals.falsifiedCount += n;
      else if (r.status === "INCONCLUSIVE") totals.inconclusiveCount += n;
    }
    return totals;
  }

  async listFalsifiabilityRecordsByRun(runId: number): Promise<FalsifiabilityRecord[]> {
    return db
      .select()
      .from(falsifiabilityRecords)
      .where(eq(falsifiabilityRecords.runId, runId))
      .orderBy(asc(falsifiabilityRecords.createdAt));
  }

  // ── Task #967: Adaptive Decision Calibration ────────────────────────────
  async getDecisionCalibrationProfile(contextKey: string) {
    const rows = await db
      .select()
      .from(decisionCalibrationProfiles)
      .where(eq(decisionCalibrationProfiles.contextKey, contextKey))
      .limit(1);
    return rows[0];
  }

  async hasSufficientCalibrationData(contextKey: string, minSamples: number) {
    const rows = await db
      .select({ resolvedRuns: decisionCalibrationProfiles.resolvedRuns })
      .from(decisionCalibrationProfiles)
      .where(eq(decisionCalibrationProfiles.contextKey, contextKey))
      .limit(1);
    return (rows[0]?.resolvedRuns ?? 0) >= minSamples;
  }

  /**
   * Atomic, idempotent profile update. The ledger insert
   * (UNIQUE(falsifiability_record_id) + ON CONFLICT DO NOTHING) is the
   * gate: only the first writer for a given record id ever proceeds to
   * the profile upsert. All work happens inside a single transaction so
   * concurrent evaluator ticks cannot double-count or lose increments.
   */
  async applyResolvedFalsifiabilityToCalibration(
    falsifiabilityRecordId: number,
    contextKey: string,
    resolvedStatus: FalsifiabilityRecordStatus,
    computeNext: (
      prior: import("@shared/schema").DecisionCalibrationProfile | undefined,
    ) => import("@shared/schema").InsertDecisionCalibrationProfile,
  ) {
    return db.transaction(async (tx) => {
      // Gate: try to claim this record id. If somebody else already claimed
      // it (concurrent evaluator), the insert returns no rows and we bail.
      const claim = await tx
        .insert(decisionCalibrationProcessedResolutions)
        .values({
          falsifiabilityRecordId,
          contextKey,
          resolvedStatus,
        })
        .onConflictDoNothing({
          target: decisionCalibrationProcessedResolutions.falsifiabilityRecordId,
        })
        .returning();
      if (claim.length === 0) {
        return { applied: false as const };
      }
      // Read inside the same transaction so the increment is consistent.
      const priorRows = await tx
        .select()
        .from(decisionCalibrationProfiles)
        .where(eq(decisionCalibrationProfiles.contextKey, contextKey))
        .limit(1);
      const prior = priorRows[0];
      const data = computeNext(prior);
      const upserted = await tx
        .insert(decisionCalibrationProfiles)
        .values({ ...data, updatedAt: new Date() })
        .onConflictDoUpdate({
          target: decisionCalibrationProfiles.contextKey,
          set: {
            totalRuns: data.totalRuns,
            resolvedRuns: data.resolvedRuns,
            heldCount: data.heldCount,
            falsifiedCount: data.falsifiedCount,
            inconclusiveCount: data.inconclusiveCount,
            disagreementCount: data.disagreementCount,
            heldRate: data.heldRate,
            falsifiedRate: data.falsifiedRate,
            disagreementRate: data.disagreementRate,
            avgVerifiedRatio: data.avgVerifiedRatio,
            avgAssumptionsRatio: data.avgAssumptionsRatio,
            avgInferredRatio: data.avgInferredRatio,
            avgReversibilityClass: data.avgReversibilityClass,
            updatedAt: new Date(),
          },
        })
        .returning();
      return { applied: true as const, profile: upserted[0] };
    });
  }

  // ── Task #972: Persisted admin "Explain It" outputs ───────────────────────

  async getLatestExplanation(targetType: ExplanationTargetType, targetId: string): Promise<Explanation | undefined> {
    const rows = await db.select().from(explanations)
      .where(and(eq(explanations.targetType, targetType), eq(explanations.targetId, targetId)))
      .orderBy(desc(explanations.id))
      .limit(1);
    return rows[0];
  }

  async getActiveExplanationByHash(targetType: ExplanationTargetType, targetId: string, sourceHash: string): Promise<Explanation | undefined> {
    const rows = await db.select().from(explanations)
      .where(and(
        eq(explanations.targetType, targetType),
        eq(explanations.targetId, targetId),
        eq(explanations.sourceHash, sourceHash),
        or(eq(explanations.status, "ready"), eq(explanations.status, "regenerating")),
      ))
      .orderBy(desc(explanations.id))
      .limit(1);
    return rows[0];
  }

  async getExplanationById(id: number): Promise<Explanation | undefined> {
    const rows = await db.select().from(explanations).where(eq(explanations.id, id)).limit(1);
    return rows[0];
  }

  /**
   * Atomic claim. Inserts a new "regenerating" row guarded by the partial
   * unique index on (target_type, target_id, source_hash) WHERE status IN
   * ('ready','regenerating'). Returns the newly inserted row when this caller
   * won the race, or undefined when another caller already owns an active row
   * for the same (target, source_hash). Loser must call
   * getActiveExplanationByHash to read the winner's row.
   */
  async claimExplanationGeneration(input: {
    targetType: ExplanationTargetType;
    targetId: string;
    sourceHash: string;
    visibility?: ExplanationVisibility;
    generatedBy?: string | null;
    modelFingerprint?: string | null;
  }): Promise<Explanation | undefined> {
    const inserted = await db.insert(explanations).values({
      targetType: input.targetType,
      targetId: input.targetId,
      sourceHash: input.sourceHash,
      status: "regenerating" as ExplanationStatus,
      visibility: (input.visibility ?? "internal") as ExplanationVisibility,
      generatedBy: input.generatedBy ?? null,
      modelFingerprint: input.modelFingerprint ?? null,
      body: null,
    }).onConflictDoNothing().returning();
    return inserted[0];
  }

  async completeExplanationGeneration(id: number, body: string, format: string = "text"): Promise<Explanation> {
    const rows = await db.update(explanations).set({
      body,
      format,
      status: "ready" as ExplanationStatus,
      generatedAt: new Date(),
      errorMessage: null,
      updatedAt: new Date(),
    }).where(eq(explanations.id, id)).returning();
    return rows[0];
  }

  async failExplanationGeneration(id: number, errorMessage: string): Promise<void> {
    await db.update(explanations).set({
      status: "failed" as ExplanationStatus,
      errorMessage: errorMessage.slice(0, 1000),
      updatedAt: new Date(),
    }).where(eq(explanations.id, id));
  }

  /**
   * Mark all currently-active rows (ready/regenerating) for the target as
   * stale. Used when the operator explicitly regenerates or when the source
   * content materially changed and we want to invalidate the cache. Excluding
   * a specific id allows preserving a row the caller just inserted.
   */
  async markExplanationsStaleForTarget(targetType: ExplanationTargetType, targetId: string, exceptId?: number): Promise<number> {
    const baseCondition = and(
      eq(explanations.targetType, targetType),
      eq(explanations.targetId, targetId),
      or(eq(explanations.status, "ready"), eq(explanations.status, "regenerating")),
    );
    const whereClause = exceptId !== undefined
      ? and(baseCondition, ne(explanations.id, exceptId))
      : baseCondition;
    const rows = await db.update(explanations).set({
      status: "stale" as ExplanationStatus,
      updatedAt: new Date(),
    }).where(whereClause).returning({ id: explanations.id });
    return rows.length;
  }

  async setExplanationVisibility(id: number, visibility: ExplanationVisibility): Promise<Explanation | undefined> {
    const rows = await db.update(explanations).set({
      visibility,
      updatedAt: new Date(),
    }).where(eq(explanations.id, id)).returning();
    return rows[0];
  }

  /**
   * Public-safe latest explanation for a session. Returns the most recent
   * "ready" row marked visibility="public". Internal-only rows are never
   * returned by this method, so it is safe to call from public endpoints.
   */
  async getPublicExplanationForSession(sessionId: number): Promise<Explanation | undefined> {
    const rows = await db.select().from(explanations)
      .where(and(
        eq(explanations.targetType, "session"),
        eq(explanations.targetId, String(sessionId)),
        eq(explanations.status, "ready"),
        eq(explanations.visibility, "public"),
      ))
      .orderBy(desc(explanations.id))
      .limit(1);
    return rows[0];
  }

  // ── Patent Change Log ──

  async createPatentChangeLog(data: import("@shared/schema").InsertPatentChangeLog): Promise<import("@shared/schema").PatentChangeLog> {
    const { patentChangeLogs } = await import("@shared/schema");
    const [row] = await db.insert(patentChangeLogs).values(data).returning();
    return row;
  }

  async getPatentChangeLogs(): Promise<import("@shared/schema").PatentChangeLog[]> {
    const { patentChangeLogs } = await import("@shared/schema");
    return db.select().from(patentChangeLogs).orderBy(desc(patentChangeLogs.loggedAt));
  }

  async getPatentChangeLog(id: number): Promise<import("@shared/schema").PatentChangeLog | undefined> {
    const { patentChangeLogs } = await import("@shared/schema");
    const [row] = await db.select().from(patentChangeLogs).where(eq(patentChangeLogs.id, id));
    return row;
  }

  async updatePatentChangeLog(id: number, updates: Partial<import("@shared/schema").PatentChangeLog>): Promise<import("@shared/schema").PatentChangeLog> {
    const { patentChangeLogs } = await import("@shared/schema");
    const [row] = await db.update(patentChangeLogs).set(updates).where(eq(patentChangeLogs.id, id)).returning();
    return row;
  }

  async deletePatentChangeLog(id: number): Promise<void> {
    const { patentChangeLogs } = await import("@shared/schema");
    await db.delete(patentChangeLogs).where(eq(patentChangeLogs.id, id));
  }

  async getSessionGuidance(sessionId: number): Promise<SessionGuidance | null> {
    const [row] = await db.select().from(sessionGuidance)
      .where(eq(sessionGuidance.sessionId, sessionId))
      .limit(1);
    return row ?? null;
  }

  async upsertSessionGuidance(sessionId: number, data: Partial<InsertSessionGuidance>): Promise<void> {
    await db.insert(sessionGuidance)
      .values({ sessionId, ...data })
      .onConflictDoUpdate({
        target: sessionGuidance.sessionId,
        set: {
          guidanceWhatMattersMost: data.guidanceWhatMattersMost ?? null,
          guidancePrimaryTradeoff: data.guidancePrimaryTradeoff ?? null,
          guidanceFactsVsAssumptions: data.guidanceFactsVsAssumptions ?? null,
          guidanceWhatWouldChangeThis: data.guidanceWhatWouldChangeThis ?? null,
          guidanceIfYouDoNothing: data.guidanceIfYouDoNothing ?? null,
          guidanceSupports: data.guidanceSupports ?? null,
          generationError: data.generationError ?? null,
          generatedAt: new Date(),
        },
      });
  }

  async createPendingOrder(id: string, payload: PendingOrderPayload): Promise<void> {
    await db.insert(pendingPaymentOrders)
      .values({ id, payload })
      .onConflictDoUpdate({
        target: pendingPaymentOrders.id,
        set: { payload, createdAt: new Date() },
      });
  }

  async getPendingOrder(id: string): Promise<PendingOrderPayload | null> {
    const [row] = await db.select()
      .from(pendingPaymentOrders)
      .where(eq(pendingPaymentOrders.id, id))
      .limit(1);
    return row ? row.payload : null;
  }

  async deletePendingOrder(id: string): Promise<void> {
    await db.delete(pendingPaymentOrders).where(eq(pendingPaymentOrders.id, id));
  }

  async deleteExpiredPendingOrders(olderThanMs: number): Promise<void> {
    const cutoff = new Date(Date.now() - olderThanMs);
    await db.delete(pendingPaymentOrders).where(lt(pendingPaymentOrders.createdAt, cutoff));
  }

  // ── Post-Deploy Benchmark Runs ─────────────────────────────────────────────

  async createPostDeployBenchmarkRun(data: InsertPostDeployBenchmarkRun): Promise<PostDeployBenchmarkRun> {
    const [row] = await db.insert(postDeployBenchmarkRuns).values(data).returning();
    return row;
  }

  async getLatestPostDeployBenchmarkRun(): Promise<PostDeployBenchmarkRun | undefined> {
    const [row] = await db.select().from(postDeployBenchmarkRuns)
      .orderBy(desc(postDeployBenchmarkRuns.triggeredAt))
      .limit(1);
    return row;
  }

  async listPostDeployBenchmarkRuns(limit = 20): Promise<PostDeployBenchmarkRun[]> {
    return db.select().from(postDeployBenchmarkRuns)
      .orderBy(desc(postDeployBenchmarkRuns.triggeredAt))
      .limit(limit);
  }

  async updatePostDeployBenchmarkRun(id: number, updates: Partial<PostDeployBenchmarkRun>): Promise<PostDeployBenchmarkRun> {
    const { id: _id, createdAt: _c, ...safe } = updates as Record<string, unknown>;
    const [row] = await db.update(postDeployBenchmarkRuns)
      .set(safe as Partial<PostDeployBenchmarkRun>)
      .where(eq(postDeployBenchmarkRuns.id, id))
      .returning();
    return row;
  }

  async getPostDeployBenchmarkRunByCommitSha(commitSha: string): Promise<PostDeployBenchmarkRun | undefined> {
    const [row] = await db.select().from(postDeployBenchmarkRuns)
      .where(eq(postDeployBenchmarkRuns.commitSha, commitSha))
      .orderBy(desc(postDeployBenchmarkRuns.triggeredAt))
      .limit(1);
    return row;
  }

  // ── Shareable Certified Records ────────────────────────────────────────────

  async createSharedRecord(data: InsertSharedRecord): Promise<SharedRecord> {
    const [created] = await db.insert(sharedRecords).values(data).returning();
    return created;
  }

  async getSharedRecord(recordId: string): Promise<SharedRecord | undefined> {
    const [row] = await db.select().from(sharedRecords)
      .where(eq(sharedRecords.recordId, recordId))
      .limit(1);
    return row ?? undefined;
  }

  // ── Task #2359: Route execution generation fence ────────────────────────────

  async atomicIncrementRouteExecutionGeneration(sessionId: number): Promise<{ newGeneration: number }> {
    const result = await db.execute(sql`
      UPDATE sessions
      SET route_execution_generation = route_execution_generation + 1
      WHERE id = ${sessionId}
      RETURNING route_execution_generation
    `);
    if (!result.rows || result.rows.length === 0) {
      throw new Error(`[REGEN] atomicIncrementRouteExecutionGeneration: session ${sessionId} not found`);
    }
    const row = result.rows[0] as { route_execution_generation: number };
    return { newGeneration: row.route_execution_generation };
  }

  async getRouteExecutionGeneration(sessionId: number): Promise<number> {
    const result = await db.execute(sql`
      SELECT route_execution_generation FROM sessions WHERE id = ${sessionId}
    `);
    if (!result.rows || result.rows.length === 0) {
      throw new Error(`[REGEN] getRouteExecutionGeneration: session ${sessionId} not found`);
    }
    const row = result.rows[0] as { route_execution_generation: number };
    return row.route_execution_generation ?? 0;
  }

  async ensurePhasePrerequisiteProxy(params: {
    sessionId: number;
    phaseId: string;
    restartGeneration: number;
    substitutePhase: string;
  }): Promise<{ inserted: boolean }> {
    const { sessionId, phaseId, restartGeneration, substitutePhase } = params;

    // Idempotent insert into phase_prerequisite_proxies table.
    // ON CONFLICT DO NOTHING means a duplicate call returns 0 rows — inserted=false.
    const proxyResult = await db.execute(sql`
      INSERT INTO phase_prerequisite_proxies
        (session_id, action, route_execution_generation, prerequisite_phase_id, substitute_phase,
         execution_credit, coverage_credit, certification_credit)
      VALUES
        (${sessionId}, 'phase_skipped_pre_governor', ${restartGeneration}, ${phaseId}, ${substitutePhase},
         FALSE, FALSE, FALSE)
      ON CONFLICT ON CONSTRAINT phase_proxy_unique_per_generation DO NOTHING
      RETURNING id
    `);
    const inserted = (proxyResult.rows?.length ?? 0) > 0;

    // Mirror the proxy into audit_logs so the SATISFIED_PREREQ_ACTIONS scanner
    // in phase-controller.ts can see it without querying the proxy table.
    // Failure here is non-fatal: the proxy table row is the authoritative record.
    await db.insert(auditLogs).values({
      sessionId,
      action: "phase_skipped_pre_governor",
      details: {
        phaseId,
        reason: "ROUTE_AUTHORITY_REROUTE_CONCURRENT_IIFE: phase at index 0 substituted by concurrent IIFE execution of forbidden phase — prerequisite satisfied by proxy",
        substitutePhase,
        restartGeneration,
        executionCredit: false,
        coverageCredit: false,
        certificationCredit: false,
        prerequisiteSatisfied: true,
      },
    }).catch((auditErr: unknown) => {
      // Non-fatal: proxy table row is the authoritative record.
      // Emit a structured audit event so monitoring can detect persistent mirror failures.
      const errMsg = auditErr instanceof Error ? auditErr.message : String(auditErr);
      console.warn(
        `[SEQ-RAH1870] Session ${sessionId}: proxy audit_log mirror failed (non-fatal, proxy table is authoritative): ${errMsg}`,
      );
      db.insert(auditLogs).values({
        sessionId,
        action: "proxy_audit_insert_failed" as AuditLog["action"],
        details: {
          phaseId,
          substitutePhase,
          restartGeneration,
          error: errMsg,
          authoritative: "phase_prerequisite_proxies table row committed",
        },
      }).catch(() => { /* swallow double-failure — proxy row is still committed */ });
    });

    return { inserted };
  }

  async atomicIncrementGenerationAndUpdateRoute(
    sessionId: number,
    newRoute: string[],
    expectedGeneration?: number,
  ): Promise<{ newGeneration: number }> {
    return await db.transaction(async (tx) => {
      // Increment the generation counter and capture the new value.
      const genResult = await tx.execute(sql`
        UPDATE sessions
        SET route_execution_generation = route_execution_generation + 1,
            updated_at = NOW()
        WHERE id = ${sessionId}
          ${expectedGeneration === undefined
            ? sql``
            : sql`AND route_execution_generation = ${expectedGeneration}`}
        RETURNING route_execution_generation
      `);
      if (!genResult.rows || genResult.rows.length === 0) {
        throw new Error(
          expectedGeneration === undefined
            ? `[REGEN] atomicIncrementGenerationAndUpdateRoute: session ${sessionId} not found`
            : `[REGEN] atomicIncrementGenerationAndUpdateRoute: generation fence lost for session ${sessionId}`,
        );
      }
      // Update the phase route in the same transaction so both commits are atomic.
      await tx.update(sessions)
        .set({ phaseRoute: newRoute })
        .where(eq(sessions.id, sessionId));
      const row = genResult.rows[0] as { route_execution_generation: number };
      return { newGeneration: row.route_execution_generation };
    });
  }

  async checkRouteExecutionGeneration(sessionId: number, capturedGeneration: number): Promise<boolean> {
    const result = await db.execute(sql`
      SELECT route_execution_generation FROM sessions WHERE id = ${sessionId}
    `);
    if (!result.rows || result.rows.length === 0) {
      return false;
    }
    const row = result.rows[0] as { route_execution_generation: number };
    return (row.route_execution_generation ?? 0) === capturedGeneration;
  }

  async createAuditLogIfGenerationMatches(
    sessionId: number,
    capturedGeneration: number,
    log: Pick<AuditLog, "action"> & Partial<Omit<AuditLog, "id" | "createdAt" | "sessionId">>,
    includeFinalizationStatuses = false,
  ): Promise<{ written: boolean }> {
    // Single CTE-based INSERT that checks route_execution_generation in the same
    // SQL statement as the audit_logs insert, eliminating the TOCTOU window between
    // a separate checkRouteExecutionGeneration read and a subsequent createAuditLog.
    // If the generation no longer matches, the SELECT returns no rows and the INSERT
    // is skipped — RETURNING id is empty, so written=false is returned.
    const phaseExecId = log.phaseExecutionId ?? null;
    const outputVal = log.output ?? null;
    const promptVal = log.prompt ?? null;
    const detailsStr = log.details != null ? JSON.stringify(log.details) : null;
    const result = includeFinalizationStatuses
      ? await db.execute(sql`
          WITH gen_ok AS (
            SELECT id FROM sessions
            WHERE id = ${sessionId}
              AND route_execution_generation = ${capturedGeneration}
              AND status IN ('in_progress', 'running', 'synthesizing', 'finalizing')
            FOR SHARE
          )
          INSERT INTO audit_logs (session_id, action, phase_execution_id, output, prompt, details)
          SELECT
            ${sessionId},
            ${log.action},
            ${phaseExecId},
            ${outputVal},
            ${promptVal},
            ${detailsStr}::jsonb
          WHERE EXISTS (SELECT 1 FROM gen_ok)
          RETURNING id
        `)
      : await db.execute(sql`
      WITH gen_ok AS (
        SELECT id FROM sessions
        WHERE id = ${sessionId}
          AND route_execution_generation = ${capturedGeneration}
          AND status IN ('in_progress', 'running')
        FOR SHARE
      )
      INSERT INTO audit_logs (session_id, action, phase_execution_id, output, prompt, details)
      SELECT
        ${sessionId},
        ${log.action},
        ${phaseExecId},
        ${outputVal},
        ${promptVal},
        ${detailsStr}::jsonb
      WHERE EXISTS (SELECT 1 FROM gen_ok)
      RETURNING id
    `);
    return { written: (result.rows?.length ?? 0) > 0 };
  }

  async listSharedRecordsForSession(sessionId: number): Promise<SharedRecord[]> {
    return await db.select().from(sharedRecords)
      .where(eq(sharedRecords.sessionId, sessionId))
      .orderBy(desc(sharedRecords.createdAt));
  }

  async updateOrgAllowShareRecords(orgId: number, allow: boolean): Promise<void> {
    await db.update(organizations)
      .set({ allowShareCertifiedRecords: allow })
      .where(eq(organizations.id, orgId));
  }

  // ── Task #2392: Durable publication record store ───────────────────────────

  async createPublicationRecord(data: InsertPublicationRecord): Promise<PublicationRecord> {
    const result = await db.insert(publicationRecords).values(data).returning();
    return result[0];
  }

  async getActivePublicationRecord(sessionId: number): Promise<PublicationRecord | null> {
    const result = await db.select()
      .from(publicationRecords)
      .where(and(
        eq(publicationRecords.sessionId, sessionId),
        eq(publicationRecords.isActive, true),
      ))
      .limit(1);
    return result[0] ?? null;
  }

  async deactivatePublicationRecord(sessionId: number): Promise<void> {
    await db.update(publicationRecords)
      .set({ isActive: false })
      .where(and(
        eq(publicationRecords.sessionId, sessionId),
        eq(publicationRecords.isActive, true),
      ));
  }

  // ── Task #2468: Replay-safe PayPal capture persistence ────────────────────

  async createPaypalCaptureAttempt(data: InsertPaypalCaptureAttempt): Promise<PaypalCaptureAttempt | undefined> {
    const result = await db.insert(paypalCaptureAttempts)
      .values(data)
      .onConflictDoNothing()
      .returning();
    return result[0];
  }

  async updatePaypalCaptureAttempt(id: number, updates: Partial<PaypalCaptureAttempt>): Promise<PaypalCaptureAttempt> {
    const { id: _id, createdAt: _c, idempotencyKey: _ik, ...safe } = updates as Record<string, unknown>;
    const [row] = await db.update(paypalCaptureAttempts)
      .set({ ...(safe as Partial<PaypalCaptureAttempt>), updatedAt: new Date() })
      .where(eq(paypalCaptureAttempts.id, id))
      .returning();
    return row;
  }

  async getPaypalCaptureAttemptByIdempotencyKey(key: string): Promise<PaypalCaptureAttempt | undefined> {
    const [row] = await db.select()
      .from(paypalCaptureAttempts)
      .where(eq(paypalCaptureAttempts.idempotencyKey, key))
      .limit(1);
    return row;
  }

  async getRetryablePaypalCaptureAttempts(limit = 50): Promise<PaypalCaptureAttempt[]> {
    return db.select()
      .from(paypalCaptureAttempts)
      .where(and(
        eq(paypalCaptureAttempts.status, "failed_retryable"),
        lte(paypalCaptureAttempts.nextRetryAt, new Date()),
      ))
      .orderBy(asc(paypalCaptureAttempts.nextRetryAt))
      .limit(limit);
  }

  async getAdminPaypalCaptureAttempts(status?: string, limit = 200): Promise<PaypalCaptureAttempt[]> {
    const conditions = status ? [eq(paypalCaptureAttempts.status, status)] : [];
    return db.select()
      .from(paypalCaptureAttempts)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(paypalCaptureAttempts.createdAt))
      .limit(limit);
  }

  async countPaypalCaptureAttemptsByStatus(status: string): Promise<number> {
    const [row] = await db.select({ total: count() })
      .from(paypalCaptureAttempts)
      .where(eq(paypalCaptureAttempts.status, status));
    return row?.total ?? 0;
  }

  async quarantineUnverifiablePaypalCaptureAttempts(limit = 100): Promise<number> {
    const boundedLimit = Math.max(1, Math.min(1000, Math.trunc(limit)));
    const result = await db.execute(sql`
      WITH claimed AS (
        SELECT id
        FROM paypal_capture_attempts
        WHERE status IN ('pending', 'failed_retryable')
        ORDER BY id
        LIMIT ${boundedLimit}
        FOR UPDATE SKIP LOCKED
      )
      UPDATE paypal_capture_attempts p
      SET status = 'quarantined',
          next_retry_at = NULL,
          last_error_class = 'automatic_overage_capture_disabled_unverified_provenance',
          updated_at = CURRENT_TIMESTAMP
      FROM claimed
      WHERE p.id = claimed.id
        AND p.status IN ('pending', 'failed_retryable')
      RETURNING p.id
    `);
    return result.rows.length;
  }

  async resetPaypalCaptureAttemptToRetryable(id: number): Promise<PaypalCaptureAttempt> {
    const [existing] = await db.select().from(paypalCaptureAttempts).where(eq(paypalCaptureAttempts.id, id)).limit(1);
    if (!existing) throw new Error(`PaypalCaptureAttempt id=${id} not found`);
    throw new Error(
      `[OVERAGE_CAPTURE_DISABLED] Manual retry refused for capture attempt ${id} (status=${existing.status}); provider capture requires operator reconciliation.`,
    );
  }

  async deleteSessionSafely(sessionId: number, opts?: { preview?: boolean }): Promise<DeletionSummary> {
    const preview = opts?.preview ?? false;

    const countResult = await db.execute(sql`
      SELECT
        (SELECT COUNT(*)::int FROM phase_executions          WHERE session_id = ${sessionId}) AS phase_executions,
        (SELECT COUNT(*)::int FROM audit_logs                WHERE session_id = ${sessionId}) AS audit_logs,
        (SELECT COUNT(*)::int FROM feedback                  WHERE session_id = ${sessionId}) AS feedback,
        (SELECT COUNT(*)::int FROM symbol_extractions        WHERE session_id = ${sessionId}) AS symbol_extractions,
        (SELECT COUNT(*)::int FROM generated_assets          WHERE session_id = ${sessionId}) AS generated_assets,
        (SELECT COUNT(*)::int FROM output_bundles            WHERE session_id = ${sessionId}) AS output_bundles,
        (SELECT COUNT(*)::int FROM executive_summaries       WHERE session_id = ${sessionId}) AS executive_summaries,
        (SELECT COUNT(*)::int FROM behavioral_events         WHERE session_id = ${sessionId}) AS behavioral_events,
        (SELECT COUNT(*)::int FROM research_citations        WHERE session_id = ${sessionId}) AS research_citations,
        (SELECT COUNT(*)::int FROM behavioral_resonance_scores WHERE session_id = ${sessionId}) AS behavioral_resonance_scores,
        (SELECT COUNT(*)::int FROM evidence_items            WHERE session_id = ${sessionId}) AS evidence_items,
        (SELECT COUNT(*)::int FROM evidence_objects          WHERE session_id = ${sessionId}) AS evidence_objects,
        (SELECT COUNT(*)::int FROM evidence_claims           WHERE session_id = ${sessionId}) AS evidence_claims,
        (SELECT COUNT(*)::int FROM credibility_dimension_scores WHERE session_id = ${sessionId}) AS credibility_dimension_scores,
        (SELECT COUNT(*)::int FROM evidence_conflicts        WHERE session_id = ${sessionId}) AS evidence_conflicts,
        (SELECT COUNT(*)::int FROM claim_weight_adjustments  WHERE session_id = ${sessionId}) AS claim_weight_adjustments,
        (SELECT COUNT(*)::int FROM evidence_quarantine       WHERE session_id = ${sessionId}) AS evidence_quarantine,
        (SELECT COUNT(*)::int FROM broad_term_definitions    WHERE session_id = ${sessionId}) AS broad_term_definitions,
        (SELECT COUNT(*)::int FROM evidence_decision_outcomes WHERE session_id = ${sessionId}) AS evidence_decision_outcomes,
        (SELECT COUNT(*)::int FROM goal_validation_results   WHERE session_id = ${sessionId}) AS goal_validation_results,
        (SELECT COUNT(*)::int FROM session_snapshot_corrections WHERE session_id = ${sessionId}) AS session_snapshot_corrections,
        (SELECT COUNT(*)::int FROM auto_benchmark_cases      WHERE session_id = ${sessionId}) AS auto_benchmark_cases,
        (SELECT COUNT(*)::int FROM session_replay            WHERE session_id = ${sessionId}) AS session_replay,
        (SELECT COUNT(*)::int FROM runtime_attribution_records WHERE session_id = ${sessionId}) AS runtime_attribution_records,
        (SELECT COUNT(*)::int FROM synthesis_attempts        WHERE session_id = ${sessionId}) AS synthesis_attempts,
        (SELECT COUNT(*)::int FROM outcome_feedback          WHERE session_id = ${sessionId}) AS outcome_feedback,
        (SELECT COUNT(*)::int FROM session_guidance          WHERE session_id = ${sessionId}) AS session_guidance,
        (SELECT COUNT(*)::int FROM shared_records            WHERE session_id = ${sessionId}) AS shared_records,
        (SELECT COUNT(*)::int FROM session_receipts          WHERE session_id = ${sessionId}) AS session_receipts,
        (SELECT COUNT(*)::int FROM phase_prerequisite_proxies WHERE session_id = ${sessionId}) AS phase_prerequisite_proxies,
        (SELECT COUNT(*)::int FROM publication_records       WHERE session_id = ${sessionId}) AS publication_records,
        (SELECT COUNT(*)::int FROM pattern_evolution_log     WHERE session_id = ${sessionId}) AS pattern_evolution_log,
        (SELECT COUNT(*)::int FROM source_documents          WHERE session_id = ${sessionId}) AS source_documents,
        (SELECT COUNT(*)::int FROM run_hardening_logs        WHERE session_id = ${sessionId}) AS run_hardening_logs,
        (SELECT COUNT(*)::int FROM memory_entries            WHERE source_session_id = ${sessionId}) AS memory_entries,
        (SELECT COUNT(*)::int FROM adaptive_memory_entries   WHERE source_session_id = ${sessionId}) AS adaptive_memory_entries,
        (SELECT COUNT(*)::int FROM cross_run_patterns        WHERE first_seen_run_id = ${sessionId}) AS cross_run_patterns_first,
        (SELECT COUNT(*)::int FROM cross_run_patterns        WHERE latest_seen_run_id = ${sessionId}) AS cross_run_patterns_latest,
        (SELECT COUNT(*)::int FROM hardening_memory_entries  WHERE last_seen_session_id = ${sessionId}) AS hardening_memory_entries,
        (SELECT COUNT(*)::int FROM user_reports              WHERE session_id = ${sessionId}) AS user_reports,
        (SELECT COUNT(*)::int FROM nda_acceptance_events     WHERE session_id = ${sessionId}) AS nda_acceptance_events,
        (SELECT COUNT(*)::int FROM parse_runs                WHERE session_id = ${sessionId}) AS parse_runs,
        (SELECT COUNT(*)::int FROM benchmark_results         WHERE pipeline_session_id = ${sessionId}) AS benchmark_results,
        (SELECT COUNT(*)::int FROM evaluation_sets           WHERE source_session_id = ${sessionId}) AS evaluation_sets,
        (SELECT COUNT(*)::int FROM decision_proof_objects    WHERE session_id = ${sessionId}) AS decision_proof_objects,
        (SELECT COUNT(*)::int FROM enterprise_audit_entries  WHERE session_id = ${sessionId}) AS enterprise_audit_entries,
        (SELECT COUNT(*)::int FROM decision_certificates     WHERE session_id = ${sessionId}) AS decision_certificates,
        (SELECT COUNT(*)::int FROM falsifiability_records    WHERE run_id = ${sessionId}) AS falsifiability_records
    `);

    const row = (countResult.rows[0] ?? {}) as Record<string, number>;
    const counts: DeletionSummary["counts"] = {
      phaseExecutions:            row.phase_executions            ?? 0,
      auditLogs:                  row.audit_logs                  ?? 0,
      feedback:                   row.feedback                    ?? 0,
      symbolExtractions:          row.symbol_extractions          ?? 0,
      generatedAssets:            row.generated_assets            ?? 0,
      outputBundles:              row.output_bundles              ?? 0,
      executiveSummaries:         row.executive_summaries         ?? 0,
      behavioralEvents:           row.behavioral_events           ?? 0,
      researchCitations:          row.research_citations          ?? 0,
      behavioralResonanceScores:  row.behavioral_resonance_scores ?? 0,
      evidenceItems:              row.evidence_items              ?? 0,
      evidenceObjects:            row.evidence_objects            ?? 0,
      evidenceClaims:             row.evidence_claims             ?? 0,
      credibilityDimensionScores: row.credibility_dimension_scores ?? 0,
      evidenceConflicts:          row.evidence_conflicts          ?? 0,
      claimWeightAdjustments:     row.claim_weight_adjustments    ?? 0,
      evidenceQuarantine:         row.evidence_quarantine         ?? 0,
      broadTermDefinitions:       row.broad_term_definitions      ?? 0,
      evidenceDecisionOutcomes:   row.evidence_decision_outcomes  ?? 0,
      goalValidationResults:      row.goal_validation_results     ?? 0,
      sessionSnapshotCorrections: row.session_snapshot_corrections ?? 0,
      autoBenchmarkCases:         row.auto_benchmark_cases        ?? 0,
      sessionReplay:              row.session_replay              ?? 0,
      runtimeAttributionRecords:  row.runtime_attribution_records ?? 0,
      synthesisAttempts:          row.synthesis_attempts          ?? 0,
      outcomeFeedback:            row.outcome_feedback            ?? 0,
      sessionGuidance:            row.session_guidance            ?? 0,
      sharedRecords:              row.shared_records              ?? 0,
      sessionReceipts:            row.session_receipts            ?? 0,
      phasePrerequisiteProxies:   row.phase_prerequisite_proxies  ?? 0,
      publicationRecords:         row.publication_records         ?? 0,
      patternEvolutionLog:        row.pattern_evolution_log       ?? 0,
      sourceDocuments:            row.source_documents            ?? 0,
      runHardeningLogs:           row.run_hardening_logs          ?? 0,
      memoryEntries:              row.memory_entries              ?? 0,
      adaptiveMemoryEntries:      row.adaptive_memory_entries     ?? 0,
      crossRunPatternsFirst:      row.cross_run_patterns_first    ?? 0,
      crossRunPatternsLatest:     row.cross_run_patterns_latest   ?? 0,
      hardeningMemoryEntries:     row.hardening_memory_entries    ?? 0,
      userReports:                row.user_reports                ?? 0,
      ndaAcceptanceEvents:        row.nda_acceptance_events       ?? 0,
      parseRuns:                  row.parse_runs                  ?? 0,
      benchmarkResults:           row.benchmark_results           ?? 0,
      evaluationSets:             row.evaluation_sets             ?? 0,
      decisionProofObjects:       row.decision_proof_objects      ?? 0,
      enterpriseAuditEntries:     row.enterprise_audit_entries    ?? 0,
      decisionCertificates:       row.decision_certificates       ?? 0,
      falsifiabilityRecords:      row.falsifiability_records      ?? 0,
    };

    const restrictedBy: string[] = [];
    if (counts.decisionProofObjects   > 0) restrictedBy.push("decision_proof_objects");
    if (counts.enterpriseAuditEntries > 0) restrictedBy.push("enterprise_audit_entries");
    if (counts.decisionCertificates   > 0) restrictedBy.push("decision_certificates");
    if (counts.falsifiabilityRecords  > 0) restrictedBy.push("falsifiability_records");
    const previewFinancial = await db.execute(sql`
      SELECT 1
      WHERE EXISTS (
        SELECT 1 FROM parse_runs pr
        WHERE pr.session_id = ${sessionId}
          AND (
            EXISTS (SELECT 1 FROM credits_ledger cl WHERE cl.parse_run_id = pr.id)
            OR EXISTS (SELECT 1 FROM billing_events be WHERE be.parse_run_id = pr.id)
          )
      )
      OR EXISTS (
        SELECT 1 FROM audit_logs al
        WHERE al.session_id = ${sessionId} AND al.action = 'session_credit_refund_committed'
      )
      OR EXISTS (
        SELECT 1
        FROM sessions target
        JOIN public_run_debits prd ON (
          prd.claim_id = target.public_run_claim_id
          OR prd.session_id = target.id
          OR (
            target.comparison_group_id IS NOT NULL
            AND prd.comparison_group_id = target.comparison_group_id
          )
        )
        WHERE target.id = ${sessionId}
      )
    `);
    if (previewFinancial.rows.length > 0) restrictedBy.push("immutable_financial_authority");

    if (preview) {
      return {
        sessionId,
        preview: true,
        deleted: false,
        counts,
        ...(restrictedBy.length > 0 ? { restrictedBy } : {}),
      };
    }

    await db.transaction(async (tx) => {
      const lockedSession = await tx.execute(sql`
        SELECT id FROM sessions WHERE id = ${sessionId} FOR UPDATE
      `);
      if (lockedSession.rows.length !== 1) return;
      const financialRows = await tx.execute(sql`
        SELECT 1
        WHERE EXISTS (
          SELECT 1 FROM parse_runs pr
          WHERE pr.session_id = ${sessionId}
            AND (
              EXISTS (SELECT 1 FROM credits_ledger cl WHERE cl.parse_run_id = pr.id)
              OR EXISTS (SELECT 1 FROM billing_events be WHERE be.parse_run_id = pr.id)
            )
        )
        OR EXISTS (
          SELECT 1 FROM audit_logs al
          WHERE al.session_id = ${sessionId} AND al.action = 'session_credit_refund_committed'
        )
        OR EXISTS (
          SELECT 1
          FROM sessions target
          JOIN public_run_debits prd ON (
            prd.claim_id = target.public_run_claim_id
            OR prd.session_id = target.id
            OR (
              target.comparison_group_id IS NOT NULL
              AND prd.comparison_group_id = target.comparison_group_id
            )
          )
          WHERE target.id = ${sessionId}
        )
      `);
      if (financialRows.rows.length > 0) {
        throw Object.assign(
          new Error(`[SESSION_FINANCIAL_PURGE_FORBIDDEN] Session ${sessionId} has immutable financial authority.`),
          { code: "SESSION_FINANCIAL_PURGE_FORBIDDEN" },
        );
      }
      await tx.insert(auditLogs).values({
        sessionId,
        action: "session_deleted",
        details: { counts, restrictedBy } as Record<string, unknown>,
      });
      await tx.delete(sessions).where(eq(sessions.id, sessionId));
    });

    return {
      sessionId,
      preview: false,
      deleted: true,
      counts,
      ...(restrictedBy.length > 0 ? { restrictedBy } : {}),
    };
  }
}

export const storage = new DatabaseStorage();

// ── Task #1026 — observation-only state-write timing ──
// Wrap a small set of high-traffic per-session writers so the runtime
// attribution recorder can attribute wallclock spent inside serialized
// writes against the `sessions` row. Strictly observation-only:
//   - no behavioral change (always invokes the original method)
//   - no-op when RUNTIME_ATTRIBUTION_ENABLED is OFF
//   - errors in the recorder never propagate
function __wrapSessionWriter<
  K extends "updateSessionAdaptiveIntelligence"
    | "updateSessionSynthesizedOutput"
    | "updateSessionStandardOutput"
    | "updateSessionPublicationState"
    | "updateSessionFinalizationStatus"
    | "updateSessionArtifactDocument",
>(name: K): void {
  const orig = (storage[name] as unknown as (
    sessionId: number,
    ...rest: unknown[]
  ) => Promise<unknown>).bind(storage);
  (storage as unknown as Record<string, unknown>)[name] = async function (
    sessionId: number,
    ...rest: unknown[]
  ) {
    // Cheap gate FIRST. When the flag is OFF the wrapper is a single
    // boolean check + tail-call to the original — no Date.now(), no
    // try/finally bookkeeping, zero allocations beyond what the
    // original method already does. Uses the canonical featureFlags
    // accessor so `1`/`true`/`on`/`yes` all enable identically.
    if (!__ff.runtimeAttributionEnabled) {
      return orig(sessionId, ...rest);
    }
    const t0 = Date.now();
    try {
      return await orig(sessionId, ...rest);
    } finally {
      try {
        const mod = __recorderModule
          ?? (__recorderModule = await import("./lib/runtime/attribution-recorder"));
        if (mod && typeof mod.recordStateWrite === "function" && typeof sessionId === "number") {
          mod.recordStateWrite(sessionId, name, Date.now() - t0);
        }
      } catch (err: unknown) { console.warn('[STORAGE] recorder write failed (non-fatal):', err instanceof Error ? err.message : String(err)); }
    }
  };
}

// Cached dynamic import to avoid repeated module-resolution overhead
// when the flag is on. `null` until first hot-path access.
let __recorderModule: typeof import("./lib/runtime/attribution-recorder") | null = null;

[
  "updateSessionAdaptiveIntelligence",
  "updateSessionSynthesizedOutput",
  "updateSessionStandardOutput",
  "updateSessionPublicationState",
  "updateSessionFinalizationStatus",
  "updateSessionArtifactDocument",
].forEach((m) => __wrapSessionWriter(m as Parameters<typeof __wrapSessionWriter>[0]));
