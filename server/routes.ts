import type { Express } from "express";
import type { Server } from "http";
import cookieParser from "cookie-parser";
import { storage } from "./storage";
import {
  failSession,
  degradeSession,
  hardlockSession,
  markSessionCompleted,
} from "./lib/runtime/session-state-transitions";
import { renderOgCardSvg } from "./lib/share-og-tags";
import {
  verifyValidationBypass,
  readBypassHeader,
  computeValidationBypassToken,
  utcDay,
  type ValidationBypassResult,
} from "./lib/validation-bypass";
import type { CrossRunPattern, PhaseExecution, AuditLog, Session, InsertBenchmarkCase, BenchmarkCaseCategory, BenchmarkCaseVerdict, BenchmarkCaseConfidence, BenchmarkCaseProtocolStatus, BenchmarkCaseSourceType, InviteCode, Explanation as ExplanationRow, ExtractionMethod } from "@shared/schema";
import type { OutputBundle } from "@shared/canonical-types";
import * as pubContractModule from "@shared/publication-contract";
import * as governanceContractModule from "@shared/governance-contract";
import { sessions, auditLogs, crossRunPatterns, resonancePatterns, organizations, inviteCodes, userSessions, evidenceClaims, billingOrganizations, creditsLedger, phaseExecutions, sourceDocuments } from "@shared/schema";
import { db, startPoolHealthCheck, startPoolMetricsLogging } from "./db";
import { sql, eq, and, or, desc, asc, ilike, gte, lte, inArray } from "drizzle-orm";
import { api } from "@shared/routes";
import { ALL_PHASE_IDS, PHASE_NAME_MAP } from "@shared/constants";
import {
  getCanonicalFinalAnswer,
  getCanonicalFinalAnswerSource,
  getCanonicalPublicationState,
  hasV2TerminalOutcome,
  isLegacySessionFallback,
} from "@shared/v2-output-authority";

const PHASE_ID_CATEGORY_MAP: Record<string, string> = {
  phase_1: "READING", phase_2: "READING", phase_3: "READING", phase_4: "READING",
  phase_5: "ANALYSIS", phase_6: "ANALYSIS", phase_7: "ANALYSIS", phase_8: "ANALYSIS",
  phase_9: "ANALYSIS", phase_9b: "ANALYSIS", phase_10: "ANALYSIS",
  phase_11: "STRUCTURE", phase_12: "STRUCTURE", phase_13: "STRUCTURE",
  phase_14: "STRUCTURE", phase_15: "STRUCTURE", phase_15b: "STRUCTURE",
  phase_16: "REVIEW", phase_17: "REVIEW", phase_18: "REVIEW",
  phase_19: "REVIEW", phase_20: "REVIEW",
  phase_21: "QUALITY", phase_22: "QUALITY", phase_23: "QUALITY", phase_24: "QUALITY",
  psych_1: "PSYCH", psych_2: "PSYCH", psych_3: "PSYCH", psych_4: "PSYCH", psych_5: "PSYCH",
  psych_6: "PSYCH", psych_7: "PSYCH", psych_8: "PSYCH", psych_9: "PSYCH", psych_10: "PSYCH",
};
const CATEGORY_ORDER_SERVER = ["READING", "ANALYSIS", "STRUCTURE", "REVIEW", "QUALITY", "PSYCH"];
import { z } from "zod";
import { readFileSync } from "fs";
import { join } from "path";
import multer from "multer";
import { advanceSession } from "./lib/runtime/phase-controller";
import {
  isTerminalOutcomeV2Enabled,
  persistTerminalOutcome,
  buildFailureEnvelopeOutcome,
  resolveTerminalOutcome,
  projectTerminalOutcomeForView,
  publicationStateToValidationResult,
  publicationStateToStatus,
  publicationStateToDeliveryState,
  isTerminalOutcomePublicationState,
  mapColumnToCanonicalPublicationState,
  type TerminalOutcomePublicationState,
} from "./lib/runtime/terminal-outcome";
import { getConcurrencyStats, runWithPartialBatchReservation } from "./lib/runtime/concurrency-throttle";
import { classifyGhostInProgress } from "./lib/runtime/session-state-guards";
import { getHardWithholdState } from "./lib/runtime/hard-withhold-utils";
import { resolveFinalPublicAnswer as resolveFinalPublicAnswerV2, detectRefusal } from "./lib/runtime/final-answer-resolver";
import { extractInvariantStructure, getStructureBlocks, lockAllBlocks, scheduleCleanup, setInteractionSignal, getInteractionSignal } from "./lib/runtime/structure-stream";
import { getSynthesisProgress, lockSynthesisProgress, scheduleSynthesisProgressCleanup } from "./lib/runtime/synthesis-progress";
import { testTimingStore } from "./lib/runtime/test-mode-executor";
const activeAdminTestRuns = new Set<string>();
import { logSessionEvent, logTelemetryEvent } from "./lib/runtime/audit-logger";
import { detectSimulatedMemory } from "./lib/runtime/simulated-memory-detector";
import { seedEfRegistry } from "./lib/runtime/seed-ef-registry";
import { registerV1Routes, seedProtocolTiers, seedSubscriptionPlans, seedCreditPacks, buildProofChain } from "./v1-routes";
import { bindGate } from "./lib/background/lifecycle";
import { runStressTest, stressRunStore, DEFAULT_LIMITS } from "./lib/runtime/efdl-stress-test";
import { generateImageBuffer } from "./replit_integrations/image/client";
import { callModel, resolveAdminApiKey, getAdminIntegratedProviders, getDefaultModelForProvider, isRetryableProviderError, getCoalescerMetrics, resetCoalescerMetrics, getInFlightCount, isProviderCreditExhausted, getFailoverProviders } from "./lib/runtime/providers";
import { getProviderHealth } from "./lib/provider-health";
import { buildBaselineConfig } from "./lib/runtime/baseline-config";
import { hasPersistedV2TerminalOutcome } from "./lib/runtime/baseline-quarantine-bypass";
import { injectRetrospectiveFailure, precomputeInjectionSignatures, type FailureCode } from "./lib/runtime/failure-hardening-engine";
import { createHash, createHmac, randomUUID } from "crypto";
import { sanitizeProtocolOutput } from "./lib/output-sanitizer";
import { sanitizePublicOutput } from "@shared/sanitize-public-output";
import { sanitizeRouteProfile, sanitizeRecoveryReason, sanitizeSelfCorrectionReport, sanitizeSessionForPublic, sanitizePhaseId, sanitizeDisplayMode, sanitizeNarrationEntries } from "@shared/public-mappings";
import { buildNarrationEntries, recordRuntimeNarration } from "./lib/runtime/narration-builder";
import { adminCacheHeaders, publicErrorNormalization, publicResponseLeakGuard } from "./lib/admin-access-control/middleware";
import { getLastHealthResult, checkSchemaHealth } from "./lib/schema-health";
import { compressOutput, detectDisplayMode, isValidDisplayMode, type DisplayMode } from "./lib/runtime/output-compression-engine";
import { computeObjectiveScores } from "./objective-scoring";
import { isMetaInput, META_RESPONSE } from "./lib/runtime/meta-detector";
import { runSelfCorrection, logSelfCorrectionEvent, type SelfCorrectionResult } from "./lib/runtime/self-correction-engine";
import { runGoalValidation } from "./lib/runtime/goal-validation-engine";
import { retrieveMemoryForSession, writePostRunMemory } from "./lib/runtime/adaptive-memory-engine";
import { isDrainingMode, isSessionActive } from "./lib/runtime/session-tracker";
import { createActiveModeFromAI, shouldSkipPreExecutionTransforms, shouldSkipRouteAdaptation, shouldSkipInvariantStructure, shouldEnforceForbiddenFamilies, buildAuditEntry as buildInevitableModeAudit } from "./lib/runtime/inevitable-decision-mode";
import { isAtomicBypassCandidate, safeEvalArithmetic } from "./lib/arithmetic-bypass";
import { isLowDepthCandidate } from "./lib/low-depth-classifier";
import {
  type ComplexityTier,
  type RouteMutationLog,
  type CalibrationMetricKey,
  PROTECTED_CATEGORY_SIGNALS,
  PROTECTED_TYPE_IDS,
  PROTECTED_CATEGORY_IDS,
  EXPLICIT_DEEP_SIGNALS,
  isProtectedCategory,
  getProtectedCategoryFloor,
  ROUTE_PHASE_MAPPINGS,
  PUBLIC_ROUTE_LABELS,
  PUBLIC_ROUTE_PROFILE_LABELS,
  getPublicRouteLabel,
  getPublicProfileLabel,
  SCORING_PROFILES,
  ESCALATION_CONSTANTS,
  ESCALATION_SIGNALS,
  CALIBRATION_METRIC_KEYS,
  createInitialMutationLog,
  inferTierFromPhaseCount,
  buildAdminTelemetry,
  computeRouteAwareIntegrityScore,
  getRouteAwareCertificationLabel,
  getCertificationTier,
} from "./lib/route-governance";
import { runDepthCalibration, evaluateExpansionGate, evaluateFailSafeEscalation } from "./lib/depth-calibration";
import {
  classifyInput as governorClassifyInput,
  logClassificationTelemetry,
  logEscalation,
  buildEscalationEvent,
  checkRuntimeSufficiency,
  checkBudgetExceeded,
  classifyDecisionType,
  classifyPreSynthesisDecisionType,
  formatUnderdeterminedOutput,
  mapLegacyTier,
  preflightSufficiency as governorPreflightSufficiency,
  applyPreflightToTier,
  governorDetectRoute,
  governorAdaptRoute,
  governorValidateRoute,
  type GovernorTier,
  type EscalationEvent,
} from "./lib/runtime/execution-governor";
import { generateCertificate } from "./lib/certificate-generator";
import { generateProofCertificate } from "./lib/runtime/certificate-generator";
import { generateDecisionCertificate, verifyCertificateIntegrity, renderCertificateHtml, renderCertificateHtmlPublic } from "./lib/runtime/decision-certificate-generator";
import { sendCompletionNotification, sendRunCompletionEmail, sendRunStartEmail, sendStuckSessionNotification, sendClarificationTimeoutNotification, isEmailConfigured } from "./lib/email-service";
import { lookupIpIntelligence, getIpIntelligence } from "./lib/intelligence/ip-lookup";
import { aggregateBehavior } from "./lib/intelligence/behavioral-aggregator";
import { generateRiskAnalysis, saveUserProfile, getUserProfile } from "./lib/intelligence/risk-scorer";
import { runMultiPerspectiveAnalysis, getPerspectivePool, type PerspectiveAnalysisResult } from "./lib/runtime/perspective-engine";
import type { ProviderName } from "./lib/runtime/providers";
import { verifyWebhookSignature, isPaypalConfigured, verifyPaypalConfiguration, createOrder, captureOrder, checkPaypalHealth, validateCapturedAmount } from "./lib/paypal-service";
import { registerAuthRoutes, getAuthenticatedAccount, requireAdminAccount, checkIsAdmin, deleteAuthSession } from "./auth-routes";
import { serializeBundleForPublic, serializeSessionViewForPublic, serializeSessionStatusForPublic, serializeObjectiveScoresForPublic, serializeReportForPublic, serializeProofPayloadForPublic, serializeComparativeAnalysisForPublic, serializeAiSummaryForPublic } from "./lib/admin-access-control/public-serializers";
import { detectMultipleQuestions, MULTI_QUESTION_REJECTION_MESSAGE } from "./lib/system-boundary";
import { computeReportState, computeReportStateSnapshotFirst, extractReportStateFromSnapshot, deriveAnswerQuality, deriveVerdictLabel, deriveReportSummary, deriveCertificationDepth, normalizeOutputStatus, normalizeOutputStatusSnapshotFirst, type ReportStateFields } from "./lib/runtime/report-state";
import { assessDeliveryTier, coerceTerminalAssessment, type TerminalAssessment } from "../shared/delivery-tier";
import {
  derivePublicOutcomeForSession,
  deriveWithheldOutcomeForSession,
} from "./lib/runtime/output/derive-public-outcome";
import { publicOutcomeToExportBlock } from "@shared/public-outcome";
import { isCompletedForAssessment } from "./lib/runtime/terminal-assessment-helpers";
import { featureFlags as runtimeFeatureFlags } from "./lib/runtime/feature-flags";
import { hasRequiredPhaseDegradation, getRequiredFallenBackLayers, summarizeDegradationsForUser } from "./lib/runtime/phase-degradation-tracker";

import type { Request, Response } from "express";

// Task #972: Admin-facing serializer for persisted explanation rows. Includes
// metadata fields the UI needs to render visibility/regenerate controls but
// omits storage internals (createdAt vs updatedAt distinction etc).
export interface AdminExplanationMetaDTO {
  id: number;
  targetType: string;
  targetId: string;
  status: string;
  visibility: string;
  sourceHash: string;
  generatedAt: string | null;
  generatedBy: string | null;
  modelFingerprint: string | null;
  reused: boolean;
  regenerated: boolean;
  errorMessage: string | null;
}

export interface AdminExplanationDTO {
  explanation: string | null;
  meta: AdminExplanationMetaDTO;
}

function serializeExplanationForAdmin(resolution: { explanation: ExplanationRow; reused: boolean; regenerated: boolean }): AdminExplanationDTO {
  const r = resolution.explanation;
  return {
    explanation: r.body ?? null,
    meta: {
      id: r.id,
      targetType: r.targetType,
      targetId: r.targetId,
      status: r.status,
      visibility: r.visibility,
      sourceHash: r.sourceHash,
      generatedAt: r.generatedAt ? new Date(r.generatedAt).toISOString() : null,
      generatedBy: r.generatedBy ?? null,
      modelFingerprint: r.modelFingerprint ?? null,
      reused: resolution.reused,
      regenerated: resolution.regenerated,
      errorMessage: r.errorMessage ?? null,
    },
  };
}

// Minimal structural-corruption guard for synthesized output displayed to public users.
// Returns true when the content is safe to display, false when it appears corrupt or empty.
function isSynthesizedOutputSafeToDisplay(output: string | null | undefined): boolean {
  if (!output || typeof output !== "string") return false;
  const trimmed = output.trim();
  if (trimmed.length < 30) return false;
  if (/^(undefined|null|\[object Object\])$/i.test(trimmed)) return false;
  return true;
}

function logApiError(req: Request, err: unknown, label?: string): void {
  const tag = label ? `[API:${label}]` : "[API]";
  const method = req.method;
  const path = req.path;
  const msg = err instanceof Error ? err.message : String(err);
  console.error(`${tag} ${method} ${path} — ${msg}`);
}

interface SelfCorrectionAuditDetails {
  auto_corrected?: boolean;
  execution_path?: string;
  recovery_reason?: string | null;
  inferred_task_type?: { categoryId: string; typeId: string } | null;
  recoverability_score?: number | null;
  missing_elements?: string[];
  scaffold_generated?: boolean;
  scaffold_content?: string | null;
  original_input_preserved?: string | null;
  block_reason?: string | null;
}

// In-memory session store: standard AI output + input for proof hashing (fast access)
// Standard output is ALSO persisted to sessions.standardOutput so it survives server restarts.
const sessionStore = new Map<number, { output: string; loading: boolean; error?: string; baselineFailureReason?: "missing_key" | "transient" | "unknown"; input: string }>();

// ADMIN ACCESS CONTROL
// All admin-only routes must call requireAdminToken (or requireAdminAccount from auth-routes.ts)
// as the FIRST check in the handler. These functions verify account.role === "admin" server-side.
//
// ACCESS CONTROL AUDIT (Task #527):
//   - All routes in ROUTE_INVENTORY marked "admin-only" have been audited.
//   - FIXED: POST /api/sessions/:id/execute was missing requireAdminToken as its first guard.
//   - All other admin-only routes confirmed to call requireAdminToken or requireAdminAccount first.
//
// IMPORTANT: userSession.isAdmin is a session-level flag for UI display only (watermark suppression,
// invite label display, frontend feature flags). It NEVER grants access to admin API routes.
// Admin API access is exclusively gated by requireAdminToken / requireAdminAccount.
async function requireAdminToken(req: any, res: any): Promise<boolean> {
  const isAccountAdmin = await checkIsAdmin(req);
  if (isAccountAdmin) return true;

  res.status(404).end();
  return false;
}

async function checkAdminToken(req: any): Promise<boolean> {
  return await checkIsAdmin(req);
}

// Extract real client IP from request (handles Replit proxy)
function getClientIp(req: any): string {
  const forwarded = req.headers["x-forwarded-for"] as string | undefined;
  return forwarded?.split(",")[0]?.trim() || req.ip || "unknown";
}

/**
 * Task #1202 Phase A — set the standard `Retry-After` + `X-RateLimit-*`
 * headers on every 429 / 403 emitted from the public anti-abuse gate.
 * Frontend recovery UX (Phase B) consumes these headers; CLI clients can
 * also consume them today.
 *
 *   resetAt  = absolute time when the gate next allows traffic
 *   limit    = the cap (10 sessions / 3 hardlocks / etc.)
 *   remaining = max(0, limit - current)
 */
function setRateLimitHeaders(
  res: any,
  opts: { resetAt: Date | null; limit: number; remaining: number },
): void {
  res.setHeader("X-RateLimit-Limit", String(opts.limit));
  res.setHeader("X-RateLimit-Remaining", String(Math.max(0, opts.remaining)));
  // `resetAt = null` means "this restriction has no scheduled expiry" —
  // used for legacy `ip_bans` rows with `expires_at = NULL` (pre-#1202
  // permanent bans that must be cleared manually). For these we omit
  // `Retry-After` and `X-RateLimit-Reset` entirely rather than emit a
  // synthetic timestamp the gate would not actually honor; the frontend
  // (Phase B) treats the absence of those headers as "indefinite — no
  // automatic recovery", which matches the actual gate state.
  if (opts.resetAt === null) return;
  const nowMs = Date.now();
  const retryAfterSec = Math.max(0, Math.ceil((opts.resetAt.getTime() - nowMs) / 1000));
  res.setHeader("Retry-After", String(retryAfterSec));
  res.setHeader("X-RateLimit-Reset", String(Math.floor(opts.resetAt.getTime() / 1000)));
}

// Compute deterministic integrity score from execution results
function computeIntegrityScore(
  status: "running" | "completed" | "hardlocked",
  totalRetries: number,
  completedCount: number,
  routePhaseCount: number,
  externalConstraintRetries: number = 0,
  tier?: ComplexityTier,
  infrastructureRetries: number = 0
): number {
  if (tier) {
    return computeRouteAwareIntegrityScore(status, totalRetries, completedCount, routePhaseCount, externalConstraintRetries, tier, infrastructureRetries);
  }
  const totalPhases = routePhaseCount > 0 ? routePhaseCount : ALL_PHASE_IDS.length;
  if (status === "hardlocked") return 0;
  if (status === "running") return Math.floor((completedCount / totalPhases) * 70);
  const completionRatio = totalPhases > 0 ? completedCount / totalPhases : 0;
  const baseScore = Math.round(completionRatio * 100);
  const penalizedRetries = Math.max(0, totalRetries - externalConstraintRetries - infrastructureRetries);
  let retryPenalty = 0;
  if (penalizedRetries <= 0) retryPenalty = 0;
  else if (penalizedRetries === 1) retryPenalty = 6;
  else if (penalizedRetries === 2) retryPenalty = 12;
  else if (penalizedRetries <= 4) retryPenalty = 20;
  else retryPenalty = Math.min(30, penalizedRetries * 4);
  return Math.max(0, baseScore - retryPenalty);
}

// Build execution proof object from session data (no protocol internals exposed)
function buildProof(
  sessionId: number,
  providerName: string,
  status: "running" | "completed" | "hardlocked",
  totalRetries: number,
  completedPhases: number[],
  input: string,
  externalConstraintRetries: number = 0,
  routePhaseCount: number = ALL_PHASE_IDS.length,
  autoCorrected: boolean = false,
  tier?: ComplexityTier,
  phaseExecutionData?: Array<{ phaseId: string; updatedAt: Date; status: string; stepHash?: string | null; stepHashTimestamp?: string | null; phaseInputHash?: string | null; phaseOutputHash?: string | null; proofVersion?: number | null; providerUsed?: string | null }>,
  sessionVersions?: { protocolVersion?: string; executionVersion?: string },
  answerQuality?: "pass" | "provisional" | "fail",
  // Task #1049: when V2 is ON the proof's validationResult must agree with
  // the canonical publicationState. Callers pass `session.publicationState`
  // here so the proof block can derive validationResult from the V2 truth
  // instead of independently re-deriving it from tier/integrity/quality.
  publicationStateForV2?: string | null,
) {
  const integrityScore = computeIntegrityScore(status, totalRetries, completedPhases.length, routePhaseCount, externalConstraintRetries, tier);
  const inputHash = createHash("sha256").update(input || "").digest("hex").slice(0, 16);
  const execData = `${sessionId}:${completedPhases.join(",")}:${totalRetries}:${status}`;
  const executionHash = createHash("sha256").update(execData).digest("hex").slice(0, 16);
  const allRouteCompleted = status === "completed" && completedPhases.length >= routePhaseCount;

  let validationResult: string;
  // Task #1049: when TERMINAL_OUTCOME_V2 is ON and the caller supplied a
  // publicationState, derive validationResult from the canonical mapping.
  // This eliminates the legacy tier/integrity/quality multi-derivation drift
  // the master spec prohibits. publicationStateToValidationResult is the
  // single source for the V2 string vocabulary (pass | fail | …).
  const v2On = isTerminalOutcomeV2Enabled();
  if (v2On && publicationStateForV2) {
    const v2 = publicationStateToValidationResult(publicationStateForV2 as Parameters<typeof publicationStateToValidationResult>[0]);
    // Adapt the canonical V2 vocabulary into the legacy proof-string
    // vocabulary so existing UI labels still render. The mapping is 1:1 —
    // there is no independent re-derivation from tier/integrity/quality.
    if (v2 === "CERTIFIED") {
      validationResult = autoCorrected ? "Validated Analysis - AUTO-CORRECTED" : "Validated Analysis";
    } else if (v2 === "ADVISORY") {
      validationResult = "ADVISORY";
    } else if (v2 === "WITHHELD") {
      validationResult = "WITHHELD";
    } else {
      validationResult = "FAILED";
    }
  } else if (tier && (status === "completed" || status === "hardlocked")) {
    // Pass answerQuality to prevent "Validated" labels when quality fails at source
    validationResult = getRouteAwareCertificationLabel(tier, status, autoCorrected, integrityScore, answerQuality);
  } else if (allRouteCompleted) {
    // Truth rule: "Validated" must not appear when quality fails
    if (answerQuality === "fail" || integrityScore < 50) validationResult = "NEEDS REVIEW";
    else if (answerQuality === "provisional" || integrityScore < 75) validationResult = autoCorrected ? "PROVISIONAL - AUTO-CORRECTED" : "PROVISIONAL";
    else validationResult = autoCorrected ? "Validated Analysis - AUTO-CORRECTED" : "Validated Analysis";
  } else {
    validationResult = "BLOCKED";
  }

  const sProtocolVersion = sessionVersions?.protocolVersion || "1.1";
  const sExecutionVersion = sessionVersions?.executionVersion || "legacy";

  let hashChain: { chain: string[]; rootHash: string; steps: Array<{ phaseId: string; outputHash: string; timestamp: number; phaseInputHash?: string; phaseOutputHash?: string; proofVersion?: number | null; provider?: string }>; proofVersion: number } | undefined;
  if (phaseExecutionData && phaseExecutionData.length > 0) {
    const steps = phaseExecutionData.map(pe => ({
      phaseId: pe.phaseId,
      outputHash: pe.stepHash || createHash("sha256").update(`${pe.phaseId}:${pe.status}`).digest("hex"),
      timestamp: pe.stepHashTimestamp ? parseInt(pe.stepHashTimestamp, 10) : new Date(pe.updatedAt).getTime(),
      phaseInputHash: pe.phaseInputHash ?? undefined,
      phaseOutputHash: pe.phaseOutputHash ?? undefined,
      proofVersion: pe.proofVersion ?? undefined,
      provider: pe.providerUsed ?? undefined,
      protocolVersion: sProtocolVersion,
      executionVersion: sExecutionVersion,
    }));
    const { chain, rootHash, proofVersion } = buildProofChain(steps);
    hashChain = { chain, rootHash, steps, proofVersion };
  }

  return {
    runId: `RUN-${sessionId.toString().padStart(5, "0")}`,
    protocolVersion: "1.1",
    provider: providerName,
    retriesApplied: totalRetries,
    externalConstraintRetries,
    contentRetries: Math.max(0, totalRetries - externalConstraintRetries),
    hardlocks: status === "hardlocked" ? 1 : 0,
    integrityScore,
    inputHash,
    executionHash,
    phasesCompleted: completedPhases.length,
    phasesInRoute: routePhaseCount,
    validationResult,
    autoCorrected,
    ...(hashChain ? { hashChain } : {}),
    verifyUrl: "/v1/verify",
  };
}

// Load protocol definition from JSON files
function loadProtocolDefinition() {
  const phasesPath = join(process.cwd(), "protocol/generated/protocol.phases.json");
  const metadataPath = join(process.cwd(), "protocol/generated/protocol.metadata.json");
  const phasesData = JSON.parse(readFileSync(phasesPath, "utf-8"));
  const metadata = JSON.parse(readFileSync(metadataPath, "utf-8"));
  return {
    metadata,
    phases: phasesData.phases,
  };
}

// Auto-detect whether input is interpretive (art, dreams, poetry, creative) or factual
function detectInputContentType(input: string): "interpretive" | "factual" {
  const text = input.toLowerCase();
  const interpretiveMarkers = [
    "dream", "art", "poem", "poetry", "painting", "song", "lyric", "fiction",
    "story", "narrative", "metaphor", "symbol", "interpret", "meaning",
    "feeling", "emotion", "spiritual", "aesthetic", "creative", "imagine",
    "vision", "fantasy", "myth", "archetype", "surreal", "abstract",
    "artwork", "illustration", "canvas", "mural", "sculpture", "photograph",
    "image", "portrait", "landscape", "cinema", "film", "theater", "dance",
  ];
  const emotionalPhrases = [
    "i feel", "im feeling", "i'm feeling", "feeling hurt", "feeling lost",
    "my father", "my mother", "my parent", "my family", "my friend",
    "my relationship", "my marriage", "my divorce", "my breakup",
    "betrayed", "abandoned", "lonely", "scared", "depressed", "anxious",
    "grief", "estranged", "overwhelmed", "crying",
    "not spoken", "havent spoken", "haven't spoken",
    "dont know what to do", "don't know what to do",
    "keeps happening", "cant stop", "can't stop",
    "hurts me", "makes me sad", "makes me angry",
    "forgive him", "forgive her", "forgive them",
    "let him back", "let her back", "let them back",
    "chose his", "chose her", "broke my heart",
    "we broke up", "he left", "she left",
    "emotional", "therapy", "trauma", "healing",
  ];
  const philosophicalMarkers = [
    "philosophy", "philosophical", "epistemology", "ontology",
    "consciousness", "selfless", "altruism", "free will", "determinism",
    "plato", "aristotle", "kant", "nietzsche", "descartes",
    "postmodern", "metaphysics", "phenomenology", "existential",
    "is it possible to be", "what does it mean to", "meaning of life",
    "purpose of life", "nature of reality", "nature of truth",
    "truly selfless", "morally right", "morally wrong",
    "ethical dilemma", "moral dilemma",
  ];
  if (interpretiveMarkers.some(m => text.includes(m))) return "interpretive";
  if (emotionalPhrases.some(m => text.includes(m))) return "interpretive";
  if (philosophicalMarkers.some(m => text.includes(m))) return "interpretive";
  return "factual";
}

const MINIMAL_FALLBACK_PHASE_IDS = ["phase_1", "phase_2", "phase_3", "phase_4", "phase_5", "phase_6"];

const PHASE_DISPLAY_NUMBERS: Record<string, string> = {};
ALL_PHASE_IDS.forEach((id) => {
  if (id.startsWith("psych_")) {
    const num = id.replace("psych_", "");
    PHASE_DISPLAY_NUMBERS[id] = `P${num}`;
  } else {
    const suffix = id.replace("phase_", "");
    PHASE_DISPLAY_NUMBERS[id] = suffix;
  }
});

const activeSequentialLoops = new Set<number>();
const sessionAbortControllers = new Map<number, AbortController>();

const PHASE_TIMEOUT_MS = parseInt(process.env.PHASE_TIMEOUT_MS || "600000", 10);

interface PhaseTimeoutResult {
  success: false;
  sessionComplete: false;
  message: string;
  timedOut: true;
}

function deriveFinalizationFailureReason(reason: string | undefined): string {
  if (!reason) return "db_write_failed";
  if (reason.includes("synthesizedOutput") || reason.includes("NULL or empty")) return "synthesized_output_missing";
  if (reason.includes("status is") || reason.includes("status may have changed")) return "status_commit_failed";
  if (reason.includes("not found")) return "db_write_failed";
  return "db_write_failed";
}

async function gatedAtomicFinalize(sessionId: number, routeLength: number, finalPhaseRoute?: string[]): Promise<{ success: boolean; reason?: string }> {
  const safeLog = (action: string, details: Record<string, unknown>) =>
    storage.createAuditLog({ sessionId, action, details: { ...details, timestamp: Date.now() } })
      .catch((e: unknown) => console.warn(`[FINALIZATION] Session ${sessionId}: audit log write failed (${action}):`, (e instanceof Error ? e.message : String(e))));

  await safeLog("finalization_extraction_started", { routeLength });

  // Snapshot synthesized output presence before any DB writes so we can log the pre-write state.
  let synthPresent = false;
  let synthByteLength = 0;
  let gateResult: { finalStatus: string; outputStatus: string } | undefined;

  try {
    const preFinalizeSession = await storage.getSession(sessionId);
    const rawSynth = preFinalizeSession?.synthesizedOutput;
    synthPresent = !!(rawSynth && rawSynth.trim().length > 0);
    synthByteLength = rawSynth ? Buffer.byteLength(rawSynth, "utf8") : 0;

    try {
      const { computeFinalizationGate } = await import("./lib/runtime/finalization-gate");
      gateResult = await computeFinalizationGate(sessionId);
      console.log(`[FINALIZATION-GATE] Session ${sessionId}: Pre-finalize gate computed — finalStatus=${gateResult.finalStatus}, outputStatus=${gateResult.outputStatus}`);
    } catch (gateErr: unknown) {
      const gateErrMsg = gateErr instanceof Error ? gateErr.message : String(gateErr);
      console.warn(`[FINALIZATION-GATE] Session ${sessionId}: computeFinalizationGate failed (non-fatal):`, gateErrMsg);
      await safeLog("finalization_checkpoint_failed", { stage: "extraction", reason: "extraction_failed", error: gateErrMsg });
    }
  } catch (preReadErr: unknown) {
    const preReadErrMsg = preReadErr instanceof Error ? preReadErr.message : String(preReadErr);
    console.warn(`[FINALIZATION-GATE] Session ${sessionId}: Pre-read failed (non-fatal):`, preReadErrMsg);
    await safeLog("finalization_checkpoint_failed", { stage: "extraction", reason: "extraction_failed", error: preReadErrMsg });
  }

  await safeLog("finalization_extraction_result", { present: synthPresent, byteLength: synthByteLength });
  await safeLog("finalization_atomic_finalize_entered", {});
  await safeLog("finalization_db_write_attempted", {});

  // Helper: force session to "failed" terminal state. Throws if the status write cannot be committed.
  const forceTerminalFailed = async (stage: string, namedReason: string, errorMsg: string): Promise<void> => {
    try {
      await failSession(sessionId, routeLength, "Routes terminal write (route_failed)");
    } catch (statusWriteErr: unknown) {
      const statusWriteErrMsg = statusWriteErr instanceof Error ? statusWriteErr.message : String(statusWriteErr);
      await safeLog("finalization_checkpoint_failed", { stage: "recovery", reason: "status_commit_failed", error: statusWriteErrMsg });
      throw new Error(`[FINALIZATION-GATE] Session ${sessionId}: Cannot establish terminal state — ${stage} failed (${errorMsg}) and recovery status write also failed (${statusWriteErrMsg})`);
    }
    // Error message write is non-critical (status is committed); log failure but do not throw.
    try {
      await storage.updateSessionStandardError(sessionId, `${namedReason}: ${errorMsg}`);
    } catch (errMsgErr: unknown) {
      await safeLog("finalization_checkpoint_failed", { stage: "recovery", reason: "status_commit_failed", error: errMsgErr instanceof Error ? errMsgErr.message : String(errMsgErr) });
    }
  };

  let result: { success: boolean; reason?: string };
  try {
    result = await storage.atomicFinalizeSession(sessionId, routeLength, finalPhaseRoute);
  } catch (writeErr: unknown) {
    const writeErrMsg = writeErr instanceof Error ? writeErr.message : String(writeErr);
    console.error(`[FINALIZATION-GATE] Session ${sessionId}: atomicFinalizeSession threw:`, writeErrMsg);
    await safeLog("finalization_checkpoint_failed", { stage: "db_write", reason: "db_write_failed", error: writeErrMsg });
    await forceTerminalFailed("db_write", "db_write_failed", writeErrMsg);
    return { success: false, reason: writeErrMsg };
  }

  if (result.success) {
    // Terminal invariant on success path: must verify status === "completed" AND
    // non-empty synthesizedOutput. If we cannot confirm either, force "failed".
    let persistedByteLength = 0;
    let persistedSynth: string | null = null;
    let persistedStatus: string | null = null;

    try {
      const persistedSession = await storage.getSession(sessionId);
      persistedSynth = persistedSession?.synthesizedOutput ?? null;
      persistedByteLength = persistedSynth ? Buffer.byteLength(persistedSynth, "utf8") : 0;
      persistedStatus = persistedSession?.status ?? null;
    } catch (postReadErr: unknown) {
      const postReadErrMsg = postReadErr instanceof Error ? postReadErr.message : String(postReadErr);
      console.error(`[FINALIZATION-GATE] Session ${sessionId}: Post-write read failed — cannot verify terminal state, forcing failed:`, postReadErrMsg);
      await safeLog("finalization_db_write_result", { success: false, persistedByteLength: 0 });
      await safeLog("finalization_checkpoint_failed", { stage: "post_write_read", reason: "db_write_failed", error: postReadErrMsg });
      await forceTerminalFailed("post_write_read", "db_write_failed", `post-write read failed — ${postReadErrMsg}`);
      return { success: false, reason: postReadErrMsg };
    }

    // Verify synthesized output is present.
    if (!persistedSynth || persistedSynth.trim().length === 0) {
      console.error(`[FINALIZATION-GATE] Session ${sessionId}: atomicFinalizeSession succeeded but synthesizedOutput absent — forcing failed`);
      await safeLog("finalization_db_write_result", { success: false, persistedByteLength: 0 });
      await safeLog("finalization_checkpoint_failed", { stage: "db_write", reason: "synthesized_output_missing", error: "completed but synthesizedOutput absent after atomic write" });
      await forceTerminalFailed("db_write", "synthesized_output_missing", "completed but synthesizedOutput absent after atomic write");
      return { success: false, reason: "synthesized_output_missing" };
    }

    // Verify terminal status is "completed".
    if (persistedStatus !== "completed") {
      const anomalyMsg = `atomicFinalizeSession returned success but status is '${persistedStatus}' not 'completed'`;
      console.error(`[FINALIZATION-GATE] Session ${sessionId}: ${anomalyMsg} — forcing failed`);
      await safeLog("finalization_db_write_result", { success: false, persistedByteLength });
      await safeLog("finalization_checkpoint_failed", { stage: "db_write", reason: "status_commit_failed", error: anomalyMsg });
      await forceTerminalFailed("db_write", "status_commit_failed", anomalyMsg);
      return { success: false, reason: "status_commit_failed" };
    }

    await safeLog("finalization_db_write_result", { success: true, persistedByteLength });

    if (gateResult) {
      try {
        const { applyFinalizationGate } = await import("./lib/runtime/finalization-gate");
        await applyFinalizationGate(sessionId);
        console.log(`[FINALIZATION-GATE] Session ${sessionId}: Gate applied post-transition — finalStatus=${gateResult.finalStatus}, outputStatus=${gateResult.outputStatus}`);
      } catch (applyErr: unknown) {
        const applyErrMsg = applyErr instanceof Error ? applyErr.message : String(applyErr);
        console.warn(`[FINALIZATION-GATE] Session ${sessionId}: applyFinalizationGate failed (non-fatal to terminal state):`, applyErrMsg);
        await safeLog("finalization_checkpoint_failed", { stage: "apply_gate", reason: "status_commit_failed", error: applyErrMsg });
      }
    }

    await safeLog("finalization_completed_status_written", { sessionId, routeLength });
    return result;
  }

  // atomicFinalizeSession returned !success — enforce hard terminal invariant.
  // Acceptable post-boundary states: "completed" with synthesized output, or "failed".
  // Anything else (including "finalizing", "in_progress") must be forced to "failed".
  // If the invariant cannot be enforced (DB unavailable), throw so callers know terminal state is unconfirmed.
  const namedReason = deriveFinalizationFailureReason(result.reason);
  await safeLog("finalization_db_write_result", { success: false, persistedByteLength: 0 });
  try {
    const postFailSession = await storage.getSession(sessionId);
    const postStatus = postFailSession?.status;
    const postSynth = postFailSession?.synthesizedOutput;
    const isAcceptableCompleted = postStatus === "completed" && !!(postSynth && postSynth.trim().length > 0);
    const isAcceptableFailed = postStatus === "failed";
    if (!isAcceptableCompleted && !isAcceptableFailed) {
      console.error(`[FINALIZATION-GATE] Session ${sessionId}: Status '${postStatus}' is not a valid post-boundary terminal state — forcing failed (${namedReason})`);
      // forceTerminalFailed throws if the status write cannot be committed.
      await forceTerminalFailed("invariant_enforcement", namedReason, result.reason ?? "unknown");
    } else if (isAcceptableFailed && !postFailSession?.standardError) {
      // Already in "failed" terminal state — persist named reason if not already set.
      try {
        await storage.updateSessionStandardError(sessionId, `${namedReason}: ${result.reason ?? "unknown"}`);
      } catch (errMsgErr: unknown) {
        await safeLog("finalization_checkpoint_failed", { stage: "recovery", reason: "status_commit_failed", error: errMsgErr instanceof Error ? errMsgErr.message : String(errMsgErr) });
      }
    }
  } catch (statusErr: unknown) {
    const statusErrMsg = statusErr instanceof Error ? statusErr.message : String(statusErr);
    console.error(`[FINALIZATION-GATE] Session ${sessionId}: Failed to enforce terminal invariant:`, statusErrMsg);
    await safeLog("finalization_checkpoint_failed", { stage: "invariant_enforcement", reason: "status_commit_failed", error: statusErrMsg });
    // Cannot confirm terminal state — re-throw if this is a terminal-state guarantee error,
    // otherwise throw to prevent returning with unresolved state.
    throw new Error(`[FINALIZATION-GATE] Session ${sessionId}: Cannot establish terminal state — invariant enforcement failed: ${statusErrMsg}`);
  }

  await safeLog("finalization_checkpoint_failed", { stage: "db_write", reason: namedReason, error: result.reason ?? null });
  return result;
}

async function runSequentialLoop(
  sessionId: number,
  input: string,
  provider: string,
  resolvedApiKey: string | undefined,
  protocolDef: { id: number; name: string; version: string; definition: { phases: any[] } },
  inputContentType: "interpretive" | "factual" = "interpretive",
  notifyEmail?: string | null
): Promise<void> {
  if (activeSequentialLoops.has(sessionId)) {
    console.log(`[SEQ] Session ${sessionId} loop already active — skipping duplicate start`);
    return;
  }
  activeSequentialLoops.add(sessionId);
  const sessionAbort = new AbortController();
  sessionAbortControllers.set(sessionId, sessionAbort);

  const versionCheckSession = await storage.getSession(sessionId);
  const executionVersion = versionCheckSession?.executionVersion || "legacy";
  const isLegacy = !executionVersion || executionVersion === "legacy";
  console.log(`[SEQ] Starting sequential loop for session ${sessionId} (execution_version=${executionVersion}, mode=${isLegacy ? "legacy-sequential" : "governor-sequential"})`);

  // Task #1358 Step 8 — stamp primaryProvider at loop start so every
  // terminal session has provider observability fields in adaptiveIntelligence.
  // This is fire-and-forget: we never block phase execution on this write.
  const _providerForAI = provider || "openai";
  storage.updateSessionAdaptiveIntelligence(sessionId, {
    primaryProvider: _providerForAI,
    validatedProvider: _providerForAI,
    fallbackEligible: false,
    fallbackTriggered: false,
    fallbackAttemptCount: 0,
    fallbackOutcome: "not_triggered",
  }).catch((e: unknown) => console.warn(`[PROVIDER-FALLBACK] Failed to stamp primaryProvider for session ${sessionId}:`, (e instanceof Error ? e.message : String(e))));
  console.log(`[PROVIDER-FALLBACK] Session ${sessionId} primary: provider=${_providerForAI} fallbackEligible=false`);

  const session = await storage.getSession(sessionId);
  let routePhases = session?.phaseRoute ?? ALL_PHASE_IDS.slice();
  const sessionCreatedAt = session?.createdAt ? new Date(session.createdAt).getTime() : Date.now();
  const routeProfile = (session?.routeProfile as string) || "standard";
  const EXTENDED_ROUTE_PROFILES = new Set(["test_mode", "test_mode_full", "sequential_test"]);
  const SESSION_MAX_RUNTIME_MS = EXTENDED_ROUTE_PROFILES.has(routeProfile)
    ? 60 * 60 * 1000
    : 30 * 60 * 1000;
  // Task #1272 — per-session orchestration wall-clock cap.
  // Env-flag-gated (SESSION_WALLCLOCK_CAP_MS). Default: 8 minutes.
  // Fires BEFORE the legacy 30-min harness guard so long-running sessions
  // are terminated cleanly via the V2 chokepoint (withheld /
  // WITHHELD_ORCHESTRATION_TIMEOUT) rather than the raw markSessionFailed
  // path. Extended profiles (test_mode*) skip the cap entirely.
  const _rawWallclockCap = process.env.SESSION_WALLCLOCK_CAP_MS;
  const SESSION_WALLCLOCK_CAP_MS: number | null = EXTENDED_ROUTE_PROFILES.has(routeProfile)
    ? null // disabled for test/sequential profiles — they have 60-min harness
    : typeof _rawWallclockCap === "string" && /^\d+$/.test(_rawWallclockCap.trim())
      ? Math.max(1, parseInt(_rawWallclockCap.trim(), 10))
      : 8 * 60 * 1000; // 8-minute default

  const corePhaseIds = new Set(["phase_1","phase_2","phase_3","phase_4","phase_5","phase_6","phase_7","phase_8","phase_9","phase_9b","phase_10","phase_11","phase_12","phase_13","phase_14","phase_15","phase_15b","phase_16"]);
  const essentialCorePhaseIds = new Set(["phase_1","phase_2","phase_3","phase_4","phase_5","phase_6"]);
  const packagingPhaseIds = new Set(["phase_17","phase_18","phase_19","phase_20","phase_21","phase_22","phase_23","phase_24"]);
  const synthesisPhaseIds = new Set(["phase_23","phase_24"]);
  const completedPhaseIds = new Set<string>();

  const startIndex = session?.currentPhaseIndex ?? 0;

  const sessionAI = (session?.adaptiveIntelligence as Record<string, unknown>) || {};
  const persistedGovernorTier = sessionAI.governorTier as GovernorTier | undefined;
  let governorTier: GovernorTier = persistedGovernorTier ?? governorClassifyInput(input).tier;
  let governorLoopStartMs = Date.now();
  let governorModelCallCount = 0;
  const governorEscalationEvents: EscalationEvent[] = [];
  let governorRetries = 0;
  let governorValidationFailures = 0;
  let governorFinalDecisionType: "deterministic" | "conditional" | "underdetermined" | null = null;

  const timedOutPhases: string[] = [];

  try {
    let coreFailed = false;

    for (let i = startIndex; i < routePhases.length; i++) {
      const current = await storage.getSession(sessionId);
      if (!current || current.status === "hardlocked" || current.status === "hardlocked_reviewable" || current.status === "completed" || current.status === "failed" || current.status === "knowledge_gap" || current.status === "finalizing" || current.status === "degraded" || current.status === "completed_with_errors") {
        console.log(`[SEQ] Session ${sessionId} stopping at phase ${i} — status: ${current?.status}`);
        break;
      }

      const sessionElapsedMs = Date.now() - sessionCreatedAt;
      // Task #1272 — orchestration wall-clock cap (fires before the 30-min harness guard).
      if (SESSION_WALLCLOCK_CAP_MS !== null && sessionElapsedMs >= SESSION_WALLCLOCK_CAP_MS) {
        const capMinutes = Math.round(SESSION_WALLCLOCK_CAP_MS / 60000);
        console.error(
          `[SEQ-CAP] Session ${sessionId} exceeded orchestration wall-clock cap of ${capMinutes} minutes ` +
          `(elapsed: ${Math.round(sessionElapsedMs / 1000)}s) — terminating via V2 withheld path`,
        );
        await storage.createAuditLog({
          sessionId,
          action: "session_wallclock_cap_exceeded",
          details: {
            elapsedMs: sessionElapsedMs,
            capMs: SESSION_WALLCLOCK_CAP_MS,
            capMinutes,
            routeProfile,
            phaseIndex: i,
            completedPhases: [...completedPhaseIds],
          },
        });
        try {
          const { persistCanonicalTerminalState } = await import("./lib/runtime/finalization-gate");
          await persistCanonicalTerminalState(
            sessionId,
            current?.status ?? null,
            "failed",
            "withheld",
            {
              reason: "orchestration_timeout",
              publicationReasonCodeOverride: "WITHHELD_ORCHESTRATION_TIMEOUT",
            },
          );
        } catch (capErr) {
          console.error(`[SEQ-CAP] Session ${sessionId}: V2 withheld write failed (${(capErr as Error).message}) — falling back to markSessionFailedWithRetry`);
          await storage.markSessionFailedWithRetry(sessionId, i, `Session exceeded orchestration cap of ${capMinutes} minutes`);
        }
        await storage.restoreSessionCredits(sessionId);
        break;
      }
      if (sessionElapsedMs >= SESSION_MAX_RUNTIME_MS) {
        const maxMinutes = Math.round(SESSION_MAX_RUNTIME_MS / 60000);
        console.error(`[SEQ] Session ${sessionId} exceeded maximum runtime of ${maxMinutes} minutes (elapsed: ${Math.round(sessionElapsedMs / 1000)}s) — terminating`);
        await storage.createAuditLog({
          sessionId,
          action: "session_runtime_timeout",
          details: {
            elapsedMs: sessionElapsedMs,
            maxRuntimeMs: SESSION_MAX_RUNTIME_MS,
            maxMinutes,
            routeProfile,
            phaseIndex: i,
            completedPhases: [...completedPhaseIds],
          },
        });
        await storage.markSessionFailedWithRetry(sessionId, i, `Session exceeded maximum runtime of ${maxMinutes} minutes`);
        await storage.restoreSessionCredits(sessionId);
        break;
      }

      const currentPhaseId = routePhases[i];

      const loopAI = (current?.adaptiveIntelligence as Record<string, unknown>) || {};
      if (loopAI.isDecisionSession) {
        const { validateNoForbiddenPhaseFamily, logRouteAuthorityFailure, enforceDecisionRoute } = await import("./lib/runtime/decision-route-authority");
        const loopPhaseDef = protocolDef.definition.phases.find((p: any) => p.id === currentPhaseId);
        const familyCheck = validateNoForbiddenPhaseFamily(currentPhaseId, true, loopPhaseDef);
        if (!familyCheck.valid) {
          console.error(`[DECISION-ROUTE-AUTHORITY] Session ${sessionId}: ABORT — forbidden phase ${currentPhaseId} (family=${familyCheck.family}) in decision session. Rerouting and restarting loop.`);
          await logRouteAuthorityFailure(sessionId, currentPhaseId, familyCheck.family, "reroute_from_forbidden_family");
          const enforcement = enforceDecisionRoute(routePhases, protocolDef.definition.phases);
          routePhases = enforcement.enforcedPhaseIds;
          await storage.updateSessionPhaseRoute(sessionId, routePhases);
          await storage.createAuditLog({
            sessionId,
            action: "decision_route_reroute",
            details: {
              trigger: currentPhaseId,
              forbiddenFamily: familyCheck.family,
              removedPhases: enforcement.removedPhases,
              addedPhases: enforcement.addedPhases,
              newRoute: routePhases,
              routeAuthoritySource: "reroute_from_forbidden_family",
            },
          });
          await storage.updateSessionStatus(sessionId, "in_progress", 0);

          const clearedAccumulators: string[] = [];
          if (completedPhaseIds.size > 0) {
            const prevCompletedCount = completedPhaseIds.size;
            completedPhaseIds.clear();
            clearedAccumulators.push(`completedPhaseIds (${prevCompletedCount} entries cleared)`);
          } else {
            clearedAccumulators.push("completedPhaseIds (already empty)");
          }
          if (coreFailed) {
            coreFailed = false;
            clearedAccumulators.push("coreFailed (reset to false)");
          }
          if (timedOutPhases.length > 0) {
            const prevCount = timedOutPhases.length;
            timedOutPhases.length = 0;
            clearedAccumulators.push(`timedOutPhases (${prevCount} entries cleared)`);
          }
          if (governorModelCallCount > 0) {
            governorModelCallCount = 0;
            clearedAccumulators.push("governorModelCallCount (reset to 0)");
          }
          if (governorRetries > 0) {
            governorRetries = 0;
            clearedAccumulators.push("governorRetries (reset to 0)");
          }
          if (governorValidationFailures > 0) {
            governorValidationFailures = 0;
            clearedAccumulators.push("governorValidationFailures (reset to 0)");
          }
          if (governorEscalationEvents.length > 0) {
            const prevEscCount = governorEscalationEvents.length;
            governorEscalationEvents.length = 0;
            clearedAccumulators.push(`governorEscalationEvents (${prevEscCount} entries cleared)`);
          }
          if (governorFinalDecisionType !== null) {
            governorFinalDecisionType = null;
            clearedAccumulators.push("governorFinalDecisionType (reset to null)");
          }
          governorLoopStartMs = Date.now();
          clearedAccumulators.push("governorLoopStartMs (reset to current time)");

          governorTier = persistedGovernorTier ?? governorClassifyInput(input).tier;
          clearedAccumulators.push(`governorTier (reset to ${governorTier})`);

          try {
            await storage.updateSessionAdaptiveIntelligence(sessionId, {
              decisionState: null,
              progressiveStatePhases: [],
            });
            clearedAccumulators.push("progressiveDecisionState (cleared from DB)");
          } catch (dsResetErr: any) {
            console.error(`[SEQ] Session ${sessionId}: Failed to reset progressive decision state on reroute — aborting restart:`, dsResetErr?.message);
            clearedAccumulators.push("progressiveDecisionState (reset FAILED — aborting)");
            await storage.createAuditLog({
              sessionId,
              action: "decision_route_hard_restart_aborted",
              details: {
                reason: "progressive_state_reset_failed",
                error: dsResetErr?.message?.slice(0, 500),
                restartFromPhase: routePhases[0],
                previousPhase: currentPhaseId,
                clearedAccumulators,
              },
            });
            // ─── V2 GATE (Task #1048) ────────────────────────────────────
            if (isTerminalOutcomeV2Enabled()) {
              try {
                await persistTerminalOutcome(storage, buildFailureEnvelopeOutcome({
                  sessionId,
                  errorMessage: `Decision route hard restart aborted: progressive state reset failed — ${dsResetErr?.message || "unknown"}`,
                  errorClass: "DecisionRouteHardRestartAborted",
                }));
              } catch (e) {
                console.error(`[V2-MIDLOOP] Session ${sessionId}: V2 terminal write failed in reroute-abort branch:`, e);
                await failSession(sessionId, i, "Routes terminal write (route_failed)");
              }
            } else {
              await failSession(sessionId, i, "Routes terminal write (route_failed)");
            }
            await storage.updateSessionAdaptiveIntelligence(sessionId, {
              failureReasonCode: "constraint_extraction_failed",
              failureReasonHuman: `Decision route hard restart aborted: progressive state reset failed — ${dsResetErr?.message || "unknown"}`,
              triggeringPhase: currentPhaseId || `phase_${i}`,
            }).catch(() => {});
            break;
          }

          await storage.createAuditLog({
            sessionId,
            action: "decision_route_hard_restart",
            details: {
              reason: "forbidden_phase_encountered",
              restartFromPhase: routePhases[0],
              previousPhase: currentPhaseId,
              loopStateReset: true,
              clearedAccumulators,
            },
          });
          console.log(`[SEQ] Session ${sessionId}: Loop state reset on reroute — cleared: ${clearedAccumulators.join(", ")}`);
          i = -1;
          continue;
        }
      }

      const isPackaging = currentPhaseId ? packagingPhaseIds.has(currentPhaseId) : false;

      const isSynthesis = currentPhaseId ? synthesisPhaseIds.has(currentPhaseId) : false;
      if (isPackaging && coreFailed && !isSynthesis) {
        const remainingPhases = routePhases.slice(i);
        const allRemainingBlocked = remainingPhases.every(pid => {
          if (!pid) return false;
          return packagingPhaseIds.has(pid) && !synthesisPhaseIds.has(pid);
        });
        if (allRemainingBlocked) {
          console.log(`[SEQ] Session ${sessionId} all remaining phases are blocked packaging — terminating early at phase ${i}`);
          await storage.createAuditLog({
            sessionId,
            action: "phase_completion_signal",
            details: {
              phase: i + 1,
              phaseId: currentPhaseId,
              phaseName: currentPhaseId,
              pipeline: "packaging",
              status: "BLOCKED",
              started: Date.now(),
              finished: Date.now(),
              inputSize: input.length,
              outputSize: 0,
              dependenciesVerified: false,
              blockReason: "Core pipeline incomplete: all remaining packaging phases blocked, terminating early",
            },
          });
          break;
        }
        console.log(`[SEQ] Session ${sessionId} skipping packaging phase ${currentPhaseId} — core pipeline incomplete`);
        await storage.createAuditLog({
          sessionId,
          action: "phase_completion_signal",
          details: {
            phase: i + 1,
            phaseId: currentPhaseId,
            phaseName: currentPhaseId,
            pipeline: "packaging",
            status: "BLOCKED",
            started: Date.now(),
            finished: Date.now(),
            inputSize: input.length,
            outputSize: 0,
            dependenciesVerified: false,
            blockReason: "Core pipeline incomplete: packaging phase blocked",
          },
        });
        await storage.updateSessionStatus(sessionId, "in_progress", i + 1);
        continue;
      }

      if (sessionAbort.signal.aborted) {
        console.log(`[SEQ] Session ${sessionId} aborted before phase ${currentPhaseId}`);
        break;
      }

      storage.touchLastPhaseCompleted(sessionId).catch(err =>
        console.warn(`[SEQ] Failed to touch lastPhaseCompletedAt at phase start for session ${sessionId}:`, err)
      );

      const phaseAbort = new AbortController();
      let phaseTimedOut = false;
      const timeoutId = setTimeout(() => {
        phaseTimedOut = true;
        phaseAbort.abort();
      }, PHASE_TIMEOUT_MS);

      let advResult: Awaited<ReturnType<typeof advanceSession>> | PhaseTimeoutResult;
      const advancePromise = advanceSession(sessionId, protocolDef, input, provider, resolvedApiKey, inputContentType, undefined, undefined, phaseAbort.signal);
      try {
        advResult = await Promise.race([
          advancePromise,
          new Promise<PhaseTimeoutResult>((resolve) => {
            const onAbort = () => {
              resolve({
                success: false,
                sessionComplete: false,
                message: `Phase ${currentPhaseId} interrupted`,
                timedOut: true,
              });
            };
            if (phaseAbort.signal.aborted) {
              onAbort();
              return;
            }
            phaseAbort.signal.addEventListener("abort", onAbort, { once: true });
            if (!sessionAbort.signal.aborted) {
              sessionAbort.signal.addEventListener("abort", () => phaseAbort.abort(), { once: true });
            } else {
              phaseAbort.abort();
            }
          }),
        ]);
        clearTimeout(timeoutId);
      } catch (err) {
        clearTimeout(timeoutId);
        throw err;
      }

      if ("timedOut" in advResult && advResult.timedOut) {
        const ABANDON_GRACE_MS = 5_000;
        await Promise.race([
          advancePromise.catch(() => {}),
          new Promise<void>(resolve => setTimeout(resolve, ABANDON_GRACE_MS)),
        ]);
        advancePromise.catch((err) => {
          console.warn(`[SEQ] Session ${sessionId} abandoned phase ${currentPhaseId} resolved/rejected after timeout:`, err?.message ?? err);
        });

        const wasTimeout = phaseTimedOut;
        const reason = wasTimeout
          ? `Phase ${currentPhaseId} exceeded ${PHASE_TIMEOUT_MS / 1000}s timeout`
          : "Session aborted by admin or watchdog";
        const auditAction = wasTimeout ? "phase_timeout" : "session_aborted";

        console.error(`[SEQ] Session ${sessionId} phase ${currentPhaseId} interrupted — ${reason}`);

        await storage.createAuditLog({
          sessionId,
          action: auditAction,
          details: {
            phaseId: currentPhaseId,
            phaseIndex: i + 1,
            reason,
            timeoutMs: wasTimeout ? PHASE_TIMEOUT_MS : undefined,
            timestamp: Date.now(),
          },
        });

        const executions = await storage.getPhaseExecutions(sessionId);
        for (const exec of executions) {
          if (exec.status === "executing" || exec.status === "retrying" || exec.status === "running") {
            await storage.updatePhaseExecution(exec.id, "timed_out", exec.retries ?? 0);
            console.log(`[SEQ] Session ${sessionId}: Marked phase ${exec.phaseId} as timed_out (was ${exec.status})`);
          }
        }

        if (!wasTimeout) {
          const currentStatus = await storage.getSession(sessionId);
          if (currentStatus && currentStatus.status !== "failed") {
            await storage.markSessionFailedWithRetry(sessionId, i, `${reason} — session terminated (admin/watchdog abort)`);
            await storage.restoreSessionCredits(sessionId).catch(creditErr => console.error(`[SEQ] Failed to restore credits on abort for session ${sessionId}:`, creditErr));
            await storage.createAuditLog({
              sessionId,
              action: "session_failed_aborted",
              details: {
                reason: `${reason} — session terminated (admin/watchdog abort)`,
                phaseId: currentPhaseId,
                phaseIndex: i + 1,
                timestamp: Date.now(),
              },
            });

            const abortCompletedList = Array.from(completedPhaseIds);
            const lastAbortPhaseId = abortCompletedList.length > 0 ? abortCompletedList[abortCompletedList.length - 1] : null;
            await storage.updateSessionAdaptiveIntelligence(sessionId, {
              failureReasonCode: "session_aborted",
              failureReasonHuman: `${reason} — session terminated (admin/watchdog abort)`,
              triggeringPhase: currentPhaseId || `phase_${i}`,
              lastSuccessfulPhaseArtifact: lastAbortPhaseId ? {
                phaseId: lastAbortPhaseId,
                outputSnippet: `Completed ${completedPhaseIds.size} of ${routePhases.length} phases before abort`,
              } : null,
            }).catch(() => {});

            if (completedPhaseIds.size >= 3) {
              try {
                const abortSynthLogs = await storage.getAuditLogs(sessionId);
                const abortPhaseOutputs = abortSynthLogs
                  .filter(l => l.action === "phase_passed" && l.output)
                  .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
                  .map(l => ({ phaseId: l.details?.phaseId || "unknown", output: l.output || "" }));

                if (abortPhaseOutputs.length >= 3) {
                  const { synthesizeFinalAnswer } = await import("./lib/runtime/final-answer-synthesizer");
                  const abortInputLog = abortSynthLogs.find(l => l.action === "session_input");
                  const abortOriginalInput = abortInputLog?.prompt || input;
                  const abortRouteProfile = (currentStatus?.routeProfile as string) || "standard";

                  const partialResult = await synthesizeFinalAnswer({
                    originalUserInput: abortOriginalInput,
                    phaseOutputs: abortPhaseOutputs,
                    standardOutput: currentStatus?.standardOutput || "",
                    routeProfile: abortRouteProfile,
                    integrityScore: 0,
                    totalRetries: 0,
                    phaseCount: routePhases.length,
                    completionStatus: "failed",
                  });
                  if (partialResult?.synthesizedOutput) {
                    const partialWarning = `\n\n---\n⚠️ Note: This analysis was generated from partial results (${completedPhaseIds.size} of ${routePhases.length} phases completed). The session was interrupted by an abort.`;
                    await storage.updateSessionSynthesizedOutput(sessionId, partialResult.synthesizedOutput + partialWarning);
                    // ─── V2 GATE (Task #1048) ─────────────────────────────
                    if (isTerminalOutcomeV2Enabled()) {
                      try {
                        const partialOutcome = resolveTerminalOutcome({
                          sessionId,
                          userInput: abortOriginalInput || "",
                          standardOutput: currentStatus?.standardOutput || null,
                          synthesizedOutput: partialResult.synthesizedOutput + partialWarning,
                          routeFamily: ((currentStatus as Record<string, unknown> | null)?.routeFamily as string | null) ?? null,
                        });
                        const aligned = partialOutcome.publicationState === "advisory"
                          ? partialOutcome
                          : { ...partialOutcome, publicationState: "advisory" as TerminalOutcomePublicationState };
                        await persistTerminalOutcome(storage, aligned);
                      } catch (e) {
                        console.error(`[V2-MIDLOOP] Session ${sessionId}: V2 advisory write failed in abort branch:`, e);
                        await degradeSession(sessionId, i, "Routes terminal write (route_degraded)");
                      }
                    } else {
                      await degradeSession(sessionId, i, "Routes terminal write (route_degraded)");
                    }
                    console.log(`[SEQ] Session ${sessionId}: Partial synthesis on abort generated from ${completedPhaseIds.size} completed phases`);
                  }
                }
              } catch (synthErr) {
                console.error(`[SEQ] Session ${sessionId}: Failed to generate partial synthesis on abort:`, synthErr);
              }
            }
          }
          break;
        }

        if (currentPhaseId) {
          timedOutPhases.push(currentPhaseId);
        }

        const isCoreTimeout = currentPhaseId ? corePhaseIds.has(currentPhaseId) : false;

        await storage.createAuditLog({
          sessionId,
          action: isCoreTimeout ? "phase_timeout_session_failed" : "phase_timeout_skipped",
          details: {
            phaseId: currentPhaseId,
            phaseIndex: i + 1,
            reason: isCoreTimeout ? `${reason} — core phase timed out, session failed` : `${reason} — phase skipped, session continues`,
            isCore: isCoreTimeout,
            timestamp: Date.now(),
          },
        });

        if (isCoreTimeout) {
          console.log(`[SEQ] Session ${sessionId} core phase ${currentPhaseId} timed out — failing session immediately`);
          await storage.markSessionFailedWithRetry(sessionId, i, `Core phase ${currentPhaseId} timed out after ${PHASE_TIMEOUT_MS / 1000}s`);
          await storage.restoreSessionCredits(sessionId).catch(creditErr => console.error(`[SEQ] Failed to restore credits on timeout for session ${sessionId}:`, creditErr));

          const timeoutCompletedOutputs = Array.from(completedPhaseIds);
          const lastCompletedPhaseId = timeoutCompletedOutputs.length > 0 ? timeoutCompletedOutputs[timeoutCompletedOutputs.length - 1] : null;
          await storage.updateSessionAdaptiveIntelligence(sessionId, {
            failureReasonCode: "phase_timeout",
            failureReasonHuman: `Core phase ${currentPhaseId} timed out after ${PHASE_TIMEOUT_MS / 1000}s`,
            triggeringPhase: currentPhaseId || `phase_${i}`,
            lastSuccessfulPhaseArtifact: lastCompletedPhaseId ? {
              phaseId: lastCompletedPhaseId,
              outputSnippet: `Completed ${completedPhaseIds.size} of ${routePhases.length} phases before timeout`,
            } : null,
          }).catch(() => {});

          if (completedPhaseIds.size >= 3) {
            try {
              const timeoutSynthLogs = await storage.getAuditLogs(sessionId);
              const timeoutPhaseOutputs = timeoutSynthLogs
                .filter(l => l.action === "phase_passed" && l.output)
                .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
                .map(l => ({ phaseId: l.details?.phaseId || "unknown", output: l.output || "" }));

              if (timeoutPhaseOutputs.length >= 3) {
                const { synthesizeFinalAnswer } = await import("./lib/runtime/final-answer-synthesizer");
                const timeoutInputLog = timeoutSynthLogs.find(l => l.action === "session_input");
                const timeoutOriginalInput = timeoutInputLog?.prompt || input;
                const timeoutSession = await storage.getSession(sessionId);
                const timeoutRouteProfile = (timeoutSession?.routeProfile as string) || "standard";

                const partialResult = await synthesizeFinalAnswer({
                  originalUserInput: timeoutOriginalInput,
                  phaseOutputs: timeoutPhaseOutputs,
                  standardOutput: timeoutSession?.standardOutput || "",
                  routeProfile: timeoutRouteProfile,
                  integrityScore: 0,
                  totalRetries: 0,
                  phaseCount: routePhases.length,
                  completionStatus: "failed",
                });
                if (partialResult?.synthesizedOutput) {
                  const partialWarning = `\n\n---\n⚠️ Note: This analysis was generated from partial results (${completedPhaseIds.size} of ${routePhases.length} phases completed). The analysis was interrupted by a phase timeout.`;
                  await storage.updateSessionSynthesizedOutput(sessionId, partialResult.synthesizedOutput + partialWarning);
                  await degradeSession(sessionId, i, "Routes terminal write (route_degraded)");
                  console.log(`[SEQ] Session ${sessionId}: Partial synthesis on timeout generated from ${completedPhaseIds.size} completed phases`);
                }
              }
            } catch (synthErr) {
              console.error(`[SEQ] Session ${sessionId}: Failed to generate partial synthesis on timeout:`, synthErr);
            }
          }

          break;
        } else {
          console.log(`[SEQ] Session ${sessionId} non-core phase ${currentPhaseId} timed out — skipping and continuing`);
        }

        await storage.updateSessionStatus(sessionId, "in_progress", i + 1);
        continue;
      }

      if ("timedOut" in advResult) continue;
      const phaseResult = advResult;

      if (phaseResult.dependencyViolation) {
        console.log(`[SEQ] Session ${sessionId} dependency violation at phase ${i + 1}: ${phaseResult.message}`);
        await storage.updateSessionStatus(sessionId, "in_progress", i + 1);
        if (!isPackaging) {
          // Task #1280 — Core-phase prerequisite not met (e.g. phase_7 checked
          // before phase_6 audit log was visible due to a timing/ordering issue).
          // Continuing with `continue` causes every subsequent phase that depends
          // on this one to also be BLOCKED, cascading into hard_phase_gate_failed
          // with the session left stuck in `in_progress` until the watchdog fires.
          // Breaking here lets the loop end cleanly so finalization (hard-phase-gate
          // → Bug-C advisory rescue or proper failed terminal write) can run
          // immediately rather than after a 10-minute watchdog timeout.
          console.error(`[SEQ] Session ${sessionId}: Core phase ${currentPhaseId} blocked by unmet prerequisite — breaking loop to prevent cascade (prereq timing or ordering fault)`);
          break;
        }
        continue;
      }

      if (phaseResult.hardlocked) {
        break;
      }

      const callsUsed = phaseResult.governorSkipped ? 0 : (phaseResult.modelCallsConsumed ?? 1);
      governorModelCallCount += callsUsed;

      if (phaseResult.success && currentPhaseId) {
        completedPhaseIds.add(currentPhaseId);
        storage.touchLastPhaseCompleted(sessionId).catch(err =>
          console.warn(`[SEQ] Failed to touch lastPhaseCompletedAt for session ${sessionId}:`, err)
        );
      }

      if (!phaseResult.success && !phaseResult.sessionComplete) {
        if (currentPhaseId && essentialCorePhaseIds.has(currentPhaseId)) {
          coreFailed = true;
          governorValidationFailures++;
        }
      }

      if (phaseResult.success && currentPhaseId && i <= 3) {
        const currentSession = await storage.getSession(sessionId);
        const aiState = (currentSession?.adaptiveIntelligence as Record<string, unknown>) || {};
        const decisionState = aiState.decisionState as import("./lib/runtime/decision-state").DecisionState | undefined;
        const runtimeSuff = checkRuntimeSufficiency(sessionId, decisionState, governorTier, i);
        if (runtimeSuff.shouldEscalate && runtimeSuff.escalationTarget) {
          const escalation = buildEscalationEvent(sessionId, governorTier, runtimeSuff.escalationTarget, runtimeSuff.reason, i);
          governorEscalationEvents.push(escalation);
          governorTier = runtimeSuff.escalationTarget;
          logEscalation(sessionId, escalation).catch(err => console.error(`[GOVERNOR] Escalation log failed:`, err));
          await storage.createAuditLog({
            sessionId,
            action: "governor_escalation",
            details: {
              fromTier: escalation.fromTier,
              toTier: escalation.toTier,
              reason: escalation.reason,
              phaseIndex: i,
              sufficiencyScore: runtimeSuff.sufficiencyScore,
            },
          });
        }
      }

      const budgetLoopAI = (current?.adaptiveIntelligence as Record<string, unknown>) || {};
      const budgetDecisionExempt = !!budgetLoopAI.isDecisionSession;
      const budgetCheck = checkBudgetExceeded(governorTier, governorModelCallCount, Date.now() - governorLoopStartMs, routeProfile, { completedPhases: completedPhaseIds.size, totalPhases: routePhases.length }, { sessionId });
      if (budgetCheck.exceeded && !budgetDecisionExempt) {
        console.log(`[GOVERNOR] Session ${sessionId}: Execution budget exceeded — ${budgetCheck.reason}. Terminating execution loop.`);
        await storage.createAuditLog({
          sessionId,
          action: "governor_budget_exceeded",
          details: {
            tier: governorTier,
            callCount: governorModelCallCount,
            elapsedMs: Date.now() - governorLoopStartMs,
            reason: budgetCheck.reason,
            phaseIndex: i,
            action: "execution_terminated",
          },
        });
        break;
      } else if (budgetCheck.exceeded && budgetDecisionExempt) {
        console.log(`[GOVERNOR] Session ${sessionId}: Budget exceeded but decision session exempt — continuing to ensure decision output.`);
        await storage.createAuditLog({
          sessionId,
          action: "governor_budget_exempt_decision",
          details: { tier: governorTier, callCount: governorModelCallCount, reason: budgetCheck.reason, phaseIndex: i },
        });
      }

      if (phaseResult.success && phaseResult.result?.output && currentPhaseId) {
        const loopAIAdapt = (current?.adaptiveIntelligence as Record<string, unknown>) || {};
        const govAdapt = governorAdaptRoute(governorTier, currentPhaseId, phaseResult.result.output, routePhases, completedPhaseIds, undefined, { originalInput: input, isDecisionSession: !!loopAIAdapt.isDecisionSession, domainFamily: (loopAIAdapt.routeFamily as string | null) ?? null });
        if (govAdapt.preSkipRecords && govAdapt.preSkipRecords.length > 0) {
          try {
            const skipAI = (current?.adaptiveIntelligence as Record<string, unknown>) || {};
            const existingSkips = (skipAI.skipRecords as Array<Record<string, unknown>>) || [];
            await storage.updateSessionAdaptiveIntelligence(sessionId, {
              skipRecords: [...existingSkips, ...govAdapt.preSkipRecords],
            });
          } catch (err) {
            // Best-effort write — preserve original semantics (no rethrow)
            // but surface the failure so it is observable in logs/alerts
            // instead of being silently dropped.
            console.error(
              `[routes] updateSessionAdaptiveIntelligence skipRecords write failed sid=${sessionId}`,
              err,
            );
          }
        }
        if (govAdapt.adaptation.added.length > 0 || govAdapt.adaptation.removed.length > 0) {
          if (govAdapt.approved && govAdapt.newRoute) {
            routePhases = govAdapt.newRoute;
            await storage.updateSessionPhaseRoute(sessionId, routePhases);
            for (const reason of govAdapt.adaptation.reasons) {
              console.log(`[SEQ] Session ${sessionId} route adaptation: ${reason}`);
            }
            await storage.createAuditLog({
              sessionId,
              action: "route_adaptation",
              details: {
                trigger: currentPhaseId,
                added: govAdapt.adaptation.added,
                removed: govAdapt.adaptation.removed,
                reasons: govAdapt.adaptation.reasons,
                newRouteLength: routePhases.length,
                newRoute: routePhases,
                governorAuthority: govAdapt.authority,
                governorApproval: govAdapt.reason,
              },
            });
            // Task #601: emit route_contamination_summary audit event if any phases were blocked
            const contaminationBlockedReasons = govAdapt.adaptation.reasons.filter((r: string) => r.includes("[CONTAMINATION-BLOCKED]"));
            if (contaminationBlockedReasons.length > 0) {
              storage.createAuditLog({
                sessionId,
                action: "route_contamination_summary",
                details: {
                  trigger: currentPhaseId,
                  blockedCount: contaminationBlockedReasons.length,
                  blockedReasons: contaminationBlockedReasons,
                  domainFamily: (loopAIAdapt.routeFamily as string | null) ?? null,
                  routeCompatibility: "suppressed",
                },
              }).catch(() => {});
            }
          } else {
            console.log(`[GOVERNOR] Session ${sessionId}: Route adaptation REJECTED — ${govAdapt.reason}`);
            await storage.createAuditLog({
              sessionId,
              action: "route_adaptation_rejected",
              details: {
                trigger: currentPhaseId,
                proposedAdded: govAdapt.adaptation.added,
                proposedRemoved: govAdapt.adaptation.removed,
                governorAuthority: govAdapt.authority,
                rejectionReason: govAdapt.reason,
              },
            });
          }
        }
      }

      await new Promise<void>(resolve => setImmediate(resolve));
    }
    if (timedOutPhases.length > 0) {
      console.log(`[SEQ] Session ${sessionId} completed with ${timedOutPhases.length} timed-out phase(s): ${timedOutPhases.join(", ")}`);
      await storage.createAuditLog({
        sessionId,
        action: "session_phases_timed_out_summary",
        details: {
          timedOutPhases,
          timedOutCount: timedOutPhases.length,
          totalPhases: routePhases.length,
          completedPhases: Array.from(completedPhaseIds),
          timestamp: Date.now(),
        },
      });
    }

    const finalExecs = await storage.getPhaseExecutions(sessionId);
    for (const exec of finalExecs) {
      if (exec.status === "executing" || exec.status === "retrying" || exec.status === "running") {
        await storage.updatePhaseExecution(exec.id, "timed_out", exec.retries ?? 0);
        console.log(`[SEQ] Session ${sessionId}: Marked stuck phase ${exec.phaseId} as timed_out (was ${exec.status})`);
      }
    }

    const finalSession = await storage.getSession(sessionId);
    if (finalSession && finalSession.status === "in_progress") {
      if (coreFailed) {
        console.log(`[SEQ] Session ${sessionId} completed with core phase failures — marking as completed_with_errors`);
        await degradeSession(sessionId, routePhases.length, "Routes terminal write (route_degraded)");
      } else {
        await storage.updateSessionStatus(sessionId, "finalizing", routePhases.length);
      }
    }
    const allPhaseExecs = await storage.getPhaseExecutions(sessionId).catch(err => { console.error(`[SEQ] Failed to get phase executions for session ${sessionId}:`, err); return []; });
    const totalRetries = allPhaseExecs.reduce((sum: number, p: any) => sum + (p.retries ?? 0), 0);
    const efRows = await storage.getEmergentFunctions().catch(err => { console.error(`[SEQ] Failed to get emergent functions:`, err); return []; });
    const efCount = efRows.filter((e: any) => e.firstSeenSessionId === sessionId || e.lastSeenSessionId === sessionId).length;
    governorRetries = totalRetries;
    logTelemetryEvent(sessionId, {
      event: "run_completed",
      timestamp_ms: Date.now(),
      run_id: String(sessionId),
      module_id: "RUNNER",
      module_type: "runtime",
      attempt: 0,
      status: coreFailed ? "completed_with_errors" : "completed",
      retries: totalRetries,
      phase_count: allPhaseExecs.length,
      ef_count: efCount,
    }).catch(err => console.error(`[TELEMETRY] Failed to log run_completed for session ${sessionId}:`, err));

    const governorClassification = governorClassifyInput(input);
    logClassificationTelemetry(sessionId, {
      sessionId,
      assignedTier: governorTier,
      retriesTriggered: governorRetries,
      validationFailures: governorValidationFailures,
      escalationEvents: governorEscalationEvents,
      latencyMs: Date.now() - governorLoopStartMs,
      finalOutcome: coreFailed ? "completed_with_errors" : "completed",
      configVersion: governorClassification.configVersion,
      scores: governorClassification.scores,
      hardOverride: governorClassification.hardOverride,
      decisionType: governorFinalDecisionType,
    }).catch(err => console.error(`[GOVERNOR] Lifecycle telemetry failed for session ${sessionId}:`, err));

    console.log(`[SEQ] Session ${sessionId} loop completed (governor: tier=${governorTier}, calls=${governorModelCallCount}, escalations=${governorEscalationEvents.length}, elapsed=${Date.now() - governorLoopStartMs}ms)`);

    try {
      const csSession = await storage.getSession(sessionId);
      const csAI = (csSession?.adaptiveIntelligence as Record<string, unknown>) || {};
      let csState = csAI.decisionState as import("./lib/runtime/decision-state").DecisionState | undefined;

      if (!csState || !csState.sessionId) {
        const { createInitialDecisionState } = await import("./lib/runtime/decision-state");
        csState = createInitialDecisionState(sessionId, input, (csSession?.routeProfile as string) || "standard");
        console.log(`[SEQ-CONSTRAINT] Session ${sessionId}: Created initial DecisionState for constraint selection (no progressive DS found)`);
      }

      if (csState && !csState.constraintSelection) {
        const { runConstraintSelectionEngine, runPsychBoundaryGate, validateConstraintSelectionGate } = await import("./lib/runtime/constraint-selection-engine");

        const csLogs = await storage.getAuditLogs(sessionId);
        const csPhaseOutputs = csLogs
          .filter(l => l.action === "phase_passed" && l.output)
          .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
          .map(l => ({ phaseId: l.details?.phaseId || "unknown", output: l.output || "" }));

        const csCoreOutputs = csPhaseOutputs.filter(p => !p.phaseId.startsWith("psych_"));
        const csPsychOutputs = csPhaseOutputs.filter(p => p.phaseId.startsWith("psych_"));

        let updatedState = { ...csState };

        const selectionResult = await runConstraintSelectionEngine(
          sessionId,
          updatedState,
          csCoreOutputs,
          input,
        );

        updatedState = {
          ...updatedState,
          constraintSelection: selectionResult.constraintSelection,
        };

        if (selectionResult.constraintSelection.dominant) {
          updatedState.dominantConstraint = selectionResult.constraintSelection.dominant;
        }

        if (selectionResult.confidenceAdjustment !== null) {
          updatedState = {
            ...updatedState,
            stability: {
              ...updatedState.stability,
              confidenceScore: selectionResult.confidenceAdjustment,
            },
          };
        }

        console.log(`[SEQ-CONSTRAINT] Session ${sessionId}: Selection complete — dominant="${selectionResult.constraintSelection.dominant?.slice(0, 60)}", candidates=${selectionResult.constraintSelection.candidates.length}, rounds=${selectionResult.constraintSelection.eliminations.length}`);

        // Task #755: emit narration for constraint extraction outcome
        await recordRuntimeNarration(sessionId, {
          id: `constraint_extraction_${Date.now()}`,
          kind: "constraint_extraction",
          phase: null,
          summary: selectionResult.constraintSelection.dominant
            ? `Identified the dominant constraint guiding this decision.`
            : `Considered constraints but no single one dominated.`,
          detail: null,
          timestamp: new Date().toISOString(),
          evidence: selectionResult.constraintSelection.dominant
            ? [selectionResult.constraintSelection.dominant.slice(0, 120)]
            : null,
          count: selectionResult.constraintSelection.candidates.length,
        });

        if (csPsychOutputs.length > 0 && updatedState.constraintSelection && !updatedState.constraintSelection.reselectionTriggered) {
          const psychResult = await runPsychBoundaryGate(
            sessionId,
            updatedState,
            csPsychOutputs,
            csPhaseOutputs,
            input,
          );

          if (psychResult) {
            updatedState = {
              ...updatedState,
              constraintSelection: psychResult.constraintSelection,
            };
            if (psychResult.constraintSelection.dominant) {
              updatedState.dominantConstraint = psychResult.constraintSelection.dominant;
            }
            if (psychResult.confidenceAdjustment !== null) {
              updatedState = {
                ...updatedState,
                stability: {
                  ...updatedState.stability,
                  confidenceScore: psychResult.confidenceAdjustment,
                },
              };
            }
            console.log(`[SEQ-CONSTRAINT] Session ${sessionId}: Psych reselection — new dominant="${psychResult.constraintSelection.dominant?.slice(0, 60)}"`);
          }
        }

        let gateResult = validateConstraintSelectionGate(updatedState);
        if (!gateResult.valid) {
          console.warn(`[SEQ-CONSTRAINT] Session ${sessionId}: Validation gate FAILED — ${gateResult.errors.join("; ")} — retrying`);
          try {
            const seqGateGlobalCount = updatedState.constraintSelection?.selectionTrace?.globalRecomputeCount || 0;
            if (seqGateGlobalCount >= 2) {
              console.error(`[SEQ-CONSTRAINT] Session ${sessionId}: Global recompute cap (2) already reached at gate retry — skipping`);
            } else {
              const newSeqGateGlobalCount = seqGateGlobalCount + 1;
              const retryResult = await runConstraintSelectionEngine(
                sessionId,
                updatedState,
                [...csCoreOutputs, ...csPsychOutputs],
                input,
              );
              if (retryResult.constraintSelection.selectionTrace) {
                retryResult.constraintSelection.selectionTrace.globalRecomputeCount = newSeqGateGlobalCount;
              }
              updatedState = {
                ...updatedState,
                constraintSelection: retryResult.constraintSelection,
              };
              if (retryResult.constraintSelection.dominant) {
                updatedState.dominantConstraint = retryResult.constraintSelection.dominant;
              }
              gateResult = validateConstraintSelectionGate(updatedState);
            }
          } catch (retryErr: any) {
            console.error(`[SEQ-CONSTRAINT] Session ${sessionId}: Retry failed:`, retryErr?.message);
          }
        }

        await storage.updateSessionAdaptiveIntelligence(sessionId, {
          decisionState: updatedState,
        });

        console.log(`[SEQ-CONSTRAINT] Session ${sessionId}: Constraint selection persisted (gate=${gateResult.valid ? "PASSED" : "FAILED"})`);
      } else if (csState?.constraintSelection) {
        console.log(`[SEQ-CONSTRAINT] Session ${sessionId}: Constraint selection already exists — skipping`);
      }
    } catch (csErr: any) {
      console.error(`[SEQ-CONSTRAINT] Session ${sessionId}: Constraint selection engine error:`, csErr?.message ?? String(csErr));
      await storage.createAuditLog({ sessionId, action: "seq_constraint_selection_failed", details: { error: (csErr?.message ?? String(csErr)).slice(0, 500) } }).catch((e: unknown) => console.warn(`[SEQ] Audit log write failed for session ${sessionId}:`, (e instanceof Error ? e.message : String(e))));
    }

    const finalSess = await storage.getSession(sessionId);
    const finalStatus = finalSess?.status || "completed";

    if (finalStatus === "finalizing" || finalStatus === "completed" || finalStatus === "completed_with_errors") {
      try {
        try {
          const { runEmergenceDetection } = await import("./lib/runtime/emergence-detector");
          await runEmergenceDetection(sessionId);
          await storage.createAuditLog({ sessionId, action: "analysis_pipeline_completed", details: { engine: "emergence_detection", trigger: "sequencer_completion" } });
        } catch (err: any) {
          console.error(`[SEQ] Emergence detection error for session ${sessionId}:`, err);
          await storage.createAuditLog({ sessionId, action: "emergence_detection_failed", details: { error: err?.message ?? String(err), trigger: "sequencer_completion" } }).catch(logErr => console.error(`[SEQ] Failed to log emergence_detection_failed for session ${sessionId}:`, logErr));
        }
        try {
          const { runCrossRunPatternDetection } = await import("./lib/runtime/cross-run-pattern-engine");
          await runCrossRunPatternDetection(sessionId);
          await storage.createAuditLog({ sessionId, action: "analysis_pipeline_completed", details: { engine: "cross_run_pattern_detection", trigger: "sequencer_completion" } });
        } catch (err: any) {
          console.error(`[SEQ] Cross-run pattern detection error for session ${sessionId}:`, err);
          await storage.createAuditLog({ sessionId, action: "cross_run_pattern_detection_failed", details: { error: err?.message ?? String(err), trigger: "sequencer_completion" } }).catch(logErr => console.error(`[SEQ] Failed to log cross_run_pattern_detection_failed for session ${sessionId}:`, logErr));
        }
        try {
          const { postRunPatternExtraction } = await import("./lib/runtime/resonance-pattern-registry");
          await postRunPatternExtraction(sessionId);
          await storage.createAuditLog({ sessionId, action: "analysis_pipeline_completed", details: { engine: "resonance_pattern_extraction", trigger: "sequencer_completion" } });
        } catch (err: any) {
          console.error(`[SEQ] Resonance pattern extraction error for session ${sessionId}:`, err);
          await storage.createAuditLog({ sessionId, action: "resonance_pattern_extraction_failed", details: { error: err?.message ?? String(err), trigger: "sequencer_completion" } }).catch(logErr => console.error(`[SEQ] Failed to log resonance_pattern_extraction_failed for session ${sessionId}:`, logErr));
        }
        try {
          const memSession = await storage.getSession(sessionId);
          if (memSession?.inviteCodeId && memSession?.userSessionId) {
            const memUserSess = await storage.getUserSessionById(memSession.userSessionId);
            if (memUserSess?.memoryEnabled) {
              const { extractMemoryEntries } = await import("./lib/memory-gate");
              await extractMemoryEntries(sessionId, memSession.inviteCodeId);
              await storage.createAuditLog({ sessionId, action: "memory_entries_extracted", details: { inviteCodeId: memSession.inviteCodeId, trigger: "sequencer_completion" } });
            }
          }
        } catch (err: any) {
          console.error(`[SEQ] Memory extraction error for session ${sessionId}:`, err);
        }
        console.log(`[SEQ] Analysis pipeline completed for session ${sessionId}`);
      } catch (e) {
        console.error(`[SEQ] Analysis pipeline error for session ${sessionId}:`, e);
      } finally {
        const terminalStatuses = ["finalizing", "completed", "completed_with_errors"];
        if (terminalStatuses.includes(finalStatus)) {
          if (finalStatus === "finalizing") {
            try {
              // Invariant check: completedCount must not exceed routePhaseCount at finalization.
              // Atomically persist the final adapted route alongside the completed status
              // so sessions.phaseRoute is always the canonical source for routePhaseCount.
              const finalizeResult = await gatedAtomicFinalize(sessionId, routePhases.length, routePhases);
              if (!finalizeResult.success) {
                const isSynthesisMissing = finalizeResult.reason?.includes("synthesizedOutput") || finalizeResult.reason?.includes("NULL or empty");
                if (isSynthesisMissing) {
                  console.error(`[SYNTH-GUARD] Session ${sessionId}: Atomic finalization failed — ${finalizeResult.reason}. Session transitioned to failed by guard.`);
                  await storage.createAuditLog({
                    sessionId,
                    action: "synthesis_output_guard_failed",
                    details: { trigger: "finalizing_to_completed", reason: finalizeResult.reason },
                  }).catch((e: unknown) => console.warn(`[SYNTH-GUARD] Audit log write failed for session ${sessionId}:`, (e instanceof Error ? e.message : String(e))));
                } else {
                  console.log(`[SYNTH-GUARD] Session ${sessionId}: Atomic finalization returned !success (benign): ${finalizeResult.reason}`);
                }
              }
            } catch (err) {
              console.error(`[SEQ] Failed atomic finalization for session ${sessionId}:`, err);
            }
          }
        }
      }
    }

    try {
      const gateCheckSession = await storage.getSession(sessionId);
      if (gateCheckSession && (gateCheckSession.status === "completed" || gateCheckSession.status === "completed_with_errors")) {
        if (gateCheckSession.synthesizedOutput && gateCheckSession.routeProfile === "decision") {
          try {
            const { evaluateDecisionAlignment } = await import("./lib/runtime/decision-alignment-gate");
            const alignLogs = await storage.getAuditLogs(sessionId, 200);
            const phaseOutputsForAlignment = alignLogs
              .filter(l => l.action === "phase_passed" && l.output)
              .map(l => l.output as string);
            const alignResult = evaluateDecisionAlignment(
              gateCheckSession.synthesizedOutput,
              phaseOutputsForAlignment,
              (gateCheckSession as Record<string, unknown>).userInput as string || "",
              "decision"
            );
            if (!alignResult.aligned) {
              console.warn(`[ALIGNMENT-GATE] Session ${sessionId}: ${alignResult.unsupportedClaims.length} unsupported claims, score=${alignResult.alignmentScore.toFixed(2)}, verdict=${alignResult.alignmentVerdict}`);
              await storage.createAuditLog({
                sessionId,
                action: "decision_alignment_check",
                details: {
                  aligned: alignResult.aligned,
                  score: alignResult.alignmentScore,
                  unsupportedClaims: alignResult.unsupportedClaims,
                  alignmentVerdict: alignResult.alignmentVerdict,
                },
              });
              if (alignResult.alignmentVerdict === "degraded" || alignResult.alignmentVerdict === "failed") {
                // V1-only alignment downgrade; V2 re-derives at the gate.
                const { legacyTerminalWriteShouldBypass: _bypass1631 } =
                  await import("./lib/runtime/terminal-outcome/feature-flag");
                const { legacyWriteFinalizationStatusColumns: _legacyFin1631 } =
                  await import("./lib/runtime/terminal-outcome/legacy-fallback");
                if (!_bypass1631()) {
                  await _legacyFin1631(
                    sessionId,
                    alignResult.alignmentVerdict === "failed" ? "alignment_failure" : "completed_degraded",
                    alignResult.alignmentVerdict,
                    `Decision alignment score: ${alignResult.alignmentScore.toFixed(2)}. ${alignResult.unsupportedClaims.length} unsupported claims.`
                  );
                }
              }
            }
          } catch (alignErr) {
            console.error(`[ALIGNMENT-GATE] Session ${sessionId}: check failed:`, alignErr);
          }
        }
        // Bounded baseline wait — before finalizing, give the baseline up to 30s to
        // complete. If it does not complete in time, stamp baseline_timeout_at_finalization
        // and mark the baseline as timed_out so downstream readers have a clean status.
        try {
          const preFinSession = await storage.getSession(sessionId);
          const baselineInFlight = preFinSession?.baselineStatus === "running"
            || preFinSession?.baselineStatus === "pending"
            || preFinSession?.baselineStatus === "retrying";
          if (baselineInFlight) {
            const BASELINE_FINALIZATION_TIMEOUT_MS = 30_000;
            const BASELINE_POLL_INTERVAL_MS = 1_000;
            const bfWaitStart = Date.now();
            let bfTimedOut = false;
            while (Date.now() - bfWaitStart < BASELINE_FINALIZATION_TIMEOUT_MS) {
              await new Promise<void>(resolve => setTimeout(resolve, BASELINE_POLL_INTERVAL_MS));
              const polled = await storage.getSession(sessionId);
              const stillRunning = polled?.baselineStatus === "running"
                || polled?.baselineStatus === "pending"
                || polled?.baselineStatus === "retrying";
              if (!stillRunning) break;
              if (Date.now() - bfWaitStart >= BASELINE_FINALIZATION_TIMEOUT_MS) {
                bfTimedOut = true;
                break;
              }
            }
            if (bfTimedOut) {
              const bfElapsed = Date.now() - bfWaitStart;
              const bfCompletedAt = new Date();
              await storage.setBaselineStatus(sessionId, "timed_out", {
                lastError: `Baseline did not complete within ${BASELINE_FINALIZATION_TIMEOUT_MS / 1000}s of session finalization`,
                errorCode: "baseline_timeout_at_finalization",
                completedAt: bfCompletedAt,
              });
              await storage.createAuditLog({
                sessionId,
                action: "baseline_timeout_at_finalization",
                details: { waitMs: bfElapsed, baselineStatusAtTimeout: "running", completedAt: bfCompletedAt.toISOString() },
              });
              console.warn(`[FINALIZATION] Session ${sessionId}: baseline timed out after ${bfElapsed}ms — stamped baseline_timeout_at_finalization`);
            }
          }
        } catch (bfWaitErr: unknown) {
          console.warn(`[FINALIZATION] Session ${sessionId}: baseline finalization wait failed (non-fatal):`, bfWaitErr instanceof Error ? bfWaitErr.message : String(bfWaitErr));
        }

        const { applyFinalizationGate } = await import("./lib/runtime/finalization-gate");
        const gateResult = await applyFinalizationGate(sessionId);
        console.log(`[FINALIZATION-GATE] Session ${sessionId}: Gate applied in sequential loop — finalStatus=${gateResult.finalStatus}, outputStatus=${gateResult.outputStatus}`);
      }
    } catch (fgErr: unknown) {
      const fgMsg = fgErr instanceof Error ? fgErr.message : String(fgErr);
      console.error(`[FINALIZATION-GATE] Session ${sessionId}: Failed in sequential loop:`, fgMsg);
    }

    try {
      const verifySession = await storage.getSession(sessionId);
      if (verifySession && (verifySession.status === "completed" || verifySession.status === "completed_with_errors") && !verifySession.verificationId) {
        const vid = createHash("sha256")
          .update(`verify:${verifySession.id}:${verifySession.createdAt.toISOString()}`)
          .digest("hex")
          .substring(0, 32);
        await storage.setSessionVerificationId(sessionId, vid);
      }
    } catch (vidErr: any) {
      console.error(`[SEQ] Failed to generate verification ID for session ${sessionId}:`, vidErr);
    }

    try {
      const proofSession = await storage.getSession(sessionId);
      if (proofSession && (proofSession.status === "completed" || proofSession.status === "completed_with_errors")) {
        const proofPhaseExecs = await storage.getPhaseExecutions(sessionId).catch(() => []);
        const proofLogs = await storage.getAuditLogs(sessionId);
        const proofInputLog = proofLogs.find(l => l.action === "session_input");
        const proofInput = proofInputLog?.prompt || input;
        const proofDecision = proofSession.standardOutput ? proofSession.standardOutput.slice(0, 500) : proofSession.status;
        const proofExecutionPath = proofPhaseExecs.map(p => p.phaseId);
        const proofConstraints: Record<string, string> = {};
        const constraintLog = proofLogs.find(l => l.action === "route_adaptation" || l.action === "route_selected");
        if (constraintLog?.details && typeof constraintLog.details === "object") {
          const cd = constraintLog.details as Record<string, unknown>;
          if (cd.reasons && Array.isArray(cd.reasons)) {
            (cd.reasons as string[]).forEach((r, i) => { proofConstraints[`constraint_${i}`] = r; });
          }
        }
        const proofRisk = (proofSession.status as string) === "hardlocked" ? "HIGH" : proofSession.status === "completed_with_errors" ? "MEDIUM" : "LOW";
        const proofConfidence = computeIntegrityScore(
          proofSession.status as "running" | "completed" | "hardlocked",
          proofPhaseExecs.reduce((s, p) => s + (p.retries ?? 0), 0),
          proofPhaseExecs.filter(p => p.status === "passed").length,
          routePhases.length,
          0
        );
        const proofModelParams: Record<string, unknown> = {};
        proofPhaseExecs.forEach(p => {
          if (p.providerUsed) proofModelParams[p.phaseId] = { provider: p.providerUsed };
        });
        const { generateDecisionProof } = await import("./lib/runtime/proof/decision-proof");
        const decisionProof = generateDecisionProof({
          sessionId,
          input: proofInput,
          decision: proofDecision,
          primaryRisk: proofRisk,
          reasoning: proofLogs.filter(l => l.action === "phase_passed").map(l => l.output || "").join("\n"),
          constraints: proofConstraints,
          confidence: proofConfidence,
          executionPath: proofExecutionPath,
          modelParameters: proofModelParams,
          decisionState: {
            status: proofSession.status,
            phasesCompleted: proofPhaseExecs.filter(p => p.status === "passed").length,
            totalPhases: routePhases.length,
            routeProfile: proofSession.routeProfile,
          },
          protocolVersion: proofSession.protocolVersion || "1.1",
          executionVersion: proofSession.executionVersion || "legacy",
        });
        await storage.createDecisionProofObject({
          sessionId,
          proofVersion: decisionProof.proofVersion,
          protocolVersion: decisionProof.protocolVersion,
          executionVersion: decisionProof.executionVersion,
          inputHash: decisionProof.inputHash,
          decision: decisionProof.decision,
          primaryRisk: decisionProof.primaryRisk,
          reasoningFingerprint: decisionProof.reasoningFingerprint,
          constraintMap: decisionProof.constraintMap,
          confidence: decisionProof.confidence,
          executionHash: decisionProof.executionHash,
          replayData: decisionProof.replay,
          timestamp: decisionProof.timestamp.toString(),
        }).catch(err => console.error(`[SEQ] Failed to store decision proof for session ${sessionId}:`, err));
        const { logEnterpriseAuditEntry } = await import("./lib/runtime/audit-logger");
        await logEnterpriseAuditEntry({
          sessionId,
          input: proofInput,
          constraints: proofConstraints,
          decision: proofDecision,
          risk: proofRisk,
          reasoningFingerprint: decisionProof.reasoningFingerprint,
          confidence: proofConfidence,
          executionPath: proofExecutionPath,
          proofHash: decisionProof.executionHash,
          modelParameters: proofModelParams,
        }).catch(err => console.error(`[SEQ] Failed to log enterprise audit for session ${sessionId}:`, err));
        console.log(`[SEQ] Decision proof object and enterprise audit entry created for session ${sessionId}`);
      }
    } catch (proofErr: any) {
      console.error(`[SEQ] Failed to generate decision proof for session ${sessionId}:`, proofErr);
    }

    const preSynthSession = await storage.getSession(sessionId);
    if (preSynthSession && (preSynthSession.status === "completed" || preSynthSession.status === "completed_with_errors" || preSynthSession.status === "finalizing") && !preSynthSession.synthesizedOutput) {
      console.log(`[SYNTHESIS] Session ${sessionId}: triggered from runSequentialLoop completion (fallback — synthesizedOutput was null)`);
      try {
        const { synthesizeWithContradictionDetection } = await import("./lib/runtime/final-answer-synthesizer");
        const synthLogs = await storage.getAuditLogs(sessionId);
        const synthInputLog = synthLogs.find(l => l.action === "session_input");
        const synthOriginalInput = synthInputLog?.prompt || input;
        const synthPhaseOutputs = synthLogs
          .filter(l => l.action === "phase_passed" && l.output)
          .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
          .map(l => ({ phaseId: l.details?.phaseId || "unknown", output: l.output || "" }));
        const synthStandard = preSynthSession.standardOutput || "";
        const synthRouteProfile = (preSynthSession.routeProfile as string) || "standard";
        const synthPhaseRoute = preSynthSession.phaseRoute || [];
        const interactionSignal = getInteractionSignal(sessionId);

        if (synthPhaseOutputs.length > 0 || synthStandard.length > 0) {
          const preSynthDecisionType = classifyPreSynthesisDecisionType(synthPhaseOutputs, synthStandard);
          console.log(`[GOVERNOR] Session ${sessionId}: Pre-synthesis decision type: ${preSynthDecisionType}`);

          let synthPhaseOutputsForSynth = synthPhaseOutputs;
          try {
            const { runPreSynthesisEnforcementSequence } = await import("./lib/runtime/constraint-selection-engine");
            const { extractDecisionStateFromSynthesis } = await import("./lib/runtime/decision-state");
            const fallbackAI = (preSynthSession.adaptiveIntelligence as Record<string, unknown>) || {};
            const fallbackDecisionState = extractDecisionStateFromSynthesis(synthStandard, sessionId, synthOriginalInput, synthRouteProfile, synthPhaseOutputs.length, fallbackAI.confidenceLevel as string | undefined, fallbackAI);
            if (fallbackDecisionState.constraintSelection && fallbackDecisionState.constraintSelection.candidates.length > 0) {
              const fallbackMode = createActiveModeFromAI(fallbackAI);
              const preSynthCheck = await runPreSynthesisEnforcementSequence(fallbackDecisionState, synthOriginalInput, fallbackMode);
              if (!preSynthCheck.passed) {
                console.error(`[PRE-SYNTHESIS-FALLBACK] Session ${sessionId}: Enforcement failed (mandatory): ${preSynthCheck.errors.join("; ")}`);
                throw new Error(`Pre-synthesis enforcement hard-fail in fallback path: ${preSynthCheck.errors.join("; ")}`);
              }
              if (preSynthCheck.discardContext) {
                synthPhaseOutputsForSynth = [{ phaseId: "constraint_discard_enforcement", output: preSynthCheck.discardContext }, ...synthPhaseOutputs];
              }
            }
          } catch (preSynthErr: unknown) {
            const errMsg = preSynthErr instanceof Error ? preSynthErr.message : String(preSynthErr);
            console.error(`[PRE-SYNTHESIS-FALLBACK] Session ${sessionId}: Enforcement error (mandatory):`, errMsg);
            throw preSynthErr;
          }

          // Task #1358 — stamp synthesis start time so synthesisMs is visible on terminal sessions.
          const _synthFallbackStartMs = Date.now();
          const synthResult = await synthesizeWithContradictionDetection({
            originalUserInput: synthOriginalInput,
            phaseOutputs: synthPhaseOutputsForSynth,
            standardOutput: synthStandard,
            routeProfile: synthRouteProfile,
            integrityScore: 0,
            totalRetries: 0,
            completionStatus: preSynthSession.status || "completed",
            phaseCount: synthPhaseRoute.length,
            interactionSignal,
            governorTier,
            preSynthesisDecisionType: preSynthDecisionType,
          });
          const _synthFallbackDurationMs = Date.now() - _synthFallbackStartMs;
          await storage.updateSessionSynthesizedOutput(sessionId, synthResult.synthesizedOutput);
          if (synthResult.contradictionFlags && synthResult.contradictionFlags.length > 0) {
            await storage.updateSessionAdaptiveIntelligence(sessionId, { contradictionFlags: synthResult.contradictionFlags });
          }
          // Task #1358 — write the FULL synthesis-metadata contract so admin/QA can
          // observe per-session synthesis telemetry on every terminal session.
          // Snake_case keys are the contract names; legacy camelCase fields are kept
          // alongside for backward compatibility with existing readers.
          const _synthFallbackInputChars =
            (synthOriginalInput?.length ?? 0) +
            synthPhaseOutputsForSynth.reduce((acc, p) => acc + (p?.output?.length ?? 0), 0);
          const _synthFallbackOutputChars = synthResult.synthesizedOutput?.length ?? 0;
          // Task #1358 — hardened synthesis-status enum:
          //   succeeded | succeeded_after_recovery | failed_recoverable | failed_terminal | skipped_with_reason
          // (not_started/running are pre-terminal and never written here.)
          const _synthFallbackStatus: "succeeded" | "succeeded_after_recovery" | "failed_recoverable" | "failed_terminal" =
            synthResult.qualityPass && _synthFallbackOutputChars > 0
              ? (synthResult.resynthesized || synthResult.synthesisAttemptCount > 1
                  ? "succeeded_after_recovery"
                  : "succeeded")
              : (_synthFallbackOutputChars > 0 ? "failed_recoverable" : "failed_terminal");
          await storage.updateSessionAdaptiveIntelligence(sessionId, {
            synthesis_started_at: new Date(_synthFallbackStartMs).toISOString(),
            synthesis_finished_at: new Date(_synthFallbackStartMs + _synthFallbackDurationMs).toISOString(),
            synthesis_ms: _synthFallbackDurationMs,
            synthesis_provider: synthResult.synthesisProvider ?? process.env.SYNTHESIS_PROVIDER ?? "openai",
            synthesis_model: synthResult.synthesisModel ?? process.env.SYNTHESIS_MODEL ?? synthResult.synthesisModeUsed ?? "unknown",
            synthesis_input_chars: _synthFallbackInputChars,
            synthesis_output_chars: _synthFallbackOutputChars,
            synthesis_status: _synthFallbackStatus,
            // Legacy camelCase mirrors (kept for backward compatibility with existing readers)
            synthesisDurationMs: _synthFallbackDurationMs,
            synthesisMs: _synthFallbackDurationMs,
            synthesisStatus: _synthFallbackStatus,
            synthesisSource: "sequential_loop_fallback",
          }).catch(err => console.warn(`[SYNTHESIS] Session ${sessionId}: failed to write synthesisDurationMs:`, err));
          const governorDecisionType = classifyDecisionType(synthResult.synthesizedOutput);
          governorFinalDecisionType = governorDecisionType;

          if (governorDecisionType === "underdetermined" || preSynthDecisionType === "underdetermined") {
            const underdeterminedOutput = formatUnderdeterminedOutput(synthResult.synthesizedOutput);
            await storage.updateSessionSynthesizedOutput(sessionId, underdeterminedOutput);
            console.log(`[GOVERNOR] Session ${sessionId}: Decision type is underdetermined — applied conditional guidance output`);
          }
          await storage.createAuditLog({
            sessionId,
            action: "synthesis_triggered",
            details: {
              source: "sequential_loop_fallback",
              outputLength: synthResult.synthesizedOutput.length,
              qualityPass: synthResult.qualityPass,
              resynthesized: synthResult.resynthesized,
              synthesisModeUsed: synthResult.synthesisModeUsed,
              synthesisAttemptCount: synthResult.synthesisAttemptCount,
              synthesisFailureReason: synthResult.synthesisFailureReason,
              governorDecisionType,
              governorTier,
            },
          });
          console.log(`[SYNTHESIS] Session ${sessionId}: Sequential loop fallback synthesis complete (${synthResult.synthesizedOutput.length} chars, mode=${synthResult.synthesisModeUsed}, decisionType=${governorDecisionType})`);

          try {
            const { extractDecisionStateFromSynthesis, enforcePostSynthesisContract } = await import("./lib/runtime/decision-state");
            const { serializePublicDecisionOutputStrict, LOCKED_FAILURE_RESPONSE } = await import("./lib/runtime/decision-serializers");
            const { runFourStageConstraintValidator: runRouteFourStage, buildDominantConstraintLock: buildRouteLock } = await import("./lib/runtime/constraint-synthesis-validator");

            const currentAI = (preSynthSession.adaptiveIntelligence as Record<string, any>) || {};
            const confidenceLevel = (currentAI.confidenceLevel as string) || undefined;

            const decisionState = extractDecisionStateFromSynthesis(
              synthResult.synthesizedOutput,
              sessionId,
              synthOriginalInput,
              synthRouteProfile,
              synthPhaseOutputs.length,
              confidenceLevel,
              currentAI
            );

            const routeInevMode = createActiveModeFromAI(currentAI);
            let { finalState, terminalResolution } = await enforcePostSynthesisContract(decisionState, synthResult.synthesizedOutput, synthOriginalInput, undefined, routeInevMode);

            if (finalState.constraintSelection?.dominant && finalState.constraintSelection.dominant !== finalState.dominantConstraint) {
              const unfrozen = { ...finalState, dominantConstraint: finalState.constraintSelection.dominant };
              finalState = Object.freeze(unfrozen) as typeof finalState;
            }

            let routePostState = finalState;
            let routeStrictResult = serializePublicDecisionOutputStrict(routePostState, undefined, { decisionInevitable: routeInevMode.active });
            let routePublicOutput = routeStrictResult.output || LOCKED_FAILURE_RESPONSE;

            const constraintFailureCodes = new Set(["MISSING_DOMINANT_CONSTRAINT", "MULTIPLE_CONSTRAINTS", "MISSING_CONSTRAINT_FIELDS"]);
            let routeLockedConstraint = routePostState.constraintSelection
              ? buildRouteLock(routePostState.constraintSelection.dominant, "route_sequential", routePostState.constraintSelection.candidates || [])
              : null;
            let routeFourStageResult = await runRouteFourStage(routeLockedConstraint, routePostState, routePublicOutput, synthOriginalInput);

            const MAX_GLOBAL_RECOMPUTES = 2;
            let routeRecomputeCount = 0;
            while (!routeFourStageResult.isValid && routeFourStageResult.failures.some(f => constraintFailureCodes.has(f.code)) && routeRecomputeCount < MAX_GLOBAL_RECOMPUTES) {
              routeRecomputeCount++;
              try {
                const { runConstraintSelectionEngine: recomputeCSE } = await import("./lib/runtime/constraint-selection-engine");
                const recomputeResult = await recomputeCSE(sessionId, routePostState, synthPhaseOutputs, synthOriginalInput);
                if (recomputeResult.constraintSelection.selectionTrace) {
                  recomputeResult.constraintSelection.selectionTrace.globalRecomputeCount = routeRecomputeCount;
                }
                routePostState = { ...routePostState, constraintSelection: recomputeResult.constraintSelection, dominantConstraint: recomputeResult.constraintSelection.dominant };
                routeLockedConstraint = buildRouteLock(recomputeResult.constraintSelection.dominant, "route_sequential_regen", recomputeResult.constraintSelection.candidates || []);
                routeStrictResult = serializePublicDecisionOutputStrict(routePostState, undefined, { decisionInevitable: routeInevMode.active });
                routePublicOutput = routeStrictResult.output || LOCKED_FAILURE_RESPONSE;
                routeFourStageResult = await runRouteFourStage(routeLockedConstraint, routePostState, routePublicOutput, synthOriginalInput);
              } catch (e) { console.warn("[routes] Retry loop interrupted:", e); break; }
            }

            const routeDeliveryStatus: "ready" | "degraded_validity" = routeFourStageResult.isValid ? "ready" : "degraded_validity";
            let validatorExhaustionTriggered = false;
            if (!routeFourStageResult.isValid && routeRecomputeCount >= MAX_GLOBAL_RECOMPUTES) {
              console.warn(`[ROUTES] Session ${sessionId}: Four-stage validator recompute exhaustion (${MAX_GLOBAL_RECOMPUTES} attempts) — degraded_validity delivery`);
              validatorExhaustionTriggered = true;
              await logSessionEvent(sessionId, "post_synthesis_validator_exhaustion_fallback", {
                recomputeAttempts: routeRecomputeCount,
                maxAttempts: MAX_GLOBAL_RECOMPUTES,
                failedCodes: routeFourStageResult.failures.map(f => f.code),
                route: "main_sequential",
              });
            }

            const enforcedPublicOutput = terminalResolution.blocksOutput ? routePublicOutput : routePublicOutput;

            await storage.updateSessionAdaptiveIntelligence(sessionId, {
              decisionState: { ...routePostState, lockedDominantConstraint: routeLockedConstraint, validationResult: routeFourStageResult, deliveryStatus: routeDeliveryStatus },
              publicDecisionOutput: enforcedPublicOutput,
              terminalState: terminalResolution.terminalState,
              terminalStateResolution: terminalResolution,
              decisionValidation: {
                allPassed: routeFourStageResult.isValid,
                deliveryStatus: routeDeliveryStatus,
                failureCount: routeFourStageResult.failures.length,
                failures: routeFourStageResult.failures,
              },
              completionTruth: {
                verdict: routeStrictResult.serializerPassed ? "PASSED" : "FAILED",
                lockedBuilderUsed: routeStrictResult.lockedBuilderUsed === true,
                serializerPassed: routeStrictResult.serializerPassed === true,
                sharpeningFailed: routeStrictResult.sharpeningFailed,
                sharpeningFallbackUsed: routeStrictResult.sharpeningFallbackUsed,
                failureReason: routeStrictResult.failureReason,
              },
              strictSerializerUsed: true,
              serializerPassed: routeStrictResult.serializerPassed,
            });

            console.log(`[DECISION-STATE] Session ${sessionId}: DecisionState extracted (decision=${!!routePostState.finalDecision}, risk=${!!routePostState.primaryRisk}, terminal=${terminalResolution.terminalState}, deliveryStatus=${routeDeliveryStatus}, publicOutput=${routePublicOutput.length} chars, serializerPassed=${routeStrictResult.serializerPassed})`);

            // ── Task #570: Decision Convergence Engine (admin sequential path) ──
            try {
              const { runDecisionConvergenceEngine } = await import("./lib/runtime/decision-convergence-engine");
              const routeConvergenceAI = (await storage.getSession(sessionId))?.adaptiveIntelligence as Record<string, unknown> || {};
              const routeConvergenceResult = await runDecisionConvergenceEngine({
                synthesizedOutput: synthResult.synthesizedOutput,
                decisionState: routePostState,
                aiRaw: routeConvergenceAI,
                sequentialMode: false,
              });
              await storage.updateSessionAdaptiveIntelligence(sessionId, { decisionConvergence: routeConvergenceResult });
              if (routeConvergenceResult.status === "ok") {
                console.log(`[CONVERGENCE] Session ${sessionId} (concurrent): winner=${routeConvergenceResult.postNormalizationWinner}, divergence=${routeConvergenceResult.divergenceFlag}${routeConvergenceResult.divergenceFlag ? ` (${routeConvergenceResult.divergenceReasons.join("; ")})` : ""}`);
              } else {
                console.warn(`[CONVERGENCE] Session ${sessionId} (concurrent): Engine failed — ${routeConvergenceResult.reason}`);
              }
            } catch (convErr: unknown) {
              const convErrMsg = convErr instanceof Error ? convErr.message : String(convErr);
              console.error(`[CONVERGENCE] Session ${sessionId} (concurrent): threw:`, convErrMsg);
              await storage.updateSessionAdaptiveIntelligence(sessionId, {
                decisionConvergence: { status: "failed", reason: convErrMsg.slice(0, 500) },
              }).catch(() => {});
            }
            // ── End Task #570 ──────────────────────────────────────────────────

            if (validatorExhaustionTriggered) {
              try {
                await degradeSession(sessionId, -1, "Routes terminal write (route_degraded)");
                await storage.updateSessionAdaptiveIntelligence(sessionId, {
                  failureReasonCode: "validation_exhaustion",
                  failureReasonHuman: `Four-stage validator recompute exhaustion after ${routeRecomputeCount} attempts — degraded_validity delivery`,
                  triggeringPhase: "post_synthesis_validation",
                });
                const { generateDecisionCertificate } = await import("./lib/runtime/decision-certificate-generator");
                const certResult = await generateDecisionCertificate(sessionId);
                if (certResult.certificate) {
                  console.log(`[CERTIFICATE] Session ${sessionId}: Decision certificate generated with reduced validation confidence (hash=${certResult.certificate.certificateHash.slice(0, 16)}...)`);
                } else {
                  console.warn(`[CERTIFICATE] Session ${sessionId}: Certificate generation skipped (category=${certResult.skipCategory}, code=${certResult.skipCode}): ${certResult.skipReason}`);
                }
              } catch (certErr: any) {
                console.error(`[CERTIFICATE] Session ${sessionId}: Certificate generation failed:`, certErr?.message || certErr);
              }
            } else if (routeFourStageResult.isValid && terminalResolution.terminalState === "VALID_DECISION") {
              try {
                // Task #844: detect already-degraded sessions and route to
                // completed_with_errors to preserve the degraded signal,
                // instead of attempting to upgrade to 'completed' (which the
                // canonical state machine rejects as a forbidden combination
                // because status='completed' requires finalStatus='certified').
                const preFinalSession = await storage.getSession(sessionId);
                const alreadyDegraded =
                  preFinalSession?.status === "degraded" ||
                  preFinalSession?.status === "completed_with_errors" ||
                  preFinalSession?.finalStatus === "degraded";
                if (alreadyDegraded) {
                  console.warn(`[FINALIZE] Session ${sessionId}: already degraded (status=${preFinalSession?.status}, finalStatus=${preFinalSession?.finalStatus}) — routing to completed_with_errors instead of completed (Task #844)`);
                  if (
                    preFinalSession?.status !== "completed_with_errors" &&
                    preFinalSession?.status !== "degraded"
                  ) {
                    const { degradeSession } = await import("./lib/runtime/session-state-transitions");
                    await degradeSession(
                      sessionId,
                      -1,
                      preFinalSession?.failureReason || "Session degraded earlier in pipeline",
                    );
                  }
                } else {
                  await markSessionCompleted(sessionId, -1);
                }
                const { generateDecisionCertificate } = await import("./lib/runtime/decision-certificate-generator");
                const certResult = await generateDecisionCertificate(sessionId);
                if (certResult.certificate) {
                  console.log(`[CERTIFICATE] Session ${sessionId}: Decision certificate generated (hash=${certResult.certificate.certificateHash.slice(0, 16)}...)`);
                } else {
                  console.warn(`[CERTIFICATE] Session ${sessionId}: Certificate generation skipped (category=${certResult.skipCategory}, code=${certResult.skipCode}): ${certResult.skipReason}`);
                }
              } catch (certErr: any) {
                console.error(`[CERTIFICATE] Session ${sessionId}: Certificate generation failed:`, certErr?.message || certErr);
              }
            } else if (!routeStrictResult.serializerPassed) {
              await storage.updateSessionAdaptiveIntelligence(sessionId, {
                failureReasonCode: "serializer_gate_failed",
                failureReasonHuman: `Strict serializer failed: ${routeStrictResult.failureReason}`,
                triggeringPhase: "post_synthesis_serialization",
                lastSuccessfulPhaseArtifact: synthPhaseOutputs.length > 0 ? {
                  phaseId: synthPhaseOutputs[synthPhaseOutputs.length - 1].phaseId,
                  outputSnippet: (synthPhaseOutputs[synthPhaseOutputs.length - 1].output || "").slice(0, 500),
                } : null,
              });
            }
          } catch (dsErr: any) {
            console.error(`[DECISION-STATE] Session ${sessionId}: DecisionState extraction failed:`, dsErr?.message || dsErr);
            await storage.updateSessionAdaptiveIntelligence(sessionId, {
              failureReasonCode: "constraint_extraction_failed",
              failureReasonHuman: `DecisionState extraction failed: ${dsErr?.message || dsErr}`,
              triggeringPhase: "post_synthesis_extraction",
              lastSuccessfulPhaseArtifact: synthPhaseOutputs.length > 0 ? {
                phaseId: synthPhaseOutputs[synthPhaseOutputs.length - 1].phaseId,
                outputSnippet: (synthPhaseOutputs[synthPhaseOutputs.length - 1].output || "").slice(0, 500),
              } : null,
            }).catch(() => {});
          }
        } else {
          console.warn(`[SYNTHESIS] Session ${sessionId}: No phase outputs or standard output available for fallback synthesis`);
        }
      } catch (synthErr: any) {
        console.error(`[SYNTHESIS] Session ${sessionId}: Sequential loop fallback synthesis failed:`, synthErr?.message || synthErr);
        await storage.createAuditLog({
          sessionId,
          action: "synthesis_triggered",
          details: {
            source: "sequential_loop_fallback",
            error: synthErr?.message || "Unknown synthesis failure",
            status: "failed",
          },
        }).catch(logErr => console.error(`[SEQ] Failed to log synthesis failure for session ${sessionId}:`, logErr));
        await storage.updateSessionAdaptiveIntelligence(sessionId, {
          failureReasonCode: "synthesis_failed",
          failureReasonHuman: `Sequential loop fallback synthesis failed: ${synthErr?.message || "Unknown"}`,
          triggeringPhase: "synthesis_fallback",
        }).catch(() => {});
      }
    } else if (preSynthSession?.synthesizedOutput) {
      console.log(`[SYNTHESIS] Session ${sessionId}: synthesizedOutput already present (${preSynthSession.synthesizedOutput.length} chars) — skipping fallback`);
    }

    const freshSession = await storage.getSession(sessionId);

    if (freshSession && !freshSession.synthesizedOutput && (freshSession.status === "completed" || freshSession.status === "completed_with_errors" || freshSession.status === "finalizing")) {
      console.log(`[SEQ-SYNTHESIS-SAFETY] Session ${sessionId}: No synthesized output detected after loop. Triggering synthesis safety net...`);
      try {
        const { synthesizeWithContradictionDetection: synthesizeSafety } = await import("./lib/runtime/final-answer-synthesizer");
        const { getInteractionSignal } = await import("./lib/runtime/structure-stream");
        const safetyLogs = await storage.getAuditLogs(sessionId);
        const safetyInputLog = safetyLogs.find(l => l.action === "session_input");
        const safetyInput = safetyInputLog?.prompt || input;
        const safetyPhaseOutputs = safetyLogs
          .filter(l => l.action === "phase_passed" && l.output)
          .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
          .map(l => ({ phaseId: l.details?.phaseId || "unknown", output: l.output || "" }));
        const safetyStandard = freshSession.standardOutput || "";
        const safetyRouteProfile = (freshSession.routeProfile as string) || "standard";
        const interactionSignal = getInteractionSignal(sessionId);

        if (safetyPhaseOutputs.length > 0 || safetyStandard.length > 0) {
          const safetyPreSynthType = classifyPreSynthesisDecisionType(safetyPhaseOutputs, safetyStandard);
          console.log(`[GOVERNOR] Session ${sessionId}: Safety net pre-synthesis decision type: ${safetyPreSynthType}`);

          let safetyPhaseOutputsForSynth = safetyPhaseOutputs;
          try {
            const { runPreSynthesisEnforcementSequence } = await import("./lib/runtime/constraint-selection-engine");
            const { extractDecisionStateFromSynthesis } = await import("./lib/runtime/decision-state");
            const safetyAI = (freshSession.adaptiveIntelligence as Record<string, unknown>) || {};
            const safetyMode = createActiveModeFromAI(safetyAI);
            const safetyDecisionState = extractDecisionStateFromSynthesis(safetyStandard, sessionId, safetyInput, safetyRouteProfile, safetyPhaseOutputs.length, safetyAI.confidenceLevel as string | undefined, safetyAI);
            if (safetyDecisionState.constraintSelection && safetyDecisionState.constraintSelection.candidates.length > 0) {
              const preSynthCheck = await runPreSynthesisEnforcementSequence(safetyDecisionState, safetyInput, safetyMode);
              if (!preSynthCheck.passed) {
                console.error(`[PRE-SYNTHESIS-SAFETY] Session ${sessionId}: Enforcement failed (mandatory): ${preSynthCheck.errors.join("; ")}`);
                throw new Error(`Pre-synthesis enforcement hard-fail in safety path: ${preSynthCheck.errors.join("; ")}`);
              }
              if (preSynthCheck.discardContext) {
                safetyPhaseOutputsForSynth = [{ phaseId: "constraint_discard_enforcement", output: preSynthCheck.discardContext }, ...safetyPhaseOutputs];
              }
            }
          } catch (preSynthErr: unknown) {
            const errMsg = preSynthErr instanceof Error ? preSynthErr.message : String(preSynthErr);
            console.error(`[PRE-SYNTHESIS-SAFETY] Session ${sessionId}: Enforcement error (mandatory):`, errMsg);
            throw preSynthErr;
          }

          // Task #1358 — stamp synthesis start time so synthesisMs is visible on terminal sessions.
          const _synthSafetyStartMs = Date.now();
          const synthResult = await synthesizeSafety({
            originalUserInput: safetyInput,
            phaseOutputs: safetyPhaseOutputsForSynth,
            standardOutput: safetyStandard,
            routeProfile: safetyRouteProfile,
            integrityScore: 0,
            totalRetries: 0,
            completionStatus: "completed",
            phaseCount: routePhases.length,
            interactionSignal,
            governorTier,
            preSynthesisDecisionType: safetyPreSynthType,
          });
          const _synthSafetyDurationMs = Date.now() - _synthSafetyStartMs;

          await storage.updateSessionSynthesizedOutput(sessionId, synthResult.synthesizedOutput);
          if (synthResult.contradictionFlags && synthResult.contradictionFlags.length > 0) {
            await storage.updateSessionAdaptiveIntelligence(sessionId, { contradictionFlags: synthResult.contradictionFlags });
          }
          // Task #1358 — write the FULL synthesis-metadata contract (snake_case
          // contract names + legacy camelCase mirrors for backward compatibility).
          const _synthSafetyInputChars =
            (safetyInput?.length ?? 0) +
            safetyPhaseOutputsForSynth.reduce((acc, p) => acc + (p?.output?.length ?? 0), 0);
          const _synthSafetyOutputChars = synthResult.synthesizedOutput?.length ?? 0;
          // Task #1358 — hardened synthesis-status enum (see fallback site above).
          const _synthSafetyStatus: "succeeded" | "succeeded_after_recovery" | "failed_recoverable" | "failed_terminal" =
            synthResult.qualityPass && _synthSafetyOutputChars > 0
              ? (synthResult.resynthesized || synthResult.synthesisAttemptCount > 1
                  ? "succeeded_after_recovery"
                  : "succeeded")
              : (_synthSafetyOutputChars > 0 ? "failed_recoverable" : "failed_terminal");
          await storage.updateSessionAdaptiveIntelligence(sessionId, {
            synthesis_started_at: new Date(_synthSafetyStartMs).toISOString(),
            synthesis_finished_at: new Date(_synthSafetyStartMs + _synthSafetyDurationMs).toISOString(),
            synthesis_ms: _synthSafetyDurationMs,
            synthesis_provider: synthResult.synthesisProvider ?? process.env.SYNTHESIS_PROVIDER ?? "openai",
            synthesis_model: synthResult.synthesisModel ?? process.env.SYNTHESIS_MODEL ?? synthResult.synthesisModeUsed ?? "unknown",
            synthesis_input_chars: _synthSafetyInputChars,
            synthesis_output_chars: _synthSafetyOutputChars,
            synthesis_status: _synthSafetyStatus,
            // Legacy camelCase mirrors
            synthesisDurationMs: _synthSafetyDurationMs,
            synthesisMs: _synthSafetyDurationMs,
            synthesisStatus: _synthSafetyStatus,
            synthesisSource: "sequential_loop_safety_net",
          }).catch(err => console.warn(`[SEQ-SYNTHESIS-SAFETY] Session ${sessionId}: failed to write synthesisDurationMs:`, err));
          const safetyDecisionType = classifyDecisionType(synthResult.synthesizedOutput);
          governorFinalDecisionType = safetyDecisionType;

          if (safetyDecisionType === "underdetermined" || safetyPreSynthType === "underdetermined") {
            const underdeterminedOutput = formatUnderdeterminedOutput(synthResult.synthesizedOutput);
            await storage.updateSessionSynthesizedOutput(sessionId, underdeterminedOutput);
            console.log(`[GOVERNOR] Session ${sessionId}: Safety net decision type is underdetermined — applied conditional guidance output`);
          }
          await storage.createAuditLog({
            sessionId,
            action: "final_synthesis_completed",
            details: {
              outputLength: synthResult.synthesizedOutput.length,
              qualityPass: synthResult.qualityPass,
              synthesisModeUsed: synthResult.synthesisModeUsed,
              synthesisAttemptCount: synthResult.synthesisAttemptCount,
              trigger: "sequential_loop_safety_net",
              governorDecisionType: safetyDecisionType,
              governorTier,
            },
          });
          console.log(`[SEQ-SYNTHESIS-SAFETY] Session ${sessionId}: Safety net synthesis complete via ${synthResult.synthesisModeUsed} (${synthResult.synthesizedOutput.length} chars, decisionType=${safetyDecisionType})`);

          try {
            const { extractDecisionStateFromSynthesis, enforcePostSynthesisContract: enforceSafety } = await import("./lib/runtime/decision-state");
            const { serializePublicDecisionOutputStrict, LOCKED_FAILURE_RESPONSE: LOCKED_FAIL_SAFETY } = await import("./lib/runtime/decision-serializers");
            const { runFourStageConstraintValidator: runSafetyFourStage, buildDominantConstraintLock: buildSafetyLock } = await import("./lib/runtime/constraint-synthesis-validator");

            const currentAI = (freshSession.adaptiveIntelligence as Record<string, any>) || {};
            const safetyPostMode = createActiveModeFromAI(currentAI);
            const confidenceLevel = (currentAI.confidenceLevel as string) || undefined;

            const decisionState = extractDecisionStateFromSynthesis(
              synthResult.synthesizedOutput,
              sessionId,
              safetyInput,
              safetyRouteProfile,
              safetyPhaseOutputs.length,
              confidenceLevel,
              currentAI
            );

            const { finalState, terminalResolution } = await enforceSafety(decisionState, synthResult.synthesizedOutput, safetyInput);
            let safetyPostState = finalState;
            let safetyStrictResult = serializePublicDecisionOutputStrict(safetyPostState, undefined, { decisionInevitable: safetyPostMode.active });
            let safetyPublicOutput = safetyStrictResult.output || LOCKED_FAIL_SAFETY;

            const safetyConstraintFailureCodes = new Set(["MISSING_DOMINANT_CONSTRAINT", "MULTIPLE_CONSTRAINTS", "MISSING_CONSTRAINT_FIELDS"]);
            let safetyLockedConstraint = safetyPostState.constraintSelection
              ? buildSafetyLock(safetyPostState.constraintSelection.dominant, "safety_net", safetyPostState.constraintSelection.candidates || [])
              : null;
            let safetyFourStageResult = await runSafetyFourStage(safetyLockedConstraint, safetyPostState, safetyPublicOutput, safetyInput);

            const MAX_GLOBAL_RECOMPUTES_SAFETY = 2;
            let safetyRecomputeCount = 0;
            while (!safetyFourStageResult.isValid && safetyFourStageResult.failures.some(f => safetyConstraintFailureCodes.has(f.code)) && safetyRecomputeCount < MAX_GLOBAL_RECOMPUTES_SAFETY) {
              safetyRecomputeCount++;
              try {
                const { runConstraintSelectionEngine: recomputeCSE } = await import("./lib/runtime/constraint-selection-engine");
                const recomputeResult = await recomputeCSE(sessionId, safetyPostState, safetyPhaseOutputs, safetyInput);
                if (recomputeResult.constraintSelection.selectionTrace) {
                  recomputeResult.constraintSelection.selectionTrace.globalRecomputeCount = safetyRecomputeCount;
                }
                safetyPostState = { ...safetyPostState, constraintSelection: recomputeResult.constraintSelection, dominantConstraint: recomputeResult.constraintSelection.dominant };
                safetyLockedConstraint = buildSafetyLock(recomputeResult.constraintSelection.dominant, "safety_net_regen", recomputeResult.constraintSelection.candidates || []);
                safetyStrictResult = serializePublicDecisionOutputStrict(safetyPostState, undefined, { decisionInevitable: safetyPostMode.active });
                safetyPublicOutput = safetyStrictResult.output || LOCKED_FAIL_SAFETY;
                safetyFourStageResult = await runSafetyFourStage(safetyLockedConstraint, safetyPostState, safetyPublicOutput, safetyInput);
              } catch (e) { console.warn("[routes] Retry loop interrupted:", e); break; }
            }

            const safetyDeliveryStatus: "ready" | "degraded_validity" = safetyFourStageResult.isValid ? "ready" : "degraded_validity";
            if (!safetyFourStageResult.isValid && safetyRecomputeCount >= MAX_GLOBAL_RECOMPUTES_SAFETY) {
              console.warn(`[ROUTES-SAFETY] Session ${sessionId}: Four-stage validator recompute exhaustion (${MAX_GLOBAL_RECOMPUTES_SAFETY} attempts) — degraded_validity delivery`);
              await logSessionEvent(sessionId, "post_synthesis_validator_exhaustion_fallback", {
                recomputeAttempts: safetyRecomputeCount,
                maxAttempts: MAX_GLOBAL_RECOMPUTES_SAFETY,
                failedCodes: safetyFourStageResult.failures.map(f => f.code),
                route: "safety_net",
              });
              await degradeSession(sessionId, -1, "Routes terminal write (route_degraded)");
              await storage.updateSessionAdaptiveIntelligence(sessionId, {
                failureReasonCode: "validation_exhaustion",
                failureReasonHuman: `Safety net four-stage validator recompute exhaustion after ${safetyRecomputeCount} attempts`,
                triggeringPhase: "safety_net_validation",
              });
            }

            const enforcedPublicOutput = terminalResolution.blocksOutput ? safetyPublicOutput : safetyPublicOutput;

            await storage.updateSessionAdaptiveIntelligence(sessionId, {
              decisionState: { ...safetyPostState, lockedDominantConstraint: safetyLockedConstraint, validationResult: safetyFourStageResult, deliveryStatus: safetyDeliveryStatus },
              publicDecisionOutput: enforcedPublicOutput,
              terminalState: terminalResolution.terminalState,
              terminalStateResolution: terminalResolution,
              decisionValidation: {
                allPassed: safetyFourStageResult.isValid,
                deliveryStatus: safetyDeliveryStatus,
                failureCount: safetyFourStageResult.failures.length,
                failures: safetyFourStageResult.failures,
              },
              completionTruth: {
                verdict: safetyStrictResult.serializerPassed ? "PASSED" : "FAILED",
                lockedBuilderUsed: safetyStrictResult.lockedBuilderUsed === true,
                serializerPassed: safetyStrictResult.serializerPassed === true,
                sharpeningFailed: safetyStrictResult.sharpeningFailed,
                sharpeningFallbackUsed: safetyStrictResult.sharpeningFallbackUsed,
                failureReason: safetyStrictResult.failureReason,
              },
              strictSerializerUsed: true,
              serializerPassed: safetyStrictResult.serializerPassed,
            });

            console.log(`[DECISION-STATE] Session ${sessionId}: DecisionState extracted via safety net (decision=${!!safetyPostState.finalDecision}, risk=${!!safetyPostState.primaryRisk}, terminal=${terminalResolution.terminalState}, deliveryStatus=${safetyDeliveryStatus}, publicOutput=${safetyPublicOutput.length} chars, serializerPassed=${safetyStrictResult.serializerPassed})`);

            // ── Task #570: Decision Convergence Engine (safety-net path) ──────
            try {
              const { runDecisionConvergenceEngine: runSafetyConvergence } = await import("./lib/runtime/decision-convergence-engine");
              const safetyConvergenceAI = (await storage.getSession(sessionId))?.adaptiveIntelligence as Record<string, unknown> || {};
              const safetyConvergenceResult = await runSafetyConvergence({
                synthesizedOutput: synthResult.synthesizedOutput,
                decisionState: safetyPostState,
                aiRaw: safetyConvergenceAI,
                sequentialMode: false,
              });
              await storage.updateSessionAdaptiveIntelligence(sessionId, { decisionConvergence: safetyConvergenceResult });
              if (safetyConvergenceResult.status === "ok") {
                console.log(`[CONVERGENCE] Session ${sessionId} (safety-net): winner=${safetyConvergenceResult.postNormalizationWinner}, divergence=${safetyConvergenceResult.divergenceFlag}`);
              } else {
                console.warn(`[CONVERGENCE] Session ${sessionId} (safety-net): Engine failed — ${safetyConvergenceResult.reason}`);
              }
            } catch (convErr: unknown) {
              const convErrMsg = convErr instanceof Error ? convErr.message : String(convErr);
              console.error(`[CONVERGENCE] Session ${sessionId} (safety-net): threw:`, convErrMsg);
              await storage.updateSessionAdaptiveIntelligence(sessionId, {
                decisionConvergence: { status: "failed", reason: convErrMsg.slice(0, 500) },
              }).catch(() => {});
            }
            // ── End Task #570 ─────────────────────────────────────────────────

          } catch (dsErr: any) {
            console.error(`[DECISION-STATE] Session ${sessionId}: DecisionState extraction failed in safety net:`, dsErr?.message || dsErr);
            await storage.updateSessionAdaptiveIntelligence(sessionId, {
              failureReasonCode: "constraint_extraction_failed",
              failureReasonHuman: `Safety net DecisionState extraction failed: ${dsErr?.message || dsErr}`,
              triggeringPhase: "safety_net_extraction",
              lastSuccessfulPhaseArtifact: safetyPhaseOutputs.length > 0 ? {
                phaseId: safetyPhaseOutputs[safetyPhaseOutputs.length - 1].phaseId,
                outputSnippet: (safetyPhaseOutputs[safetyPhaseOutputs.length - 1].output || "").slice(0, 500),
              } : null,
            }).catch(() => {});
          }
        }
      } catch (synthErr: any) {
        console.error(`[SEQ-SYNTHESIS-SAFETY] Session ${sessionId}: Safety net synthesis failed:`, synthErr?.message || synthErr);
        await storage.createAuditLog({
          sessionId,
          action: "synthesis_safety_net_failed",
          details: { error: synthErr?.message || "Unknown", trigger: "sequential_loop_safety_net" },
        }).catch((e: unknown) => console.warn(`[SYNTH] Audit log write failed for session ${sessionId}:`, (e instanceof Error ? e.message : String(e))));
        await storage.updateSessionAdaptiveIntelligence(sessionId, {
          failureReasonCode: "synthesis_failed",
          failureReasonHuman: `Safety net synthesis failed: ${synthErr?.message || "Unknown"}`,
          triggeringPhase: "safety_net_synthesis",
        }).catch(() => {});
      }
    }

    try {
      const postSynthCheck = await storage.getSession(sessionId);
      if (postSynthCheck && postSynthCheck.synthesizedOutput && postSynthCheck.synthesizedOutput.length > 0) {
        const { applyFinalizationGate: reapplyFinalGate } = await import("./lib/runtime/finalization-gate");
        const reGateResult = await reapplyFinalGate(sessionId);
        console.log(`[FINALIZATION-GATE] Session ${sessionId}: Post-synthesis re-gate — finalStatus=${reGateResult.finalStatus}, outputStatus=${reGateResult.outputStatus}`);
      }
    } catch (reGateErr: unknown) {
      console.error(`[FINALIZATION-GATE] Session ${sessionId}: Post-synthesis re-gate failed:`, reGateErr instanceof Error ? reGateErr.message : String(reGateErr));
    }

    const postSynthFresh = await storage.getSession(sessionId);

    if (postSynthFresh && (postSynthFresh.status === "completed" || postSynthFresh.status === "completed_with_errors" || postSynthFresh.status === "finalizing")) {
      try {
        const completionTruthAI = (postSynthFresh.adaptiveIntelligence as Record<string, unknown>) || {};
        if (completionTruthAI.isDecisionSession) {
          const { validateCompletionTruth } = await import("./lib/runtime/decision-route-authority");
          const publicOutput = completionTruthAI.publicDecisionOutput as string | null | undefined;
          const routeUserInput = (completionTruthAI.userInput as string) || "";
          const routeCompletionTruthData = completionTruthAI.completionTruth as { lockedBuilderUsed?: boolean; serializerPassed?: boolean } | undefined;
          const completionTruth = validateCompletionTruth(publicOutput, true, routeUserInput, {
            lockedBuilderUsed: routeCompletionTruthData?.lockedBuilderUsed,
            serializerPassed: routeCompletionTruthData?.serializerPassed,
          });
          if (!completionTruth.valid) {
            const serializerFailureReason = routeCompletionTruthData ? (routeCompletionTruthData as Record<string, unknown>).failureReason as string | null : null;
            const diagnosticCode = completionTruth.failureCode || "completion_truth_provenance_missing";
            const diagnosticReason = serializerFailureReason || completionTruth.reason;
            console.error(`[COMPLETION-TRUTH] Session ${sessionId}: Decision session failed completion truth — ${diagnosticReason} (code=${diagnosticCode})`);
            await storage.createAuditLog({
              sessionId,
              action: "completion_truth_failed",
              details: {
                reason: diagnosticReason,
                failureCode: diagnosticCode,
                serializerFailureReason,
                hadPublicOutput: !!publicOutput,
                publicOutputLength: publicOutput?.length ?? 0,
                originalFinalStatus: postSynthFresh.status,
              },
            });
            await failSession(sessionId, routePhases.length, "Routes terminal write (route_failed)");
            await storage.updateSessionStandardError(sessionId, `${diagnosticCode}: ${diagnosticReason}`);
            await storage.updateSessionAdaptiveIntelligence(sessionId, {
              completionTruthFailure: {
                failureCode: diagnosticCode,
                reason: diagnosticReason,
                serializerFailureReason,
                originalFinalStatus: postSynthFresh.status,
                timestamp: Date.now(),
              },
              failureReasonCode: completionTruth.failureCode === "SERIALIZER_PROVENANCE_MISSING"
                ? "serializer_gate_failed"
                : completionTruth.failureCode === "DECISION_OUTPUT_MISSING"
                  ? "completion_truth_provenance_missing"
                  : "completion_truth_failed",
              failureReasonHuman: diagnosticReason,
              triggeringPhase: "completion_truth_gate",
              lastSuccessfulPhaseArtifact: completionTruthAI.decisionState ? {
                phaseId: "post_synthesis",
                outputSnippet: (typeof publicOutput === "string" ? publicOutput : "").slice(0, 500),
              } : null,
            });
            console.error(`[COMPLETION-TRUTH] Session ${sessionId}: Marked FAILED — ${diagnosticCode}`);
          } else {
            console.log(`[COMPLETION-TRUTH] Session ${sessionId}: Decision completion truth PASSED`);
            if (postSynthFresh.status === "finalizing") {
              const truthFinalizeResult = await gatedAtomicFinalize(sessionId, routePhases.length, routePhases);
              if (!truthFinalizeResult.success) {
                const truthIsSynthMissing = truthFinalizeResult.reason?.includes("synthesizedOutput") || truthFinalizeResult.reason?.includes("NULL or empty");
                if (truthIsSynthMissing) {
                  console.error(`[SYNTH-GUARD] Session ${sessionId}: Atomic finalization failed after completion truth — ${truthFinalizeResult.reason}. Session transitioned to failed by guard.`);
                  await storage.createAuditLog({ sessionId, action: "synthesis_output_guard_failed", details: { trigger: "completion_truth_passed", reason: truthFinalizeResult.reason } }).catch((e: unknown) => console.warn(`[SYNTH-GUARD] Audit log write failed for session ${sessionId}:`, (e instanceof Error ? e.message : String(e))));
                } else {
                  console.log(`[SYNTH-GUARD] Session ${sessionId}: Atomic finalization returned !success after truth (benign): ${truthFinalizeResult.reason}`);
                }
              }
            }
          }
        } else {
          if (postSynthFresh.status === "finalizing") {
            const nonDecisionFinalizeResult = await gatedAtomicFinalize(sessionId, routePhases.length, routePhases);
            if (!nonDecisionFinalizeResult.success) {
              const ndIsSynthMissing = nonDecisionFinalizeResult.reason?.includes("synthesizedOutput") || nonDecisionFinalizeResult.reason?.includes("NULL or empty");
              if (ndIsSynthMissing) {
                console.error(`[SYNTH-GUARD] Session ${sessionId}: Atomic finalization failed (non-decision) — ${nonDecisionFinalizeResult.reason}. Session transitioned to failed by guard.`);
                await storage.createAuditLog({ sessionId, action: "synthesis_output_guard_failed", details: { trigger: "non_decision_completion", reason: nonDecisionFinalizeResult.reason } }).catch((e: unknown) => console.warn(`[SYNTH-GUARD] Audit log write failed for session ${sessionId}:`, (e instanceof Error ? e.message : String(e))));
              } else {
                console.log(`[SYNTH-GUARD] Session ${sessionId}: Atomic finalization returned !success (non-decision, benign): ${nonDecisionFinalizeResult.reason}`);
              }
            }
          }
        }
      } catch (ctErr) {
        const failAI = (await storage.getSession(sessionId))?.adaptiveIntelligence as Record<string, unknown> | undefined;
        if (failAI?.isDecisionSession) {
          console.error(`[COMPLETION-TRUTH] Session ${sessionId}: Error during decision completion check — marking FAILED:`, ctErr);
          await storage.createAuditLog({
            sessionId,
            action: "completion_truth_error",
            details: { error: String(ctErr), failureCode: "completion_truth_error" },
          }).catch((e: unknown) => console.warn(`[COMPLETION-TRUTH] Audit log write failed for session ${sessionId}:`, (e instanceof Error ? e.message : String(e))));
          await failSession(sessionId, routePhases.length, "Routes terminal write (route_failed)").catch(err =>
            console.error(`[SEQ] Failed to mark decision session ${sessionId} as failed:`, err)
          );
          await storage.updateSessionStandardError(sessionId, `completion_truth_error: Completion truth check error — ${String(ctErr)}`).catch((e: unknown) => console.warn(`[COMPLETION-TRUTH] updateSessionStandardError failed for session ${sessionId}:`, (e instanceof Error ? e.message : String(e))));
          await storage.updateSessionAdaptiveIntelligence(sessionId, {
            completionTruthFailure: { failureCode: "completion_truth_error", reason: String(ctErr), timestamp: Date.now() },
            failureReasonCode: "completion_truth_error",
            failureReasonHuman: `Completion truth check error: ${String(ctErr)}`,
            triggeringPhase: "completion_truth_gate",
          }).catch((e: unknown) => console.warn(`[COMPLETION-TRUTH] updateSessionAdaptiveIntelligence failed for session ${sessionId}:`, (e instanceof Error ? e.message : String(e))));
        } else {
          console.error(`[COMPLETION-TRUTH] Session ${sessionId}: Error during check — attempting atomic finalization for non-decision session:`, ctErr);
          const errorFinalizeResult = await gatedAtomicFinalize(sessionId, routePhases.length, routePhases).catch((e: unknown) => { console.warn(`[SYNTH-GUARD] gatedAtomicFinalize failed for session ${sessionId}:`, (e instanceof Error ? e.message : String(e))); return null; });
          if (!errorFinalizeResult?.success) {
            const errReason = errorFinalizeResult?.reason || "atomic finalization failed during error recovery";
            const errIsSynthMissing = errReason.includes("synthesizedOutput") || errReason.includes("NULL or empty");
            if (errIsSynthMissing) {
              console.error(`[SYNTH-GUARD] Session ${sessionId}: Atomic finalization failed in error fallback — ${errReason}. Session transitioned to failed by guard.`);
            } else {
              console.log(`[SYNTH-GUARD] Session ${sessionId}: Atomic finalization returned !success in error fallback (benign): ${errReason}`);
            }
            await failSession(sessionId, routePhases.length, "Routes terminal write (route_failed)").catch(err =>
              console.error(`[SEQ] Failed to mark session ${sessionId} as failed:`, err)
            );
            await storage.updateSessionStandardError(sessionId, `SYNTHESIS_OUTPUT_MISSING: ${errReason}`).catch((e: unknown) => console.warn(`[SYNTH-GUARD] updateSessionStandardError failed for session ${sessionId}:`, (e instanceof Error ? e.message : String(e))));
            await storage.createAuditLog({ sessionId, action: "synthesis_output_guard_failed", details: { trigger: "completion_truth_error_fallback", reason: errReason, error: String(ctErr) } }).catch((e: unknown) => console.warn(`[SYNTH-GUARD] Audit log write failed for session ${sessionId}:`, (e instanceof Error ? e.message : String(e))));
          }
        }
      }
    }

    const postTruthSession = await storage.getSession(sessionId);

    if (postTruthSession && (postTruthSession.status === "completed" || postTruthSession.status === "completed_with_errors")) {
      try {
        const compressionAiData = (postTruthSession.adaptiveIntelligence as Record<string, any>) || {};
        const compressionHasPublicDecision = !!(compressionAiData.publicDecisionOutput && typeof compressionAiData.publicDecisionOutput === "string" && compressionAiData.publicDecisionOutput.length > 30);
        let rawOutput: string | null;
        if (compressionHasPublicDecision) {
          rawOutput = compressionAiData.publicDecisionOutput.slice(0, 50000);
        } else {
          const completedLogs = await storage.getAuditLogs(sessionId);
          const completedPassedLogs = completedLogs.filter(l => l.action === "phase_passed" && l.output);
          rawOutput = completedPassedLogs[0]?.output?.slice(0, 50000) || null;
        }
        const sanitized = rawOutput ? sanitizeProtocolOutput(rawOutput) : null;
        const sessionMode = (postTruthSession.displayMode as DisplayMode) || "STANDARD";
        const compressionMeta = compressOutput(sanitized, rawOutput, sessionMode);
        await storage.updateSessionCompressionMetadata(sessionId, {
          displayMode: sessionMode,
          renderedCompressionLevel: compressionMeta.renderedCompressionLevel,
          hasExpandableDeepView: compressionMeta.hasExpandableDeepView,
          decisiveReasoningElements: compressionMeta.decisiveReasoningElements,
          compressionIntegrityPass: compressionMeta.compressionIntegrityPass,
        });
      } catch (compErr) {
        console.error(`[SEQ] Failed to persist compression metadata for session ${sessionId}:`, compErr);
      }
    }

    const resolvedEmail = postTruthSession?.notifyEmail || notifyEmail || undefined;
    const emailStatus = postTruthSession?.status || "completed";
    console.log(`[EMAIL] Attempting completion notification for session ${sessionId} — status=${emailStatus}, recipient=${resolvedEmail || "(none)"}, smtpConfigured=${isEmailConfigured()}`);
    const completionEmailClaimed = await storage.createAuditLogIfAbsent({ sessionId, action: "completion_email_sent", details: { status: emailStatus, sentAt: Date.now(), via: "seq_loop" } });
    if (completionEmailClaimed) {
      try {
        const emailResult = await sendCompletionNotification(sessionId, emailStatus, resolvedEmail);
        if (emailResult.sent) {
          console.log(`[EMAIL] Completion notification sent successfully for session ${sessionId} to ${emailResult.email}`);
        } else {
          console.warn(`[EMAIL] Completion notification not sent for session ${sessionId}: ${emailResult.reason}`);
        }
      } catch (e) {
        console.error(`[SEQ] Email notification error for session ${sessionId}:`, e);
      }
    }

    try {
      const completedSession = await storage.getSession(sessionId);
      if (completedSession && completedSession.inviteCodeId && (completedSession.status === "completed" || completedSession.status === "completed_with_errors")) {
        const { checkAndGrantReferralRewards } = await import("./lib/rewards");
        await checkAndGrantReferralRewards(completedSession.inviteCodeId);
      }
    } catch (rewardErr) {
      console.error(`[REWARDS] Failed to check referral rewards for session ${sessionId}:`, rewardErr);
    }
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    console.error(`[SEQ] Session ${sessionId} loop CRASHED — original error: ${errMsg}`, err);

    let errSession: Awaited<ReturnType<typeof storage.getSession>> | null = null;
    try {
      errSession = await storage.getSession(sessionId);
    } catch (getErr) {
      console.error(`[SEQ] Failed to get session ${sessionId} during error handling:`, getErr);
    }
    const errPhaseIndex = errSession?.currentPhaseIndex ?? 0;

    try {
      await storage.markSessionFailedWithRetry(sessionId, errPhaseIndex, `Execution error: ${errMsg}`);
      // V1-only mirror; V2 dispatches the failure envelope at the gate.
      const { legacyTerminalWriteShouldBypass: _bypass2490 } =
        await import("./lib/runtime/terminal-outcome/feature-flag");
      const { legacyWriteFinalizationStatusColumns: _legacyFin2490 } =
        await import("./lib/runtime/terminal-outcome/legacy-fallback");
      if (!_bypass2490()) {
        await _legacyFin2490(sessionId, "execution_failure", "failed", `Execution error: ${errMsg}`);
      }
    } catch (statusErr) {
      console.error(`[SEQ] Failed to update session ${sessionId} status to failed:`, statusErr);
    }

    try {
      await storage.restoreSessionCredits(sessionId);
    } catch (creditErr) {
      console.error(`[SEQ] Failed to restore credits for session ${sessionId}:`, creditErr);
    }

    // Fix #1289 — invariant: finalOutput must never be null for any completed session.
    // If the loop crashed before producing synthesizedOutput (early init failure, 0-2
    // phases), write a minimal advisory body now so the session is never silently dead.
    // The existing >=3-phase partial synthesis below may overwrite this with richer content.
    try {
      const preCheckSession = await storage.getSession(sessionId);
      const alreadyHasOutput =
        preCheckSession?.synthesizedOutput &&
        preCheckSession.synthesizedOutput.trim().length > 10;
      if (!alreadyHasOutput) {
        const initFailureBody =
          `The system encountered an initialization issue before completing analysis. ` +
          `This is a system error, not a limitation of the question.\n\n` +
          `**What this means.** The analysis pipeline was interrupted before it could ` +
          `generate a response. The question itself is valid and can be answered on a retry.\n\n` +
          `WHEN TO RETRY: This type of error is transient. Submitting the same question ` +
          `again will typically produce a full analysis.`;
        await storage.updateSessionSynthesizedOutput(sessionId, initFailureBody);
        const { persistCanonicalTerminalState } = await import("./lib/runtime/finalization-gate");
        await persistCanonicalTerminalState(
          sessionId,
          preCheckSession?.status ?? null,
          "completed_with_errors",
          "delivered",
          {
            reason: "initialization_failure",
            publicationReasonCodeOverride: "ADVISORY_INITIALIZATION_FAILURE",
          },
        );
        console.log(`[SEQ] Session ${sessionId}: initialization_failure advisory fallback written — finalOutput guaranteed non-null`);
      }
    } catch (fallbackErr) {
      console.error(`[SEQ] Session ${sessionId}: Advisory fallback write failed (non-fatal):`, fallbackErr);
    }

    if (completedPhaseIds.size >= 3) {
      try {
        const synthLogs = await storage.getAuditLogs(sessionId);
        const synthPhaseOutputs = synthLogs
          .filter(l => l.action === "phase_passed" && l.output)
          .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
          .map(l => ({ phaseId: l.details?.phaseId || "unknown", output: l.output || "" }));

        if (synthPhaseOutputs.length >= 3) {
          const { synthesizeFinalAnswer } = await import("./lib/runtime/final-answer-synthesizer");
          const synthInputLog = synthLogs.find(l => l.action === "session_input");
          const synthOriginalInput = synthInputLog?.prompt || input;
          const synthRouteProfile = (errSession?.routeProfile as string) || "standard";

          const partialResult = await synthesizeFinalAnswer({
            originalUserInput: synthOriginalInput,
            phaseOutputs: synthPhaseOutputs,
            standardOutput: errSession?.standardOutput || "",
            routeProfile: synthRouteProfile,
            integrityScore: 0,
            totalRetries: 0,
            phaseCount: routePhases.length,
            completionStatus: "failed",
          });
          if (partialResult?.synthesizedOutput) {
            const partialWarning = `\n\n---\n⚠️ Note: This analysis was generated from partial results (${completedPhaseIds.size} of ${routePhases.length} phases completed). Some sections may be incomplete.`;
            try {
              await storage.updateSessionSynthesizedOutput(sessionId, partialResult.synthesizedOutput + partialWarning);
            } catch (synthWriteErr) {
              console.error(`[SEQ] Session ${sessionId}: Failed to write partial synthesis output:`, synthWriteErr);
            }
            try {
              await degradeSession(sessionId, errPhaseIndex, "Routes terminal write (route_degraded)");
            } catch (statusWriteErr) {
              console.error(`[SEQ] Session ${sessionId}: Failed to update status to completed_with_errors:`, statusWriteErr);
            }
            console.log(`[SEQ] Session ${sessionId}: Partial synthesis generated from ${completedPhaseIds.size} completed phases`);
          }
        }
      } catch (synthErr) {
        console.error(`[SEQ] Session ${sessionId}: Failed to generate partial synthesis:`, synthErr);
      }
    }

    try {
      const resolvedErrEmail = errSession?.notifyEmail || notifyEmail || undefined;
      const completionEmailClaimed = await storage.createAuditLogIfAbsent({ sessionId, action: "completion_email_sent", details: { status: "failed", sentAt: Date.now(), via: "seq_loop_error" } });
      if (completionEmailClaimed) {
        sendCompletionNotification(sessionId, "failed", resolvedErrEmail).catch(e => {
          console.error(`[SEQ] Email notification error for session ${sessionId}:`, e);
        });
      }
    } catch (notifErr) {
      console.error(`[SEQ] Session ${sessionId}: Failed to send failure notification:`, notifErr);
    }

    console.error(`[SEQ] Session ${sessionId} loop terminated — original error: ${errMsg}`);
  } finally {
    activeSequentialLoops.delete(sessionId);
    sessionAbortControllers.delete(sessionId);
  }
}


export async function seedDatabase() {
  const protocolDef = loadProtocolDefinition();
  const protocols = await storage.getProtocols();
  if (protocols.length === 0) {
    await storage.createProtocol({
      name: protocolDef.metadata.name,
      version: protocolDef.metadata.version,
      description: `${protocolDef.metadata.codename}. ${protocolDef.metadata.description}`,
      definition: {
        phases: protocolDef.phases,
        metadata: protocolDef.metadata,
      },
    });
    console.log("[RESONANCE] Protocol seeded:", protocolDef.metadata.name, protocolDef.metadata.version);
  } else {
    // Always update the existing protocol to reflect the latest JSON definition
    const existing = protocols[0];
    await storage.updateProtocol(existing.id, {
      name: protocolDef.metadata.name,
      version: protocolDef.metadata.version,
      description: `${protocolDef.metadata.codename}. ${protocolDef.metadata.description}`,
      definition: {
        phases: protocolDef.phases,
        metadata: protocolDef.metadata,
      },
    });
    console.log("[RESONANCE] Protocol definition refreshed from JSON:", protocolDef.metadata.name, protocolDef.metadata.version);
  }

  // Patent validation campaign capability code (Task #850).
  // Holders of this code may launch the patent_readiness_suite_v* harness via
  // the validation campaign endpoints. The code itself does NOT bypass any
  // enforcement gate inside sessions — it gates orchestrator access only.
  try {
    const existing = await storage.getInviteCodeByCode("PATENT_FULL_VALIDATION");
    if (!existing) {
      await storage.createInviteCode(
        "Patent Validation Campaign (Task #850)",
        100000,
        "PATENT_FULL_VALIDATION",
        false,
        null,
        20,
      );
      console.log("[RESONANCE] Patent validation invite code seeded: PATENT_FULL_VALIDATION");
    }
  } catch (e) {
    console.error("[RESONANCE] Failed to seed PATENT_FULL_VALIDATION invite code:", e);
  }
}

const COOKIE_OPTIONS = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "strict" as const,
  path: "/",
  maxAge: 7 * 24 * 60 * 60 * 1000,
};

function getSessionToken(req: any): string | undefined {
  return req.cookies?.resonance_session || req.headers["x-session-token"] as string | undefined;
}

// ── TASK #686: Exported for testing — core logic of the clarification watchdog ──
// Detects sessions in awaiting_clarification status whose deadline has expired,
// logs a timeout clarification_answer, resets status to in_progress, and
// triggers background finalizeSession. Deduplication guards prevent double-processing
// by the watchdog and the /clarify endpoint.
export async function runClarificationWatchdogTick(): Promise<{ processed: number; skipped: number }> {
  let processed = 0;
  let skipped = 0;
  const overdueClarifications = await db
    .select()
    .from(sessions)
    .where(
      and(
        eq(sessions.status, "awaiting_clarification"),
        sql`${sessions.clarificationDeadline} IS NOT NULL`,
        sql`${sessions.clarificationDeadline} < NOW()`
      )
    );

  for (const clarSession of overdueClarifications) {
    try {
      const clarAuditLogs = await storage.getAuditLogs(clarSession.id);
      const clarSessionFresh = await storage.getSession(clarSession.id);
      if (!clarSessionFresh || clarSessionFresh.status !== "awaiting_clarification") {
        skipped++;
        continue;
      }
      if (clarAuditLogs.some(l => l.action === "clarification_answer")) {
        skipped++;
        continue;
      }
      const clarInputLog = clarAuditLogs.find(l => l.action === "session_input");
      const clarUserInput = clarInputLog?.prompt || "";

      await storage.createAuditLog({
        sessionId: clarSession.id,
        action: "clarification_answer",
        details: { question: clarSession.clarificationQuestion, answer: "(timeout — auto-resumed)", answeredAt: Date.now() },
      });

      await storage.updateSessionStatus(clarSession.id, "in_progress", clarSession.currentPhaseIndex ?? -1);

      if (clarSession.notifyEmail) {
        // Task #681 / #689: atomically claim the right to send the email via INSERT ON CONFLICT
        // DO NOTHING so the watchdog and the clarify endpoint can never both fire.
        const claimed = await storage.createAuditLogIfAbsent({ sessionId: clarSession.id, action: "clarification_timeout_email_sent", details: { sentAt: Date.now(), via: "watchdog" } });
        if (claimed) {
          sendClarificationTimeoutNotification(clarSession.id, clarSession.clarificationQuestion ?? null, clarSession.notifyEmail).catch(e =>
            console.error(`[CLARIFICATION-WATCHDOG] Failed to send timeout notification for session ${clarSession.id}:`, e)
          );
        }
      }

      (async (sid: number, input: string, phaseIdx: number) => {
        try {
          const { finalizeSession } = await import("./lib/runtime/phase-controller");
          await finalizeSession(sid, input);
          const post = await storage.getSession(sid);
          storage.setSessionClarification(sid, null, null).catch(() => {});
          if (!["completed", "failed", "interrupted", "hardlocked"].includes(post?.status ?? "")) {
            await failSession(sid, phaseIdx, "Routes terminal write (route_failed)").catch(() => {});
          }
        } catch (clarResumeErr: unknown) {
          console.error(`[CLARIFICATION-WATCHDOG] Session ${sid}: auto-resume finalization failed:`, clarResumeErr);
          await failSession(sid, phaseIdx, "Routes terminal write (route_failed)").catch(() => {});
        }
      })(clarSession.id, clarUserInput, clarSession.currentPhaseIndex ?? -1);

      processed++;
    } catch (clarSessionErr: unknown) {
      console.error(`[CLARIFICATION-WATCHDOG] Error processing session ${clarSession.id}:`, clarSessionErr);
    }
  }
  return { processed, skipped };
}

export async function registerRoutes(
  httpServer: Server,
  app: Express
): Promise<Server> {
  // Task #1052 step 4 (#779): legacy delegate registration removed.
  // The Governor now imports detectPhaseRoute / evaluateRouteAdaptation /
  // applyRouteAdaptation directly from route-detection.ts at module load
  // time, so there is no first-call slot-filling sequence to manage from
  // this entry point. Task #1459 (#779) verified: no remaining legacy
  // registration call sites — all routing flows use Governor wrappers.

  app.use(cookieParser());
  app.use(adminCacheHeaders);
  app.use(publicResponseLeakGuard);

  await registerAuthRoutes(app);

  // Task #758: mount domain routers extracted from this monolith.
  // See server/routers/index.ts for the list of extracted domains and the
  // remaining handlers still inline below.
  const { mountDomainRouters } = await import("./routers");
  mountDomainRouters(app);

  // Task #758: shared background worker registry (overlap-safe, shutdown-aware).
  const { registerWorker } = await import("./lib/background");

  // --- STARTUP: ensure sessions.user_session_id column exists ---
  await db.execute(sql`
    ALTER TABLE sessions ADD COLUMN IF NOT EXISTS user_session_id integer
  `).catch(err => console.error("[STARTUP] Failed to ensure user_session_id column:", err));

  await db.execute(sql`
    ALTER TABLE sessions ADD COLUMN IF NOT EXISTS objective_scores jsonb
  `).catch(err => console.error("[STARTUP] Failed to ensure objective_scores column:", err));

  await db.execute(sql`
    ALTER TABLE sessions ADD COLUMN IF NOT EXISTS notify_email text
  `).catch(err => console.error("[STARTUP] Failed to ensure notify_email column:", err));

  await db.execute(sql`
    ALTER TABLE sessions ADD COLUMN IF NOT EXISTS last_phase_completed_at timestamp
  `).catch(err => console.error("[STARTUP] Failed to ensure last_phase_completed_at column:", err));

  await db.execute(sql`
    DELETE FROM credibility_scores WHERE id NOT IN (
      SELECT DISTINCT ON (claim_id) id FROM credibility_scores ORDER BY claim_id, updated_at DESC
    )
  `).catch(err => console.error("[STARTUP] Failed to deduplicate credibility_scores:", err));

  await db.execute(sql`
    CREATE UNIQUE INDEX IF NOT EXISTS credibility_scores_claim_id_unique ON credibility_scores (claim_id)
  `).catch(err => console.error("[STARTUP] Failed to ensure credibility_scores unique index:", err));

  // Task #689: deduplicate any pre-existing duplicate clarification timeout email rows,
  // then create the partial unique index to prevent future duplicates atomically.
  await db.execute(sql`
    DELETE FROM audit_logs
    WHERE action = 'clarification_timeout_email_sent'
      AND id NOT IN (
        SELECT DISTINCT ON (session_id) id
        FROM audit_logs
        WHERE action = 'clarification_timeout_email_sent'
        ORDER BY session_id, id DESC
      )
  `).catch(err => console.error("[STARTUP] Failed to deduplicate clarification_timeout_email_sent rows:", err));
  await db.execute(sql`
    CREATE UNIQUE INDEX IF NOT EXISTS audit_logs_clarification_timeout_email_sent_unique
      ON audit_logs (session_id)
      WHERE action = 'clarification_timeout_email_sent'
  `).catch(err => console.error("[STARTUP] Failed to ensure audit_logs clarification dedup index:", err));

  // Task #693: deduplicate any pre-existing duplicate stuck-session email rows,
  // then create the partial unique index to prevent future duplicates atomically.
  await db.execute(sql`
    DELETE FROM audit_logs
    WHERE action = 'stuck_session_email_sent'
      AND id NOT IN (
        SELECT DISTINCT ON (session_id) id
        FROM audit_logs
        WHERE action = 'stuck_session_email_sent'
        ORDER BY session_id, id DESC
      )
  `).catch(err => console.error("[STARTUP] Failed to deduplicate stuck_session_email_sent rows:", err));
  await db.execute(sql`
    CREATE UNIQUE INDEX IF NOT EXISTS audit_logs_stuck_session_email_sent_unique
      ON audit_logs (session_id)
      WHERE action = 'stuck_session_email_sent'
  `).catch(err => console.error("[STARTUP] Failed to ensure audit_logs stuck session email dedup index:", err));

  // Task #702: deduplicate any pre-existing duplicate run-start email rows,
  // then create the partial unique index to prevent future duplicates atomically.
  await db.execute(sql`
    DELETE FROM audit_logs
    WHERE action = 'run_start_email_sent'
      AND id NOT IN (
        SELECT DISTINCT ON (session_id) id
        FROM audit_logs
        WHERE action = 'run_start_email_sent'
        ORDER BY session_id, id DESC
      )
  `).catch(err => console.error("[STARTUP] Failed to deduplicate run_start_email_sent rows:", err));
  await db.execute(sql`
    CREATE UNIQUE INDEX IF NOT EXISTS audit_logs_run_start_email_sent_unique
      ON audit_logs (session_id)
      WHERE action = 'run_start_email_sent'
  `).catch(err => console.error("[STARTUP] Failed to ensure audit_logs run start email dedup index:", err));

  // Task #702: deduplicate any pre-existing duplicate completion email rows,
  // then create the partial unique index to prevent future duplicates atomically.
  await db.execute(sql`
    DELETE FROM audit_logs
    WHERE action = 'completion_email_sent'
      AND id NOT IN (
        SELECT DISTINCT ON (session_id) id
        FROM audit_logs
        WHERE action = 'completion_email_sent'
        ORDER BY session_id, id DESC
      )
  `).catch(err => console.error("[STARTUP] Failed to deduplicate completion_email_sent rows:", err));
  await db.execute(sql`
    CREATE UNIQUE INDEX IF NOT EXISTS audit_logs_completion_email_sent_unique
      ON audit_logs (session_id)
      WHERE action = 'completion_email_sent'
  `).catch(err => console.error("[STARTUP] Failed to ensure audit_logs completion email dedup index:", err));

  // --- STARTUP: detect restart-interrupted sessions & auto-resume or restore tokens ---
  (async () => {
    await bindGate;
    console.log("[BOOT-BG] starting: startup orphan cleanup + interrupted-session recovery");
    const sessionsToAutoResume: { session: Session; input: string; provider: string }[] = [];
    const refundedSessionIds = new Set<number>();

    // Recency guard window: do not act on candidates whose last activity is within this
    // window. A phase execution or session updated within the last 60 seconds may belong
    // to a process that is still draining or has just exited.
    const RECENCY_GUARD_MS = 60_000;
    // Startup lock TTL: a prior sweep lock older than this is considered stale and may be
    // overwritten. Must be longer than the time it takes to complete the sweep.
    const LOCK_TTL_MS = 120_000;
    const sweepStartedAt = new Date().toISOString();

    // DB-backed startup lock — provides cross-process safety.
    // Two processes starting within LOCK_TTL_MS of each other: only one can INSERT/UPDATE
    // the lock row with the current timestamp. The loser sees a row whose updated_at is
    // too recent and skips the destructive sweep entirely.
    const lockKey = "startup_orphan_cleanup_lock";
    const lockTtlCutoff = new Date(Date.now() - LOCK_TTL_MS);
    try {
      // Atomically acquire the lock: insert or update only when no recent lock exists.
      // Uses raw SQL so we can express the conditional upsert in a single round trip.
      const lockResult = await db.execute(sql`
        INSERT INTO app_settings (key, value, updated_at)
        VALUES (${lockKey}, ${sweepStartedAt}, NOW())
        ON CONFLICT (key) DO UPDATE
          SET value = ${sweepStartedAt}, updated_at = NOW()
          WHERE app_settings.updated_at < ${lockTtlCutoff}
        RETURNING updated_at
      `);
      if (!lockResult.rows || lockResult.rows.length === 0) {
        // Lock row exists and is recent — another process already owns this sweep.
        const [existingLock] = await db.execute(sql`
          SELECT value, updated_at FROM app_settings WHERE key = ${lockKey}
        `).then(r => r.rows as { value: string; updated_at: Date }[]);
        const priorSweepStartedAt = existingLock?.value ?? "unknown";
        console.warn(`[startup] Destructive orphan cleanup skipped — lock held by prior sweep started at ${priorSweepStartedAt} (within ${LOCK_TTL_MS / 1000}s TTL). Two-startup guard active.`);
        console.log(JSON.stringify({
          event: "startup_orphan_cleanup",
          sweepStartedAt,
          outcome: "skipped_lock_held",
          priorSweepStartedAt,
          phaseExecutions: { candidatesFound: 0, actedOn: 0, skippedRecent: 0, alreadyProcessed: 0 },
          sessions: { candidatesFound: 0, actedOn: 0, skippedRecent: 0, alreadyProcessed: 0 },
          recencyGuardMs: RECENCY_GUARD_MS,
          lockTtlMs: LOCK_TTL_MS,
        }));
        return;
      }
    } catch (lockErr) {
      // Lock acquisition failed (transient DB error or schema issue). Fail-closed:
      // do not run destructive maintenance without confirmed exclusive ownership.
      // Emit a structured event so operators can identify the skipped sweep.
      console.error("[startup] Failed to acquire startup orphan cleanup lock — skipping destructive sweep (fail-closed):", lockErr);
      console.log(JSON.stringify({
        event: "startup_orphan_cleanup",
        sweepStartedAt,
        outcome: "skipped_lock_error",
        error: String(lockErr),
        phaseExecutions: { candidatesFound: 0, actedOn: 0, skippedRecent: 0, alreadyProcessed: 0 },
        sessions: { candidatesFound: 0, actedOn: 0, skippedRecent: 0, alreadyProcessed: 0 },
        recencyGuardMs: RECENCY_GUARD_MS,
        lockTtlMs: LOCK_TTL_MS,
      }));
      return;
    }

    const recencyCutoff = new Date(Date.now() - RECENCY_GUARD_MS);

    try {
      const interrupted = await storage.detectAndMarkInterruptedSessions(recencyCutoff);
      if (interrupted.length > 0) {
        console.log(`[startup] Detected ${interrupted.length} restart-interrupted session(s).`);
        for (const s of interrupted) {
          if (s.synthesizedOutput) {
            await db.update(sessions)
              .set({ status: "completed_with_errors", updatedAt: new Date() })
              .where(eq(sessions.id, s.id));
            console.log(`[startup] Session ${s.id}: Interrupted session has synthesis output — rescued as completed_with_errors`);
            await storage.createAuditLog({
              sessionId: s.id,
              action: "session_rescued_after_restart",
              details: { sessionId: s.id, reason: "synthesized_output present on interrupted session; marked completed_with_errors" },
            });
            continue;
          }
          let hasProgress = s.currentPhaseIndex > 0;
          if (!hasProgress) {
            const execs = await db.select().from(phaseExecutions)
              .where(and(eq(phaseExecutions.sessionId, s.id), eq(phaseExecutions.status, "passed")));
            hasProgress = execs.length > 0;
          }
          if (hasProgress) {
            const logs = await storage.getAuditLogs(s.id, 200);
            const inputLog = logs.find(l => l.action === "session_input");
            if (inputLog?.prompt) {
              const provider = (s.provider as string) || "openai";
              sessionsToAutoResume.push({ session: s, input: inputLog.prompt, provider });
              console.log(`[startup] Session ${s.id}: Collected for auto-resume from phase ${s.currentPhaseIndex}`);
              continue;
            } else {
              console.warn(`[startup] Session ${s.id}: Has progress but no recoverable input — falling back to interrupted + refund`);
            }
          }
          if (!refundedSessionIds.has(s.id)) {
            await storage.restoreSessionCredits(s.id);
            refundedSessionIds.add(s.id);
          }
          await storage.createAuditLog({
            sessionId: s.id,
            action: "session_interrupted_by_restart",
            details: { sessionId: s.id, lastPhaseIndex: s.currentPhaseIndex },
          });
        }
      }

      const alreadyProcessedIds = new Set(interrupted.map(s => s.id));
      const orphanedSessions = await db.select().from(sessions)
        .where(sql`status IN ('in_progress', 'running') AND route_profile NOT IN ('sequential_test', 'test_mode')`);

      let sessionsActedOn = 0;
      let sessionsSkippedRecent = 0;
      let sessionsAlreadyProcessed = 0;

      for (const orphan of orphanedSessions) {
        if (alreadyProcessedIds.has(orphan.id)) {
          continue;
        }

        // Recency guard: skip sessions that were updated very recently — they may belong
        // to a process that is still draining (hot restart within RECENCY_GUARD_MS window).
        if (orphan.updatedAt && orphan.updatedAt > recencyCutoff) {
          console.log(`[startup] Session ${orphan.id}: Skipped — recent activity at ${orphan.updatedAt.toISOString()} (within ${RECENCY_GUARD_MS / 1000}s recency guard)`);
          sessionsSkippedRecent++;
          continue;
        }

        // Synthesis rescue: session crashed during finalization but output already written.
        // Use conditional write (WHERE status IN ...) — idempotent if already transitioned.
        if (orphan.synthesizedOutput) {
          const rescued = await db.update(sessions)
            .set({ status: "completed_with_errors", updatedAt: new Date() })
            .where(and(eq(sessions.id, orphan.id), sql`status IN ('in_progress', 'running')`))
            .returning({ id: sessions.id });
          if (rescued.length === 0) {
            console.log(`[startup] Session ${orphan.id}: Already processed by prior sweep (synthesis rescue skipped)`);
            sessionsAlreadyProcessed++;
            continue;
          }
          console.log(`[startup] Session ${orphan.id}: Synthesis already complete — rescued as completed_with_errors`);
          await storage.createAuditLog({
            sessionId: orphan.id,
            action: "session_rescued_after_restart",
            details: { sessionId: orphan.id, reason: "synthesized_output present; marked completed_with_errors" },
          });
          sessionsActedOn++;
          continue;
        }

        const execs = await db.select().from(phaseExecutions)
          .where(and(eq(phaseExecutions.sessionId, orphan.id), eq(phaseExecutions.status, "passed")));
        const hasProgress = orphan.currentPhaseIndex > 0 || execs.length > 0;

        if (hasProgress) {
          const logs = await storage.getAuditLogs(orphan.id, 200);
          const inputLog = logs.find(l => l.action === "session_input");
          if (inputLog?.prompt) {
            const provider = (orphan.provider as string) || "openai";
            // Conditional write: only transition if still in a live state.
            const transitioned = await db.update(sessions)
              .set({ status: "interrupted", updatedAt: new Date() })
              .where(and(eq(sessions.id, orphan.id), sql`status IN ('in_progress', 'running')`))
              .returning({ id: sessions.id });
            if (transitioned.length === 0) {
              console.log(`[startup] Session ${orphan.id}: Already processed by prior sweep (auto-resume skipped)`);
              sessionsAlreadyProcessed++;
              continue;
            }
            sessionsToAutoResume.push({ session: { ...orphan, status: "interrupted" }, input: inputLog.prompt, provider });
            console.log(`[startup] Session ${orphan.id}: Collected for auto-resume from phase ${orphan.currentPhaseIndex} (${execs.length} passed)`);
            sessionsActedOn++;
            continue;
          } else {
            console.warn(`[startup] Session ${orphan.id}: Has progress but no recoverable input — falling back to interrupted + refund`);
            const transitioned = await db.update(sessions)
              .set({ status: "interrupted", updatedAt: new Date() })
              .where(and(eq(sessions.id, orphan.id), sql`status IN ('in_progress', 'running')`))
              .returning({ id: sessions.id });
            if (transitioned.length === 0) {
              console.log(`[startup] Session ${orphan.id}: Already processed by prior sweep (interrupt skipped)`);
              sessionsAlreadyProcessed++;
              continue;
            }
          }
        } else {
          // V1-only orphan failure write; V2 watchdog handles via the chokepoint.
          const { legacyTerminalWriteShouldBypass: _bypass3015 } =
            await import("./lib/runtime/terminal-outcome");
          if (_bypass3015()) {
            console.log(`[startup] Session ${orphan.id}: V2 active — orphan failure deferred to V2 watchdog`);
            sessionsAlreadyProcessed++;
            continue;
          }
          // Conditional write: only mark failed if still in a live state.
          // Restore failure metadata (outputStatus, finalStatus, failureReason) that
          // markSessionFailedWithRetry would have written, so session records are complete.
          const { legacyOrphanRecoveryFailedColumns: _legacyOrphan3010 } =
            await import("./lib/runtime/terminal-outcome/legacy-fallback");
          const transitioned = await _legacyOrphan3010(
            orphan.id,
            "Orphaned session from restart (no progress)",
          );
          if (transitioned.length === 0) {
            console.log(`[startup] Session ${orphan.id}: Already processed by prior sweep (fail skipped)`);
            sessionsAlreadyProcessed++;
            continue;
          }
          console.log(`[startup] Session ${orphan.id}: No progress — marked failed`);
        }
        // Only restore credits and audit log if we actually performed the state transition.
        if (!refundedSessionIds.has(orphan.id)) {
          await storage.restoreSessionCredits(orphan.id);
          refundedSessionIds.add(orphan.id);
        }
        await storage.createAuditLog({
          sessionId: orphan.id,
          action: "session_interrupted_by_restart",
          details: { sessionId: orphan.id, lastPhaseIndex: orphan.currentPhaseIndex, previousStatus: orphan.status, hadProgress: hasProgress },
        });
        sessionsActedOn++;
      }
      if (orphanedSessions.length > 0) {
        console.log(`[startup] Processed ${orphanedSessions.length} orphaned session(s) from restart (acted: ${sessionsActedOn}, skipped-recent: ${sessionsSkippedRecent}, already-processed: ${sessionsAlreadyProcessed}).`);
      }

      // Phase execution orphan cleanup.
      // The WHERE clause (status IN ('executing','retrying','running')) is naturally idempotent:
      // a second sweep finds candidates already in 'failed' and matches zero rows.
      // The recency guard additionally excludes executions with recent activity — evidence
      // they may belong to a still-live or just-terminated process.
      //
      // Pre-flight counts: scan live-state rows and separately count recently-failed rows
      // that were likely processed by a prior sweep in this boot window.
      const [phaseCountRow] = await db.execute(sql`
        SELECT
          COUNT(*) AS total,
          SUM(CASE WHEN updated_at > ${recencyCutoff} THEN 1 ELSE 0 END) AS recent_count,
          SUM(CASE WHEN updated_at <= ${recencyCutoff} THEN 1 ELSE 0 END) AS stale_count
        FROM phase_executions
        WHERE status IN ('executing', 'retrying', 'running')
      `).then(r => r.rows as { total: string; recent_count: string; stale_count: string }[]);

      // Count rows already in 'failed' that were updated within the lock TTL window.
      // NOTE: this is a heuristic estimate, not exact prior-sweep cardinality — it may
      // include failures from unrelated causes within the same time window. Use for
      // observability/alerting only, not for correctness decisions.
      const lockWindowCutoff = new Date(Date.now() - LOCK_TTL_MS);
      const [phaseAlreadyRow] = await db.execute(sql`
        SELECT COUNT(*) AS already_count
        FROM phase_executions
        WHERE status = 'failed' AND updated_at > ${lockWindowCutoff}
      `).then(r => r.rows as { already_count: string }[]);

      const phaseTotal = parseInt(phaseCountRow?.total ?? "0", 10);
      const phaseRecent = parseInt(phaseCountRow?.recent_count ?? "0", 10);
      const phaseStale = parseInt(phaseCountRow?.stale_count ?? "0", 10);
      const phaseAlreadyProcessed = parseInt(phaseAlreadyRow?.already_count ?? "0", 10);

      if (phaseStale > 0) {
        await db.execute(sql`
          UPDATE phase_executions SET status = 'failed', updated_at = CURRENT_TIMESTAMP
          WHERE status IN ('executing', 'retrying', 'running')
            AND updated_at <= ${recencyCutoff}
        `);
      }

      // Structured audit event — required for postmortem visibility when a deploy
      // coincides with session activity. Distinguishes acted/skipped-recent/already-processed.
      console.log(JSON.stringify({
        event: "startup_orphan_cleanup",
        sweepStartedAt,
        outcome: "completed",
        phaseExecutions: {
          candidatesFound: phaseTotal,
          actedOn: phaseStale,
          skippedRecent: phaseRecent,
          alreadyProcessed: phaseAlreadyProcessed,
        },
        sessions: {
          candidatesFound: orphanedSessions.length,
          actedOn: sessionsActedOn,
          skippedRecent: sessionsSkippedRecent,
          alreadyProcessed: sessionsAlreadyProcessed,
        },
        recencyGuardMs: RECENCY_GUARD_MS,
        lockTtlMs: LOCK_TTL_MS,
      }));
      console.log(`[startup] Marked ${phaseStale} orphaned phase execution(s) as failed (skipped-recent: ${phaseRecent}, already-processed: ${phaseAlreadyProcessed}).`);

      if (sessionsToAutoResume.length > 0) {
        console.log(`[startup] Auto-resuming ${sessionsToAutoResume.length} session(s) with progress...`);
        const protocols = await storage.getProtocols();
        if (!protocols.length) {
          console.error(`[startup] No protocols found — cannot auto-resume. Falling back to interrupted + refund for all ${sessionsToAutoResume.length} session(s).`);
          for (const { session: s } of sessionsToAutoResume) {
            if (!refundedSessionIds.has(s.id)) {
              await storage.restoreSessionCredits(s.id);
              refundedSessionIds.add(s.id);
            }
            await storage.createAuditLog({
              sessionId: s.id,
              action: "session_interrupted_by_restart",
              details: { sessionId: s.id, lastPhaseIndex: s.currentPhaseIndex, autoResumeFailed: true, error: "No protocol available" },
            });
          }
          sessionsToAutoResume.length = 0;
        }
        const protocol = protocols[0];
        const protocolJson = loadProtocolDefinition();
        const protocolDef = protocols.length ? {
          id: protocol.id,
          name: protocol.name,
          version: protocol.version,
          definition: { phases: protocolJson.phases },
        } : null;

        for (const { session: s, input, provider } of sessionsToAutoResume) {
          try {
            await db.update(sessions)
              .set({ status: "in_progress", updatedAt: new Date() })
              .where(eq(sessions.id, s.id));

            await db.execute(sql`
              UPDATE phase_executions SET status = 'pending', updated_at = CURRENT_TIMESTAMP
              WHERE session_id = ${s.id} AND status = 'failed'
                AND phase_id IN (
                  SELECT phase_id FROM phase_executions
                  WHERE session_id = ${s.id}
                  AND status = 'failed'
                  AND phase_id NOT IN (
                    SELECT phase_id FROM phase_executions
                    WHERE session_id = ${s.id} AND status = 'passed'
                  )
                )
            `);

            await storage.createAuditLog({
              sessionId: s.id,
              action: "session_auto_resumed",
              details: {
                sessionId: s.id,
                resumeFromPhaseIndex: s.currentPhaseIndex,
                provider,
                trigger: "server_restart",
              },
            });

            console.log(`[startup] Session ${s.id}: Auto-resuming from phase ${s.currentPhaseIndex} (provider: ${provider})`);

            runSequentialLoop(s.id, input, provider, undefined, protocolDef!, "interpretive").catch(async (err) => {
              console.error(`[startup] Auto-resume failed for session ${s.id}:`, err);
              try {
                await db.update(sessions)
                  .set({ status: "interrupted", updatedAt: new Date() })
                  .where(eq(sessions.id, s.id));
                if (!refundedSessionIds.has(s.id)) {
                  await storage.restoreSessionCredits(s.id);
                  refundedSessionIds.add(s.id);
                }
                await storage.createAuditLog({
                  sessionId: s.id,
                  action: "session_interrupted_by_restart",
                  details: { sessionId: s.id, lastPhaseIndex: s.currentPhaseIndex, autoResumeFailed: true, error: String(err) },
                });
              } catch (fallbackErr) {
                console.error(`[startup] Fallback handling failed for session ${s.id}:`, fallbackErr);
              }
            });
          } catch (resumeErr) {
            console.error(`[startup] Failed to set up auto-resume for session ${s.id}:`, resumeErr);
            await db.update(sessions)
              .set({ status: "interrupted", updatedAt: new Date() })
              .where(eq(sessions.id, s.id));
            if (!refundedSessionIds.has(s.id)) {
              await storage.restoreSessionCredits(s.id);
              refundedSessionIds.add(s.id);
            }
            await storage.createAuditLog({
              sessionId: s.id,
              action: "session_interrupted_by_restart",
              details: { sessionId: s.id, lastPhaseIndex: s.currentPhaseIndex, autoResumeFailed: true, error: String(resumeErr) },
            });
          }
        }
      }
    } catch (err) {
      console.error("[startup] Interrupted session detection error:", err);
    }
  })().then(async () => {
    try {
      const n = await storage.cleanupStaleSessions();
      if (n > 0) console.log(`[startup] Marked ${n} stale in-progress session(s) as failed.`);
    } catch (err) {
      console.error("[STARTUP] Stale session cleanup error:", err);
    }
  }).catch(err => console.error("[STARTUP] Startup IIFE error:", err));

  // --- STARTUP: resume any orphaned sequential_test sessions (background-deferred) ---
  (async () => {
    await bindGate;
    console.log("[BOOT-BG] starting: orphaned sequential_test resume");
    try {
      await new Promise(r => setTimeout(r, 3000));
      const protocols = await storage.getProtocols();
      if (!protocols.length) return;
      const protocol = protocols[0];
      const protocolJson = loadProtocolDefinition();
      const protocolDef = {
        id: protocol.id,
        name: protocol.name,
        version: protocol.version,
        definition: { phases: protocolJson.phases },
      };
      const stuckSessions = await storage.getSessionsByProfile("sequential_test");
      const resumable = stuckSessions.filter(s => s.status === "in_progress");
      if (resumable.length === 0) return;
      console.log(`[SEQ] Found ${resumable.length} orphaned sequential_test session(s) — resuming...`);
      for (const s of resumable) {
        const logs = await storage.getAuditLogs(s.id, 200);
        const inputLog = logs.find(l => l.action === "session_input");
        if (!inputLog?.prompt) {
          console.warn(`[SEQ] Session ${s.id} has no input log — skipping resume`);
          continue;
        }
        const input = inputLog.prompt;
        const provider = (s.provider as string) || "openai";
        console.log(`[SEQ] Resuming session ${s.id} (provider: ${provider}, input: ${input.length} chars)`);
        // BASELINE RULES (non-negotiable — do NOT revert):
        // - NO system prompt: baseline must be raw user message only so the comparison is meaningful
        // - NO hardcoded model: always use the provider the session was created with
        // - skipInspection: true: zero protocol middleware involvement — this is the control group
        // - maxTokens: 8192 to avoid artificial truncation
        if (s.standardOutput == null) {
          (async () => {
            const _baselineHb = setInterval(() => {
              // Touch lastPhaseCompletedAt so cleanupStaleSessions sees activity during a slow baseline call.
              storage.touchLastPhaseCompleted(s.id).catch((e: unknown) => console.warn(`[baseline] touchLastPhaseCompleted failed for session ${s.id}:`, (e instanceof Error ? e.message : String(e))));
              storage.createAuditLog({
                sessionId: s.id,
                action: "baseline_heartbeat",
                details: { stage: "baseline", source: "resume", timestamp: Date.now() },
              }).catch((e: unknown) => console.warn(`[baseline] heartbeat audit log failed for session ${s.id}:`, (e instanceof Error ? e.message : String(e))));
            }, 30_000);
            try {
              storage.createAuditLog({
                sessionId: s.id,
                action: "baseline_started",
                details: { stage: "baseline", source: "resume", timestamp: Date.now() },
              }).catch((e: unknown) => console.warn(`[baseline] audit log failed for session ${s.id}:`, (e instanceof Error ? e.message : String(e))));
              const resumeProvider = provider as import("./lib/runtime/providers").ProviderName;
              const callResult = await callModel({
                provider: resumeProvider,
                model: getDefaultModelForProvider(resumeProvider),
                messages: [
                  { role: "user", content: input },
                ],
                maxTokens: 8192,
                skipInspection: true,
              });
              storage.updateSessionStandardOutput(s.id, callResult.output, "raw", buildBaselineConfig({ provider: resumeProvider, input, messageCount: 1 })).catch(err2 => console.error(`[standard-output] Failed to save standard output for session ${s.id}:`, err2));
              storage.createAuditLog({
                sessionId: s.id,
                action: "baseline_completed",
                details: { stage: "baseline", source: "resume", sourceType: "raw", outputLength: callResult.output.length, timestamp: Date.now() },
              }).catch((e: unknown) => console.warn(`[baseline] audit log failed for session ${s.id}:`, (e instanceof Error ? e.message : String(e))));
            } catch (err: any) {
              console.error(`[standard-output] Standard AI call failed for resumed session ${s.id}:`, err?.message || err);
              storage.createAuditLog({
                sessionId: s.id,
                action: "baseline_failed",
                details: { stage: "baseline", source: "resume", error: err?.message || String(err), timestamp: Date.now() },
              }).catch((e: unknown) => console.warn(`[baseline] audit log failed for session ${s.id}:`, (e instanceof Error ? e.message : String(e))));
            } finally {
              clearInterval(_baselineHb);
            }
          })().catch(err => console.error(`[standard-output] Unhandled error in standard output IIFE for session ${s.id}:`, err));
        }
        runSequentialLoop(s.id, input, provider, undefined, protocolDef, "interpretive").catch(err => {
          console.error(`[SEQ] Resume error for session ${s.id}:`, err);
        });
      }
    } catch (err) {
      console.error("[SEQ] Startup recovery error:", err);
    }
  })().catch(err => console.error("[SEQ] Unhandled error in startup recovery IIFE:", err));

  // Background-recurring workers: gate behind bindGate so they only begin after
  // httpServer.listen() succeeds (boot hygiene — task #762).
  bindGate.then(() => {
    console.log("[BOOT-BG] starting: pool health-check + metrics workers");
    startPoolHealthCheck(30000);
    startPoolMetricsLogging(5 * 60 * 1000);
  });

  // Task #1321 — startup provider health check (fire-and-forget, non-blocking).
  // Runs 5 s after bind so the HTTP listener is fully settled and keepalive
  // pools are initialised before probes fire. Results are stored in memory and
  // surfaced via GET /api/system/status → providerHealth.
  bindGate.then(() => {
    console.log("[BOOT-BG] starting: provider health probes");
    import("./lib/provider-health").then(({ scheduleStartupProviderHealthCheck }) => {
      scheduleStartupProviderHealthCheck(5_000);
    }).catch(err => console.warn("[BOOT-BG] provider-health import failed:", err instanceof Error ? err.message : String(err)));
  });

  // --- PERIODIC: re-run cleanup every 5 minutes for sessions orphaned after startup ---
  // Started after bindGate so the HTTP listener binds before background work runs.
  bindGate.then(() => {
    registerWorker({
      name: "stale-cleanup",
      intervalMs: 5 * 60 * 1000,
      task: async () => {
        await storage.cleanupStaleSessions().catch(err => console.error("[STARTUP] Stale session cleanup error:", err));
        await storage.cleanupStaleInviteCodes().catch(err => console.error("[STARTUP] Stale invite code cleanup error:", err));
      },
    });
  });

  // --- PERIODIC: consolidated stuck session watchdog + stall detector (every 90 seconds) ---
  // Overlap protection is handled by registerWorker; the inner watchdogInFlight flag is removed.
  // Task #880 — adopt the shared `createFailureAlarm` helper so a recurring
  // top-level failure of the stuck-session tick (e.g. the underlying queries
  // throwing for several minutes) escalates to the same operator-alert
  // pipeline as the receipt-archive and finalization-rescue jobs. The alarm
  // wraps the existing tick — behavior on a healthy tick is unchanged.
  bindGate.then(async () => {
    const { createStuckSessionWatchdogAlarm, STUCK_SESSION_WATCHDOG_NAME } =
      await import("./lib/background/session-watchdog-alarms");
    const { sendOpsAlert } = await import("./lib/email-service");
    const stuckSessionAlarm = createStuckSessionWatchdogAlarm({ storage, sendOpsAlert });
    registerWorker({
      name: STUCK_SESSION_WATCHDOG_NAME,
      intervalMs: 90 * 1000,
      task: async () => {
    try {
      // ── TASK #681: CLARIFICATION TIMEOUT CHECK ──────────────────────────────
      // Delegated to runClarificationWatchdogTick() (exported for testability).
      // ──────────────────────────────────────────────────────────────────────────
      try {
        await runClarificationWatchdogTick();
      } catch (clarCheckErr: unknown) {
        console.error("[CLARIFICATION-WATCHDOG] Failed to check overdue clarifications:", clarCheckErr);
      }

      // ── TASK #1103: SYNTHESIS LEASE STALL DETECTION ──────────────────────
      // Independent of the per-session prefilter below, scan the
      // `synthesis_attempts` ledger for rungs whose heartbeat has been
      // silent longer than `expected_timeout_ms + grace`. The reap is
      // atomic at the SQL level (UPDATE ... RETURNING with status guard) so
      // two watchdog ticks racing each other can't both claim the same row.
      // For each reaped row we (a) write a `synthesis_stalled_no_heartbeat`
      // audit row tagged with the rung step + attempt id so the logs are
      // grep-able, and (b) escalate the owning session to the existing
      // failed-with-retry path so the user lands on a retryable failure
      // page rather than a perpetually-loading spinner. The 60-second grace
      // matches the synthesizer's longest internal heartbeat interval (15s
      // x 4) so a single missed beat does not trigger the reaper.
      try {
        const stalledAttempts = await storage.reapStalledSynthesisAttempts(60_000);
        if (stalledAttempts.length > 0) {
          console.warn(`[WATCHDOG] Synthesis lease reap claimed ${stalledAttempts.length} stalled rung(s): ${stalledAttempts.map(a => `s${a.sessionId}/${a.ladderStep}/${a.attemptId.slice(0, 8)}`).join(", ")}`);
          for (const att of stalledAttempts) {
            await storage.createAuditLog({
              sessionId: att.sessionId,
              action: "synthesis_stalled_no_heartbeat",
              details: {
                attemptId: att.attemptId,
                ladderStep: att.ladderStep,
                expectedTimeoutMs: att.expectedTimeoutMs,
                lastHeartbeatAt: att.lastHeartbeatAt,
                startedAt: att.startedAt,
                graceMs: 60_000,
                detectedBy: "stuck-session-watchdog.lease-reap",
              },
            }).catch(err => console.error(`[WATCHDOG] Failed to log synthesis_stalled_no_heartbeat for session ${att.sessionId}:`, err));
            // Escalate the owning session to failed-with-retry so the UI
            // surfaces a retry button. Read-then-fail to avoid clobbering a
            // session that's already terminal (the helper itself is also a
            // no-op on terminal states, but the log message is cleaner).
            try {
              const owning = await storage.getSession(att.sessionId);
              if (owning && (owning.status === "in_progress" || owning.status === "synthesizing" || owning.status === "finalizing")) {
                await storage.markSessionFailedWithRetry(
                  att.sessionId,
                  owning.currentPhaseIndex ?? -1,
                  `Synthesis stalled at rung "${att.ladderStep}" — no heartbeat for ${Math.round((Date.now() - new Date(att.lastHeartbeatAt).getTime()) / 1000)}s (budget=${Math.round(att.expectedTimeoutMs / 1000)}s + 60s grace). Watchdog reaped attempt ${att.attemptId}.`,
                ).catch(err => console.error(`[WATCHDOG] Failed to escalate stalled synthesis for session ${att.sessionId}:`, err));
              }
            } catch (escErr) {
              console.error(`[WATCHDOG] Stalled-synthesis escalation failed for session ${att.sessionId}:`, escErr instanceof Error ? escErr.message : String(escErr));
            }
          }
        }
      } catch (reapErr) {
        // Reaping must never throw out of the watchdog tick — the per-stage
        // detection below is still useful even if the lease ledger is down.
        console.error(`[WATCHDOG] reapStalledSynthesisAttempts failed (continuing):`, reapErr instanceof Error ? reapErr.message : String(reapErr));
      }

      // 8 min prefilter: raised from 2 min to 8 min to prevent false-positive watchdog interventions.
      // Synthesis/finalization stages require 8 minutes of silence before intervention; the prefilter
      // threshold now matches this to avoid surfacing sessions that are still within their stage budget.
      // Per-stage evaluation below performs the definitive check — prefilter is broad-net only.
      const stuckSessions = await storage.detectStuckSessions(8);
      const stuckSessionIds = new Set(stuckSessions.map(s => s.id));

      const allInProgress = await storage.getActiveInProgressSessions();
      const allSessionIds = new Set<number>();
      for (const s of stuckSessions) allSessionIds.add(s.id);

      // Task #1547 — Early stall rule: sessions with 0 completed phases that
      // are older than 3 minutes are likely stuck at provider initialisation.
      // These would otherwise wait 8 minutes before the prefilter surfaces them,
      // leaving users on a perpetual spinner. Add them to the inspection set so
      // the per-stage evaluation below can assess and potentially restart them.
      const EARLY_STALL_MIN_AGE_MS = 3 * 60_000;
      for (const s of allInProgress) {
        if (isSessionActive(s.id)) continue; // actively running — skip
        const sessionAge = Date.now() - new Date(s.createdAt).getTime();
        const currentPhaseIndex = s.currentPhaseIndex ?? 0;
        const isEarlyStall = currentPhaseIndex === 0 && sessionAge >= EARLY_STALL_MIN_AGE_MS;
        if (!stuckSessionIds.has(s.id)) {
          if (isEarlyStall || sessionAge >= 5 * 60 * 1000) {
            allSessionIds.add(s.id);
          }
        }
      }

      const auditLogsBatch = allSessionIds.size > 0
        ? await storage.getAuditLogsBatch([...allSessionIds], 24 * 60)
        : new Map<number, AuditLog[]>();

      if (stuckSessions.length > 0) {
        console.warn(`[WATCHDOG] Detected ${stuckSessions.length} stuck session(s): ${stuckSessions.map(s => s.id).join(", ")}`);
        for (const s of stuckSessions) {
          if (isSessionActive(s.id)) {
            console.log(`[WATCHDOG] Skipping session ${s.id} — currently active in session-tracker`);
            continue;
          }
          const isLoopActive = activeSequentialLoops.has(s.id);

          const recentLogs = auditLogsBatch.get(s.id) || [];
          const heartbeats = recentLogs.filter(l => l.action === "heartbeat" || l.action === "phase_heartbeat");
          // recentLogs are DESC ordered (newest first), so [0] is the most recent heartbeat.
          const lastHeartbeat = heartbeats.length > 0 ? heartbeats[0] : null;
          const lastHeartbeatAge = lastHeartbeat ? Date.now() - new Date(lastHeartbeat.createdAt).getTime() : null;
          const phaseStalled = (() => {
            if (heartbeats.length < 2) return false;
            const withIdx = heartbeats.map(h => ({
              phaseIndex: h.details?.phase_index ?? h.details?.phaseIndex ?? -1,
              ts: new Date(h.createdAt).getTime(),
            }));
            // withIdx is also DESC by timestamp ([0] = newest, [length-1] = oldest).
            const latest = withIdx[0];
            const samePhase = withIdx.filter(h => h.phaseIndex === latest.phaseIndex);
            if (samePhase.length < 2) return false;
            const earliest = samePhase[samePhase.length - 1].ts; // oldest in the same-phase group
            const stallDuration = latest.ts - earliest;
            return stallDuration >= 5 * 60 * 1000;
          })();

          // --- Per-stage liveness evaluation ---
          // Compute the last activity timestamp for each tracked stage from recent audit logs.
          // Each stage has its own heartbeat action so the watchdog can evaluate them independently.
          // If the currently-active stage's last heartbeat is still within its threshold, the session
          // is ALIVE (just in a long-running stage) and must NOT be marked stuck.
          const stageHeartbeatActions: Record<string, string[]> = {
            phase_execution: ["heartbeat", "phase_heartbeat"],
            synthesis:       ["synthesis_heartbeat", "synthesis_started"],
            finalization:    ["finalization_heartbeat", "finalization_started"],
            baseline:        ["baseline_heartbeat", "baseline_started"],
            export:          ["export_heartbeat", "export_started"],
          };
          // Per-stage silence thresholds. Synthesis and finalization can take many minutes;
          // phase execution has its own 30s heartbeat but a phase can genuinely take 8+ min.
          // Export (assembleOutputBundle) is a DB-read-heavy operation; 5 min is generous.
          const stageThresholds: Record<string, number> = {
            phase_execution: 8 * 60 * 1000,
            synthesis:       8 * 60 * 1000,
            finalization:    8 * 60 * 1000,
            baseline:        5 * 60 * 1000,
            export:          5 * 60 * 1000,
          };
          const now = Date.now();
          const lastActivityByStage: Record<string, number | null> = {};
          for (const [stage, actions] of Object.entries(stageHeartbeatActions)) {
            const stageLogs = recentLogs.filter(l => actions.includes(l.action));
            // recentLogs are DESC ordered (newest first), so [0] is the most recent log for this stage.
            const latest = stageLogs.length > 0 ? stageLogs[0] : null;
            lastActivityByStage[stage] = latest ? new Date(latest.createdAt).getTime() : null;
          }
          // Determine active stage: pick the stage with the most recent heartbeat activity.
          let activeStage = "phase_execution";
          let activeStageLastActivity: number | null = null;
          for (const [stage, lastTs] of Object.entries(lastActivityByStage)) {
            if (lastTs !== null && (activeStageLastActivity === null || lastTs > activeStageLastActivity)) {
              activeStage = stage;
              activeStageLastActivity = lastTs;
            }
          }
          const activeStageThreshold = stageThresholds[activeStage] ?? 8 * 60 * 1000;
          const activeStageAge = activeStageLastActivity !== null ? now - activeStageLastActivity : null;
          // CRITICAL: If the active stage's last heartbeat is within its own threshold, the session
          // is still alive in that stage — skip intervention even though detectStuckSessions returned it
          // (detectStuckSessions uses a broader any-activity heuristic as a pre-filter only).
          if (activeStageAge !== null && activeStageAge < activeStageThreshold) {
            console.log(`[WATCHDOG] Session ${s.id}: active stage=${activeStage} last heartbeat ${Math.round(activeStageAge / 1000)}s ago — within ${Math.round(activeStageThreshold / 60000)}min threshold, SKIPPING intervention`);
            // active_stage_not_stuck: emitted when watchdog detects a session in the stuck pre-filter
            // but skips intervention because fresh stage heartbeats confirm it is still alive.
            storage.createAuditLog({
              sessionId: s.id,
              action: "active_stage_not_stuck",
              details: {
                activeStage,
                activeStageAgeSec: Math.round(activeStageAge / 1000),
                thresholdSec: Math.round(activeStageThreshold / 1000),
                sessionStatus: s.status,
                verdict: "session_alive_within_stage_threshold",
              },
            }).catch(() => {});
            continue;
          }

          await storage.createAuditLog({
            sessionId: s.id,
            action: "stuck_session_detected",
            details: {
              status: s.status,
              currentPhaseIndex: s.currentPhaseIndex,
              lastUpdated: s.updatedAt,
              loopActive: isLoopActive,
              detectedAt: now,
              lastHeartbeatAge: lastHeartbeatAge ? Math.round(lastHeartbeatAge / 1000) : null,
              phaseStalled,
              activeStage,
              activeStageAge: activeStageAge !== null ? Math.round(activeStageAge / 1000) : null,
              activeStageThresholdSeconds: Math.round(activeStageThreshold / 1000),
              lastActivityByStage: Object.fromEntries(
                Object.entries(lastActivityByStage).map(([k, v]) => [k, v !== null ? Math.round((now - v) / 1000) : null])
              ),
            },
          });
          if (!isLoopActive) {
            const phaseIndex = s.currentPhaseIndex ?? 0;
            console.warn(`[WATCHDOG] Session ${s.id} loop died — restarting from phase ${phaseIndex}`);

            let restartSucceeded = false;
            try {
              const inputLog = recentLogs.find(l => l.action === "session_input");
              if (!inputLog?.prompt) {
                console.warn(`[WATCHDOG] Session ${s.id} has no input log — cannot restart, marking failed`);
              } else {
                const protocols = await storage.getProtocols();
                const protocol = protocols.find(p => p.id === s.protocolId) || protocols[0];
                if (!protocol) {
                  console.warn(`[WATCHDOG] Session ${s.id} has no protocol — cannot restart, marking failed`);
                } else {
                  const protocolJson = loadProtocolDefinition();
                  const protocolDef = {
                    id: protocol.id,
                    name: protocol.name,
                    version: protocol.version,
                    definition: { phases: protocolJson.phases },
                  };
                  const provider = (s.provider as string) || "openai";

                  await storage.createAuditLog({
                    sessionId: s.id,
                    action: "watchdog_loop_restart",
                    details: {
                      phaseIndex,
                      provider,
                      previousStatus: s.status,
                      timestamp: Date.now(),
                    },
                  });

                  const restartContentType = detectInputContentType(inputLog.prompt);
                  runSequentialLoop(s.id, inputLog.prompt, provider, undefined, protocolDef, restartContentType).catch(err => {
                    console.error(`[WATCHDOG] Restart failed for session ${s.id}:`, err);
                  });
                  await new Promise(resolve => setTimeout(resolve, 2000));
                  if (activeSequentialLoops.has(s.id)) {
                    restartSucceeded = true;
                    console.log(`[WATCHDOG] Session ${s.id} loop restarted from phase ${phaseIndex}`);
                  } else {
                    console.warn(`[WATCHDOG] Session ${s.id} loop restart launched but not registered after 2s — treating as failed`);
                  }
                }
              }
            } catch (restartErr) {
              console.error(`[WATCHDOG] Failed to restart loop for session ${s.id}:`, restartErr);
            }

            if (!restartSucceeded) {
              await failSession(s.id, s.currentPhaseIndex ?? 0, "Routes terminal write (route_failed)");
              await storage.createAuditLog({
                sessionId: s.id,
                action: "stuck_session_auto_failed",
                details: {
                  reason: `No active sequential loop, restart failed. Active stage "${activeStage}" silent for ${activeStageAge !== null ? `${Math.round(activeStageAge / 1000)}s` : "unknown"} (threshold: ${Math.round(activeStageThreshold / 1000)}s).`,
                  previousStatus: s.status,
                  timestamp: now,
                  phaseStalled,
                  activeStage,
                  activeStageAge: activeStageAge !== null ? Math.round(activeStageAge / 1000) : null,
                  activeStageThresholdSeconds: Math.round(activeStageThreshold / 1000),
                  lastActivityByStage: Object.fromEntries(
                    Object.entries(lastActivityByStage).map(([k, v]) => [k, v !== null ? Math.round((now - v) / 1000) : null])
                  ),
                },
              });
              // Task #693: atomically claim the right to send the email via INSERT ON CONFLICT
              // DO NOTHING so concurrent watchdog ticks can never both fire for the same session.
              const stuckEmailClaimed = await storage.createAuditLogIfAbsent({
                sessionId: s.id,
                action: "stuck_session_email_sent",
                details: { sentAt: Date.now(), via: "watchdog_auto_fail" },
              });
              if (stuckEmailClaimed) {
                sendStuckSessionNotification(s.id, "marked_failed").catch(e => {
                  console.error(`[WATCHDOG] Failed to send stuck notification for session ${s.id}:`, e);
                });
              }
            }
          } else {
            const stuckDuration = Date.now() - new Date(s.updatedAt).getTime();
            const escalationThreshold = 30 * 60 * 1000;
            if (stuckDuration > escalationThreshold) {
              console.warn(`[WATCHDOG] Session ${s.id} has active loop but stuck for ${Math.round(stuckDuration / 60000)}min — force-failing`);
              const loopAbort = sessionAbortControllers.get(s.id);
              if (loopAbort) loopAbort.abort();
              await failSession(s.id, s.currentPhaseIndex ?? 0, "Routes terminal write (route_failed)");
              await storage.createAuditLog({
                sessionId: s.id,
                action: "stuck_session_escalated_fail",
                details: {
                  reason: `Active loop stuck for ${Math.round(stuckDuration / 60000)} minutes. Active stage "${activeStage}" silent for ${activeStageAge !== null ? `${Math.round(activeStageAge / 1000)}s` : "unknown"} (threshold: ${Math.round(activeStageThreshold / 1000)}s).`,
                  previousStatus: s.status,
                  stuckDurationMs: stuckDuration,
                  timestamp: now,
                  activeStage,
                  activeStageAge: activeStageAge !== null ? Math.round(activeStageAge / 1000) : null,
                  activeStageThresholdSeconds: Math.round(activeStageThreshold / 1000),
                  lastActivityByStage: Object.fromEntries(
                    Object.entries(lastActivityByStage).map(([k, v]) => [k, v !== null ? Math.round((now - v) / 1000) : null])
                  ),
                },
              });
              // Task #693: atomically claim the right to send the escalation email via INSERT ON CONFLICT
              // DO NOTHING so concurrent watchdog ticks can never both fire for the same session.
              const stuckEscalationEmailClaimed = await storage.createAuditLogIfAbsent({
                sessionId: s.id,
                action: "stuck_session_email_sent",
                details: { sentAt: Date.now(), via: "watchdog_escalated_fail" },
              });
              if (stuckEscalationEmailClaimed) {
                sendStuckSessionNotification(s.id, "marked_failed").catch(e => {
                  console.error(`[WATCHDOG] Failed to send stuck escalation notification for session ${s.id}:`, e);
                });
              }
            }
          }
        }
      }

      try {
        for (const s of allInProgress) {
          if (stuckSessionIds.has(s.id)) continue;
          const sessionAge = Date.now() - new Date(s.createdAt).getTime();
          if (sessionAge < 5 * 60 * 1000) continue;

          const logs = auditLogsBatch.get(s.id) || [];
          const heartbeats = logs.filter(l => l.action === "phase_heartbeat");
          if (heartbeats.length < 2) continue;

          const withIdx = heartbeats.map(h => ({
            phaseIndex: h.details?.phaseIndex ?? h.details?.phase_index ?? -1,
            ts: new Date(h.createdAt).getTime(),
          }));
          const latest = withIdx[withIdx.length - 1];
          const samePhase = withIdx.filter(h => h.phaseIndex === latest.phaseIndex);
          if (samePhase.length < 2) continue;

          const stallDuration = latest.ts - samePhase[0].ts;
          if (stallDuration >= 5 * 60 * 1000) {
            const existingStallLog = logs.find(l =>
              l.action === "progress_stall_detected" &&
              l.details?.phaseIndex === latest.phaseIndex
            );
            if (!existingStallLog) {
              await storage.createAuditLog({
                sessionId: s.id,
                action: "progress_stall_detected",
                details: {
                  phaseIndex: latest.phaseIndex,
                  stallDurationMs: stallDuration,
                  stallMinutes: Math.round(stallDuration / 60000),
                  heartbeatCount: samePhase.length,
                  detectedAt: Date.now(),
                },
              });
              console.warn(`[STALL-DETECTOR] Session ${s.id}: Phase index ${latest.phaseIndex} has not advanced for ${Math.round(stallDuration / 60000)}min despite ${samePhase.length} heartbeats`);
            }
          }
        }
      } catch (stallErr) {
        console.error("[STALL-DETECTOR] Progress stall detection error:", stallErr);
      }
      // Task #880 — healthy tick clears any armed alarm idempotently.
      await stuckSessionAlarm.recordSuccess();
    } catch (err) {
      console.error("[WATCHDOG] Stuck session detection error:", err);
      // Task #880 — escalate persistent top-level failures via the shared alarm.
      await stuckSessionAlarm.recordError(err);
    }
      },
    });
  });

  // --- PERIODIC: finalization rescue watchdog (every 60 seconds) ---
  // Task #834: focused rescue path for sessions stuck in `finalizing` state
  // with synthesizedOutput already present. This is the exact failure mode
  // that produced session-9897-style "synthesis_complete_finalization_pending"
  // certification status — the synthesizer wrote its output but the session
  // never crossed the finalization gate to a terminal status.
  //
  // The boot-time recovery sweep in server/index.ts handles this once at
  // startup; this worker handles it during a long-running process so the
  // session does not sit in `finalizing` indefinitely waiting for the next
  // restart. Distinct from the stuck-session-watchdog above, which targets
  // dead phase-execution loops via restart-from-phase logic.
  // Task #877 — adopt the shared `createFailureAlarm` helper so a recurring
  // top-level failure of the finalization-rescue tick (e.g. the underlying
  // `getSessionsByStatuses` query throwing for several minutes) escalates to
  // the same operator-alert pipeline as the receipt-archive job. The alarm
  // wraps the existing tick — behavior on a healthy tick is unchanged.
  bindGate.then(async () => {
    const { runFinalizationRescueTick } = await import("./lib/runtime/finalization-rescue");
    const { createFailureAlarm } = await import("./lib/background/failure-alarm");
    const { sendOpsAlert } = await import("./lib/email-service");
    const FINALIZATION_RESCUE_WORKER = "finalization-rescue-watchdog";
    const escAlertHtml = (s: string) =>
      s
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
    const finalizationRescueAlarm = createFailureAlarm({
      workerName: FINALIZATION_RESCUE_WORKER,
      threshold: (() => {
        const raw = process.env.FINALIZATION_RESCUE_ALERT_THRESHOLD;
        if (typeof raw !== "string" || raw.length === 0) return 5;
        const n = Number(raw);
        return Number.isFinite(n) ? Math.floor(n) : 5;
      })(),
      sendFailureAlert: async (ctx) => {
        const errMessage = ctx.lastError?.message ?? "(unknown error)";
        return sendOpsAlert({
          subject: `[RESONANCE] Finalization-rescue worker failing — ${ctx.consecutiveFailures} consecutive failures`,
          textBody: [
            "RESONANCE operator alert",
            "",
            `The finalization-rescue worker (${ctx.workerName}) has failed for ${ctx.consecutiveFailures} consecutive ticks.`,
            "",
            `Last error: ${errMessage}`,
            `Last error at: ${ctx.lastError?.at ?? ctx.at}`,
            "",
            "Sessions stuck in `finalizing` status will not be auto-rescued until this worker recovers.",
            "Inspect via GET /api/system/status (admin).",
            "",
            "This alert will not re-fire until the next successful tick resets it.",
          ].join("\n"),
          htmlBody: `<pre style="font-family:monospace;">[RESONANCE] Finalization-rescue worker failing\n\nWorker: ${escAlertHtml(ctx.workerName)}\nConsecutive failures: ${ctx.consecutiveFailures}\nLast error: ${escAlertHtml(errMessage)}</pre>`,
        });
      },
      sendRecoveryAlert: async (ctx) => {
        return sendOpsAlert({
          subject: `[RESONANCE] Finalization-rescue worker recovered`,
          textBody: [
            "RESONANCE operator alert (cleared)",
            "",
            `The finalization-rescue worker (${ctx.workerName}) has run successfully and the failure alarm has been cleared.`,
            "",
            `Failures before recovery: ${ctx.failuresBeforeRecovery}`,
            `Recovered at: ${ctx.at}`,
          ].join("\n"),
          htmlBody: `<pre style="font-family:monospace;">[RESONANCE] Finalization-rescue worker recovered\n\nWorker: ${escAlertHtml(ctx.workerName)}\nFailures before recovery: ${ctx.failuresBeforeRecovery}</pre>`,
        });
      },
      recordAuditEvent: async (kind, ctx, result) => {
        // Branch on the discriminator so each branch narrows ctx to the
        // correct alert-context type — avoids ad-hoc shape casts.
        if (kind === "failure") {
          await storage.createAuditLog({
            sessionId: null,
            action: "finalization_rescue_alert_dispatched",
            details: {
              worker: ctx.workerName,
              kind,
              dispatched: result.sent,
              reason: result.sent ? null : result.reason ?? null,
              consecutiveFailures: ctx.consecutiveFailures,
              timestamp: Date.now(),
            },
          });
        } else {
          await storage.createAuditLog({
            sessionId: null,
            action: "finalization_rescue_alert_cleared",
            details: {
              worker: ctx.workerName,
              kind,
              dispatched: result.sent,
              reason: result.sent ? null : result.reason ?? null,
              failuresBeforeRecovery: ctx.failuresBeforeRecovery,
              timestamp: Date.now(),
            },
          });
        }
      },
    });

    // Task #966 — Falsifiability accuracy-ledger evaluator. Resolves PENDING
    // records whose timeframe has passed (or whose unparseable-timeframe rows
    // have aged past the grace window). Honest by design: defaults to
    // INCONCLUSIVE rather than fabricating HELD / FALSIFIED outcomes.
    // Cadence: daily by default per task spec, env-overridable via
    // FALSIFIABILITY_EVALUATOR_INTERVAL_MS for tests / faster local loops.
    // Floor of 60s to avoid accidentally hammering the DB.
    const falsifiabilityIntervalMs = (() => {
      const raw = process.env.FALSIFIABILITY_EVALUATOR_INTERVAL_MS;
      const parsed = raw ? Number(raw) : NaN;
      if (Number.isFinite(parsed) && parsed >= 60_000) return parsed;
      return 24 * 60 * 60 * 1000;
    })();
    registerWorker({
      name: "falsifiability-evaluator",
      intervalMs: falsifiabilityIntervalMs,
      task: async () => {
        try {
          const { runFalsifiabilityEvaluatorTick } = await import("./lib/falsifiability/evaluator");
          const result = await runFalsifiabilityEvaluatorTick();
          if (result.errors > 0) {
            console.warn(`[FALSIFIABILITY-EVALUATOR] tick reported ${result.errors} error(s) over ${result.considered} record(s)`);
          }
        } catch (err) {
          console.error("[FALSIFIABILITY-EVALUATOR] tick threw:",
            err instanceof Error ? err.message : String(err));
        }
      },
    });

    registerWorker({
      name: FINALIZATION_RESCUE_WORKER,
      intervalMs: 60 * 1000,
      task: async () => {
        try {
          const result = await runFinalizationRescueTick();
          // The tick swallows per-session errors and returns a counter; treat
          // a tick that produced any error AND zero successful rescues as a
          // failed tick for alarm purposes. A tick that rescued at least one
          // session is considered healthy even if a sibling session errored.
          if (result.errors > 0 && result.rescued === 0) {
            await finalizationRescueAlarm.recordError(
              new Error(`finalization-rescue tick reported ${result.errors} error(s)`),
            );
          } else {
            await finalizationRescueAlarm.recordSuccess();
          }
        } catch (err) {
          // Unexpected throw from the tick wrapper itself — the alarm captures it.
          await finalizationRescueAlarm.recordError(err);
        }
      },
    });
  });

  // ── Task #1358: STUCK-SESSION WATCHDOG (multi-condition) ─────────────────
  //
  // Scans every 2 minutes for sessions caught in five distinct stuck conditions.
  // Each condition has a staleness window and routes to either failed_terminal
  // (unrecoverable bypass) or failed_recoverable (retry is safe):
  //
  //   (A) status='unknown' — never a valid terminal state (failed_terminal)
  //   (B) status='queued'  > 5 min — executor never dequeued the session
  //   (C) status='in_progress', phase=0, > 10 min — no phase made progress
  //   (D) status='in_progress', > 45 min — long-running without terminal
  //   (E) status='in_progress', synthesizedOutput non-null, > 20 min
  //       — synthesis completed but finalization gate did not close
  //
  // Conditions B–E use failed_recoverable so admin-free retry is possible.
  // All conditions emit an audit log row for per-session diagnostics.
  bindGate.then(async () => {
    const { markSessionFailedTerminal: _markFT, markSessionFailedRecoverable: _markFR } = await import(
      "./lib/runtime/session-state-transitions"
    );
    const WATCHDOG_INTERVAL_MS = 2 * 60 * 1000;

    const QUEUED_TIMEOUT_MS         = 5  * 60 * 1000;
    const NO_PROGRESS_TIMEOUT_MS    = 10 * 60 * 1000;
    const LONG_RUNNING_TIMEOUT_MS   = 45 * 60 * 1000;
    const SYNTH_COMPLETE_TIMEOUT_MS = 20 * 60 * 1000;

    const TERMINAL_STATUSES = new Set([
      "completed", "failed", "hardlocked", "knowledge_gap",
      "hardlocked_reviewable", "completed_with_errors", "advisory", "withheld",
    ]);

    // Structured recovery event stamped into adaptiveIntelligence for every
    // watchdog-recovered session. Fields required by the spec:
    //   detected_at, condition, session_age_ms, last_phase, recovery_action, outcome
    function _buildRecoveryEvent(
      condition: string,
      ageMs: number,
      lastPhase: number | null,
      recoveryAction: "failed_terminal" | "failed_recoverable",
    ): Record<string, unknown> {
      return {
        detected_at: new Date().toISOString(),
        condition,
        session_age_ms: ageMs,
        last_phase: lastPhase ?? 0,
        recovery_action: recoveryAction,
        outcome: recoveryAction === "failed_terminal" ? "terminal_override" : "recoverable_override",
        watchdog: "stuck-session-1358",
      };
    }

    const _runWatchdog = async () => {
      try {
        // ── (A) unknown status ─────────────────────────────────────────────
        const unknownSessions = await storage.getSessionsByStatuses(["unknown"]);
        for (const s of unknownSessions) {
          try {
            const ageMs = Date.now() - new Date(s.createdAt).getTime();
            const recoveryEvent = _buildRecoveryEvent("unknown_status", ageMs, s.currentPhaseIndex ?? 0, "failed_terminal");
            await _markFT(s.id, s.currentPhaseIndex ?? 0, "unknown_status_recovery", {
              errorClass: "UnknownStatusRecovery",
              errorPhase: String(s.currentPhaseIndex ?? "unknown"),
              reason: `Session found in status=unknown with age=${Math.round(ageMs / 1000)}s — not a valid terminal state; bypassed normal execution path.`,
              userVisibleImpact: "Analysis could not be completed. The session has been marked as failed for diagnostic review.",
            });
            await storage.updateSessionAdaptiveIntelligence(s.id, { watchdogRecoveryEvent: recoveryEvent }).catch(() => {});
            await storage.createAuditLog({
              sessionId: s.id,
              action: "watchdog_unknown_status_recovered",
              details: { ...recoveryEvent, previousStatus: "unknown" },
            });
            console.warn(`[WATCHDOG-RECOVERY][A] session=${s.id} condition=unknown_status age=${Math.round(ageMs / 1000)}s → failed_terminal`);
          } catch (e) {
            console.error(`[WATCHDOG-RECOVERY][A] session=${s.id} error:`, e instanceof Error ? e.message : String(e));
          }
        }

        // ── (B–F) in_progress and queued conditions ────────────────────────
        const activeSessions = await storage.getSessionsByStatuses(["in_progress", "queued"]);
        const now = Date.now();

        for (const s of activeSessions) {
          if (TERMINAL_STATUSES.has(s.status)) continue;
          const ageMs = now - new Date(s.createdAt).getTime();

          // (B) queued > 5 min
          if (s.status === "queued" && ageMs > QUEUED_TIMEOUT_MS) {
            try {
              const recoveryEvent = _buildRecoveryEvent("queued_timeout", ageMs, s.currentPhaseIndex ?? 0, "failed_recoverable");
              await _markFR(s.id, s.currentPhaseIndex ?? 0, "queued_timeout_watchdog", {
                errorClass: "QueuedSessionTimeout",
                errorPhase: String(s.currentPhaseIndex ?? 0),
                reason: `Session remained in status=queued for ${Math.round(ageMs / 60000)} min without being dequeued — executor may have crashed during dispatch.`,
                userVisibleImpact: "Analysis could not start. Please retry.",
              });
              await storage.updateSessionAdaptiveIntelligence(s.id, { watchdogRecoveryEvent: recoveryEvent }).catch(() => {});
              await storage.createAuditLog({
                sessionId: s.id,
                action: "watchdog_queued_timeout_recovered",
                details: { ...recoveryEvent, previousStatus: "queued" },
              });
              console.warn(`[WATCHDOG-RECOVERY][B] session=${s.id} condition=queued_timeout age=${Math.round(ageMs / 60000)}min → failed_recoverable`);
            } catch (e) {
              console.error(`[WATCHDOG-RECOVERY][B] session=${s.id} error:`, e instanceof Error ? e.message : String(e));
            }
            continue;
          }

          if (s.status !== "in_progress") continue;

          // (C) in_progress, phase=0, > 10 min — no phase progress.
          // Uses lastPhaseCompletedAt as the heartbeat timestamp when available
          // (set by the sequencer each time a phase completes), falling back to
          // createdAt for sessions that pre-date the heartbeat column.
          const _phaseHeartbeatTs = s.lastPhaseCompletedAt
            ? new Date(s.lastPhaseCompletedAt).getTime()
            : new Date(s.createdAt).getTime();
          const _phaseHeartbeatAge = now - _phaseHeartbeatTs;
          if ((s.currentPhaseIndex ?? 0) === 0 && _phaseHeartbeatAge > NO_PROGRESS_TIMEOUT_MS) {
            try {
              const recoveryEvent = _buildRecoveryEvent("no_phase_progress", _phaseHeartbeatAge, 0, "failed_recoverable");
              await _markFR(s.id, 0, "no_phase_progress_watchdog", {
                errorClass: "NoPhaseProgress",
                errorPhase: "0",
                reason: `Session has been in_progress with currentPhaseIndex=0 for ${Math.round(_phaseHeartbeatAge / 60000)} min (heartbeat age) — phase 0 never completed.`,
                userVisibleImpact: "Analysis stalled before the first step could complete. Please retry.",
              });
              await storage.updateSessionAdaptiveIntelligence(s.id, { watchdogRecoveryEvent: { ...recoveryEvent, heartbeat_ts: new Date(_phaseHeartbeatTs).toISOString() } }).catch(() => {});
              await storage.createAuditLog({
                sessionId: s.id,
                action: "watchdog_no_phase_progress_recovered",
                details: { ...recoveryEvent, heartbeat_ts: new Date(_phaseHeartbeatTs).toISOString() },
              });
              console.warn(`[WATCHDOG-RECOVERY][C] session=${s.id} condition=no_phase_progress heartbeatAge=${Math.round(_phaseHeartbeatAge / 60000)}min → failed_recoverable`);
            } catch (e) {
              console.error(`[WATCHDOG-RECOVERY][C] session=${s.id} error:`, e instanceof Error ? e.message : String(e));
            }
            continue;
          }

          // (D) in_progress > 45 min — long-running without terminal
          if (ageMs > LONG_RUNNING_TIMEOUT_MS) {
            try {
              const recoveryEvent = _buildRecoveryEvent("long_running_stuck", ageMs, s.currentPhaseIndex ?? 0, "failed_recoverable");
              await _markFR(s.id, s.currentPhaseIndex ?? 0, "long_running_stuck_watchdog", {
                errorClass: "LongRunningSession",
                errorPhase: String(s.currentPhaseIndex ?? "unknown"),
                reason: `Session has been in_progress for ${Math.round(ageMs / 60000)} min without reaching a terminal state — exceeds maximum expected wall-clock time.`,
                userVisibleImpact: "Analysis took too long and could not complete. Please retry.",
              });
              await storage.updateSessionAdaptiveIntelligence(s.id, { watchdogRecoveryEvent: recoveryEvent }).catch(() => {});
              await storage.createAuditLog({
                sessionId: s.id,
                action: "watchdog_long_running_stuck_recovered",
                details: { ...recoveryEvent },
              });
              console.warn(`[WATCHDOG-RECOVERY][D] session=${s.id} condition=long_running_stuck age=${Math.round(ageMs / 60000)}min → failed_recoverable`);
            } catch (e) {
              console.error(`[WATCHDOG-RECOVERY][D] session=${s.id} error:`, e instanceof Error ? e.message : String(e));
            }
            continue;
          }

          // (E) in_progress with synthesizedOutput set > 20 min — synthesis complete, finalization never ran
          if (s.synthesizedOutput && s.synthesizedOutput.trim().length > 0 && ageMs > SYNTH_COMPLETE_TIMEOUT_MS) {
            try {
              const synthLen = s.synthesizedOutput.trim().length;
              const recoveryEvent = _buildRecoveryEvent("synthesis_complete_not_finalized", ageMs, s.currentPhaseIndex ?? 0, "failed_recoverable");
              await _markFR(s.id, s.currentPhaseIndex ?? 0, "synthesis_complete_not_finalized_watchdog", {
                errorClass: "SynthesisCompleteNotFinalized",
                errorPhase: String(s.currentPhaseIndex ?? "unknown"),
                reason: `Session has synthesizedOutput (${synthLen} chars) but remained in_progress for ${Math.round(ageMs / 60000)} min — finalization gate did not execute.`,
                userVisibleImpact: "Analysis completed synthesis but could not be finalized. Please retry if the output is not visible.",
              });
              await storage.updateSessionAdaptiveIntelligence(s.id, { watchdogRecoveryEvent: { ...recoveryEvent, synthesized_output_len: synthLen } }).catch(() => {});
              await storage.createAuditLog({
                sessionId: s.id,
                action: "watchdog_synthesis_complete_not_finalized_recovered",
                details: { ...recoveryEvent, synthesized_output_len: synthLen },
              });
              console.warn(`[WATCHDOG-RECOVERY][E] session=${s.id} condition=synthesis_complete_not_finalized synthLen=${synthLen} age=${Math.round(ageMs / 60000)}min → failed_recoverable`);
            } catch (e) {
              console.error(`[WATCHDOG-RECOVERY][E] session=${s.id} error:`, e instanceof Error ? e.message : String(e));
            }
            continue;
          }

          // (F) in_progress with standardOutput (baseline complete) but synthesizedOutput null > 20 min
          // — validated/baseline complete but synthesis never started.
          if (
            s.standardOutput && s.standardOutput.trim().length > 0 &&
            (!s.synthesizedOutput || s.synthesizedOutput.trim().length === 0) &&
            ageMs > SYNTH_COMPLETE_TIMEOUT_MS
          ) {
            try {
              const stdLen = s.standardOutput.trim().length;
              const recoveryEvent = _buildRecoveryEvent("validated_complete_synthesis_missing", ageMs, s.currentPhaseIndex ?? 0, "failed_recoverable");
              await _markFR(s.id, s.currentPhaseIndex ?? 0, "validated_complete_synthesis_missing_watchdog", {
                errorClass: "ValidatedCompleteSynthesisMissing",
                errorPhase: String(s.currentPhaseIndex ?? "unknown"),
                reason: `Session has standardOutput (${stdLen} chars) but synthesizedOutput is absent after ${Math.round(ageMs / 60000)} min — synthesis phase did not run or failed silently.`,
                userVisibleImpact: "Analysis baseline completed but deep synthesis did not run. Please retry.",
              });
              await storage.updateSessionAdaptiveIntelligence(s.id, { watchdogRecoveryEvent: { ...recoveryEvent, standard_output_len: stdLen } }).catch(() => {});
              await storage.createAuditLog({
                sessionId: s.id,
                action: "watchdog_validated_complete_synthesis_missing_recovered",
                details: { ...recoveryEvent, standard_output_len: stdLen },
              });
              console.warn(`[WATCHDOG-RECOVERY][F] session=${s.id} condition=validated_complete_synthesis_missing stdLen=${stdLen} age=${Math.round(ageMs / 60000)}min → failed_recoverable`);
            } catch (e) {
              console.error(`[WATCHDOG-RECOVERY][F] session=${s.id} error:`, e instanceof Error ? e.message : String(e));
            }
          }
        }
      } catch (err) {
        console.error("[WATCHDOG-RECOVERY] Watchdog tick error:", err instanceof Error ? err.message : String(err));
      }
    };

    setTimeout(_runWatchdog, 8000);
    setInterval(_runWatchdog, WATCHDOG_INTERVAL_MS);
  });
  // ── END Task #1358: STUCK-SESSION WATCHDOG ───────────────────────────────

  // Task #880 — adopt the shared `createFailureAlarm` helper (see the
  // stuck-session-watchdog comment above). The alarm wraps the existing tick;
  // behavior on a healthy tick is unchanged.
  bindGate.then(async () => {
    const { createGhostSessionWatchdogAlarm, GHOST_SESSION_WATCHDOG_NAME } =
      await import("./lib/background/session-watchdog-alarms");
    const { sendOpsAlert } = await import("./lib/email-service");
    const ghostSessionAlarm = createGhostSessionWatchdogAlarm({ storage, sendOpsAlert });
    registerWorker({
      name: GHOST_SESSION_WATCHDOG_NAME,
      intervalMs: 60 * 1000,
      task: async () => {
    try {
      const now = Date.now();
      const ghostCutoff = 30 * 1000;
      const maxAge = 10 * 60 * 1000;
      const minCreatedAt = new Date(now - maxAge);
      const maxCreatedAt = new Date(now - ghostCutoff);

      // Task #751: pre-filter to in_progress only — completed/terminal states are
      // protected and the watchdog must never touch them. The previous query also
      // selected 'completed' sessions and re-ran reclassification every minute,
      // creating a hot loop ("Blocked failed transition" 16x in 15min on the same
      // session) and writing a ghost_session_reclassified audit row each cycle.
      const candidateSessions = await db.select().from(sessions)
        .where(and(
          sql`status = 'in_progress'`,
          gte(sessions.createdAt, minCreatedAt),
          lte(sessions.createdAt, maxCreatedAt),
        ));

      for (const s of candidateSessions) {
        const sessionAge = now - new Date(s.createdAt).getTime();

        if (s.status === "in_progress") {
          // Task #751: read sessions.has_user_input column instead of paginated audit-log scan.
          const hasSessionInput = s.hasUserInput === true;
          // Task #764: ghost classification predicate is centralized in
          // server/lib/runtime/session-state-guards.ts and pinned by
          // tests/unit/ghost-watchdog-predicates.test.ts. Calling the
          // helper here ensures the production branch and the unit test
          // share a single source of truth.
          const earlyKind = classifyGhostInProgress({
            hasSessionInput,
            phaseExecutionCount: 0,
            hasHeartbeat: false,
            sessionAgeMs: sessionAge,
          });
          if (earlyKind === "no_input_recorded") {
            // Task #1565: Don't classify as ghost if finalizeSession is actively running.
            // finalizeSession stamps deliveryState="processing" onto adaptiveIntelligence before
            // synthesis begins. Integration-test sessions that seed phase outputs directly (without
            // going through recordSessionInput) legitimately have has_user_input=false, but they
            // are NOT ghosts — they are actively being finalized.
            const _ghostCheckAI = (s.adaptiveIntelligence as Record<string, unknown>) || {};
            if (_ghostCheckAI.deliveryState === "processing") {
              console.log(`[GHOST-WATCHDOG] Session ${s.id}: Skipping no_input_recorded — deliveryState=processing (actively finalizing, not a ghost).`);
            } else {
            console.warn(`[GHOST-WATCHDOG] Session ${s.id}: No session_input audit log after ${Math.round(sessionAge / 1000)}s — marking failed (no_input_recorded)`);
            await failSession(s.id, 0, "Routes terminal write (route_failed)");
            await storage.createAuditLog({
              sessionId: s.id,
              action: "ghost_session_detected",
              details: {
                reason: "no_input_recorded",
                sessionAgeMs: sessionAge,
                status: s.status,
                phaseRoute: s.phaseRoute,
                detectedAt: now,
              },
            });
            if (s.userSessionId) {
              const userSess = await storage.getUserSessionById(s.userSessionId).catch(() => null);
              if (userSess?.sessionToken) {
                await storage.tryUnmarkSessionTokenUsed(userSess.sessionToken).catch(err => {
                  console.error(`[GHOST-WATCHDOG] Session ${s.id}: credit_restoration_failed — tryUnmarkSessionTokenUsed (stage=no_input_recorded):`, err);
                  storage.createAuditLog({ sessionId: s.id, action: "credit_restoration_failed", details: { stage: "ghost_session_no_input_recorded", operation: "tryUnmarkSessionTokenUsed", deliveryState: "no_artifact", error: String(err) } }).catch(auditErr => console.error(`[GHOST-WATCHDOG] Session ${s.id}: audit log write failed:`, auditErr));
                });
              }
              if (userSess?.inviteCodeId) {
                await storage.restoreRunCredits(userSess.inviteCodeId).catch(err => {
                  console.error(`[GHOST-WATCHDOG] Session ${s.id}: credit_restoration_failed — restoreRunCredits (stage=no_input_recorded):`, err);
                  storage.createAuditLog({ sessionId: s.id, action: "credit_restoration_failed", details: { stage: "ghost_session_no_input_recorded", operation: "restoreRunCredits", deliveryState: "no_artifact", error: String(err) } }).catch(auditErr => console.error(`[GHOST-WATCHDOG] Session ${s.id}: audit log write failed:`, auditErr));
                });
              }
            }
            } // end else (deliveryState !== "processing")
          }
        }

        if (s.status === "in_progress" && sessionAge > 60 * 1000) {
          // Task #751: column-driven check, no audit-log scan.
          const hasSessionInput = s.hasUserInput === true;
          if (hasSessionInput) {
            const logs = await storage.getAuditLogs(s.id, 50);
            const phaseExecs = await storage.getPhaseExecutions(s.id).catch(() => []);
            const hasHeartbeat = logs.some(l => l.action === "phase_heartbeat" || l.action === "heartbeat");
            // Task #764: shared classification predicate (see import above).
            // Task #1508: raise threshold to 120 s so sessions waiting in the concurrency
            // throttle queue (up to 11 sessions in a 15-parallel QA run with MAX_CONCURRENT=4)
            // are not mis-classified as stalled before they have had time to acquire a slot
            // and emit their first phase_execution row.  The phase_heartbeat written just
            // before advanceSession() is called (see parallel/serial dispatch paths above)
            // provides a first line of defence; this extended threshold is belt-and-suspenders.
            const stallKind = classifyGhostInProgress({
              hasSessionInput,
              phaseExecutionCount: phaseExecs.length,
              hasHeartbeat,
              sessionAgeMs: sessionAge,
              stallThresholdMs: 120_000,
            });
            if (stallKind === "execution_pipeline_stalled") {
              console.warn(`[GHOST-WATCHDOG] Session ${s.id}: Has session_input but no phase executions and no heartbeat after ${Math.round(sessionAge / 1000)}s — marking failed (execution_pipeline_stalled)`);
              await failSession(s.id, 0, "Routes terminal write (route_failed)");
              await storage.createAuditLog({
                sessionId: s.id,
                action: "ghost_session_detected",
                details: {
                  reason: "execution_pipeline_stalled",
                  sessionAgeMs: sessionAge,
                  hasSessionInput: true,
                  phaseExecutionCount: 0,
                  detectedAt: now,
                },
              });
              if (s.userSessionId) {
                const userSess = await storage.getUserSessionById(s.userSessionId).catch(() => null);
                if (userSess?.sessionToken) {
                  await storage.tryUnmarkSessionTokenUsed(userSess.sessionToken).catch(err => {
                    console.error(`[GHOST-WATCHDOG] Session ${s.id}: credit_restoration_failed — tryUnmarkSessionTokenUsed (stage=execution_pipeline_stalled):`, err);
                    storage.createAuditLog({ sessionId: s.id, action: "credit_restoration_failed", details: { stage: "ghost_session_execution_pipeline_stalled", operation: "tryUnmarkSessionTokenUsed", deliveryState: "no_artifact", error: String(err) } }).catch(auditErr => console.error(`[GHOST-WATCHDOG] Session ${s.id}: audit log write failed:`, auditErr));
                  });
                }
                if (userSess?.inviteCodeId) {
                  await storage.restoreRunCredits(userSess.inviteCodeId).catch(err => {
                    console.error(`[GHOST-WATCHDOG] Session ${s.id}: credit_restoration_failed — restoreRunCredits (stage=execution_pipeline_stalled):`, err);
                    storage.createAuditLog({ sessionId: s.id, action: "credit_restoration_failed", details: { stage: "ghost_session_execution_pipeline_stalled", operation: "restoreRunCredits", deliveryState: "no_artifact", error: String(err) } }).catch(auditErr => console.error(`[GHOST-WATCHDOG] Session ${s.id}: audit log write failed:`, auditErr));
                  });
                }
              }
            }
          }
        }

        // Task #751: removed the "completed → failed" reclassification branch.
        // It was the source of the ghost-watchdog hot loop: the storage guard
        // refuses to overwrite a protected terminal state, returns the
        // existing row, and the watchdog had no way to know nothing happened
        // — re-running every minute and writing a ghost_session_reclassified
        // audit row each cycle. Pre-filtering candidates to status='in_progress'
        // (above) plus dropping this branch eliminates the loop entirely.
        // Completed sessions are immutable from the watchdog's perspective.
      }
      // Task #880 — healthy tick clears any armed alarm idempotently.
      await ghostSessionAlarm.recordSuccess();
    } catch (err) {
      console.error("[GHOST-WATCHDOG] Ghost session detection error:", err);
      // Task #880 — escalate persistent top-level failures via the shared alarm.
      await ghostSessionAlarm.recordError(err);
    }
      },
    });
  });

  // --- PROTOCOLS ---
  app.get(api.protocols.list.path, async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const protocols = await storage.getProtocols();
      res.json(protocols);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get(api.protocols.get.path, async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const protocol = await storage.getProtocol(Number(req.params.id));
      if (!protocol) {
        return res.status(404).json({ message: "Protocol not found" });
      }
      res.json(protocol);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.post(api.protocols.create.path, async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const input = api.protocols.create.input.parse(req.body);
      const protocol = await storage.createProtocol(input);
      res.status(201).json(protocol);
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({
          message: err.errors[0].message,
          field: err.errors[0].path.join("."),
        });
      }
      throw err;
    }
  });

  // --- SESSIONS ---
  app.get(api.sessions.list.path, async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const sessions = await storage.getSessions();
      res.json(sessions);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // Task #923 — Per-session delivery tier map for admin list views.
  // Returns { [sessionId]: { tier, usable_answer_exists, certification_passed,
  // answer_critical_failures, non_answer_critical_failures, blocking_failures } }.
  // Computed via the canonical assessDeliveryTier helper so list-view tiers
  // match detail-view tiers exactly. Honors the DELIVERY_TIERS_V1 kill switch.
  // Task #966 — internal accuracy-ledger snapshot. Honest by design: rates
  // are reported as null (not 0) when no resolved rows exist so callers
  // cannot misread "no data" as "0 % held". Always returns the raw counts
  // alongside the rates so admins can judge whether the sample size is
  // meaningful before drawing any conclusion.
  // Task #1026 — Runtime Attribution Audit (diagnostic-only) report.
  // Returns aggregate stats over the most recent attribution rows so an
  // operator can see governor-tier mix, HIGH-tier justification rate,
  // p50/p95 phase wallclock, retry/continuation/validator counts, cache
  // hit rates, and lock-wait totals. Admin-gated. Read-only.
  // Task #1404 — admin endpoint for verifying all four output-flag env vars
  // are active. Returns the current runtime state of each flag so operators
  // can confirm production activation without needing DB access or log files.
  // Admin-only: requires the same token as all other /api/admin/* routes.
  app.get("/api/admin/feature-flags", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    const { featureFlags: ff } = await import("./lib/runtime/feature-flags");
    const { isRuntimeAttributionEnabled } = await import("./lib/runtime/feature-flags");
    res.json({
      flags: {
        SYNTHESIS_NORMALIZATION_V1: {
          envValue: process.env.SYNTHESIS_NORMALIZATION_V1 ?? null,
          active: ff.synthesisNormalizationV1,
        },
        DELIVERY_TIERS_V1: {
          envValue: process.env.DELIVERY_TIERS_V1 ?? null,
          active: ff.deliveryTiersV1,
        },
        MASTER_COHERENCE_V1: {
          envValue: process.env.MASTER_COHERENCE_V1 ?? null,
          active: ff.masterCoherenceV1,
        },
        RUNTIME_ATTRIBUTION_ENABLED: {
          envValue: process.env.RUNTIME_ATTRIBUTION_ENABLED ?? null,
          active: isRuntimeAttributionEnabled(),
        },
      },
      allActive:
        ff.synthesisNormalizationV1 &&
        ff.deliveryTiersV1 &&
        ff.masterCoherenceV1 &&
        isRuntimeAttributionEnabled(),
    });
  });

  app.get("/api/admin/runtime-attribution", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const sinceMinutes = Number(req.query.sinceMinutes ?? 1440); // default 24h
      const limit = Math.min(Number(req.query.limit ?? 500), 5000);
      const records = await storage.getRuntimeAttributionRecords({
        sinceMinutes: Number.isFinite(sinceMinutes) ? sinceMinutes : 1440,
        limit: Number.isFinite(limit) ? limit : 500,
      });
      const { aggregateAttributionRecords } = await import("./lib/runtime/attribution-report");
      const aggregate = aggregateAttributionRecords(records);
      res.json({
        windowMinutes: sinceMinutes,
        sampleSize: records.length,
        flagEnabled: (await import("./lib/runtime/feature-flags")).featureFlags.runtimeAttributionEnabled,
        aggregate,
        records: req.query.includeRecords === "true" ? records : undefined,
      });
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // TASK #1606: Production Parity Recovery & Release Gate Lock — runtime diagnostics endpoint.
  // Admin-only. Returns gitSha from server-side build-info, feature flags as booleans,
  // provider health classes, migration state, and #1597 containment markers.
  // Hard constraint: no secrets exposed. Returns parityGatePass=false if build-info missing.
  app.get("/api/admin/runtime-diagnostics", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      // Build info — read at request time. Primary location is .local/release/build-info.json
      // (untracked, written by the predeploy gate via write-build-info.ts). Falls back to
      // server/build-info.json if the primary is absent (dev convenience copy).
      let buildInfo: Record<string, string> = {
        gitSha: "unknown",
        gitBranch: "unknown",
        buildTimestamp: "unknown",
        packageVersion: "unknown",
        packageLockHash: "unknown",
      };
      // Primary: server/build-info.json — written by `npm run build` via script/build.ts.
      // This file is gitignored (no stale-SHA risk from committed content) but IS included in
      // the deployed artifact because Replit deployment copies the workspace at deploy time.
      // Fallback: .local/release/build-info.json — written by scripts/write-build-info.ts when
      // called directly (e.g. during local predeploy gate run).
      // Fail-closed: if both are absent, gitSha stays "unknown" and parityGatePass=false.
      const BUILD_INFO_PATHS = [
        join(process.cwd(), "server", "build-info.json"),
        join(process.cwd(), ".local", "release", "build-info.json"),
      ];
      for (const bPath of BUILD_INFO_PATHS) {
        try {
          const raw = readFileSync(bPath, "utf8");
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === "object" && typeof parsed.gitSha === "string" && parsed.gitSha !== "unknown") {
            buildInfo = {
              gitSha: parsed.gitSha,
              gitBranch: typeof parsed.gitBranch === "string" ? parsed.gitBranch : "unknown",
              buildTimestamp: typeof parsed.buildTimestamp === "string" ? parsed.buildTimestamp : "unknown",
              packageVersion: typeof parsed.packageVersion === "string" ? parsed.packageVersion : "unknown",
              packageLockHash: typeof parsed.packageLockHash === "string" ? parsed.packageLockHash : "unknown",
            };
            break; // first valid read wins — primary wins if present
          }
        } catch { /* try next path */ }
      }

      // Parity gate fails when gitSha is unknown (build-info not written at deploy time)
      const parityGatePass = buildInfo.gitSha !== "unknown";

      // Feature flags — all as booleans (no raw env values exposed)
      const ff = runtimeFeatureFlags;
      const featureFlagState = {
        deliveryTiersV1: ff.deliveryTiersV1,
        synthesisNormalizationV1: ff.synthesisNormalizationV1,
        masterCoherenceV1: ff.masterCoherenceV1,
        runtimeAttributionEnabled: ff.runtimeAttributionEnabled,
        authoritativeSynthesisStateV1: ff.authoritativeSynthesisStateV1,
        publicResponseV2: ff.publicResponseV2,
        adaptiveRoutingV2: ff.adaptiveRoutingV2,
        pipelinePreserveV1: ff.pipelinePreserveV1,
      };

      // Provider health — normalized to required class taxonomy only, no API keys or credentials.
      // Internal statuses (auth_invalid, rate_limited, transient_degraded, provider_unavailable)
      // all map to "degraded" so callers only see: available | degraded | unconfigured | credits_exhausted.
      const health = getProviderHealth();
      function normalizeProviderStatus(
        raw: string,
      ): "available" | "degraded" | "unconfigured" | "credits_exhausted" {
        // provider-health.ts uses "ok" internally for a healthy provider (not "available").
        if (raw === "ok" || raw === "available") return "available";
        if (raw === "unconfigured") return "unconfigured";
        if (raw === "credits_exhausted") return "credits_exhausted";
        return "degraded"; // auth_invalid | rate_limited | transient_degraded | provider_unavailable
      }
      const providerHealth = {
        openai: normalizeProviderStatus(health.openai.status),
        anthropic: normalizeProviderStatus(health.anthropic.status),
        gemini: normalizeProviderStatus(health.gemini.status),
      };

      // Migration state — read from journal file (no DB connection required)
      let migrationLatest = "unknown";
      let migrationCount = 0;
      try {
        const journalRaw = readFileSync(
          join(process.cwd(), "migrations", "meta", "_journal.json"),
          "utf8",
        );
        const journal = JSON.parse(journalRaw);
        const entries: Array<{ tag: string }> = Array.isArray(journal.entries) ? journal.entries : [];
        migrationCount = entries.length;
        migrationLatest = entries.length > 0 ? entries[entries.length - 1].tag : "none";
      } catch { /* journal unreadable */ }

      // #1597 containment markers — verified at request time via real runtime checks.
      // Each check produces a definitive true/false, never a hardcoded assertion.
      let detectBoilerplateActive = false;
      try {
        const { detectBoilerplate } = await import("./lib/runtime/synthesis-quality-utils");
        // "Proceed conditionally" is an unconditionally banned phrase that fires
        // UNSPECIFIC_RECOMMENDED_ACTION regardless of text length (see synthesis-quality-utils.ts:191).
        // This is a deterministic trigger — if the guard is present and functional,
        // flagged must be true. If it returns false, the guard is absent or broken.
        const probe = detectBoilerplate("The analysis is complete. Proceed conditionally based on further review.");
        detectBoilerplateActive = probe.flagged === true;
      } catch { detectBoilerplateActive = false; }

      // sanitizeProtocolOutput is already imported at module level. Verify it actively
      // strips the canonical /PHASE STATUS/i leak pattern by probing with a known token.
      let protocolLeakPatternsActive = false;
      try {
        const probeInput = "PHASE STATUS: All checks complete.";
        // sanitizeProtocolOutput returns string | null — coerce to empty string so the regex test
        // is always over a string. A null return also indicates the sanitizer has no replacement,
        // which means the phrase survives — treat that as the sanitizer being inactive.
        const probeOutput = sanitizeProtocolOutput(probeInput) ?? probeInput;
        // If the sanitizer is active, the PHASE STATUS token should be absent from output.
        protocolLeakPatternsActive = !(/PHASE STATUS/i.test(probeOutput));
      } catch { protocolLeakPatternsActive = false; }

      // Context cap: report the actual cap value in use. SYNTHESIS_MAX_CONTEXT_TOKENS defaults
      // to 90000 in phase-controller.ts; the 120k cap referenced in #1597 is the hard ceiling
      // above which synthesis context is forcibly truncated.
      const synthMaxContextTokens = parseInt(
        process.env.SYNTHESIS_MAX_CONTEXT_TOKENS || "90000",
        10,
      );
      const contextCapEnforced = Number.isFinite(synthMaxContextTokens) && synthMaxContextTokens <= 120_000;

      const containment1597 = {
        detectBoilerplateActive,
        protocolLeakPatternsActive,
        contextCapEnforced,
        contextCapTokens: Number.isFinite(synthMaxContextTokens) ? synthMaxContextTokens : null,
        sanitizerHash: null as string | null,
      };

      res.json({
        ...buildInfo,
        nodeEnv: process.env.NODE_ENV ?? "unknown",
        parityGatePass,
        migrationLatest,
        migrationCount,
        featureFlags: featureFlagState,
        providerHealth,
        containment1597,
        fetchedAt: new Date().toISOString(),
      });
    } catch (err: any) {
      logApiError(req, err, "runtime-diagnostics");
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/admin/falsifiability/ledger", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const { getAccuracyLedgerSnapshot } = await import("./lib/falsifiability/aggregation");
      const snapshot = await getAccuracyLedgerSnapshot();
      res.json(snapshot);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // Task #966 — per-run record listing for an individual session.
  app.get("/api/admin/falsifiability/run/:runId", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const runId = Number(req.params.runId);
      if (!Number.isFinite(runId) || runId <= 0) {
        res.status(400).json({ message: "invalid runId" });
        return;
      }
      const records = await storage.listFalsifiabilityRecordsByRun(runId);
      res.json({ runId, records });
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/admin/sessions/delivery-tiers", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      if (!runtimeFeatureFlags.deliveryTiersV1) {
        res.json({ enabled: false, assessments: {} });
        return;
      }
      const { deriveSessionDeliveryTier } = await import("./lib/runtime/session-delivery-tier");
      const all = await storage.getSessions();
      const assessments: Record<number, ReturnType<typeof deriveSessionDeliveryTier>> = {};
      for (const s of all) {
        const a = deriveSessionDeliveryTier(s);
        if (a) assessments[s.id] = a;
      }
      res.json({ enabled: true, assessments });
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/admin/sessions/failure-reasons", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const allSessions = await storage.getSessions();
      const failedSessionIds = allSessions
        .filter(s => s.status === "failed" || s.status === "hardlocked" || s.status === "hardlocked_reviewable")
        .map(s => s.id);
      const reasons = await storage.getSessionFailureReasons(failedSessionIds);
      res.json(reasons);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // Task #887: canonical audit-trace endpoint. Admin-only. Reassembles the
  // ordered governance trace for a session by combining the in-session
  // adaptiveIntelligence.auditTrace ring with the persisted audit_logs rows.
  // This is the single endpoint that exposes the patent's "audit trail"
  // surface to inspectors.
  app.get("/api/admin/sessions/:id/audit-trace", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const sessionId = Number(req.params.id);
      if (!Number.isFinite(sessionId)) {
        return res.status(400).json({ message: "Invalid session id" });
      }
      const session = await storage.getSession(sessionId);
      if (!session) {
        return res.status(404).json({ message: "Session not found" });
      }
      const ai = (session.adaptiveIntelligence as Record<string, unknown> | null) ?? {};
      const inSessionTrace = Array.isArray(ai.auditTrace) ? (ai.auditTrace as unknown[]) : [];
      const persistedLogs = await storage.getAuditLogs(sessionId);
      const { translateToPublic, isInternalTerminalState, SYSTEM_VERSION } = await import("@shared/governance-contract");
      const internalTerminalState = ai.terminalState as string | undefined;
      const publicVerdict = isInternalTerminalState(internalTerminalState)
        ? translateToPublic(internalTerminalState)
        : null;
      // Read publicationState through the canonical accessor — V2
      // envelope is authoritative when present, otherwise the V1 mirror
      // on the canonical adaptiveIntelligence record. The legacy top-
      // level session column can drift during a resolver-forced-withhold
      // incident and must NEVER be the trust source.
      const canonicalPublicationState = getCanonicalPublicationState(ai);
      res.json({
        sessionId,
        systemVersion: SYSTEM_VERSION,
        internalTerminalState: internalTerminalState ?? null,
        publicVerdict,
        publicationState: canonicalPublicationState,
        publicationStateLegacy: session.publicationState ?? null,
        terminalStateLocked: ai.terminalStateLocked === true,
        hardlockJustification: ai.hardlockJustification ?? null,
        governanceContractViolation: ai.governanceContractViolation ?? null,
        governanceContractStampedAt: ai.governanceContractStampedAt ?? null,
        publicationReasonCode: session.publicationReasonCode ?? null,
        finalStatus: session.finalStatus ?? null,
        outputStatus: session.outputStatus ?? null,
        status: session.status ?? null,
        routeFamily: session.routeFamily ?? null,
        inSessionTrace,
        persistedAuditLogs: persistedLogs.map(l => ({
          id: l.id,
          action: l.action,
          createdAt: l.createdAt,
          details: l.details,
        })),
      });
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/admin/ades-monitor", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const days = Math.max(1, Math.min(90, parseInt(req.query.days as string) || 7));
      const data = await storage.getAdesMonitorData(days);
      res.json(data);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // Bulk purge — distinct HTTP method (POST) from the :id DELETE route, so
  // there is no route-matcher conflict. Kept adjacent for readability.
  app.post("/api/admin/sessions/bulk-purge", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    const schema = z.object({
      sessionIds: z.array(z.number().int().positive()).min(1).max(100),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        message: parsed.error.errors[0]?.message ?? "Invalid request",
        field: parsed.error.errors[0]?.path.join("."),
      });
    }
    const requestedIds = Array.from(new Set(parsed.data.sessionIds));
    const results: Array<{ sessionId: number; ok: boolean; reason?: string }> = [];
    const BATCH_SIZE = 5;
    for (let i = 0; i < requestedIds.length; i += BATCH_SIZE) {
      const batch = requestedIds.slice(i, i + BATCH_SIZE);
      const settled = await Promise.allSettled(batch.map(async (sid) => {
        const session = await storage.getSession(sid);
        if (!session) {
          throw Object.assign(new Error("not_found"), { code: "not_found" });
        }
        await storage.purgeSession(sid);
        return sid;
      }));
      settled.forEach((r, idx) => {
        const sid = batch[idx];
        if (r.status === "fulfilled") {
          results.push({ sessionId: sid, ok: true });
        } else {
          const err = r.reason;
          const reason = err?.code === "not_found"
            ? "not_found"
            : (err instanceof Error ? err.message : String(err)).slice(0, 240);
          results.push({ sessionId: sid, ok: false, reason });
        }
      });
    }
    const succeeded = results.filter(r => r.ok).length;
    const failed = results.length - succeeded;
    try {
      const account = await getAuthenticatedAccount(req);
      await storage.createAuditLog({
        sessionId: null,
        action: "admin_bulk_purge_sessions",
        details: {
          actorAccountId: account?.id ?? null,
          actorEmail: account?.email ?? null,
          requestedIds,
          requested: requestedIds.length,
          succeeded,
          failed,
          results,
          timestamp: Date.now(),
          clientIp: getClientIp(req),
        },
      });
    } catch (auditErr) {
      console.error("[BULK-PURGE] Failed to write audit log:", auditErr);
    }
    res.json({ requested: requestedIds.length, succeeded, failed, results });
  });

  app.delete("/api/admin/sessions/:id", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const sessionId = Number(req.params.id);
      const session = await storage.getSession(sessionId);
      if (!session) {
        return res.status(404).json({ message: "Session not found" });
      }
      const banIp = req.body?.banIp === true;
      await storage.purgeSession(sessionId);
      let ipBanned = false;
      if (banIp && session.clientIp) {
        try {
          await storage.recordIpOffense(session.clientIp);
          ipBanned = true;
        } catch (banErr: any) {
          console.error(`[PURGE] Session ${sessionId} purged but IP ban failed:`, banErr);
          return res.json({ purged: true, sessionId, ipBanned: false, banError: banErr.message });
        }
      }
      res.json({ purged: true, sessionId, ipBanned });
    } catch (err: any) {
      console.error(`[PURGE] Failed to purge session ${req.params.id}:`, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get(api.sessions.get.path, async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const session = await storage.getSession(Number(req.params.id));
      if (!session) {
        return res.status(404).json({ message: "Session not found" });
      }
      res.json(session);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.post(api.sessions.create.path, async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;

      const input = api.sessions.create.input.parse(req.body);
      const { subjectInput, ...sessionInput } = input;

      const protocol = await storage.getProtocol(sessionInput.protocolId);
      if (!protocol) {
        return res.status(400).json({ message: `Invalid protocolId: no protocol found with id ${sessionInput.protocolId}` });
      }

      const adminAuthAccount = await getAuthenticatedAccount(req);
      const session = await storage.createSession({ ...sessionInput, executionMode: "admin", accountId: adminAuthAccount?.id ?? null });

      const clientIp = getClientIp(req);
      if (clientIp && clientIp !== "unknown") {
        lookupIpIntelligence(clientIp).catch(err => console.error(`[IP] IP intelligence lookup failed for ${clientIp}:`, err));
      }

      await logSessionEvent(session.id, "session_created", {
        protocolId: session.protocolId,
        provider: session.provider,
        section0: "ACTIVE",
        protocol: "Urban Wolf / RESONANCE v1.1",
      });

      const trimmedInput = subjectInput.trim();

      const { applyDecisionRouteAuthority: applyDRADialog, logRouteAuthorityEvent: logDRADialog, validateDecisionRouteAuthority: validateDRADialog } = await import("./lib/runtime/decision-route-authority");
      const dialogProtocolPhases = (protocol.definition as Record<string, unknown> | null)?.phases as Array<{ id: string; phaseFamily?: string }> ?? [];
      const dialogDecisionRouteAuth = applyDRADialog(trimmedInput, session.phaseRoute || [], dialogProtocolPhases);
      const dialogIsDecisionSession = dialogDecisionRouteAuth.classification.isDecision;

      if (dialogIsDecisionSession && dialogDecisionRouteAuth.enforcedPhaseIds) {
        await storage.updateSessionPhaseRoute(session.id, dialogDecisionRouteAuth.enforcedPhaseIds);
        if (dialogDecisionRouteAuth.routeProfile) {
          await storage.updateSessionRouteProfile(session.id, dialogDecisionRouteAuth.routeProfile);
        }
        const dv = validateDRADialog(dialogDecisionRouteAuth.enforcedPhaseIds, true, dialogProtocolPhases);
        if (!dv.valid) {
          console.error(`[DECISION-ROUTE-AUTHORITY] Dialog session ${session.id}: post-enforcement validation failed: ${dv.errors.join("; ")} — re-enforcing`);
          const { enforceDecisionRoute: reEnforceDRA } = await import("./lib/runtime/decision-route-authority");
          const reEnforcement = reEnforceDRA(dialogDecisionRouteAuth.enforcedPhaseIds, dialogProtocolPhases);
          await storage.updateSessionPhaseRoute(session.id, reEnforcement.enforcedPhaseIds);
          dialogDecisionRouteAuth.enforcedPhaseIds = reEnforcement.enforcedPhaseIds;
        }
      }

      storage.updateSessionAdaptiveIntelligence(session.id, {
        isDecisionSession: dialogIsDecisionSession,
        allowedPhaseFamilies: dialogDecisionRouteAuth.allowedPhaseFamilies,
        outputMode: dialogDecisionRouteAuth.outputMode,
        decisionRouteAuthority: {
          isDecision: dialogDecisionRouteAuth.classification.isDecision,
          confidence: dialogDecisionRouteAuth.classification.confidence,
          signals: dialogDecisionRouteAuth.classification.signals,
          routeEnforced: dialogDecisionRouteAuth.routeEnforced,
          routeAuthoritySource: dialogDecisionRouteAuth.routeAuthoritySource,
          routeProfile: dialogDecisionRouteAuth.routeProfile,
          removedPhases: dialogDecisionRouteAuth.removedPhases,
          addedPhases: dialogDecisionRouteAuth.addedPhases,
        },
      }).catch(err => console.error(`[DECISION-ROUTE-AUTHORITY] Failed to persist for dialog session ${session.id}:`, err));

      logDRADialog(session.id, dialogDecisionRouteAuth).catch(err =>
        console.error(`[DECISION-ROUTE-AUTHORITY] Failed to log event for dialog session ${session.id}:`, err)
      );

      await storage.recordSessionInput(session.id, trimmedInput, { inputLength: trimmedInput.length, provider: session.provider, source: "admin_dialog", isDecisionSession: dialogIsDecisionSession });

      const protocolDef = {
        id: protocol.id,
        name: protocol.name,
        version: protocol.version,
        definition: protocol.definition as { phases: any[] },
      };

      runSequentialLoop(session.id, trimmedInput, session.provider, undefined, protocolDef).catch(err => {
        console.error(`[ADMIN AUTO-RUN] Unhandled error from runSequentialLoop for session ${session.id}:`, err);
      });

      res.status(201).json(session);
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({
          message: err.errors[0].message,
          field: err.errors[0].path.join("."),
        });
      }
      throw err;
    }
  });

  // --- SESSION EXECUTION ---
  app.post(api.sessions.execute.path, async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      if (isDrainingMode()) {
        return res.status(503).json({ message: "Server is restarting. Please try again in a moment." });
      }
      const sessionId = Number(req.params.id);
      const session = await storage.getSession(sessionId);
      if (!session) {
        return res.status(404).json({ message: "Session not found" });
      }

      const protocol = await storage.getProtocol(session.protocolId);
      if (!protocol) {
        return res.status(404).json({ message: "Protocol not found" });
      }

      if (session.status === "hardlocked") {
        return res.status(400).json({
          message: "Session is HARDLOCKED. Manual review required. No further execution permitted.",
          hardlocked: true,
        });
      }

      if (session.status === "hardlocked_reviewable") {
        return res.status(400).json({
          message: "Session is hardlocked (reviewable gate). Use the override endpoint to authorize continuation.",
          hardlocked: true,
          reviewable: true,
        });
      }

      if (session.status === "completed") {
        return res.status(400).json({
          message: "Session is already completed.",
          completed: true,
        });
      }

      if (session.status === "knowledge_gap") {
        return res.status(400).json({
          message: "Session ended with a knowledge gap detection. No further execution permitted.",
          knowledgeGap: true,
        });
      }

      const userInput = req.body.input || "Proceed with phase execution. Apply all protocol requirements.";
      const provider = req.body.provider || "openai";

      const sessionAI = (session.adaptiveIntelligence as Record<string, unknown>) || {};
      if (sessionAI.isDecisionSession) {
        const nextPhaseIndex = session.currentPhaseIndex ?? 0;
        const nextPhaseId = session.phaseRoute?.[nextPhaseIndex];
        if (nextPhaseId) {
          const { validateNoForbiddenPhaseFamily } = await import("./lib/runtime/decision-route-authority");
          const executeProtocolPhases = (protocol.definition as Record<string, unknown> | null)?.phases as Array<{ id: string; phaseFamily?: string }> ?? [];
          const executePhaseDef = executeProtocolPhases.find((p) => p.id === nextPhaseId);
          const familyCheck = validateNoForbiddenPhaseFamily(nextPhaseId, true, executePhaseDef);
          if (!familyCheck.valid) {
            return res.status(400).json({
              message: `Decision session cannot advance into phase ${nextPhaseId} (family=${familyCheck.family}). Only decision and packaging phases are allowed.`,
              routeAuthorityBlocked: true,
              forbiddenPhase: nextPhaseId,
              forbiddenFamily: familyCheck.family,
            });
          }
        }
      }

      const protocolDef = {
        id: protocol.id,
        name: protocol.name,
        version: protocol.version,
        definition: protocol.definition as { phases: any[] },
      };

      const controllerResult = await advanceSession(sessionId, protocolDef, userInput, provider);

      // Get updated session and latest log
      const updatedSession = await storage.getSession(sessionId);
      const recentLogs = await storage.getAuditLogs(sessionId);

      // Find the most recent phase execution
      const phaseExecutions = await storage.getPhaseExecutions(sessionId);
      const latestExecution = phaseExecutions[0];

      res.status(200).json({
        session: updatedSession,
        phaseExecution: latestExecution,
        controllerResult: {
          success: controllerResult.success,
          hardlocked: controllerResult.hardlocked,
          hardlockReason: controllerResult.hardlocked
            ? "Content enforcement action taken. This session is permanently closed."
            : null,
          sessionComplete: controllerResult.sessionComplete,
          nextPhaseIndex: controllerResult.nextPhaseIndex,
          message: controllerResult.message,
          phaseResult: controllerResult.result
            ? {
                stageIndex: controllerResult.nextPhaseIndex,
                status: controllerResult.result.status,
                retries: controllerResult.result.retries,
                output: controllerResult.result.output,
                validationSummary: {
                  passed: Array.isArray(controllerResult.result.validatorResults) ? controllerResult.result.validatorResults.every((v: any) => v.passed) : true,
                  failCount: Array.isArray(controllerResult.result.validatorResults) ? controllerResult.result.validatorResults.filter((v: any) => !v.passed).length : 0,
                },
              }
            : null,
        },
      });
    } catch (err: any) {
      console.error("[RESONANCE] Execution error:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // --- HARDLOCK OVERRIDE (admin-only) ---
  app.post("/api/admin/sessions/:id/override-hardlock", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;

      const sessionId = Number(req.params.id);
      const { justification } = req.body;

      if (!justification?.trim() || justification.trim().length < 10) {
        return res.status(400).json({ message: "Justification is required (minimum 10 characters)." });
      }

      const { overrideHardlock } = await import("./lib/runtime/hardlock-manager");
      const result = await overrideHardlock(sessionId, justification.trim(), "admin");

      if (!result.success) {
        return res.status(400).json({ message: result.message });
      }

      res.json(result);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.post("/api/admin/sessions/:id/unstick", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;

      const sessionId = Number(req.params.id);
      const session = await storage.getSession(sessionId);
      if (!session) {
        return res.status(404).json({ message: "Session not found" });
      }

      if (session.status !== "running") {
        return res.status(400).json({
          message: `Session is not stuck. Current status is "${session.status}". Only "running" sessions can be unstuck.`,
        });
      }

      await storage.updateSessionStatus(sessionId, "in_progress", session.currentPhaseIndex ?? 0);
      await storage.createAuditLog({
        sessionId,
        action: "admin_unstick",
        details: {
          previousStatus: "running",
          newStatus: "in_progress",
          timestamp: Date.now(),
        },
      });

      console.log(`[ADMIN] Session ${sessionId} unstuck from "running" to "in_progress"`);
      res.json({ unstuck: true, sessionId, previousStatus: "running", newStatus: "in_progress" });
    } catch (err: any) {
      console.error(`[ADMIN] Failed to unstick session ${req.params.id}:`, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.post("/api/admin/sessions/:id/force-resume", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;

      const sessionId = Number(req.params.id);
      const session = await storage.getSession(sessionId);
      if (!session) {
        return res.status(404).json({ message: "Session not found" });
      }

      if (!["in_progress", "running", "failed"].includes(session.status)) {
        return res.status(400).json({
          message: `Session status is "${session.status}". Only "in_progress", "running", or "failed" sessions can be force-resumed.`,
        });
      }

      if (activeSequentialLoops.has(sessionId)) {
        return res.status(409).json({
          message: `Session ${sessionId} still has an active loop. Use force-fail first, then resume.`,
        });
      }

      await storage.updateSessionStatus(sessionId, "in_progress", session.currentPhaseIndex ?? 0, true);
      await storage.touchSessionHeartbeat(sessionId);

      await storage.createAuditLog({
        sessionId,
        action: "admin_force_resume",
        details: {
          previousStatus: session.status,
          phaseIndex: session.currentPhaseIndex,
          timestamp: Date.now(),
        },
      });

      const protocol = session.protocolId
        ? await storage.getProtocol(session.protocolId)
        : (await storage.getProtocols())[0];

      let loopRestarted = false;
      if (protocol) {
        const protocolJson = loadProtocolDefinition();
        const protocolDef = {
          id: protocol.id,
          name: protocol.name,
          version: protocol.version,
          definition: { phases: protocolJson.phases },
        };

        const logs = await storage.getAuditLogs(sessionId, 200);
        const inputLog = logs.find(l => l.action === "session_input");
        if (inputLog?.prompt) {
          const provider = session.provider || "openai";
          loopRestarted = true;
          runSequentialLoop(sessionId, inputLog.prompt, provider, undefined, protocolDef, "interpretive").catch(err => {
            console.error(`[ADMIN] Force-resume loop error for session ${sessionId}:`, err);
          });
        }
      }

      if (loopRestarted) {
        // Task #696: guard against duplicate emails if an admin retries the resume action.
        // Uses the same createAuditLogIfAbsent dedup pattern as the watchdog (task #693) and
        // admin force-fail (task #695) paths so that at most one notification is ever sent
        // per session regardless of how many times this endpoint is called.
        const resumeEmailClaimed = await storage.createAuditLogIfAbsent({
          sessionId,
          action: "stuck_session_email_sent",
          details: { sentAt: Date.now(), via: "admin_force_resume" },
        });
        if (resumeEmailClaimed) {
          sendStuckSessionNotification(sessionId, "auto_recovered").catch(e => {
            console.error(`[EMAIL] Stuck recovery notification error for session ${sessionId}:`, e);
          });
        }
        console.log(`[ADMIN] Session ${sessionId} force-resumed from phase ${session.currentPhaseIndex}`);
        res.json({ resumed: true, sessionId, phaseIndex: session.currentPhaseIndex });
      } else {
        console.warn(`[ADMIN] Session ${sessionId} status reset to in_progress but loop could not be restarted (missing input log or protocol)`);
        res.json({ resumed: false, sessionId, phaseIndex: session.currentPhaseIndex, message: "Session status was reset but loop could not be restarted — missing original input or protocol." });
      }
    } catch (err: any) {
      console.error(`[ADMIN] Failed to force-resume session ${req.params.id}:`, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.post("/api/admin/sessions/:id/force-fail", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;

      const sessionId = Number(req.params.id);
      const session = await storage.getSession(sessionId);
      if (!session) {
        return res.status(404).json({ message: "Session not found" });
      }

      if (!["in_progress", "running"].includes(session.status)) {
        return res.status(400).json({
          message: `Session status is "${session.status}". Only "in_progress" or "running" sessions can be force-failed.`,
        });
      }

      const existingAbort = sessionAbortControllers.get(sessionId);
      if (existingAbort) {
        existingAbort.abort();
      }
      await failSession(sessionId, session.currentPhaseIndex ?? 0, "Routes terminal write (route_failed)");

      await storage.createAuditLog({
        sessionId,
        action: "admin_force_fail",
        details: {
          previousStatus: session.status,
          phaseIndex: session.currentPhaseIndex,
          reason: req.body?.reason || "Manually marked as failed by admin",
          timestamp: Date.now(),
        },
      });

      // Task #695: guard against duplicate emails on rapid double-clicks or UI retries.
      // Use the same createAuditLogIfAbsent pattern as the watchdog (task #693).
      const adminEmailClaimed = await storage.createAuditLogIfAbsent({
        sessionId,
        action: "stuck_session_email_sent",
        details: { sentAt: Date.now(), via: "admin_force_fail" },
      });
      if (adminEmailClaimed) {
        sendStuckSessionNotification(sessionId, "marked_failed").catch(e => {
          console.error(`[EMAIL] Stuck failure notification error for session ${sessionId}:`, e);
        });
      }

      console.log(`[ADMIN] Session ${sessionId} force-failed at phase ${session.currentPhaseIndex}`);
      res.json({ failed: true, sessionId, previousStatus: session.status });
    } catch (err: any) {
      console.error(`[ADMIN] Failed to force-fail session ${req.params.id}:`, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // POST /api/admin/sessions/:id/retry-synthesis
  // Re-runs synthesis on a failed session using the existing phase outputs.
  // Does NOT regenerate the standard AI baseline (standardOutput) or overwrite
  // raw phase audit logs. Only synthesizedOutput and derived AI fields are updated.
  app.post("/api/admin/sessions/:id/retry-synthesis", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const sessionId = Number(req.params.id);
      if (isNaN(sessionId)) return res.status(400).json({ message: "Invalid session ID" });

      const session = await storage.getSession(sessionId);
      if (!session) return res.status(404).json({ message: "Session not found" });

      if (session.status !== "failed") {
        return res.status(400).json({ message: `Session status is "${session.status}". Only failed sessions can retry synthesis.` });
      }

      // Require synthesis-failure evidence: standardError with SYNTHESIS_FAILURE prefix,
      // or synthesis was triggered in audit log but never completed (synthesis started, never delivered).
      // This prevents retrying generic phase-failure sessions where synthesis was never attempted.
      const retrySynthLogs = await storage.getAuditLogs(sessionId);
      const hasSynthesisFailureError = typeof session.standardError === "string" &&
        (session.standardError.startsWith("SYNTHESIS_FAILURE:") || session.standardError.startsWith("RETRY_SYNTHESIS_FAILURE:"));
      const hasSynthesisTriggerEvent = retrySynthLogs.some(l =>
        l.action === "synthesis_triggered" || l.action === "synthesis_started" || l.action === "finalization_started"
      );
      const hasSynthesisCompletedEvent = retrySynthLogs.some(l => l.action === "final_synthesis_completed");
      const synthTriggeredButNeverCompleted = hasSynthesisTriggerEvent && !hasSynthesisCompletedEvent;
      if (!hasSynthesisFailureError && !synthTriggeredButNeverCompleted) {
        return res.status(400).json({
          message: "No synthesis failure detected. Retry is only available when synthesis was triggered but failed.",
        });
      }

      // Verify there are phase outputs to synthesize from — no point retrying if no input.
      const phasePassedLogs = retrySynthLogs.filter(l => l.action === "phase_passed" && l.output);
      if (phasePassedLogs.length === 0) {
        return res.status(400).json({ message: "No completed phase outputs found. Cannot retry synthesis without phase data." });
      }

      // Get the user input from audit log.
      const inputLog = retrySynthLogs.find(l => l.action === "session_input");
      const userInput = (inputLog?.prompt || inputLog?.output || "").slice(0, 50000);
      if (!userInput) {
        return res.status(400).json({ message: "Cannot determine user input for session. Retry not possible." });
      }

      // Record the retry initiation and reset the session to a runnable state.
      await storage.createAuditLog({
        sessionId,
        action: "synthesis_retry_initiated",
        details: {
          initiatedBy: "admin",
          phaseOutputCount: phasePassedLogs.length,
          previousStandardError: (session.standardError || "").slice(0, 500),
          timestamp: Date.now(),
        },
      });

      // Reset to in_progress so finalizeSession can run again cleanly.
      await storage.updateSessionStatus(sessionId, "in_progress", session.currentPhaseIndex ?? -1);

      // Run finalization in background. standardOutput is already stored on the session
      // and will not be regenerated by finalizeSession — baseline provenance is preserved.
      (async () => {
        try {
          const { finalizeSession } = await import("./lib/runtime/phase-controller");
          await finalizeSession(sessionId, userInput);
          // Re-read session after finalization: finalizeSession can return without throwing
          // while still leaving the session in a failed state on internal failure branches.
          // Log outcome based on actual terminal state, not assumption of success.
          const postRetrySession = await storage.getSession(sessionId);
          const retryActuallySucceeded = postRetrySession?.status === "completed";
          if (retryActuallySucceeded) {
            await storage.createAuditLog({
              sessionId,
              action: "synthesis_retry_completed",
              details: { success: true, timestamp: Date.now() },
            });
            console.log(`[RETRY-SYNTHESIS] Session ${sessionId}: Synthesis retry completed successfully`);
          } else {
            const retryFinalStatus = postRetrySession?.status ?? "unknown";
            await storage.createAuditLog({
              sessionId,
              action: "synthesis_retry_failed",
              details: { error: `Synthesis returned non-completed status: ${retryFinalStatus}`, timestamp: Date.now() },
            });
            console.error(`[RETRY-SYNTHESIS] Session ${sessionId}: Synthesis retry ended with status "${retryFinalStatus}" — not completed`);
            // Coerce non-terminal states to failed so the session never stays stuck in in_progress.
            const isTerminal = retryFinalStatus === "failed" || retryFinalStatus === "interrupted" || retryFinalStatus === "hardlocked";
            if (!isTerminal) {
              await failSession(sessionId, session.currentPhaseIndex ?? -1, "Routes terminal write (route_failed)").catch(() => {});
            }
          }
        } catch (retryErr: unknown) {
          const retryErrMsg = retryErr instanceof Error ? retryErr.message : String(retryErr);
          console.error(`[RETRY-SYNTHESIS] Session ${sessionId}: Synthesis retry failed:`, retryErrMsg);
          await storage.createAuditLog({
            sessionId,
            action: "synthesis_retry_failed",
            details: { error: retryErrMsg.slice(0, 1000), timestamp: Date.now() },
          }).catch(() => {});
          // Return to failed if finalization throws.
          await failSession(sessionId, session.currentPhaseIndex ?? -1, "Routes terminal write (route_failed)").catch(() => {});
          await storage.updateSessionStandardError(sessionId, `RETRY_SYNTHESIS_FAILURE: ${retryErrMsg.slice(0, 500)}`).catch(() => {});
        }
      })();

      res.json({ started: true, sessionId, phaseOutputCount: phasePassedLogs.length, message: "Synthesis retry initiated. Poll the session status to track progress." });
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // POST /api/sessions/:id/retry-synthesis
  // User-accessible retry endpoint — requires session ownership (same auth model as status endpoint).
  // Delegates to the same finalizeSession logic as the admin path, without rerunning baseline.
  app.post("/api/sessions/:id/retry-synthesis", async (req, res) => {
    try {
      const { userSession, isAdmin: retryIsAdmin } = await getAuthorizedUserSession(req);
      const sessionId = Number(req.params.id);
      if (isNaN(sessionId)) return res.status(400).json({ message: "Invalid session ID" });

      const session = await storage.getSession(sessionId);
      const ownsRetrySession = retryIsAdmin
        || (session?.userSessionId && userSession?.id === session.userSessionId)
        || (session?.inviteCodeId && userSession?.inviteCodeId === session.inviteCodeId);
      if (!session || !ownsRetrySession) {
        return res.status(404).json({ message: "Session not found" });
      }

      if (session.status !== "failed") {
        return res.status(400).json({ message: `Session status is "${session.status}". Only failed sessions can retry synthesis.` });
      }

      // Require synthesis-failure evidence: standardError with SYNTHESIS_FAILURE prefix,
      // or synthesis was triggered but never completed. Same guard as admin path.
      const userRetryLogs = await storage.getAuditLogs(sessionId);
      const userHasSynthesisFailureError = typeof session.standardError === "string" &&
        (session.standardError.startsWith("SYNTHESIS_FAILURE:") || session.standardError.startsWith("RETRY_SYNTHESIS_FAILURE:"));
      const userHasSynthTrigger = userRetryLogs.some(l =>
        l.action === "synthesis_triggered" || l.action === "synthesis_started" || l.action === "finalization_started"
      );
      const userHasSynthCompleted = userRetryLogs.some(l => l.action === "final_synthesis_completed");
      if (!userHasSynthesisFailureError && !(userHasSynthTrigger && !userHasSynthCompleted)) {
        return res.status(400).json({
          message: "No synthesis failure detected. Retry is only available when synthesis was triggered but failed.",
        });
      }

      const userPhasePassedLogs = userRetryLogs.filter(l => l.action === "phase_passed" && l.output);
      if (userPhasePassedLogs.length === 0) {
        return res.status(400).json({ message: "No completed phase outputs found. Cannot retry synthesis without phase data." });
      }

      const userInputLog = userRetryLogs.find(l => l.action === "session_input");
      const retryUserInput = (userInputLog?.prompt || userInputLog?.output || "").slice(0, 50000);
      if (!retryUserInput) {
        return res.status(400).json({ message: "Cannot determine user input for session. Retry not possible." });
      }

      await storage.createAuditLog({
        sessionId,
        action: "synthesis_retry_initiated",
        details: {
          initiatedBy: retryIsAdmin ? "admin" : "owner",
          phaseOutputCount: userPhasePassedLogs.length,
          previousStandardError: (session.standardError || "").slice(0, 500),
          timestamp: Date.now(),
        },
      });

      await storage.updateSessionStatus(sessionId, "in_progress", session.currentPhaseIndex ?? -1);

      (async () => {
        try {
          const { finalizeSession } = await import("./lib/runtime/phase-controller");
          await finalizeSession(sessionId, retryUserInput);
          // Re-read session after finalization: finalizeSession can return without throwing
          // while still leaving the session in a failed state on internal failure branches.
          const postOwnerRetrySession = await storage.getSession(sessionId);
          const ownerRetrySucceeded = postOwnerRetrySession?.status === "completed";
          if (ownerRetrySucceeded) {
            await storage.createAuditLog({
              sessionId,
              action: "synthesis_retry_completed",
              details: { success: true, timestamp: Date.now() },
            });
            console.log(`[RETRY-SYNTHESIS] Session ${sessionId}: Owner retry completed successfully`);
          } else {
            const ownerFinalStatus = postOwnerRetrySession?.status ?? "unknown";
            await storage.createAuditLog({
              sessionId,
              action: "synthesis_retry_failed",
              details: { error: `Synthesis returned non-completed status: ${ownerFinalStatus}`, timestamp: Date.now() },
            });
            console.error(`[RETRY-SYNTHESIS] Session ${sessionId}: Owner retry ended with status "${ownerFinalStatus}"`);
            // Coerce non-terminal states to failed so session never stays in in_progress.
            const ownerIsTerminal = ownerFinalStatus === "failed" || ownerFinalStatus === "interrupted" || ownerFinalStatus === "hardlocked";
            if (!ownerIsTerminal) {
              await failSession(sessionId, session.currentPhaseIndex ?? -1, "Routes terminal write (route_failed)").catch(() => {});
            }
          }
        } catch (retryErr: unknown) {
          const retryErrMsg = retryErr instanceof Error ? retryErr.message : String(retryErr);
          console.error(`[RETRY-SYNTHESIS] Session ${sessionId}: Owner retry failed:`, retryErrMsg);
          await storage.createAuditLog({
            sessionId,
            action: "synthesis_retry_failed",
            details: { error: retryErrMsg.slice(0, 1000), timestamp: Date.now() },
          }).catch(() => {});
          await failSession(sessionId, session.currentPhaseIndex ?? -1, "Routes terminal write (route_failed)").catch(() => {});
          await storage.updateSessionStandardError(sessionId, `RETRY_SYNTHESIS_FAILURE: ${retryErrMsg.slice(0, 500)}`).catch(() => {});
        }
      })();

      res.json({ started: true, sessionId, phaseOutputCount: userPhasePassedLogs.length, message: "Synthesis retry initiated. Poll the session status to track progress." });
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // Task #1103 — Manual baseline retry endpoint.
  //
  // The baseline lifecycle (see `runBaselineWithLifecycle` in
  // baseline-runner.ts) auto-retries ONCE on transient errors. When that
  // retry also fails, the session lands in `baselineStatus='failed'` with
  // `baselineRetryAvailable=true` so the user / admin can request another
  // attempt from the UI without re-running the entire deep-analysis path.
  //
  // Auth: same model as `/api/sessions/:id/retry-synthesis` — admin token,
  // session-token owner, or invite-code owner.
  // Behavior: only allowed when `baselineStatus='failed'` AND
  // `baselineRetryAvailable=true`. On success returns the new status; on
  // 409 explains why the retry is not available so the UI can hide the
  // button after a permanent failure (`missing_key`).
  app.post("/api/sessions/:id/baseline/retry", async (req, res) => {
    try {
      const { userSession, isAdmin: retryIsAdmin } = await getAuthorizedUserSession(req);
      const sessionId = Number(req.params.id);
      if (isNaN(sessionId)) return res.status(400).json({ message: "Invalid session ID" });

      const session = await storage.getSession(sessionId);
      const ownsSession = retryIsAdmin
        || (session?.userSessionId && userSession?.id === session.userSessionId)
        || (session?.inviteCodeId && userSession?.inviteCodeId === session.inviteCodeId);
      if (!session || !ownsSession) {
        return res.status(404).json({ message: "Session not found" });
      }

      // Refuse retry unless the lifecycle says it's available. Three failure
      // modes the UI must distinguish:
      //   * baselineStatus !== "failed" → nothing to retry
      //   * baselineRetryAvailable === false → permanent (e.g. missing key)
      //   * baselineRetryCount already at hard cap → out of budget
      const HARD_CAP = 3; // single auto + up to 2 manual retries
      if (session.baselineStatus !== "failed") {
        return res.status(409).json({
          message: `Baseline status is "${session.baselineStatus ?? "unknown"}". Retry is only allowed when baseline has failed.`,
          baselineStatus: session.baselineStatus,
        });
      }
      if (!session.baselineRetryAvailable) {
        return res.status(409).json({
          message: "Baseline failure is not retryable (e.g. missing API key). Fix the underlying configuration before retrying.",
          baselineStatus: session.baselineStatus,
          baselineLastError: session.baselineLastError,
        });
      }
      if ((session.baselineRetryCount ?? 0) >= HARD_CAP) {
        return res.status(409).json({
          message: `Baseline retry budget exhausted (${session.baselineRetryCount}/${HARD_CAP}).`,
          baselineStatus: session.baselineStatus,
          baselineRetryCount: session.baselineRetryCount,
        });
      }

      // Recover the original user input from the session's input audit row
      // — same pattern as /retry-synthesis above.
      const baselineLogs = await storage.getAuditLogs(sessionId);
      const inputLog = baselineLogs.find(l => l.action === "session_input");
      const userInput = (inputLog?.prompt || inputLog?.output || "").slice(0, 50000);
      if (!userInput) {
        return res.status(400).json({ message: "Cannot determine original user input. Manual retry not possible." });
      }

      await storage.createAuditLog({
        sessionId,
        action: "baseline_manual_retry_initiated",
        details: {
          initiatedBy: retryIsAdmin ? "admin" : "owner",
          previousRetryCount: session.baselineRetryCount,
          previousLastError: (session.baselineLastError || "").slice(0, 500),
          timestamp: Date.now(),
        },
      });

      const provider = (session.provider as import("./lib/runtime/providers").ProviderName) || "openai";
      const { runBaselineWithLifecycle } = await import("./lib/runtime/baseline-runner");
      const result = await runBaselineWithLifecycle({
        sessionId,
        provider,
        model: getDefaultModelForProvider(provider),
        userInput,
        imageDataUrl: null,
        userApiKey: null,
        callSite: "manual-retry",
        standardOutputConfig: buildBaselineConfig({ provider, input: userInput, hasImage: false, messageCount: 1 }),
      });

      // Re-read so the response reflects the persisted state, not the
      // helper's in-memory result (defense-in-depth: makes contract tests
      // assert against the same data the next /api/sessions/:id call sees).
      const after = await storage.getSession(sessionId);
      if (result.ok) {
        return res.json({
          ok: true,
          baselineStatus: after?.baselineStatus,
          baselineRetryCount: after?.baselineRetryCount,
          outputLength: result.output?.length ?? 0,
        });
      }
      return res.status(502).json({
        ok: false,
        baselineStatus: after?.baselineStatus,
        baselineRetryAvailable: after?.baselineRetryAvailable,
        baselineRetryCount: after?.baselineRetryCount,
        baselineLastError: after?.baselineLastError,
        failureReason: result.failureReason,
      });
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/admin/sessions/stuck", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;

      const inactivityMinutes = Number(req.query.inactivityMinutes) || 15;
      const stuckSessions = await storage.detectStuckSessions(inactivityMinutes);

      res.json({
        stuck: stuckSessions.map(s => ({
          id: s.id,
          status: s.status,
          currentPhaseIndex: s.currentPhaseIndex,
          provider: s.provider,
          createdAt: s.createdAt,
          updatedAt: s.updatedAt,
          loopActive: activeSequentialLoops.has(s.id),
        })),
        count: stuckSessions.length,
        inactivityMinutes,
      });
    } catch (err: any) {
      console.error("[ADMIN] Failed to detect stuck sessions:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // --- AUDIT LOGS ---
  app.get(api.logs.list.path, async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const sessionId = req.query.sessionId ? Number(req.query.sessionId) : undefined;
      const logs = await storage.getAuditLogs(sessionId);
      res.json(logs);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // --- PHASE EXECUTIONS ---
  app.get("/api/sessions/:id/phases", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const sessionId = Number(req.params.id);
      const phases = await storage.getPhaseExecutions(sessionId);
      res.json(phases);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // Task #1186 (T002): SSE stream for session state changes.
  // Replaces 3-second polling on the client. Emits ONE event per actual
  // status flip / phase index change / terminal completion. No heartbeats,
  // no per-step traffic, no time ticks. The payload is a cache-bust
  // signal — the client always re-reads the canonical session via the
  // existing GET endpoint to reconcile.
  app.get("/api/sessions/:id/stream", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    const sessionId = Number(req.params.id);
    if (isNaN(sessionId)) return res.status(404).end();

    const session = await storage.getSession(sessionId);
    if (!session) return res.status(404).end();

    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders();

    // Send the current snapshot so a fresh connection can immediately
    // reconcile without waiting for the next state transition.
    res.write(`event: snapshot\ndata: ${JSON.stringify({
      sessionId,
      status: session.status,
      currentPhaseIndex: session.currentPhaseIndex,
      timestamp: Date.now(),
    })}\n\n`);

    const { sessionEvents } = await import("./lib/runtime/session-events");

    const onChange = (event: { sessionId: number; status: string; currentPhaseIndex: number; kind: string; timestamp: number }) => {
      if (res.writableEnded) return;
      try {
        res.write(`event: change\ndata: ${JSON.stringify(event)}\n\n`);
        // Close the stream after a terminal event — the client already has
        // what it needs and a polling fallback handles any late corrections.
        if (event.kind === "terminal") {
          setTimeout(() => { if (!res.writableEnded) res.end(); }, 250);
        }
      } catch (writeErr) {
        console.warn(`[SSE] write failed for session ${sessionId}:`, writeErr instanceof Error ? writeErr.message : String(writeErr));
      }
    };

    const unsubscribe = sessionEvents.subscribe(sessionId, onChange);

    // Periodic comment ping so reverse proxies don't kill an idle connection.
    // 30s is well below typical proxy timeouts and produces no client work
    // (comment lines are ignored by EventSource). NOT a heartbeat — these
    // never carry payload and never trigger a refetch.
    const keepAlive = setInterval(() => {
      if (res.writableEnded) return;
      try { res.write(": keep-alive\n\n"); } catch { /* ignore */ }
    }, 30_000);

    const cleanup = () => {
      clearInterval(keepAlive);
      unsubscribe();
      if (!res.writableEnded) {
        try { res.end(); } catch { /* ignore */ }
      }
    };

    req.on("close", cleanup);
    req.on("error", cleanup);
  });

  app.patch("/api/sessions/:id/notify-email", async (req, res) => {
    try {
      const sessionId = Number(req.params.id);
      const { email } = req.body;
      if (!email || typeof email !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())) {
        return res.status(400).json({ message: "A valid email address is required" });
      }
      const session = await storage.getSession(sessionId);
      if (!session) {
        return res.status(404).json({ message: "Session not found" });
      }

      const token = getSessionToken(req);
      let authorized = await checkAdminToken(req);
      if (!authorized && token) {
        const userSession = await storage.getUserSessionByToken(token);
        if (userSession && session.inviteCodeId && userSession.inviteCodeId === session.inviteCodeId) {
          authorized = true;
        }
        if (userSession && session.userSessionId && userSession.id === session.userSessionId) {
          authorized = true;
        }
      }
      if (!authorized) {
        return res.status(403).json({ message: "Not authorized to modify this session" });
      }

      if (session.status !== "in_progress") {
        return res.status(400).json({ message: "Session is not currently in progress" });
      }
      const updated = await storage.updateSessionNotifyEmail(sessionId, email.trim());
      console.log(`[NOTIFY] Email saved for session ${sessionId}: ${updated.notifyEmail}`);
      res.json({ success: true, email: updated.notifyEmail });
    } catch (err: any) {
      console.error("[NOTIFY] Error updating notify email:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // ── TASK #681: CLARIFICATION ANSWER ENDPOINT ─────────────────────────────
  // POST /api/sessions/:id/clarify
  // Accepts a user answer (or empty string to skip), logs it, resets status to
  // in_progress, and re-triggers synthesis via background finalizeSession call.
  // ──────────────────────────────────────────────────────────────────────────
  app.post("/api/sessions/:id/clarify", async (req, res) => {
    try {
      const sessionId = Number(req.params.id);
      if (isNaN(sessionId)) return res.status(400).json({ message: "Invalid session ID" });

      const session = await storage.getSession(sessionId);
      if (!session) return res.status(404).json({ message: "Session not found" });

      const token = getSessionToken(req);
      let authorized = await checkAdminToken(req);
      if (!authorized && token) {
        const userSess = await storage.getUserSessionByToken(token);
        if (userSess && session.inviteCodeId && userSess.inviteCodeId === session.inviteCodeId) authorized = true;
        if (userSess && session.userSessionId && userSess.id === session.userSessionId) authorized = true;
      }
      if (!authorized) return res.status(403).json({ message: "Not authorized" });

      if (session.status !== "awaiting_clarification") {
        return res.status(400).json({ message: "Session is not awaiting clarification" });
      }

      const answer = typeof req.body.answer === "string" ? req.body.answer.trim() : "";

      const clarAuditLogs = await storage.getAuditLogs(sessionId);
      const clarInputLog = clarAuditLogs.find(l => l.action === "session_input");
      const clarUserInput = clarInputLog?.prompt || "";

      await storage.createAuditLog({
        sessionId,
        action: "clarification_answer",
        details: {
          question: session.clarificationQuestion,
          answer: answer || "(skipped)",
          answeredAt: Date.now(),
        },
      });

      await storage.updateSessionStatus(sessionId, "in_progress", session.currentPhaseIndex ?? -1);

      // Task #681 (fix): send clarification-timeout email if the deadline has already passed at the
      // time of this POST. This covers active-client auto-submits (countdown reaches zero) where
      // the watchdog has not yet run. Only fire for unanswered (empty) submissions past the deadline.
      // Uses an audit marker for idempotency so watchdog and endpoint can't both send the email.
      const clarDeadline = session.clarificationDeadline ? new Date(session.clarificationDeadline) : null;
      // Use <= (rather than <) so exact-boundary submits and slight clock skew are still treated as timeout
      const deadlineAlreadyPassed = clarDeadline !== null && clarDeadline <= new Date();
      if (!answer && deadlineAlreadyPassed && session.notifyEmail) {
        // Task #681 / #689: atomically claim the right to send the email via INSERT ON CONFLICT
        // DO NOTHING so the clarify endpoint and the watchdog can never both fire.
        const claimed = await storage.createAuditLogIfAbsent({ sessionId, action: "clarification_timeout_email_sent", details: { sentAt: Date.now(), via: "clarify_endpoint" } });
        if (claimed) {
          sendClarificationTimeoutNotification(sessionId, session.clarificationQuestion ?? null, session.notifyEmail).catch(e =>
            console.error(`[CLARIFY] Failed to send timeout notification for session ${sessionId}:`, e)
          );
        }
      }

      const resumeInput = clarUserInput;

      (async () => {
        try {
          const { finalizeSession } = await import("./lib/runtime/phase-controller");
          // Synthesis input enrichment (injecting clarification_answer context from audit log)
          // is handled inside finalizeSession, so we pass the original input here.
          await finalizeSession(sessionId, resumeInput);
          const postClarSession = await storage.getSession(sessionId);
          const clarSucceeded = postClarSession?.status === "completed";
          // Clear clarification fields now that resume is complete — audit_logs holds the history
          storage.setSessionClarification(sessionId, null, null).catch(() => {});
          await storage.createAuditLog({
            sessionId,
            action: clarSucceeded ? "clarification_resume_completed" : "clarification_resume_failed",
            details: { success: clarSucceeded, finalStatus: postClarSession?.status, timestamp: Date.now() },
          });
          if (!clarSucceeded) {
            const isTerminal = ["failed", "interrupted", "hardlocked"].includes(postClarSession?.status ?? "");
            if (!isTerminal) {
              await failSession(sessionId, session.currentPhaseIndex ?? -1, "Routes terminal write (route_failed)").catch(() => {});
            }
          }
        } catch (clarFinalErr: unknown) {
          const clarFinalErrMsg = clarFinalErr instanceof Error ? clarFinalErr.message : String(clarFinalErr);
          console.error(`[CLARIFY] Session ${sessionId}: Resume finalization failed:`, clarFinalErrMsg);
          await failSession(sessionId, session.currentPhaseIndex ?? -1, "Routes terminal write (route_failed)").catch(() => {});
        }
      })();

      res.json({ started: true, sessionId, skipped: !answer });
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // GET /api/runtime-stats — extracted to server/routers/runtime-stats.ts (#758)

  app.get("/api/admin/dashboard", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const [countRows, completedRows, phaseRows] = await Promise.all([
        db.select({ total: sql<number>`count(*)::int` }).from(sessions),
        db.select({
          total: sql<number>`count(*)::int`,
          avgSecs: sql<number>`avg(extract(epoch from (${sessions.lastPhaseCompletedAt} - ${sessions.createdAt})))`,
        }).from(sessions).where(sql`${sessions.status} = 'completed' AND ${sessions.lastPhaseCompletedAt} IS NOT NULL`),
        db.select({ total: sql<number>`count(*)::int` }).from(phaseExecutions),
      ]);
      const totalSessions = countRows[0]?.total ?? 0;
      const completedCount = completedRows[0]?.total ?? 0;
      const avgProcessTimeSecs = Math.round(completedRows[0]?.avgSecs ?? 0);
      const totalInsights = phaseRows[0]?.total ?? 0;
      const completionRate = totalSessions > 0 ? Math.round((completedCount / totalSessions) * 100) : 0;
      res.json({ totalSessions, completedCount, completionRate, avgProcessTimeSecs, totalInsights });
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // ── TASK #836: Tone-code admin metrics endpoint ──────────────────────────
  // Aggregates the toneCodeSelected stored on adaptiveIntelligence at session
  // ingress. Returns counts per tone bucket and recent classifications.
  app.get("/api/admin/tone-codes/summary", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const { TONE_CODES } = await import("./lib/runtime/tone-classifier");
      const rows = await db
        .select({
          id: sessions.id,
          createdAt: sessions.createdAt,
          adaptiveIntelligence: sessions.adaptiveIntelligence,
        })
        .from(sessions)
        .orderBy(sql`${sessions.createdAt} DESC`)
        .limit(500);
      const counts: Record<string, number> = {};
      for (const tc of TONE_CODES) counts[tc] = 0;
      let classified = 0;
      const recent: Array<{ sessionId: number; toneCode: string; createdAt: Date | null; dominantSignals: string[] }> = [];
      // Time-bucket trend: 24-hour buckets over the last 7 days. Each bucket
      // tracks per-tone-code counts so admins can spot drift over time.
      const DAY_MS = 24 * 60 * 60 * 1000;
      const WINDOW_DAYS = 7;
      const now = Date.now();
      const trendBuckets: Array<{
        bucketStart: string;
        bucketEnd: string;
        countsByToneCode: Record<string, number>;
        total: number;
      }> = [];
      for (let i = WINDOW_DAYS - 1; i >= 0; i--) {
        const start = now - (i + 1) * DAY_MS;
        const end = now - i * DAY_MS;
        const bucketCounts: Record<string, number> = {};
        for (const tc of TONE_CODES) bucketCounts[tc] = 0;
        trendBuckets.push({
          bucketStart: new Date(start).toISOString(),
          bucketEnd: new Date(end).toISOString(),
          countsByToneCode: bucketCounts,
          total: 0,
        });
      }
      for (const r of rows) {
        const ai = (r.adaptiveIntelligence as Record<string, unknown> | null) ?? {};
        const tc = ai.toneCodeSelected as string | undefined;
        if (typeof tc === "string" && tc in counts) {
          counts[tc] += 1;
          classified += 1;
          if (r.createdAt) {
            const ts = new Date(r.createdAt).getTime();
            for (const bucket of trendBuckets) {
              const bs = new Date(bucket.bucketStart).getTime();
              const be = new Date(bucket.bucketEnd).getTime();
              if (ts >= bs && ts < be) {
                bucket.countsByToneCode[tc] += 1;
                bucket.total += 1;
                break;
              }
            }
          }
          if (recent.length < 25) {
            const cls = ai.toneClassification as { dominantSignals?: string[] } | undefined;
            recent.push({
              sessionId: r.id,
              toneCode: tc,
              createdAt: r.createdAt,
              dominantSignals: Array.isArray(cls?.dominantSignals) ? cls!.dominantSignals!.slice(0, 5) : [],
            });
          }
        }
      }
      const percentageShare: Record<string, number> = {};
      for (const tc of TONE_CODES) {
        percentageShare[tc] = classified > 0
          ? Math.round((counts[tc] / classified) * 1000) / 10
          : 0;
      }
      res.json({
        windowSize: rows.length,
        classifiedSessions: classified,
        countsByToneCode: counts,
        percentageShareByToneCode: percentageShare,
        trendBuckets,
        recent,
      });
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/admin/sessions", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const result = await db.execute(sql`
        SELECT
          s.id,
          s.status,
          s.provider,
          s.created_at AS "createdAt",
          s.last_phase_completed_at AS "completedAt",
          s.current_phase_index AS "completedCount",
          CASE
            WHEN s.phase_route IS NOT NULL
            THEN jsonb_array_length(s.phase_route::jsonb)
            ELSE NULL
          END AS "routePhaseCount",
          CASE
            WHEN s.last_phase_completed_at IS NOT NULL
            THEN EXTRACT(EPOCH FROM (s.last_phase_completed_at - s.created_at))::int
            ELSE NULL
          END AS duration,
          ic.code AS "userCode",
          s.standard_error AS "standardError"
        FROM sessions s
        LEFT JOIN invite_codes ic ON ic.id = s.invite_code_id
        ORDER BY s.created_at DESC
        LIMIT 200
      `);
      res.json({ sessions: result.rows ?? result });
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/admin/check", async (req, res) => {
    const isAccountAdmin = await checkIsAdmin(req);
    if (!isAccountAdmin) {
      res.status(404).end();
      return;
    }
    res.json({ authenticated: true });
  });

  app.get("/api/admin/search", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    const q = (req.query.q as string || "").trim();
    if (!q || q.length < 2) {
      return res.json({ results: {} });
    }
    const pattern = `%${q}%`;
    const limit = 5;
    // Task #1187 (Step 3) — Indexed admin search.
    //   Default path uses the GIN-backed `search_vector @@ plainto_tsquery(...)`
    //   match on `sessions` and `audit_logs`. `audit_logs` additionally
    //   gets a 24-hour `created_at` window so the GIN scan never has to
    //   consider months of stale rows. `?fullRange=true` falls back to the
    //   legacy ILIKE path verbatim for byte-identical results when an
    //   operator needs the wider substring semantics or older history.
    const fullRange = req.query.fullRange === "true" || req.query.fullRange === "1";
    const auditWindowMs = 24 * 60 * 60 * 1000;
    const auditWindowStart = new Date(Date.now() - auditWindowMs);
    try {
      const [sessionResults, auditResults, patternResults, orgResults, inviteResults, userIpResults, claimResults] = await Promise.all([
        fullRange
          ? db.select({
              id: sessions.id,
              status: sessions.status,
              provider: sessions.provider,
              createdAt: sessions.createdAt,
            }).from(sessions).where(
              or(
                sql`CAST(${sessions.id} AS TEXT) ILIKE ${pattern}`,
                ilike(sessions.status, pattern),
                ilike(sessions.provider, pattern),
                sql`CAST(${sessions.routeProfile} AS TEXT) ILIKE ${pattern}`,
              )
            ).orderBy(desc(sessions.createdAt)).limit(limit)
          : db.select({
              id: sessions.id,
              status: sessions.status,
              provider: sessions.provider,
              createdAt: sessions.createdAt,
            }).from(sessions).where(
              sql`search_vector @@ plainto_tsquery('simple', ${q})`,
            ).orderBy(desc(sessions.createdAt)).limit(limit),

        fullRange
          ? db.select({
              id: auditLogs.id,
              sessionId: auditLogs.sessionId,
              action: auditLogs.action,
              createdAt: auditLogs.createdAt,
            }).from(auditLogs).where(
              or(
                ilike(auditLogs.action, pattern),
                sql`CAST(${auditLogs.sessionId} AS TEXT) ILIKE ${pattern}`,
              )
            ).orderBy(desc(auditLogs.createdAt)).limit(limit)
          : db.select({
              id: auditLogs.id,
              sessionId: auditLogs.sessionId,
              action: auditLogs.action,
              createdAt: auditLogs.createdAt,
            }).from(auditLogs).where(
              and(
                sql`search_vector @@ plainto_tsquery('simple', ${q})`,
                gte(auditLogs.createdAt, auditWindowStart),
              )
            ).orderBy(desc(auditLogs.createdAt)).limit(limit),

        db.select({
          id: crossRunPatterns.id,
          patternId: crossRunPatterns.patternId,
          patternType: crossRunPatterns.patternType,
          canonizationStatus: crossRunPatterns.canonizationStatus,
          patternSignature: crossRunPatterns.patternSignature,
          createdAt: crossRunPatterns.createdAt,
        }).from(crossRunPatterns).where(
          or(
            ilike(crossRunPatterns.patternId, pattern),
            ilike(crossRunPatterns.patternSignature, pattern),
            ilike(crossRunPatterns.patternType, pattern),
            ilike(crossRunPatterns.canonizationStatus, pattern),
          )
        ).orderBy(desc(crossRunPatterns.createdAt)).limit(limit),

        (async () => {
          const orgResults = await db.select({
            id: organizations.id,
            name: organizations.name,
            contactEmail: organizations.contactEmail,
            createdAt: organizations.createdAt,
          }).from(organizations).where(
            or(
              ilike(organizations.name, pattern),
              ilike(organizations.contactEmail, pattern),
            )
          ).orderBy(desc(organizations.createdAt)).limit(limit);

          const billingOrgResults = await db.select({
            id: billingOrganizations.id,
            name: billingOrganizations.name,
            contactEmail: billingOrganizations.contactEmail,
            slug: billingOrganizations.slug,
            createdAt: billingOrganizations.createdAt,
          }).from(billingOrganizations).where(
            or(
              ilike(billingOrganizations.name, pattern),
              ilike(billingOrganizations.slug, pattern),
              ilike(billingOrganizations.contactEmail, pattern),
            )
          ).orderBy(desc(billingOrganizations.createdAt)).limit(limit);

          const combined = [...orgResults.map(o => ({ ...o, source: "org" as const })), ...billingOrgResults.map(o => ({ ...o, source: "billing" as const }))];
          const seen = new Set<string>();
          return combined.filter(o => {
            const key = `${o.name}-${o.contactEmail}`;
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
          }).slice(0, limit);
        })(),

        db.select({
          id: inviteCodes.id,
          code: inviteCodes.code,
          label: inviteCodes.label,
          useCount: inviteCodes.useCount,
          maxUses: inviteCodes.maxUses,
          createdAt: inviteCodes.createdAt,
        }).from(inviteCodes).where(
          or(
            ilike(inviteCodes.code, pattern),
            ilike(inviteCodes.label, pattern),
          )
        ).orderBy(desc(inviteCodes.createdAt)).limit(limit),

        (async () => {
          const userResults = await db.select({
            id: userSessions.id,
            inviteCodeId: userSessions.inviteCodeId,
            isAdmin: userSessions.isAdmin,
            createdAt: userSessions.createdAt,
          }).from(userSessions).where(
            sql`CAST(${userSessions.id} AS TEXT) ILIKE ${pattern}`
          ).orderBy(desc(userSessions.createdAt)).limit(limit);

          const ipResults = await db.select({
            id: sessions.id,
            clientIp: sessions.clientIp,
            status: sessions.status,
            provider: sessions.provider,
            createdAt: sessions.createdAt,
          }).from(sessions).where(
            ilike(sessions.clientIp, pattern)
          ).orderBy(desc(sessions.createdAt)).limit(limit);

          return {
            userSessions: userResults,
            ipSessions: ipResults,
          };
        })(),

        db.select({
          id: evidenceClaims.id,
          sessionId: evidenceClaims.sessionId,
          claimText: evidenceClaims.claimText,
          claimCategory: evidenceClaims.claimCategory,
          createdAt: evidenceClaims.createdAt,
        }).from(evidenceClaims).where(
          or(
            ilike(evidenceClaims.claimText, pattern),
            ilike(evidenceClaims.claimCategory, pattern),
          )
        ).orderBy(desc(evidenceClaims.createdAt)).limit(limit),
      ]);

      res.json({
        results: {
          sessions: sessionResults,
          auditLogs: auditResults,
          patterns: patternResults,
          organizations: orgResults,
          inviteCodes: inviteResults,
          users: userIpResults.userSessions,
          ips: userIpResults.ipSessions,
          evidence: claimResults,
        },
      });
    } catch (err: any) {
      console.error("[admin-search] Error:", err);
      res.status(500).json({ message: "Search failed" });
    }
  });

  // GET /api/admin/schema-health — extracted to server/routers/system-health.ts (#758)

  // TASK #614: Final answer resolver metrics endpoint (legacy path — kept for backwards compat).
  // Prefer /api/admin/resolver-metrics (Task #1513) for new integrations.
  app.get("/api/admin/final-answer/metrics", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    const { getFinalAnswerMetrics } = await import("./lib/runtime/final-answer-resolver");
    res.json({ ...getFinalAnswerMetrics(), fetchedAt: new Date().toISOString() });
  });

  // TASK #1513: Resolver telemetry counters — canonical admin diagnostics endpoint.
  // Both endpoints share the same getFinalAnswerMetrics() source to prevent drift.
  app.get("/api/admin/resolver-metrics", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    const { getFinalAnswerMetrics } = await import("./lib/runtime/final-answer-resolver");
    res.json({ ...getFinalAnswerMetrics(), fetchedAt: new Date().toISOString() });
  });

  // TASK #1518: Reset all in-process resolver telemetry counters on demand.
  app.post("/api/admin/resolver-metrics/reset", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    const { resetFinalAnswerMetrics, getFinalAnswerMetrics } = await import("./lib/runtime/final-answer-resolver");
    resetFinalAnswerMetrics();
    res.json({ ok: true, ...getFinalAnswerMetrics(), resetAt: new Date().toISOString() });
  });

  app.post("/api/admin/logout", async (req, res) => {
    const token = req.cookies?.["resonance_auth"];
    if (token) {
      await deleteAuthSession(token);
    }
    res.clearCookie("resonance_auth", { path: "/" });
    res.json({ ok: true });
  });

  // --- ADMIN FULL SESSION REPORT EXPORT ---
  app.get("/api/admin/sessions/:id/full-export", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const sessionId = Number(req.params.id);
      if (isNaN(sessionId)) return res.status(404).json({ message: "Session not found" });

      const [session, logs, executions, bundleRecord, symbolRows, execSummary] = await Promise.all([
        storage.getSession(sessionId),
        storage.getAuditLogs(sessionId),
        storage.getPhaseExecutions(sessionId),
        storage.getOutputBundleBySession(sessionId),
        storage.getSymbolExtractionsBySession(sessionId),
        storage.getExecutiveSummary(sessionId),
      ]);

      if (!session) return res.status(404).json({ message: "Session not found" });
      if (session.status !== "completed") {
        return res.status(400).json({ message: "Export is only available for completed sessions" });
      }

      const protocol = await storage.getProtocol(session.protocolId);

      let finalBundleRecord = bundleRecord;
      if (!finalBundleRecord && session.status === "completed") {
        const { assembleOutputBundle } = await import("./lib/runtime/output-bundle-assembler");
        await assembleOutputBundle(sessionId);
        finalBundleRecord = await storage.getOutputBundleBySession(sessionId);
      }

      const inputLog = logs.find(l => l.action === "session_input");
      const userInput = inputLog?.prompt ?? null;

      const firstLogTime = logs.length > 0
        ? Math.min(...logs.map(l => new Date(l.createdAt).getTime()))
        : null;
      const lastLogTime = logs.length > 0
        ? Math.max(...logs.map(l => new Date(l.createdAt).getTime()))
        : null;
      const runtimeDurationMs = firstLogTime && lastLogTime ? lastLogTime - firstLogTime : null;

      const { buildStructuredReport, generateFullReportHtml, generateFullReportText } = await import("./lib/full-report-generator");
      const reportInput = {
        session,
        protocolName: protocol?.name ?? "Unknown",
        protocolVersion: protocol?.version ?? "unknown",
        auditLogs: logs,
        phaseExecutions: executions,
        outputBundle: (finalBundleRecord?.bundle as OutputBundle | null) ?? null,
        symbolExtractions: symbolRows,
        executiveSummary: execSummary ?? null,
        userInput,
        runtimeDurationMs,
      };

      const format = (req.query.format as string) ?? "txt";
      if (format === "json") {
        const structured = buildStructuredReport(reportInput);
        res.json(structured);
      } else if (format === "html") {
        const html = generateFullReportHtml(reportInput);
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        res.setHeader("Content-Disposition", `attachment; filename="session-${sessionId}-full-report.html"`);
        res.send(html);
      } else {
        const txt = generateFullReportText(reportInput);
        res.setHeader("Content-Type", "text/plain; charset=utf-8");
        res.setHeader("Content-Disposition", `attachment; filename="session-${sessionId}-full-report.txt"`);
        res.send(txt);
      }
    } catch (err: unknown) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // --- ADMIN SESSION CONTENT (input + final output + bundle + extractions) ---
  app.get("/api/admin/sessions/:id/content", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const sessionId = Number(req.params.id);
      // Catches only schema-migration errors on optional tables so a partially
      // migrated DB returns graceful nulls instead of a 500.
      // PostgreSQL error codes handled:
      //   42P01 — undefined_table  ("relation X does not exist")
      //   42703 — undefined_column ("column X does not exist")
      // All other errors are re-thrown; the outer catch still returns 500.
      const tolerateSchemaMismatch = <T>(fallback: T, callSite: string) => (err: unknown): T => {
        const code = (err as { code?: string }).code;
        if (code === "42P01" || code === "42703") {
          logApiError(req, err, `admin/sessions/content/${callSite}`);
          return fallback;
        }
        throw err;
      };

      const [logs, session, bundleRecord, symbolExtractionRows, sourceDoc] = await Promise.all([
        storage.getAuditLogs(sessionId),
        storage.getSession(sessionId),
        storage.getOutputBundleBySession(sessionId).catch(
          tolerateSchemaMismatch(undefined as Awaited<ReturnType<typeof storage.getOutputBundleBySession>>, "output-bundle"),
        ),
        storage.getSymbolExtractionsBySession(sessionId).catch(
          tolerateSchemaMismatch([] as Awaited<ReturnType<typeof storage.getSymbolExtractionsBySession>>, "symbol-extractions"),
        ),
        storage.getSourceDocumentBySession(sessionId).catch(
          tolerateSchemaMismatch(undefined as Awaited<ReturnType<typeof storage.getSourceDocumentBySession>>, "source-doc"),
        ),
      ]);

      const inputLog = logs.find(l => l.action === "session_input");
      const userInput = inputLog?.prompt ?? null;

      const passedLogs = logs.filter(l => l.action === "phase_passed" && l.output);
      let finalOutput: string | null = null;

      // Task #1244 — admin observability flags. The branch that produces
      // `finalOutput` MUST be visible to the admin viewer so a viewing-time
      // reconstruction (sourced from `passedLogs[]` when
      // `session.synthesizedOutput` is empty) is never mistaken for a real
      // persisted runtime candidate. Mis-classifying a reconstruction as a
      // runtime candidate is precisely what made the original Task #1238
      // pinpoint investigation misdiagnose session 138's withhold as
      // "candidate stored but resolver only checks synthesizedOutput".
      // These two booleans live at the same payload level as `finalOutput` /
      // `sanitizedOutput` so any admin viewer that already reads those
      // fields surfaces them with no UI changes.
      let auditLogReconstruction = false;
      let runtimeCandidate = false;

      if (session?.synthesizedOutput) {
        finalOutput = sanitizeProtocolOutput(session.synthesizedOutput);
        runtimeCandidate = true;
        auditLogReconstruction = false;
      } else if (passedLogs.length > 0) {
        if (session?.phaseRoute && session.phaseRoute.length > 0) {
          const routeIndexMap = new Map(session.phaseRoute.map((pid, idx) => [pid, idx]));
          const sortedByRoute = passedLogs
            .filter(l => l.details?.phaseId && routeIndexMap.has(l.details.phaseId))
            .sort((a, b) => (routeIndexMap.get(a.details?.phaseId ?? "") ?? 0) - (routeIndexMap.get(b.details?.phaseId ?? "") ?? 0));
          finalOutput = sortedByRoute.length > 0 ? sortedByRoute[sortedByRoute.length - 1].output : passedLogs[0].output;
        } else {
          const sortedByTime = [...passedLogs].sort((a, b) =>
            new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
          );
          finalOutput = sortedByTime[sortedByTime.length - 1].output;
        }
        auditLogReconstruction = true;
        runtimeCandidate = false;
      }

      // Task #1302 Bug-E defense-in-depth: strip any BLOCK_* markers from the
      // assembled finalOutput before it appears in the admin content response.
      // sanitizeProtocolOutput (used in the branches above) does NOT strip BLOCK_*;
      // sanitizePublicOutput does. This catches stale DB columns that were not
      // yet cleaned by the finalization-gate write-back path.
      if (finalOutput) {
        finalOutput = sanitizePublicOutput(finalOutput);
      }

      const standardOutput = session?.standardOutput ?? null;
      const outputBundle = bundleRecord?.bundle ?? null;
      const symbolExtractions = symbolExtractionRows.length > 0 ? symbolExtractionRows : null;

      const perspectiveResultsLog = logs.find(l => l.action === "perspective_analysis_results");
      const perspectiveAnalysis = perspectiveResultsLog?.details ?? null;

      const sanitizedOutput = sanitizeProtocolOutput(finalOutput);

      const sessionDisplayMode = (session?.displayMode as DisplayMode) || "STANDARD";

      const logDetail = (l: typeof logs[0]): Record<string, unknown> =>
        (l.details && typeof l.details === "object" && !Array.isArray(l.details)) ? l.details as Record<string, unknown> : {};

      const retryLogs = logs.filter(l => l.action === "phase_retry" || l.action === "phase_retrying");
      const selfCorrectionDetails = retryLogs.map(l => {
        const d = logDetail(l);
        return {
          phase: String(d.phaseId || "unknown"),
          attempt: Number(d.attempt || d.retries || 1),
          reason: l.output || String(d.reason || "Self-correction triggered"),
        };
      });

      const hardlockLogs = logs.filter(l => l.action === "phase_hardlocked" || l.action === "session_hardlocked");
      const hardlockDiagnostics = hardlockLogs.map(l => {
        const d = logDetail(l);
        return {
          phase: String(d.phaseId || "session-level"),
          reason: l.output || String(d.reason || "Hardlock triggered"),
          severity: String(d.severity || "critical"),
        };
      });

      const auditTrail = logs.slice(0, 50).map(l => ({
        timestamp: new Date(l.createdAt).toISOString(),
        event: l.action,
        detail: l.output?.substring(0, 200) || JSON.stringify(l.details)?.substring(0, 200) || "",
      }));

      const phaseScores: Record<string, number> = {};
      for (const pl of passedLogs) {
        const d = logDetail(pl);
        const phaseId = d.phaseId ? String(d.phaseId) : undefined;
        const score = d.score ?? d.phaseScore;
        if (phaseId && typeof score === "number") phaseScores[phaseId] = score;
      }

      const executionPath = session?.phaseRoute ? session.phaseRoute.join(" → ") : (session?.executionPath || "default");

      const adminAuditData = {
        executionPath,
        corrections: selfCorrectionDetails.length,
        hardlocks: hardlockDiagnostics.length,
        selfCorrectionDetails,
        hardlockDiagnostics,
        auditTrail,
        scoring: {
          finalScore: typeof session?.engagementScore === "number" ? session.engagementScore : undefined,
          phaseScores: Object.keys(phaseScores).length > 0 ? phaseScores : undefined,
          confidence: typeof session?.resonanceRating === "number" ? session.resonanceRating : undefined,
        },
      };

      const auditCompression = (sanitizedOutput || finalOutput)
        ? compressOutput(sanitizedOutput, finalOutput, sessionDisplayMode, adminAuditData)
        : null;
      const compressionAudit = {
        displayMode: sessionDisplayMode,
        renderedCompressionLevel: session?.renderedCompressionLevel || auditCompression?.renderedCompressionLevel || "NONE",
        decisiveReasoningElements: session?.decisiveReasoningElements || auditCompression?.decisiveReasoningElements || [],
        compressionIntegrityPass: session?.compressionIntegrityPass ?? auditCompression?.compressionIntegrityPass ?? true,
        compressedSectionsDiff: auditCompression?.compressedSections || [],
        selfCorrectionCount: selfCorrectionDetails.length,
        hardlockCount: hardlockDiagnostics.length,
        auditTrailLength: auditTrail.length,
      };

      const ai = (session?.adaptiveIntelligence as Record<string, unknown>) || {};
      const ds = ai.decisionState as Record<string, unknown> | undefined;
      const constraintSelection = ds?.constraintSelection ?? null;

      // Task #1244 — narrow `session` sub-object exposing the columns the
      // publish-matrix harness (`scripts/qa/run-publish-matrix.ts`) needs to
      // populate the 8 contract columns from plan §"What & Why" #3 without
      // requiring a second admin endpoint hop. These are all schema-backed
      // session columns (publication-state.ts wires publicationState +
      // publicationReasonCode + synthValidationState; route-families.ts
      // wires routeFamily + routeProfile; finalize wires synthesizedOutput
      // + failureReason). The values are already exposed via the
      // `/full-export?format=json` payload — surfacing them here is a
      // strictly additive observability change for the matrix harness.
      const sessionObservability = session ? {
        lockedRouteFamily: session.routeFamily ?? null,
        routeProfile: session.routeProfile ?? null,
        synthesizedOutput: session.synthesizedOutput ?? null,
        publicationState: session.publicationState ?? null,
        publicationReasonCode: session.publicationReasonCode ?? null,
        synthValidationState: session.synthValidationState ?? null,
        failureReason: session.failureReason ?? null,
      } : null;

      const sourceDocumentMeta = sourceDoc ? {
        id: sourceDoc.id,
        filename: sourceDoc.filename,
        charCount: sourceDoc.charCount,
        wasTruncated: sourceDoc.wasTruncated,
        mimeType: sourceDoc.mimeType,
        uploadedAt: sourceDoc.uploadedAt,
      } : null;

      res.json({ userInput, finalOutput, sanitizedOutput, standardOutput, outputBundle, symbolExtractions, perspectiveAnalysis, compressionAudit, constraintSelection, auditLogReconstruction, runtimeCandidate, sourceDocumentMeta, session: sessionObservability });
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/admin/sessions/:id/constraint-selection", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const sessionId = Number(req.params.id);
      const session = await storage.getSession(sessionId);
      if (!session) return res.status(404).json({ message: "Session not found" });

      const ai = (session.adaptiveIntelligence as Record<string, unknown>) || {};
      const ds = ai.decisionState as Record<string, unknown> | undefined;
      const constraintSelection = ds?.constraintSelection ?? null;

      const logs = await storage.getAuditLogs(sessionId);
      const selectionLogs = logs.filter(l =>
        l.action === "constraint_selection_completed" ||
        l.action === "constraint_selection_cross_validation_failed" ||
        l.action === "constraint_selection_gate_warnings" ||
        l.action === "constraint_selection_engine_error" ||
        l.action === "psych_boundary_gate_passed" ||
        l.action === "psych_boundary_gate_reselection_triggered"
      ).map(l => ({
        timestamp: new Date(l.createdAt).toISOString(),
        event: l.action,
        details: l.details,
      }));

      res.json({ constraintSelection, auditEvents: selectionLogs });
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // GET/POST /api/admin/log-sessions       — extracted to server/routers/operations.ts
  // GET/POST /api/admin/settings/pricing   — extracted to server/routers/operations.ts
  // GET/POST /api/admin/settings/shielded  — extracted to server/routers/operations.ts

  // --- ADMIN A/B COMPARISON ---
  app.post("/api/admin/shielded/compare", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const { userInput, provider = "openai", phaseId, analysisType, chainPhases = false } = req.body;
      if (!userInput || typeof userInput !== "string") return res.status(400).json({ message: "userInput is required" });

      const validProviders = ["openai", "anthropic", "gemini"] as const;
      type ValidProvider = typeof validProviders[number];
      const resolvedProvider: ValidProvider = validProviders.includes(provider) ? provider : "openai";

      const { buildPhasePrompt } = await import("./lib/runtime/executors/phase-executor");
      const { sanitizeShieldedText } = await import("./lib/runtime/shielded-prompts");
      const { mapShieldedResponse } = await import("./lib/runtime/shielded-mapper");
      const { buildDeepShieldPrompt, assembleDeepShieldOutput, hasDeepShieldPrompt } = await import("./lib/runtime/deep-shield");
      const { callModel } = await import("./lib/runtime/providers");
      type PhaseDefinition = import("./lib/runtime/types").PhaseDefinition;

      const protocolData = await storage.getProtocol(1);
      if (!protocolData) { logApiError(req, "No protocol loaded", "comparison"); return res.status(500).json({ message: "No protocol loaded" }); }
      const phases: PhaseDefinition[] = (protocolData.definition as { phases: any[] }).phases;
      const targetPhase = phaseId ? phases.find((p) => p.id === phaseId) : phases[0];
      if (!targetPhase) return res.status(400).json({ message: `Phase ${phaseId || "phase_1"} not found` });

      const parsedAnalysisType = analysisType ? { categoryId: analysisType.categoryId || "full-protocol", typeId: analysisType.typeId || "default" } : undefined;

      const targetIdx = phases.findIndex((p) => p.id === targetPhase.id);
      const chainDepth = chainPhases ? Math.min(targetIdx, 2) : 0;
      const phasesToRun = chainDepth > 0
        ? phases.slice(targetIdx - chainDepth, targetIdx + 1)
        : [targetPhase];

      const standardPriorOutputs: Record<string, string> = {};
      const shieldedPriorOutputs: Record<string, string> = {};
      const deepPriorOutputs: Record<string, string> = {};
      const chainResults: Array<{ phaseId: string; standard: string; shieldedRaw: string; deepRaw: string }> = [];

      let finalStandardResult: { output: string; promptTokens: number; completionTokens: number; model: string } | null = null;
      let finalShieldedResult: { output: string; promptTokens: number; completionTokens: number; model: string } | null = null;
      let finalDeepResult: { output: string; promptTokens: number; completionTokens: number; model: string } | null = null;
      let finalMapped: ReturnType<typeof mapShieldedResponse> | null = null;
      let finalDeepAssembled: { output: string; mappingNotes: string[] } | null = null;
      type ModelMessage = import("./lib/runtime/providers").ModelMessage;
      let finalStandardMessages: ModelMessage[] = [];
      let finalShieldedMessages: ModelMessage[] = [];
      let finalDeepMessages: ModelMessage[] = [];

      for (const phase of phasesToRun) {
        const isFinal = phase.id === targetPhase.id;

        const stdMessages = buildPhasePrompt(phase, userInput, standardPriorOutputs, undefined, parsedAnalysisType);
        const stdResult = await callModel({
          provider: resolvedProvider,
          messages: stdMessages,
          maxTokens: 16000,
          skipInspection: false,
        });

        const shldMessages = buildDeepShieldPrompt(phase, userInput, shieldedPriorOutputs, undefined, parsedAnalysisType);
        const shldResult = await callModel({
          provider: resolvedProvider,
          messages: shldMessages,
          maxTokens: 16000,
          skipInspection: false,
        });

        const deepMessages = buildDeepShieldPrompt(phase, userInput, deepPriorOutputs, undefined, parsedAnalysisType);
        const deepResult = await callModel({
          provider: resolvedProvider,
          messages: deepMessages,
          maxTokens: 16000,
          skipInspection: true,
        });

        standardPriorOutputs[phase.id] = stdResult.output;
        shieldedPriorOutputs[phase.id] = sanitizeShieldedText(shldResult.output);
        deepPriorOutputs[phase.id] = deepResult.output;

        chainResults.push({ phaseId: phase.id, standard: stdResult.output, shieldedRaw: shldResult.output, deepRaw: deepResult.output });

        if (isFinal) {
          finalStandardResult = stdResult;
          finalShieldedResult = shldResult;
          finalDeepResult = deepResult;
          finalMapped = mapShieldedResponse(shldResult.output, phase.id, parsedAnalysisType);
          finalDeepAssembled = assembleDeepShieldOutput(deepResult.output, phase.id, parsedAnalysisType);
          finalStandardMessages = stdMessages;
          finalShieldedMessages = shldMessages;
          finalDeepMessages = deepMessages;
        }
      }

      if (!finalStandardResult || !finalShieldedResult || !finalDeepResult || !finalMapped || !finalDeepAssembled) {
        logApiError(req, "Comparison execution failed — missing final results", "comparison");
        return res.status(500).json({ message: "Comparison execution failed" });
      }

      const stdOutput = finalStandardResult.output;
      const shldOutput = finalMapped.mappedOutput;
      const deepOutput = finalDeepAssembled.output;
      const stdWordCount = stdOutput.split(/\s+/).filter(Boolean).length;
      const shldWordCount = shldOutput.split(/\s+/).filter(Boolean).length;
      const deepWordCount = deepOutput.split(/\s+/).filter(Boolean).length;
      const stdHeadings = (stdOutput.match(/^#+\s.+|^[A-Z][A-Z\s&/]+:/gm) || []).length;
      const shldHeadings = (shldOutput.match(/^#+\s.+|^[A-Z][A-Z\s&/]+:/gm) || []).length;
      const deepHeadings = (deepOutput.match(/^#+\s.+|^[A-Z][A-Z\s&/]+:/gm) || []).length;
      const stdParagraphs = stdOutput.split(/\n\n+/).filter(s => s.trim().length > 0).length;
      const shldParagraphs = shldOutput.split(/\n\n+/).filter(s => s.trim().length > 0).length;
      const deepParagraphs = deepOutput.split(/\n\n+/).filter(s => s.trim().length > 0).length;

      let comparisonVerdict: string | undefined;
      try {
        const { computeObjectiveScores } = await import("./objective-scoring");
        const scores = await computeObjectiveScores(userInput, stdOutput, shldOutput);
        comparisonVerdict = scores.verdict;
      } catch (e) {
        console.warn("[routes] Objective scoring failed:", e);
        comparisonVerdict = undefined;
      }

      const diffMetrics = {
        wordCount: { standard: stdWordCount, shielded: shldWordCount, deep: deepWordCount, delta: shldWordCount - stdWordCount, deltaPercent: stdWordCount > 0 ? Math.round(((shldWordCount - stdWordCount) / stdWordCount) * 100) : 0 },
        headingCount: { standard: stdHeadings, shielded: shldHeadings, deep: deepHeadings, delta: shldHeadings - stdHeadings },
        paragraphCount: { standard: stdParagraphs, shielded: shldParagraphs, deep: deepParagraphs, delta: shldParagraphs - stdParagraphs },
        tokenEfficiency: {
          standard: { promptTokens: finalStandardResult.promptTokens, completionTokens: finalStandardResult.completionTokens },
          shielded: { promptTokens: finalShieldedResult.promptTokens, completionTokens: finalShieldedResult.completionTokens },
          deep: { promptTokens: finalDeepResult.promptTokens, completionTokens: finalDeepResult.completionTokens },
          promptSavings: finalStandardResult.promptTokens - finalShieldedResult.promptTokens,
          deepPromptSavings: finalStandardResult.promptTokens - finalDeepResult.promptTokens,
        },
        codesExtracted: { tones: finalMapped.toneCodes.length, tiers: finalMapped.tierCodes.length, archetypes: finalMapped.archetypeCodes.length },
        chainDepth: phasesToRun.length,
        chainPhaseIds: phasesToRun.map(p => p.id),
        verdict: comparisonVerdict,
      };

      const deepShieldSystemContent = typeof finalDeepMessages[0]?.content === "string" ? finalDeepMessages[0].content : "[complex]";
      const deepShieldUserContent = finalDeepMessages[1]?.content;
      const deepUserPreview = typeof deepShieldUserContent === "string" ? deepShieldUserContent.slice(0, 800) : "[complex]";

      res.json({
        phaseId: targetPhase.id,
        phaseName: targetPhase.name,
        inspectionBypassed: true,
        chainedPhases: chainResults.filter(cr => cr.phaseId !== targetPhase.id).map(cr => ({
          phaseId: cr.phaseId,
          standardPreview: cr.standard.slice(0, 500),
          shieldedPreview: cr.shieldedRaw.slice(0, 500),
          deepPreview: cr.deepRaw.slice(0, 500),
        })),
        standard: {
          output: finalStandardResult.output,
          promptTokens: finalStandardResult.promptTokens,
          completionTokens: finalStandardResult.completionTokens,
          model: finalStandardResult.model,
          systemPrompt: typeof finalStandardMessages[0]?.content === "string" ? finalStandardMessages[0].content.slice(0, 500) : "[complex]",
        },
        shielded: {
          rawOutput: finalShieldedResult.output,
          mappedOutput: finalMapped.mappedOutput,
          promptTokens: finalShieldedResult.promptTokens,
          completionTokens: finalShieldedResult.completionTokens,
          model: finalShieldedResult.model,
          systemPrompt: typeof finalShieldedMessages[0]?.content === "string" ? finalShieldedMessages[0].content.slice(0, 500) : "[complex]",
          mappingNotes: finalMapped.mappingNotes,
          toneCodes: finalMapped.toneCodes,
          tierCodes: finalMapped.tierCodes,
          archetypeCodes: finalMapped.archetypeCodes,
        },
        deepShield: {
          rawOutput: finalDeepResult.output,
          assembledOutput: finalDeepAssembled.output,
          promptTokens: finalDeepResult.promptTokens,
          completionTokens: finalDeepResult.completionTokens,
          model: finalDeepResult.model,
          systemPrompt: deepShieldSystemContent.slice(0, 500),
          userPromptPreview: deepUserPreview,
          mappingNotes: finalDeepAssembled.mappingNotes,
          hasDeepPrompt: hasDeepShieldPrompt(targetPhase.id),
          methodologyExposure: "minimal",
        },
        diffMetrics,
      });
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.post("/api/admin/shielded/prompt-audit", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const { phaseId, userInput = "Sample playlist: Radiohead - Everything In Its Right Place, Kendrick Lamar - u, Frank Ocean - Self Control", analysisType } = req.body;

      const { buildPhasePrompt } = await import("./lib/runtime/executors/phase-executor");
      const { buildDeepShieldPrompt, hasDeepShieldPrompt } = await import("./lib/runtime/deep-shield");
      type PhaseDefinition = import("./lib/runtime/types").PhaseDefinition;

      const protocolData = await storage.getProtocol(1);
      if (!protocolData) { logApiError(req, "No protocol loaded", "comparison"); return res.status(500).json({ message: "No protocol loaded" }); }
      const phases: PhaseDefinition[] = (protocolData.definition as { phases: any[] }).phases;
      const phase = phaseId ? phases.find((p) => p.id === phaseId) : phases[0];
      if (!phase) return res.status(400).json({ message: `Phase ${phaseId} not found` });

      const parsedAnalysisType = analysisType ? { categoryId: analysisType.categoryId || "full-protocol", typeId: analysisType.typeId || "default" } : undefined;

      const stdMessages = buildPhasePrompt(phase, userInput, {}, undefined, parsedAnalysisType);
      const shldMessages = buildDeepShieldPrompt(phase, userInput, {}, undefined, parsedAnalysisType);
      const deepMessages = buildDeepShieldPrompt(phase, userInput, {}, undefined, parsedAnalysisType);

      const extractText = (msgs: any[]) => msgs.map((m: any) => {
        const content = typeof m.content === "string" ? m.content : JSON.stringify(m.content);
        return { role: m.role, content, charCount: content.length };
      });

      const stdExtracted = extractText(stdMessages);
      const shldExtracted = extractText(shldMessages);
      const deepExtracted = extractText(deepMessages);

      const methodologyTerms = [
        "signal reconstruction", "identity tiering", "tone code", "tier code",
        "archetype code", "collapse point", "resonance", "hardlock", "enforcement",
        "symbolic transformation", "psychographic", "trauma sequence", "ritual repair",
        "behavioral resonance", "ECPE", "ECRE", "cold load", "phase_",
        "literal observation layer", "symbolic parsing", "tag tiering",
        "suppression risk", "bundle construction", "affiliate prompt",
      ];

      const countExposure = (text: string): { term: string; count: number }[] => {
        const results: { term: string; count: number }[] = [];
        for (const term of methodologyTerms) {
          const pattern = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
          const matches = text.match(pattern);
          if (matches && matches.length > 0) {
            results.push({ term, count: matches.length });
          }
        }
        return results;
      };

      const stdFullText = stdExtracted.map(m => m.content).join(" ");
      const shldFullText = shldExtracted.map(m => m.content).join(" ");
      const deepFullText = deepExtracted.map(m => m.content).join(" ");

      res.json({
        phaseId: phase.id,
        phaseName: phase.name,
        hasDeepShieldPrompt: hasDeepShieldPrompt(phase.id),
        standard: {
          messages: stdExtracted,
          totalChars: stdFullText.length,
          methodologyExposure: countExposure(stdFullText),
          exposureScore: countExposure(stdFullText).reduce((sum, e) => sum + e.count, 0),
        },
        shielded: {
          messages: shldExtracted,
          totalChars: shldFullText.length,
          methodologyExposure: countExposure(shldFullText),
          exposureScore: countExposure(shldFullText).reduce((sum, e) => sum + e.count, 0),
        },
        deepShield: {
          messages: deepExtracted,
          totalChars: deepFullText.length,
          methodologyExposure: countExposure(deepFullText),
          exposureScore: countExposure(deepFullText).reduce((sum, e) => sum + e.count, 0),
        },
        summary: {
          standardExposure: countExposure(stdFullText).reduce((sum, e) => sum + e.count, 0),
          shieldedExposure: countExposure(shldFullText).reduce((sum, e) => sum + e.count, 0),
          deepExposure: countExposure(deepFullText).reduce((sum, e) => sum + e.count, 0),
          reductionStandard_vs_Shielded: `${Math.round((1 - countExposure(shldFullText).reduce((sum, e) => sum + e.count, 0) / Math.max(1, countExposure(stdFullText).reduce((sum, e) => sum + e.count, 0))) * 100)}%`,
          reductionStandard_vs_Deep: `${Math.round((1 - countExposure(deepFullText).reduce((sum, e) => sum + e.count, 0) / Math.max(1, countExposure(stdFullText).reduce((sum, e) => sum + e.count, 0))) * 100)}%`,
        },
      });
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // --- PERSPECTIVE ANALYSIS ---
  const perspectiveRunStore = new Map<number, { running: boolean; result?: PerspectiveAnalysisResult; error?: string; createdAt: number }>();

  bindGate.then(() => registerWorker({
    name: "perspective-run-cleanup",
    intervalMs: 5 * 60 * 1000,
    task: () => {
      const now = Date.now();
      const TTL_MS = 30 * 60 * 1000;
      const entries = Array.from(perspectiveRunStore.entries());
      for (let i = 0; i < entries.length; i++) {
        const [key, entry] = entries[i];
        if (!entry.running && now - entry.createdAt > TTL_MS) {
          perspectiveRunStore.delete(key);
        }
      }
    },
  }));

  app.post("/api/sessions/:id/perspective-analysis", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;

      const sessionId = parseInt(req.params.id);
      if (isNaN(sessionId)) return res.status(400).json({ message: "Invalid session ID" });

      const session = await storage.getSession(sessionId);
      if (!session) return res.status(404).json({ message: "Session not found" });

      if (perspectiveRunStore.get(sessionId)?.running) {
        return res.status(409).json({ message: "Perspective analysis already running for this session" });
      }

      const { input, provider } = req.body;
      if (!input || typeof input !== "string") {
        return res.status(400).json({ message: "Input text is required" });
      }

      perspectiveRunStore.set(sessionId, { running: true, createdAt: Date.now() });

      const validProviders: ProviderName[] = ["openai", "anthropic", "gemini"];
      const resolvedProvider: ProviderName = validProviders.includes(provider as ProviderName)
        ? (provider as ProviderName)
        : (validProviders.includes(session.provider as ProviderName) ? (session.provider as ProviderName) : "openai");

      runMultiPerspectiveAnalysis(sessionId, input, resolvedProvider)
        .then(result => {
          perspectiveRunStore.set(sessionId, { running: false, result, createdAt: Date.now() });
        })
        .catch((err: unknown) => {
          const errMsg = err instanceof Error ? err.message : String(err);
          perspectiveRunStore.set(sessionId, { running: false, error: errMsg, createdAt: Date.now() });
        });

      res.json({ message: "Perspective analysis started", sessionId });
    } catch (err: unknown) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/sessions/:id/perspective-analysis", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;

      const sessionId = parseInt(req.params.id);
      if (isNaN(sessionId)) return res.status(400).json({ message: "Invalid session ID" });

      const runState = perspectiveRunStore.get(sessionId);

      if (!runState) {
        const logs = await storage.getAuditLogs(sessionId);
        const perspectiveLog = logs.find(l => l.action === "perspective_analysis_complete");
        if (perspectiveLog) {
          return res.json({
            status: "completed",
            diagnostics: perspectiveLog.details,
            fromAuditLog: true,
          });
        }
        return res.json({ status: "not_started" });
      }

      if (runState.running) {
        return res.json({ status: "running" });
      }

      if (runState.error) {
        return res.json({ status: "error", error: runState.error });
      }

      return res.json({ status: "completed", result: runState.result });
    } catch (err: unknown) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/admin/perspective-diagnostics", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;

      const allLogs = await db.execute(sql`
        SELECT al.session_id, al.details, al.created_at
        FROM audit_logs al
        WHERE al.action = 'perspective_analysis_complete'
        ORDER BY al.created_at DESC
        LIMIT 50
      `);

      const perspectivePool = getPerspectivePool();

      res.json({
        analyses: allLogs.rows.map((row: Record<string, unknown>) => ({
          sessionId: row.session_id,
          diagnostics: row.details,
          createdAt: row.created_at,
        })),
        perspectivePool: perspectivePool.map(p => ({ id: p.id, name: p.name, description: p.description })),
        totalAnalyses: allLogs.rows.length,
      });
    } catch (err: unknown) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // --- ADMIN TEST RUN (concurrent execution of all modules for ETA calibration) ---
  app.post("/api/admin/test-run", async (req, res) => {
    let adminKey: string | undefined;
    try {
      if (isDrainingMode()) {
        return res.status(503).json({ message: "Server is restarting. Please try again in a moment." });
      }
      if (!(await requireAdminToken(req, res))) return;
      const { input, provider = "openai", userApiKey, fullProtocol } = req.body;

      if (typeof input !== "string") {
        return res.status(400).json({ error: "Input must be a string" });
      }

      const resolvedApiKey = resolveAdminApiKey(provider, userApiKey);

      if (provider !== "openai" && !resolvedApiKey) {
        return res.status(400).json({ message: `No server-side API key configured for provider "${provider}". Set the appropriate environment variable.` });
      }

      if (!input.trim()) {
        return res.status(400).json({ message: "Input is required" });
      }
      if (input.length > 200000) {
        return res.status(400).json({ message: "Input too long. Maximum 200,000 characters." });
      }

      const testAuthAccount = await getAuthenticatedAccount(req);
      adminKey = testAuthAccount?.id ? String(testAuthAccount.id) : getClientIp(req);
      if (activeAdminTestRuns.has(adminKey)) {
        return res.status(429).json({ error: "A test run is already in progress for this admin. Please wait for it to complete before starting another." });
      }
      activeAdminTestRuns.add(adminKey);

      const protocolJson = loadProtocolDefinition();
      const protocols = await storage.getProtocols();
      if (!protocols.length) {
        activeAdminTestRuns.delete(adminKey);
        return res.status(503).json({ message: "No protocol available" });
      }
      const protocol = protocols[0];

      const useFullProtocol = fullProtocol === true;
      let phaseRoute: string[];
      let routeProfile: string;
      let routeRationale: string[] = [];
      let routeComplexityTier: string = "deep";

      if (useFullProtocol) {
        phaseRoute = [...ALL_PHASE_IDS];
        routeProfile = "test_mode_full";
        routeRationale = ["Admin explicit full-protocol override"];
        routeComplexityTier = "deep";
        console.log(`[ADMIN-ROUTE] Session using FULL protocol override (${phaseRoute.length} phases)`);
      } else {
        const inputContentType = detectInputContentType(input);
        const lowDepth = isLowDepthCandidate(input.trim());
        const detected = lowDepth
          ? (() => {
              const ldPhases = ["phase_1", "phase_24"];
              const ldRationale = ["Low-depth classifier: factual one-liner, routed to low-depth"];
              const mutLog = createInitialMutationLog("express", ldPhases, "Admin test-run: low-depth pre-router classification");
              mutLog.lowDepthEntry = true;
              return {
                profile: "express" as const,
                phaseIds: ldPhases,
                rationale: ldRationale,
                complexityTier: "express" as ComplexityTier,
                routeMutationLog: mutLog,
                routeDepthLabel: getPublicRouteLabel("low-depth"),
              };
            })()
          : governorDetectRoute(input, inputContentType, null).detectionResult;
        phaseRoute = detected.phaseIds;
        routeProfile = detected.profile;
        routeRationale = detected.rationale;
        routeComplexityTier = detected.complexityTier;
        console.log(`[ADMIN-ROUTE] Session using adaptive routing: profile=${routeProfile}, tier=${routeComplexityTier}, phases=${phaseRoute.length} (${phaseRoute.join(",")})`);
      }

      const { applyDecisionRouteAuthority: applyDRAAdmin, logRouteAuthorityEvent: logDRAAdmin, validateDecisionRouteAuthority: validateDRAAdmin } = await import("./lib/runtime/decision-route-authority");
      const adminProtocolPhases = protocolJson.phases;
      const adminDecisionRouteAuth = applyDRAAdmin(input, phaseRoute, adminProtocolPhases);
      const adminIsDecisionSession = adminDecisionRouteAuth.classification.isDecision;

      if (adminIsDecisionSession && adminDecisionRouteAuth.enforcedPhaseIds) {
        phaseRoute = adminDecisionRouteAuth.enforcedPhaseIds;
        if (adminDecisionRouteAuth.routeProfile) {
          routeProfile = adminDecisionRouteAuth.routeProfile;
        }
        const av = validateDRAAdmin(phaseRoute, true, adminProtocolPhases);
        if (!av.valid) {
          console.error(`[DECISION-ROUTE-AUTHORITY] Admin session: post-enforcement validation failed: ${av.errors.join("; ")} — re-enforcing`);
          const { enforceDecisionRoute: reEnforceDRAAdmin } = await import("./lib/runtime/decision-route-authority");
          const reEnforcement = reEnforceDRAAdmin(phaseRoute, adminProtocolPhases);
          phaseRoute = reEnforcement.enforcedPhaseIds;
        }
      }

      // Task #1397: registry guard — validate the finalized admin phase route before
      // the session record is created. Throws to prevent session creation with an
      // unregistered route; unknown IDs must be added to PHASE_CLASSIFICATION_REGISTRY.
      {
        const { validateAndThrowOnUnknownPhaseRoute: _guardAdminRoute } = await import("./lib/runtime/phase-classification");
        _guardAdminRoute(phaseRoute, "admin route construction");
      }

      const allProtocolPhases = protocolJson.phases;
      const routedPhaseSet = new Set(phaseRoute);
      const filteredPhases = useFullProtocol
        ? allProtocolPhases
        : allProtocolPhases.filter((p: any) => routedPhaseSet.has(p.id));

      const protocolDef = {
        id: protocol.id,
        name: protocol.name,
        version: protocol.version,
        definition: { phases: filteredPhases },
      };
      const session = await storage.createSession({
        protocolId: protocol.id,
        provider,
        phaseRoute,
        routeProfile,
        clientIp: getClientIp(req),
        executionMode: "admin",
        accountId: testAuthAccount?.id ?? null,
      });

      lookupIpIntelligence(getClientIp(req)).catch(err => console.error("[IP] IP intelligence lookup failed:", err));

      storage.updateSessionAdaptiveIntelligence(session.id, {
        isDecisionSession: adminIsDecisionSession,
        allowedPhaseFamilies: adminDecisionRouteAuth.allowedPhaseFamilies,
        outputMode: adminDecisionRouteAuth.outputMode,
        decisionRouteAuthority: {
          isDecision: adminDecisionRouteAuth.classification.isDecision,
          confidence: adminDecisionRouteAuth.classification.confidence,
          signals: adminDecisionRouteAuth.classification.signals,
          routeEnforced: adminDecisionRouteAuth.routeEnforced,
          routeAuthoritySource: adminDecisionRouteAuth.routeAuthoritySource,
          routeProfile: adminDecisionRouteAuth.routeProfile,
          removedPhases: adminDecisionRouteAuth.removedPhases,
          addedPhases: adminDecisionRouteAuth.addedPhases,
        },
      }).catch(err => console.error(`[DECISION-ROUTE-AUTHORITY] Failed to persist for admin session ${session.id}:`, err));

      logDRAAdmin(session.id, adminDecisionRouteAuth).catch(err =>
        console.error(`[DECISION-ROUTE-AUTHORITY] Failed to log event for admin session ${session.id}:`, err)
      );

      if (adminIsDecisionSession) {
        try {
          const { evaluateDecisionInevitability, applyDecisionExecutionOverride, logInevitabilityEvent, logExecutionOverrideEvent, DECISION_OVERRIDE_ROUTE_PROFILE: ADMIN_OVERRIDE_PROFILE } = await import("./lib/runtime/inevitability-evaluator");
          const adminInevitabilityEval = await evaluateDecisionInevitability(input, adminDecisionRouteAuth.classification);
          let adminDirectDecisionPathUsed = false;

          const adminOverrideResult = applyDecisionExecutionOverride(adminInevitabilityEval, phaseRoute);

          if (adminOverrideResult.overrideApplied) {
            phaseRoute = adminOverrideResult.injectedRoute;
            adminDirectDecisionPathUsed = true;
            const newRoutedSet = new Set(phaseRoute);
            const newFilteredPhases = allProtocolPhases.filter((p: any) => newRoutedSet.has(p.id));
            protocolDef.definition = { phases: newFilteredPhases };
            await storage.updateSessionPhaseRoute(session.id, phaseRoute);
            await storage.updateSessionRouteProfile(session.id, ADMIN_OVERRIDE_PROFILE);
            console.log(`[EXECUTION-OVERRIDE] Admin session ${session.id}: decisionInevitable=true — original route DISCARDED (${adminOverrideResult.originalRoute.length} phases), injected decision_override route (${phaseRoute.length} phases)`);
          } else if (adminInevitabilityEval.decisionInevitable && adminOverrideResult.overrideFailureReason) {
            console.error(`[EXECUTION-OVERRIDE] Admin session ${session.id}: decisionInevitable=true but override FAILED — FAIL-CLOSED — ${adminOverrideResult.overrideFailureReason}`);
            await storage.updateSessionAdaptiveIntelligence(session.id, {
              decisionInevitable: true,
              executionOverrideApplied: false,
              overrideFailureReason: adminOverrideResult.overrideFailureReason,
              overrideFailClosed: true,
            });
            await storage.createAuditLog({
              sessionId: session.id,
              action: "execution_override_fail_closed",
              details: {
                reason: adminOverrideResult.overrideFailureReason,
                decisionInevitable: true,
                adminSession: true,
              },
            });
            await failSession(session.id, 0, "Routes terminal write (route_failed)");
            sessionStore.set(session.id, { output: "", loading: false, input, error: `Decision override failed: ${adminOverrideResult.overrideFailureReason}` });
            res.json({ sessionId: session.id });
            return;
          } else {
            console.log(`[INEVITABILITY-GATE] Admin session ${session.id}: decisionInevitable=false — proceeding with full analysis`);
          }

          await storage.updateSessionAdaptiveIntelligence(session.id, {
            decisionInevitable: adminInevitabilityEval.decisionInevitable,
            inevitabilityReason: adminInevitabilityEval.inevitabilityReason,
            ambiguityReason: adminInevitabilityEval.ambiguityReason,
            inevitabilityCriteria: adminInevitabilityEval.criteria,
            inevitabilityGateRan: true,
            directDecisionPathUsed: adminDirectDecisionPathUsed,
            skippedFamilies: adminOverrideResult.skippedFamilies,
            skippedPhaseIds: adminOverrideResult.skippedPhaseIds,
            executionOverrideApplied: adminOverrideResult.overrideApplied,
            originalRouteDiscarded: adminOverrideResult.originalRouteDiscarded,
            originalRouteBeforeOverride: adminOverrideResult.overrideApplied ? adminOverrideResult.originalRoute : undefined,
            injectedRoute: adminOverrideResult.overrideApplied ? adminOverrideResult.injectedRoute : undefined,
            overrideRouteProfile: adminOverrideResult.routeProfile,
            overrideFailureReason: adminOverrideResult.overrideFailureReason,
          });

          logInevitabilityEvent(session.id, adminInevitabilityEval, adminOverrideResult.skippedFamilies, adminDirectDecisionPathUsed).catch(err =>
            console.error(`[INEVITABILITY-GATE] Failed to log event for admin session ${session.id}:`, err)
          );
          logExecutionOverrideEvent(session.id, adminOverrideResult).catch(err =>
            console.error(`[EXECUTION-OVERRIDE] Failed to log override event for admin session ${session.id}:`, err)
          );
          if (adminOverrideResult.overrideApplied) {
            await storage.createAuditLog({
              sessionId: session.id,
              action: "execution_override_applied",
              details: {
                executionOverrideApplied: true,
                originalRouteDiscarded: true,
                originalRoute: adminOverrideResult.originalRoute,
                injectedRoute: adminOverrideResult.injectedRoute,
                routeProfile: adminOverrideResult.routeProfile,
                allowedPhaseFamilies: adminOverrideResult.allowedPhaseFamilies,
                skippedFamilies: adminOverrideResult.skippedFamilies,
                adminSession: true,
              },
            });
          }
        } catch (inevErr: any) {
          console.error(`[INEVITABILITY-GATE] Admin evaluation failed for session ${session.id}:`, inevErr?.message || inevErr);
          storage.updateSessionAdaptiveIntelligence(session.id, {
            inevitabilityGateRan: false,
            decisionInevitable: false,
            inevitabilityReason: `Gate failed: ${(inevErr?.message || String(inevErr)).slice(0, 200)}`,
            ambiguityReason: "Inevitability gate failed — defaulting to full analysis",
          }).catch((e: unknown) => console.warn(`[INEVITABILITY-GATE] updateSessionAdaptiveIntelligence failed for session ${session.id}:`, (e instanceof Error ? e.message : String(e))));
        }
      }

      await storage.recordSessionInput(session.id, input, {
        inputLength: input.length,
        provider,
        routeProfile,
        routeComplexityTier,
        routeRationale,
        phaseCount: phaseRoute.length,
        fullProtocolOverride: useFullProtocol,
        isDecisionSession: adminIsDecisionSession,
      });

      (async () => {
        // Fire-and-forget sidecar: writes a plain-AI baseline to standardOutput for comparison
        // purposes only. It manages its own errors and does NOT affect session correctness or
        // the primary sequential execution path. Intentionally not awaited.
        // BASELINE RULES (non-negotiable — do NOT revert):
        // - NO system prompt: baseline must be raw user message only so the comparison is meaningful
        // - NO hardcoded model: always use the provider the user selected for this run
        // - skipInspection: true: zero protocol middleware involvement — this is the control group
        // - maxTokens: 8192 to avoid artificial truncation
        void (async () => {
          const _baselineHb = setInterval(() => {
            // Touch lastPhaseCompletedAt so cleanupStaleSessions sees activity during a slow baseline call.
            storage.touchLastPhaseCompleted(session.id).catch((e: unknown) => console.warn(`[baseline] touchLastPhaseCompleted failed for session ${session.id}:`, (e instanceof Error ? e.message : String(e))));
            storage.createAuditLog({
              sessionId: session.id,
              action: "baseline_heartbeat",
              details: { stage: "baseline", timestamp: Date.now() },
            }).catch((e: unknown) => console.warn(`[baseline] heartbeat audit log failed for session ${session.id}:`, (e instanceof Error ? e.message : String(e))));
          }, 30_000);
          try {
            storage.createAuditLog({
              sessionId: session.id,
              action: "baseline_started",
              details: { stage: "baseline", timestamp: Date.now() },
            }).catch((e: unknown) => console.warn(`[baseline] audit log failed for session ${session.id}:`, (e instanceof Error ? e.message : String(e))));
            const adminBaselineProvider = provider as import("./lib/runtime/providers").ProviderName;
            const callResult = await callModel({
              provider: adminBaselineProvider,
              model: getDefaultModelForProvider(adminBaselineProvider),
              messages: [
                { role: "user", content: input },
              ],
              maxTokens: 8192,
              skipInspection: true,
              ...(resolvedApiKey ? { userApiKey: resolvedApiKey } : {}),
            });
            await storage.updateSessionStandardOutput(session.id, callResult.output, "raw", buildBaselineConfig({ provider: adminBaselineProvider, input, messageCount: 1 }));
            storage.createAuditLog({
              sessionId: session.id,
              action: "baseline_completed",
              details: { stage: "baseline", sourceType: "raw", outputLength: callResult.output.length, timestamp: Date.now() },
            }).catch((e: unknown) => console.warn(`[baseline] audit log failed for session ${session.id}:`, (e instanceof Error ? e.message : String(e))));
          } catch (err: any) {
            console.error(`[standard-output] Standard AI call failed for test-run session ${session.id}:`, err?.message || err);
            storage.createAuditLog({
              sessionId: session.id,
              action: "baseline_failed",
              details: { stage: "baseline", error: err?.message || String(err), timestamp: Date.now() },
            }).catch((e: unknown) => console.warn(`[baseline] audit log failed for session ${session.id}:`, (e instanceof Error ? e.message : String(e))));
          } finally {
            clearInterval(_baselineHb);
          }
        })();

        try {
          await runSequentialLoop(session.id, input, provider, resolvedApiKey, protocolDef, detectInputContentType(input));
          console.log(`[ADMIN TEST RUN] Session ${session.id}: runSequentialLoop completed`);
        } catch (err: any) {
          console.error(`[ADMIN TEST RUN] runSequentialLoop error for session ${session.id}:`, err?.message || err);
          await failSession(session.id, -1, "Routes terminal write (route_failed)").catch(() => {});
        } finally {
          activeAdminTestRuns.delete(adminKey);
        }
      })().catch(err => console.error(`[ADMIN TEST RUN] Unhandled error in background IIFE for session ${session.id}:`, err));

      res.json({ runId: session.id, totalModules: phaseRoute.length, status: "running", routeProfile, routeComplexityTier, fullProtocolOverride: useFullProtocol });
    } catch (err: any) {
      logApiError(req, err, "admin-test-run");
      if (adminKey) activeAdminTestRuns.delete(adminKey);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/admin/test-run/:id", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const sessionId = Number(req.params.id);
      const session = await storage.getSession(sessionId);

      if (!session || session.executionMode !== "admin") {
        return res.status(404).json({ message: "Test run not found" });
      }

      const sessionPhaseRoute = session.phaseRoute || ALL_PHASE_IDS;
      const routedPhaseSet = new Set(sessionPhaseRoute);
      const allPhases: any[] = loadProtocolDefinition().phases.filter((p: any) => routedPhaseSet.has(p.id));

      const phaseExecutions = await storage.getPhaseExecutions(sessionId);
      const execByPhaseId = new Map(phaseExecutions.map(pe => [pe.phaseId, pe]));

      let runStatus: "running" | "completed" | "hardlocked" | "cancelled" = "running";
      if (session.status === "completed" || session.status === "failed") runStatus = "completed";
      else if (session.status === "hardlocked" || session.status === "hardlocked_reviewable") runStatus = "hardlocked";
      else if (session.status === "cancelled") runStatus = "cancelled";

      const sessionCreatedAt = new Date(session.createdAt).getTime();

      const validPhases = allPhases.filter((phase: any) => phase.order != null && phase.id);
      const modules = validPhases.map((phase: any) => {
        const moduleId = `M${String(phase.order).padStart(2, "0")}`;
        const pe = execByPhaseId.get(phase.id);
        const validatorsRun = (phase.validators || []).length;

        if (!pe) {
          return {
            moduleId,
            phaseOrder: phase.order,
            status: "PENDING" as const,
            durationMs: null,
            startOffsetMs: null,
            retries: 0,
            validatorsRun,
            dependencyBreaches: 0,
          };
        }

        const isTerminal = pe.status === "passed" || pe.status === "failed" || pe.status === "hardlocked";

        // If session is still running and phase is non-terminal, show as actively PENDING
        if (!isTerminal && runStatus === "running") {
          return {
            moduleId,
            phaseOrder: phase.order,
            status: "PENDING" as const,
            durationMs: null,
            startOffsetMs: null,
            retries: pe.retries,
            validatorsRun,
            dependencyBreaches: 0,
          };
        }

        const startMs = new Date(pe.createdAt).getTime();
        const endMs = new Date(pe.updatedAt).getTime();
        const rawDuration = endMs - startMs;
        // If session is terminal but phase is still stuck (orphaned), treat as FAIL
        const moduleStatus =
          pe.status === "passed" ? "PASS" as const :
          pe.status === "hardlocked" ? "HARDLOCKED" as const :
          "FAIL" as const;

        return {
          moduleId,
          phaseOrder: phase.order,
          status: moduleStatus,
          durationMs: rawDuration >= 0 ? rawDuration : 0,
          startOffsetMs: Math.max(0, startMs - sessionCreatedAt),
          retries: pe.retries,
          validatorsRun,
          dependencyBreaches: pe.status === "hardlocked" ? 1 : 0,
        };
      });

      const protocolPhaseCount = allPhases.filter((p: any) => p.order != null && p.id).length;
      if (modules.length !== protocolPhaseCount) {
        console.error(`[TEST-RUN] Phase count mismatch: modules=${modules.length}, valid protocol phases=${protocolPhaseCount}`);
        return res.status(500).json({ message: "Internal error: phase count mismatch" });
      }

      const completedModules = modules.filter(m => m.status !== "PENDING" && m.durationMs !== null);
      const completedCount = completedModules.length;
      const passCount = modules.filter(m => m.status === "PASS").length;
      const failCount = modules.filter(m => m.status === "FAIL").length;
      const hardlockCount = modules.filter(m => m.status === "HARDLOCKED").length;

      const timings = completedModules.map(m => m.durationMs as number);
      const longestMs = timings.length ? Math.max(...timings) : null;
      const shortestMs = timings.length === validPhases.length ? Math.min(...timings) : null;
      const averageMs = timings.length === validPhases.length
        ? Math.round(timings.reduce((a, b) => a + b, 0) / timings.length)
        : null;
      const estimatedSequentialMs = timings.length === validPhases.length
        ? timings.reduce((a, b) => a + b, 0)
        : null;

      const longestModule = longestMs !== null
        ? (modules.find(m => m.durationMs === longestMs)?.moduleId ?? null)
        : null;
      const shortestModule = shortestMs !== null
        ? (modules.find(m => m.durationMs === shortestMs)?.moduleId ?? null)
        : null;

      const timing = testTimingStore.get(sessionId);
      let wallClockMs: number | null = null;
      if (timing?.testEndMs != null) {
        wallClockMs = timing.testEndMs - timing.testStartMs;
      } else if (runStatus !== "running" && phaseExecutions.length > 0) {
        const maxUpdatedAt = Math.max(...phaseExecutions.map(pe => new Date(pe.updatedAt).getTime()));
        const computed = maxUpdatedAt - sessionCreatedAt;
        if (computed > 0) wallClockMs = computed;
      }

      const concurrencyEfficiency =
        wallClockMs && estimatedSequentialMs
          ? `${(estimatedSequentialMs / wallClockMs).toFixed(1)}x`
          : null;

      const testIsTerminal = ["completed", "hardlocked", "cancelled"].includes(runStatus);
      const testLastExec = testIsTerminal && phaseExecutions.length > 0
        ? phaseExecutions.reduce((latest, pe) => new Date(pe.updatedAt).getTime() > new Date(latest.updatedAt).getTime() ? pe : latest)
        : null;
      const testServerCompletedAt = testIsTerminal ? (testLastExec ? new Date(testLastExec.updatedAt).getTime() : sessionCreatedAt) : null;

      res.json({
        runId: sessionId,
        status: runStatus,
        totalModules: validPhases.length,
        completedCount,
        passedCount: passCount,
        failedCount: failCount,
        hardlockedCount: hardlockCount,
        modules,
        serverStartedAt: sessionCreatedAt,
        serverCompletedAt: testServerCompletedAt,
        aggregated: {
          passCount,
          failCount,
          hardlockCount,
          longestMs,
          longestModule,
          shortestMs,
          shortestModule,
          averageMs,
          wallClockMs,
          estimatedSequentialMs,
          concurrencyEfficiency,
        },
      });
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // --- STOP: user session ---
  app.post("/api/public/sessions/:id/stop", async (req, res) => {
    try {
      if (!(await requireSessionToken(req, res))) return;
      const { userSession: stopUserSession, isAdmin: stopIsAdmin } = await getAuthorizedUserSession(req);
      const stopToken = getSessionToken(req);
      const sessionId = Number(req.params.id);
      const session = await storage.getSession(sessionId);
      const stopOwnsSession = stopIsAdmin
        || (session?.userSessionId && stopUserSession?.id === session.userSessionId)
        || (session?.inviteCodeId && stopUserSession?.inviteCodeId === session.inviteCodeId);
      if (!session || !stopOwnsSession) {
        return res.status(404).json({ message: "Session not found" });
      }
      if (session.status !== "in_progress") {
        return res.status(400).json({ message: "Session is not in progress" });
      }

      const stopIp = (req.headers["x-forwarded-for"] as string | undefined)?.split(",")[0]?.trim() ?? req.socket.remoteAddress ?? "unknown";
      const stopUserAgent = req.headers["user-agent"] ?? "unknown";
      const stopReferer = req.headers["referer"] ?? req.headers["referrer"] ?? "none";
      console.log(`[STOP] Session ${sessionId} cancelled — ip=${stopIp} ua="${stopUserAgent}" referer="${stopReferer}" phase=${session.currentPhaseIndex} admin=${stopIsAdmin}`);

      await storage.updateSessionStatus(sessionId, "cancelled", session.currentPhaseIndex);

      if (stopToken) {
        const phaseExecs = await storage.getPhaseExecutions(sessionId);
        const anyPassed = phaseExecs.some(e => e.status === "passed");
        if (!anyPassed) {
          const wasMarked = await storage.tryUnmarkSessionTokenUsed(stopToken).catch(err => { console.error(`[SPINE] Failed to unmark session token:`, err); return false; });
          if (wasMarked && stopUserSession?.inviteCodeId) {
            await storage.restoreRunCredits(stopUserSession.inviteCodeId).catch(err => console.error(`[SPINE] Failed to restore invite code credits:`, err));
          }
        } else {
          const notifyEmail = session.notifyEmail ?? null;
          if (notifyEmail) {
            const completionEmailClaimed = await storage.createAuditLogIfAbsent({ sessionId, action: "completion_email_sent", details: { status: "cancelled", sentAt: Date.now(), via: "stop_endpoint" } });
            if (completionEmailClaimed) {
              sendCompletionNotification(sessionId, "cancelled", notifyEmail).catch(e =>
                console.error(`[STOP] Failed to send cancellation email for session ${sessionId}:`, e)
              );
            }
          }
        }
      }

      await storage.createAuditLog({
        sessionId,
        action: "session_stopped",
        details: {
          reason: "user_requested",
          stoppedAtPhase: session.currentPhaseIndex,
          ip: stopIp,
          userAgent: stopUserAgent,
          referer: stopReferer,
        },
      });
      res.json({ ok: true });
    } catch (err: any) {
      console.error("[PUBLIC] Error stopping session:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // --- AUTO-RUN: user session (background full protocol execution) ---
  app.post("/api/public/sessions/:id/auto-run", async (req, res) => {
    try {
      if (isDrainingMode()) {
        return res.status(503).json({ message: "Server is restarting. Please try again in a moment." });
      }
      if (!(await requireSessionToken(req, res))) return;

      const { userSession, isAdmin: autoRunIsAdmin } = await getAuthorizedUserSession(req);
      const sessionId = Number(req.params.id);
      const session = await storage.getSession(sessionId);

      const ownsSession = autoRunIsAdmin
        || (session?.userSessionId && userSession?.id === session.userSessionId)
        || (session?.inviteCodeId && userSession?.inviteCodeId === session.inviteCodeId);
      if (!session || !ownsSession) {
        return res.status(404).json({ message: "Session not found" });
      }

      if (session.status !== "in_progress") {
        const statusMessages: Record<string, string> = {
          hardlocked: "Session is hardlocked. Cannot auto-run.",
          hardlocked_reviewable: "Session is hardlocked (reviewable gate). Cannot auto-run.",
          completed: "Session is already completed.",
          knowledge_gap: "Session ended with a knowledge gap.",
          failed: "Session has failed. Cannot auto-run.",
          cancelled: "Session was cancelled. Cannot auto-run.",
        };
        return res.status(400).json({
          message: statusMessages[session.status] || `Session status "${session.status}" does not allow auto-run.`,
          hardlocked: session.status === "hardlocked" || session.status === "hardlocked_reviewable",
          completed: session.status === "completed",
          knowledgeGap: session.status === "knowledge_gap",
        });
      }

      if (activeSequentialLoops.has(sessionId)) {
        return res.json({ sessionId, status: "already_running", message: "Auto-run is already in progress." });
      }

      const protocol = await storage.getProtocol(session.protocolId);
      if (!protocol) {
        return res.status(404).json({ message: "Protocol not found" });
      }

      const phaseCount = session.phaseRoute ? session.phaseRoute.length : ALL_PHASE_IDS.length;

      const auditLogs = await storage.getAuditLogs(sessionId);
      const inputLog = auditLogs.find(l => l.action === "session_input");
      if (!inputLog?.prompt) {
        return res.status(400).json({ message: "Session has no recorded input. Cannot auto-run without original user input." });
      }
      const input = inputLog.prompt;

      const protocolDef = {
        id: protocol.id,
        name: protocol.name,
        version: protocol.version,
        definition: protocol.definition as { phases: any[] },
      };

      let notifyEmail: string | null = null;
      try {
        notifyEmail = await storage.getEmailForSession(sessionId);
      } catch (e) {
        console.error("[AUTO-RUN] Email lookup error:", e);
      }

      const storedContentType = (inputLog?.details as Record<string, unknown>)?.contentType;
      const inputContentType: "interpretive" | "factual" =
        storedContentType === "factual" ? "factual" : "interpretive";

      await storage.createAuditLog({
        sessionId,
        action: "auto_run_started",
        details: { startedAtPhase: session.currentPhaseIndex, totalPhases: phaseCount, emailNotification: !!notifyEmail, inputContentType },
      });

      if (notifyEmail) {
        const startEmailClaimed = await storage.createAuditLogIfAbsent({ sessionId, action: "run_start_email_sent", details: { sentAt: Date.now(), via: "auto_run" } });
        if (startEmailClaimed) {
          sendRunStartEmail(sessionId, notifyEmail).catch(e =>
            console.error(`[AUTO-RUN] Start email error for session ${sessionId}:`, e)
          );
        }
      }

      runSequentialLoop(sessionId, input, "openai", undefined, protocolDef, inputContentType, notifyEmail).catch(err => {
        console.error("[AUTO-RUN] Unhandled error from runSequentialLoop:", err);
      });

      res.json({
        sessionId,
        status: "running",
        totalPhases: phaseCount,
        currentPhase: session.currentPhaseIndex,
        emailNotification: !!notifyEmail,
        emailConfigured: isEmailConfigured(),
      });
    } catch (err: any) {
      console.error("[PUBLIC] Error starting auto-run:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // --- AUTO-RUN STATUS: check if a session has an active auto-run ---
  app.get("/api/public/sessions/:id/auto-run-status", async (req, res) => {
    try {
      if (!(await requireSessionToken(req, res))) return;

      const { userSession, isAdmin: statusIsAdmin } = await getAuthorizedUserSession(req);
      const sessionId = Number(req.params.id);
      const session = await storage.getSession(sessionId);

      const ownsStatusSession = statusIsAdmin
        || (session?.userSessionId && userSession?.id === session.userSessionId)
        || (session?.inviteCodeId && userSession?.inviteCodeId === session.inviteCodeId);
      if (!session || !ownsStatusSession) {
        return res.status(404).json({ message: "Session not found" });
      }

      const phaseExecutions = await storage.getPhaseExecutions(sessionId);
      const passedCount = phaseExecutions.filter(pe => pe.status === "passed").length;
      const executingCount = phaseExecutions.filter(pe => pe.status === "executing").length;
      const totalPhases = session.phaseRoute?.length ?? ALL_PHASE_IDS.length;

      let effectiveCompleted = passedCount;
      if (passedCount === 0 && session.status === "in_progress") {
        const phaseIndex = session.currentPhaseIndex ?? 0;
        if (phaseIndex > 0) {
          effectiveCompleted = phaseIndex;
        } else if (executingCount > 0) {
          effectiveCompleted = 0;
        }
      }

      const serverStartedAt = new Date(session.createdAt).getTime();
      const isTerminal = ["completed", "hardlocked", "hardlocked_reviewable", "knowledge_gap", "cancelled"].includes(session.status);
      const lastExec = isTerminal && phaseExecutions.length > 0
        ? phaseExecutions.reduce((latest, pe) => new Date(pe.updatedAt).getTime() > new Date(latest.updatedAt).getTime() ? pe : latest)
        : null;
      const serverCompletedAt = isTerminal ? (lastExec ? new Date(lastExec.updatedAt).getTime() : serverStartedAt) : null;

      const isCompleted = ["completed", "hardlocked", "hardlocked_reviewable", "knowledge_gap"].includes(session.status);
      const sessionAI = (session.adaptiveIntelligence ?? {}) as Record<string, unknown>;
      const certData = isCompleted && sessionAI.decisionValidityCertification
        ? (sessionAI.decisionValidityCertification as {
            status: string;
            publicMessage: string;
            publicStatusLabel: string;
            warningCodes: string[] | null;
            diagnostics: Record<string, unknown>;
          })
        : null;

      // Task #521: deliveryState lets the frontend stop the timer at "delivered".
      // Task #1049: under V2 derive from publicationState (sole truth) instead
      // of sessionAI.deliveryState (which the V2 chokepoint no longer rewrites).
      let deliveryState: string | null = null;
      if (isTerminalOutcomeV2Enabled()) {
        // V2: publicationState is sole truth; null means "not yet finalized".
        const ps = (session.publicationState as string | null) ?? null;
        if (ps === "certified") deliveryState = "delivered";
        else if (ps === "advisory") deliveryState = "delivered_advisory";
        else if (ps === "withheld") deliveryState = "withheld";
        else if (ps === "failed") deliveryState = "failed_structural";
        else deliveryState = null;
      } else {
        deliveryState = (sessionAI.deliveryState as string) || null;
      }
      const deliveredAt = (sessionAI.deliveredAt as number) || null;
      const isDelivered = deliveryState === "delivered" || deliveryState === "post_processing"
        || deliveryState === "complete" || deliveryState === "complete_with_warnings";

      // Task #905: piggyback the structured progress event stream + timing
      // milestones onto the existing 3s status poll. The `since` query param
      // lets the client request only events after a given monotonicMs cursor
      // so the payload stays bounded across long sessions.
      let progressEvents: unknown[] = [];
      let progressTimings: unknown = null;
      let progressTerminal = false;
      let draftSynthesis: unknown = null;
      try {
        const { progressStream } = await import("./lib/runtime/progress-stream");
        const { getDraftSynthesisState } = await import("./lib/runtime/synthesis-warm-start");
        const sinceRaw = req.query.since;
        const since = typeof sinceRaw === "string" ? Number(sinceRaw) : undefined;
        const sinceSafe = Number.isFinite(since) ? (since as number) : undefined;
        progressEvents = progressStream.getEvents(sessionId, sinceSafe);
        progressTimings = progressStream.getTimings(sessionId);
        progressTerminal = progressStream.isTerminal(sessionId);
        // Draft synthesis is *preview only*. The route surfaces it under a
        // distinct `draftSynthesis` field so the frontend cannot accidentally
        // bind it to the canonical final-answer field.
        draftSynthesis = getDraftSynthesisState(sessionId);
      } catch (streamErr) {
        console.warn(`[PUBLIC] progress stream attach failed for session ${sessionId}:`, streamErr);
      }

      res.json({
        sessionId,
        loopActive: activeSequentialLoops.has(sessionId),
        status: session.status,
        currentPhaseIndex: session.currentPhaseIndex,
        totalPhases,
        completedCount: Math.min(effectiveCompleted, totalPhases),
        executingCount,
        serverStartedAt,
        serverCompletedAt,
        deliveryState,
        deliveredAt,
        isDelivered,
        queue: getConcurrencyStats(),
        ...(certData ? { decisionValidityCertification: certData } : {}),
        progress: {
          events: progressEvents,
          timings: progressTimings,
          terminalReached: progressTerminal,
        },
        draftSynthesis,
      });
    } catch (err: any) {
      console.error("[PUBLIC] Error fetching auto-run status:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // --- STOP: admin test run ---
  app.post("/api/admin/test-run/:id/stop", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const sessionId = Number(req.params.id);
      const session = await storage.getSession(sessionId);
      if (!session || session.executionMode !== "admin") {
        return res.status(404).json({ message: "Test run not found" });
      }
      if (session.status !== "in_progress") {
        return res.status(400).json({ message: "Test run is not in progress" });
      }
      const timing = testTimingStore.get(sessionId);
      if (timing && !timing.testEndMs) {
        testTimingStore.set(sessionId, { ...timing, testEndMs: Date.now() });
      }
      await storage.updateSessionStatus(sessionId, "cancelled", session.currentPhaseIndex);
      await storage.createAuditLog({
        sessionId,
        action: "test_stopped",
        details: { reason: "admin_requested", stoppedAtPhase: session.currentPhaseIndex },
      });
      res.json({ ok: true });
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // --- SEQUENTIAL RUN (admin) ---
  app.post("/api/admin/sequential-run", async (req, res) => {
    try {
      if (isDrainingMode()) {
        return res.status(503).json({ message: "Server is restarting. Please try again in a moment." });
      }
      if (!(await requireAdminToken(req, res))) return;

      const { input, provider = "openai", userApiKey, inputContentType = "interpretive" } = req.body;

      if (typeof input !== "string") {
        return res.status(400).json({ error: "Input must be a string" });
      }

      const resolvedApiKey = resolveAdminApiKey(provider, userApiKey);

      if (provider !== "openai" && !resolvedApiKey) {
        return res.status(400).json({ message: `No server-side API key configured for provider "${provider}". Set the appropriate environment variable.` });
      }

      if (!input.trim()) {
        return res.status(400).json({ message: "Input is required" });
      }

      const protocolJson = loadProtocolDefinition();
      const protocols = await storage.getProtocols();
      if (!protocols.length) {
        return res.status(503).json({ message: "No protocol available" });
      }
      const protocol = protocols[0];

      const protocolDef = {
        id: protocol.id,
        name: protocol.name,
        version: protocol.version,
        definition: { phases: protocolJson.phases },
      };

      const { applyDecisionRouteAuthorityToSession: applyDRASeq, buildDecisionAIMetadata: buildDRAMetaSeq, logRouteAuthorityEvent: logDRASeq } = await import("./lib/runtime/decision-route-authority");
      const seqProtocolPhases = protocolJson.phases;
      let seqPhaseRoute: string[] = ALL_PHASE_IDS;
      let seqRouteProfile = "sequential_test";
      const seqDRA = applyDRASeq(input, seqPhaseRoute, seqProtocolPhases);
      if (seqDRA.isDecisionSession) {
        seqPhaseRoute = seqDRA.phaseRoute;
        if (seqDRA.routeProfile) seqRouteProfile = seqDRA.routeProfile;
      }

      const seqAuthAccount = await getAuthenticatedAccount(req);
      const session = await storage.createSession({
        protocolId: protocol.id,
        provider,
        phaseRoute: seqPhaseRoute,
        routeProfile: seqRouteProfile,
        clientIp: getClientIp(req),
        accountId: seqAuthAccount?.id ?? null,
      });

      storage.updateSessionAdaptiveIntelligence(session.id, buildDRAMetaSeq(seqDRA)).catch(err =>
        console.error(`[DECISION-ROUTE-AUTHORITY] Failed to persist for seq session ${session.id}:`, err)
      );
      logDRASeq(session.id, seqDRA.decisionRouteAuth).catch(err =>
        console.error(`[DECISION-ROUTE-AUTHORITY] Failed to log for seq session ${session.id}:`, err)
      );

      lookupIpIntelligence(getClientIp(req)).catch(err => console.error("[IP] IP intelligence lookup failed:", err));

      await storage.recordSessionInput(session.id, input, { inputLength: input.length, provider, routeProfile: seqRouteProfile, isDecisionSession: seqDRA.isDecisionSession });

      runSequentialLoop(session.id, input, provider, resolvedApiKey, protocolDef, inputContentType as "interpretive" | "factual").catch(err => {
        console.error("[SEQ] Unhandled error from runSequentialLoop:", err);
      });

      res.json({ sessionId: session.id, totalPhases: ALL_PHASE_IDS.length, status: "running" });
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.post("/api/admin/qa/persona-batch", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const protocolJson = loadProtocolDefinition();
      const protocols = await storage.getProtocols();
      if (!protocols.length) return res.status(503).json({ message: "No protocol available" });
      const protocol = protocols[0];
      const protocolDef = { id: protocol.id, name: protocol.name, version: protocol.version, definition: { phases: protocolJson.phases } };
      const { applyDecisionRouteAuthority: applyDRA } = await import("./lib/runtime/decision-route-authority");
      const { runSessionToCompletion } = await import("./lib/runtime/phase-controller");
      const prompts: Array<{ id: string; body: string }> = req.body.prompts;
      if (!Array.isArray(prompts) || prompts.length === 0) return res.status(400).json({ message: "prompts array required" });
      const sessionIds: Record<string, number> = {};
      for (const p of prompts) {
        const phaseRoute = ALL_PHASE_IDS.slice();
        const dra = applyDRA(p.body, phaseRoute, protocolJson.phases);
        const finalRoute = dra.classification.isDecision ? (dra.enforcedPhaseIds ?? phaseRoute) : phaseRoute;
        const routeProfile = (dra.classification.isDecision && dra.routeProfile) ? dra.routeProfile : "standard";
        const session = await storage.createSession({ protocolId: protocol.id, provider: "openai", phaseRoute: finalRoute, routeProfile, clientIp: "127.0.0.1", accountId: null });
        await storage.recordSessionInput(session.id, p.body, { inputLength: p.body.length, provider: "openai", routeProfile, isDecisionSession: dra.classification.isDecision });
        sessionIds[p.id] = session.id;
        runSessionToCompletion(session.id, protocolDef, p.body, "openai", finalRoute, undefined, "factual").catch((err: any) => console.error(`[PERSONA-BATCH] session ${session.id} error:`, err?.message));
      }
      res.json({ sessionIds, count: prompts.length, status: "dispatched" });
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/admin/sequential-run/:id", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const sessionId = Number(req.params.id);
      const session = await storage.getSession(sessionId);

      if (!session || session.routeProfile !== "sequential_test") {
        return res.status(404).json({ message: "Sequential run not found" });
      }

      const allPhases: any[] = loadProtocolDefinition().phases;
      const phaseExecutions = await storage.getPhaseExecutions(sessionId);
      // getPhaseExecutions returns newest first (desc createdAt). Use reduce to keep
      // only the NEWEST execution per phaseId (first occurrence wins in newest-first order).
      const execByPhaseId = phaseExecutions.reduce((map, pe) => {
        if (!map.has(pe.phaseId)) map.set(pe.phaseId, pe);
        return map;
      }, new Map<string, typeof phaseExecutions[0]>());

      let runStatus: "running" | "completed" | "hardlocked" | "knowledge_gap" = "running";
      if (session.status === "completed" || session.status === "failed") runStatus = "completed";
      else if (session.status === "hardlocked" || session.status === "hardlocked_reviewable") runStatus = "hardlocked";
      else if (session.status === "knowledge_gap") runStatus = "knowledge_gap";

      const validPhases = allPhases.filter((phase: any) => phase.order != null && phase.id);
      const phases = validPhases.map((phase: any) => {
        const moduleId = `M${String(phase.order).padStart(2, "0")}`;
        const pe = execByPhaseId.get(phase.id);
        if (!pe) {
          return { phaseId: phase.id, moduleId, status: "pending", retries: 0, durationMs: null, outputExcerpt: null };
        }
        const peRecord = pe as Record<string, unknown>;
        const durationMs = peRecord.completedAt && peRecord.startedAt
          ? new Date(peRecord.completedAt as string).getTime() - new Date(peRecord.startedAt as string).getTime()
          : null;
        const outputExcerpt = typeof peRecord.canonicalOutput === "string"
          ? peRecord.canonicalOutput.slice(0, 300)
          : null;
        return {
          phaseId: phase.id,
          moduleId,
          status: pe.status,
          retries: pe.retries ?? 0,
          durationMs,
          outputExcerpt,
        };
      });

      const phasesCompleted = phases.filter(p => p.status === "passed" || p.status === "failed" || p.status === "hardlocked").length;

      const allEfs = await storage.getEmergentFunctions();
      const sessionEfs = allEfs.filter(ef =>
        ef.firstSeenSessionId === sessionId ||
        ef.lastSeenSessionId === sessionId ||
        (Array.isArray(ef.seenInSessionIds) && ef.seenInSessionIds.includes(sessionId))
      ).map(ef => ({
        efId: ef.efId,
        detectionClass: ef.detectionClass,
        registryBucket: ef.registryBucket,
        approvalStatus: ef.approvalStatus,
        emergenceConfidenceScore: ef.emergenceConfidenceScore,
        behaviorSummary: ef.behaviorSummary,
        observedPhases: ef.observedPhases,
      }));

      res.json({
        sessionId,
        status: runStatus,
        currentPhaseIndex: session.currentPhaseIndex ?? 0,
        totalPhases: ALL_PHASE_IDS.length,
        phasesCompleted,
        phases,
        emergentFunctions: sessionEfs,
        createdAt: session.createdAt,
        loopActive: activeSequentialLoops.has(sessionId),
      });
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/admin/sequential-run/:id/telemetry", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const sessionId = Number(req.params.id);
      const session = await storage.getSession(sessionId);
      if (!session) return res.status(404).json({ message: "Session not found" });

      const logs = await storage.getAuditLogs(sessionId);
      const events = logs
        .filter((l: any) => l.action === "telemetry_event")
        .map((l: any) => l.details)
        .sort((a: any, b: any) => (a.timestamp_ms ?? 0) - (b.timestamp_ms ?? 0));

      res.json({ sessionId, events });
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // Task #835 §K — cross-session admin rollup of cross-phase referee firings.
  // Aggregates `cross_phase_referee_outcome` audit events across recent sessions
  // into per-rule counts (fired / blocked / repaired / escalated / superseded)
  // so admins can monitor referee behavior over time. Read-only; admin-gated.
  app.get("/api/admin/cross-phase-referee/metrics", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const limit = Math.min(Math.max(Number(req.query.limit ?? 500), 1), 5000);
      const allLogs = await storage.getAuditLogs(undefined, limit);
      const refereeLogs = allLogs.filter(l => l.action === "cross_phase_referee_outcome");

      type RuleId = "R1_TIER_ASSERTION_MISMATCH" | "R2_CONSTRAINT_INVERSION"
        | "R3_TONAL_REGISTER_DRIFT" | "R4_PHASE_FAMILY_CONTAMINATION"
        | "R5_CONFIDENCE_FLOOR_VIOLATION" | "R6_CERTIFICATE_PRECONDITION_VIOLATION";
      const RULE_IDS: RuleId[] = [
        "R1_TIER_ASSERTION_MISMATCH","R2_CONSTRAINT_INVERSION","R3_TONAL_REGISTER_DRIFT",
        "R4_PHASE_FAMILY_CONTAMINATION","R5_CONFIDENCE_FLOOR_VIOLATION","R6_CERTIFICATE_PRECONDITION_VIOLATION",
      ];
      type Counts = { detected: number; blocked: number; repaired: number; escalated: number; superseded: number; ignored_by_exception: number };
      const mkZero = (): Counts => ({ detected: 0, blocked: 0, repaired: 0, escalated: 0, superseded: 0, ignored_by_exception: 0 });
      const perRule: Record<RuleId, Counts> =
        Object.fromEntries(RULE_IDS.map(r => [r, mkZero()])) as Record<RuleId, Counts>;
      const sessionsSeen = new Set<number>();
      const dispositiveByRule: Record<RuleId, number> = Object.fromEntries(RULE_IDS.map(r => [r, 0])) as Record<RuleId, number>;

      for (const l of refereeLogs) {
        if (l.sessionId != null) sessionsSeen.add(l.sessionId);
        const d = l.details as { perRuleCounts?: Record<string, Partial<Counts>>; dispositiveRule?: string | null } | null;
        if (!d) continue;
        if (d.dispositiveRule && (RULE_IDS as string[]).includes(d.dispositiveRule)) {
          dispositiveByRule[d.dispositiveRule as RuleId] += 1;
        }
        const counts = d.perRuleCounts ?? {};
        for (const r of RULE_IDS) {
          const c = counts[r];
          if (!c) continue;
          perRule[r].detected += c.detected ?? 0;
          perRule[r].blocked += c.blocked ?? 0;
          perRule[r].repaired += c.repaired ?? 0;
          perRule[r].escalated += c.escalated ?? 0;
          perRule[r].superseded += c.superseded ?? 0;
          perRule[r].ignored_by_exception += c.ignored_by_exception ?? 0;
        }
      }

      res.json({
        windowAuditLogLimit: limit,
        refereeOutcomeEventsConsidered: refereeLogs.length,
        sessionsCovered: sessionsSeen.size,
        perRule,
        dispositiveByRule,
      });
    } catch (err: any) {
      console.error("[CROSS-PHASE-REFEREE-METRICS] Error:", err.message);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/admin/sessions/:id/executive-summary", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const sessionId = Number(req.params.id);
      if (!Number.isFinite(sessionId)) return res.status(400).json({ message: "Invalid session ID" });

      const session = await storage.getSession(sessionId);
      if (!session) return res.status(404).json({ message: "Session not found" });
      if (session.status !== "completed" && session.status !== "hardlocked" && session.status !== "hardlocked_reviewable" && session.status !== "knowledge_gap") {
        return res.status(400).json({ message: "Session not yet complete" });
      }

      // Surface cross-phase referee admin rollup alongside the executive
      // summary (Task #835). Sourced from `adaptiveIntelligence.crossPhaseRefereeAdminMetrics`,
      // which the referee writes after each post-repair evaluation. Read-only —
      // no schema mutation required.
      const aiBag = (session.adaptiveIntelligence as Record<string, unknown> | undefined) || {};
      const crossPhaseReferee = aiBag.crossPhaseRefereeAdminMetrics ?? null;
      const crossPhaseRefereeOutcome = aiBag.crossPhaseRefereeOutcome ?? null;

      // Task #836: build a deterministic tone block so admins can see the
      // ingress tone classification, packaging-family binding, and the
      // phase-weight deltas that were applied to STYLE-bias the prompts.
      interface PersistedToneAdaptiveFields {
        toneCodeSelected?: unknown;
        toneClassifierVersion?: unknown;
        tonePackagingFamilyHint?: unknown;
        packagingVariantSelected?: unknown;
        toneAdversarialGateRequested?: unknown;
        tonePhaseWeightDeltas?: unknown;
        toneClassification?: { decisionPath?: unknown[] } | null;
      }
      const buildToneBlock = (): Record<string, unknown> | null => {
        const aiUnknown = session.adaptiveIntelligence as Record<string, unknown> | null;
        if (!aiUnknown || !aiUnknown.toneCodeSelected) return null;
        const ai = aiUnknown as PersistedToneAdaptiveFields;
        const decisionPath = Array.isArray(ai.toneClassification?.decisionPath)
          ? ai.toneClassification!.decisionPath
          : null;
        return {
          toneCode: ai.toneCodeSelected,
          classifierVersion: ai.toneClassifierVersion ?? null,
          packagingFamilyHint: ai.tonePackagingFamilyHint ?? null,
          packagingVariantSelected: ai.packagingVariantSelected ?? null,
          adversarialGateRequested: ai.toneAdversarialGateRequested ?? false,
          phaseWeightDeltas: ai.tonePhaseWeightDeltas ?? null,
          decisionPath,
        };
      };

      const cached = await storage.getExecutiveSummary(sessionId);
      if (cached) return res.json({ ...cached, crossPhaseReferee, crossPhaseRefereeOutcome, tone: buildToneBlock() });

      const logs = await storage.getAuditLogs(sessionId);
      const passedLogs = logs.filter(l => l.action === "phase_passed" && l.output);
      const completionSignals = logs.filter(l => l.action === "phase_completion_signal");
      const inputLog = logs.find(l => l.action === "session_input");
      const userInput = inputLog?.prompt?.slice(0, 2000) || "";

      const phaseExecs = await storage.getPhaseExecutions(sessionId);
      const totalRetries = phaseExecs.reduce((sum, p) => sum + (p.retries ?? 0), 0);

      const efRows = await storage.getEmergentFunctions().catch(err => { console.error(`[SPINE] Failed to get emergent functions:`, err); return []; });
      const sessionEfs = efRows.filter(e => e.firstSeenSessionId === sessionId || e.lastSeenSessionId === sessionId || (e.seenInSessionIds && e.seenInSessionIds.includes(sessionId)));

      const firstSignal = completionSignals.length > 0
        ? completionSignals.reduce((earliest, l) => new Date(l.createdAt) < new Date(earliest.createdAt) ? l : earliest)
        : null;
      const lastSignal = completionSignals.length > 0
        ? completionSignals.reduce((latest, l) => new Date(l.createdAt) > new Date(latest.createdAt) ? l : latest)
        : null;
      const executionTimeMs = firstSignal && lastSignal
        ? new Date(lastSignal.createdAt).getTime() - new Date(firstSignal.createdAt).getTime()
        : null;

      const criticalPhaseOutputs: string[] = [];
      const criticalPhaseIds = ["phase_1", "phase_4", "phase_5", "phase_6", "phase_8", "phase_20", "phase_24"];
      for (const phaseId of criticalPhaseIds) {
        let log = passedLogs.find(l => l.details?.phaseId === phaseId);
        if (!log && phaseId === "phase_24") {
          log = passedLogs.find(l => l.details?.phaseId === "phase_21");
        }
        if (log?.output) {
          const stageNum = phaseId.replace("phase_", "");
          criticalPhaseOutputs.push(`[Stage ${stageNum}]: ${log.output.slice(0, 1500)}`);
        }
      }

      const efSummaries = sessionEfs.slice(0, 5).map(ef => `${ef.efId} (${ef.detectionClass}): ${ef.behaviorSummary}`);

      const failedSignals = completionSignals.filter(l => {
        const d = l.details;
        return d?.status === "FAILED" || d?.status === "BLOCKED";
      });
      const failedSummary = failedSignals.slice(0, 5).map(l => {
        const d = l.details;
        const stageNum = (d?.phaseId || "").replace("phase_", "stage ");
        return `${stageNum} (${d?.status}): ${d?.failureReason || d?.blockReason || "unknown"}`;
      });

      const sanitizeForInspector = (text: string): string => {
        return text
          .replace(/\bresonance protocol\b/gi, "content analysis pipeline")
          .replace(/\burban wolf\b/gi, "content system")
          .replace(/\bresonance runtime\b/gi, "runtime system")
          .replace(/\benforcement engine\b/gi, "validation engine")
          .replace(/\benforcement active\b/gi, "validation active")
          .replace(/\bsection\s*0\b/gi, "primary section")
          .replace(/\bphase_(\d+)\b/gi, "stage $1")
          .replace(/\bhardlock\b/gi, "block")
          .replace(/\bHARDLOCK:/g, "BLOCK:")
          .replace(/\bPHASE ID\s*:/gi, "STAGE ID:")
          .replace(/\bBEGIN PHASE EXECUTION\b/gi, "BEGIN STAGE EXECUTION")
          .replace(/FORBIDDEN PATTERNS.*DO NOT USE/gi, "RESTRICTED PATTERNS")
          .replace(/\bretryLimit\b/g, "maxAttempts")
          .replace(/\bforbiddenPatterns\b/g, "restrictedPatterns")
          .replace(/\brequiredHeadings\b/g, "expectedHeadings")
          .replace(/\brequiredOutputs\b/g, "expectedOutputs")
          .replace(/\brequiredInputs\b/g, "expectedInputs")
          .replace(/\bphaseDefinition\b/g, "stageDefinition")
          .replace(/"validators"\s*:/g, '"checks":')
          .replace(/"retryLimit"\s*:/g, '"maxAttempts":')
          .replace(/"forbiddenPatterns"\s*:/g, '"restrictedPatterns":')
          .replace(/\bheading_validator\b/gi, "heading_check")
          .replace(/\bforbidden_pattern_validator\b/gi, "pattern_check")
          .replace(/\bcompleteness_validator\b/gi, "completeness_check")
          .replace(/\bno_symbolic_validator\b/gi, "symbolic_check")
          .replace(/\bsymbolic_completeness_validator\b/gi, "symbolic_completeness_check")
          .replace(/\blegal_tier_validator\b/gi, "legal_check")
          .replace(/\bcopy_completeness_validator\b/gi, "copy_check")
          .replace(/\bprotocol\.phases\.json\b/gi, "stages.json")
          .replace(/\bprotocol\/generated\b/gi, "stages/output")
          .replace(/\bretry limit\b.*exhausted/gi, "attempt limit reached")
          .replace(/CORRECTION REQUIRED for Phase/gi, "REVISION NEEDED for Stage")
          .replace(/\bstructural deviation tolerance\b/gi, "structural flexibility");
      }

      const promptContent = sanitizeForInspector(`SESSION STATUS: ${session.status === "hardlocked" ? "blocked" : session.status}
USER INPUT: ${userInput}
TOTAL STAGES PASSED: ${passedLogs.length}
TOTAL RETRIES: ${totalRetries}
EMERGENT FUNCTIONS DETECTED: ${sessionEfs.length}
${failedSummary.length > 0 ? `FAILURES/BLOCKS:\n${failedSummary.join("\n")}` : "NO FAILURES"}
${efSummaries.length > 0 ? `EMERGENT FUNCTION FLAGS:\n${efSummaries.join("\n")}` : "NO EMERGENT FUNCTIONS"}
CRITICAL STAGE OUTPUTS:
${criticalPhaseOutputs.join("\n\n")}`);

      let parsed: any;
      try {
        const summaryResult = await callModel({
          provider: "openai",
          model: "gpt-4o-mini",
          maxTokens: 2000,
          messages: [
            {
              role: "system",
              content: `You are an executive briefing analyst for a content analysis pipeline. Given session execution data, produce a structured executive summary in JSON format with these fields:
- "riskLevel": one of "LOW", "MEDIUM", "HIGH", "CRITICAL" - based on failures, retries, blocks, and emergent function flags
- "keyFindings": array of 3-5 concise bullet strings highlighting the most important outcomes from critical stages (identity, truth verification, risk assessment, final audit)
- "emergentFlags": array of strings describing any emergent function anomalies detected (empty array if none)
- "recommendations": array of 1-3 actionable recommendations for the admin
- "overallAssessment": 2-3 sentence executive summary of the run
Respond with valid JSON only. Be concise and specific.`,
            },
            { role: "user", content: promptContent },
          ],
        });

        try {
          parsed = JSON.parse(summaryResult.output.replace(/```json\n?|```/g, "").trim());
        } catch (e) {
          console.warn("[routes] Session summary JSON parse failed:", e);
          parsed = {
            riskLevel: session.status === "hardlocked" ? "CRITICAL" : totalRetries > 5 ? "HIGH" : totalRetries > 0 ? "MEDIUM" : "LOW",
            keyFindings: [`Session ${session.status} with ${passedLogs.length} phases passed and ${totalRetries} retries.`],
            emergentFlags: efSummaries,
            recommendations: ["Review audit logs for detailed phase outputs."],
            overallAssessment: summaryResult.output.slice(0, 500),
          };
        }
      } catch (modelErr: any) {
        console.warn("[EXEC_SUMMARY] AI generation failed, using deterministic fallback:", modelErr.message);
        parsed = {
          riskLevel: session.status === "hardlocked" ? "CRITICAL" : totalRetries > 5 ? "HIGH" : totalRetries > 0 ? "MEDIUM" : "LOW",
          keyFindings: [
            `Session completed with status: ${session.status}`,
            `${passedLogs.length} stages passed, ${totalRetries} total retries`,
            sessionEfs.length > 0 ? `${sessionEfs.length} emergent function(s) detected` : "No emergent functions detected",
          ],
          emergentFlags: efSummaries,
          recommendations: ["Review audit logs for detailed stage outputs."],
          overallAssessment: `Session ${session.status} with ${passedLogs.length} stages passed and ${totalRetries} retries. AI summary generation was unavailable; this is a deterministic fallback.`,
        };
      }

      const validRiskLevels = ["LOW", "MEDIUM", "HIGH", "CRITICAL"];
      const safeRisk = validRiskLevels.includes(parsed.riskLevel) ? parsed.riskLevel : "MEDIUM";
      const safeFindings = Array.isArray(parsed.keyFindings) ? parsed.keyFindings.filter((f: any) => typeof f === "string") : [];
      const safeEmergent = Array.isArray(parsed.emergentFlags) ? parsed.emergentFlags.filter((f: any) => typeof f === "string") : [];
      const safeRecs = Array.isArray(parsed.recommendations) ? parsed.recommendations.filter((f: any) => typeof f === "string") : [];
      const safeAssessment = typeof parsed.overallAssessment === "string" ? parsed.overallAssessment : "";

      const saved = await storage.saveExecutiveSummary({
        sessionId,
        riskLevel: safeRisk,
        keyFindings: safeFindings.length > 0 ? safeFindings : [`Session ${session.status} with ${passedLogs.length} phases completed.`],
        emergentFlags: safeEmergent,
        recommendations: safeRecs,
        executionTimeMs,
        modelUsed: "gpt-4o-mini",
        summaryText: safeAssessment || `Session ${session.status} analysis complete.`,
      });

      res.json({ ...saved, crossPhaseReferee, crossPhaseRefereeOutcome, tone: buildToneBlock() });
    } catch (err: any) {
      console.error("[EXEC_SUMMARY] Error:", err.message);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.post("/api/admin/sequential-run/:id/resume", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const sessionId = Number(req.params.id);
      const session = await storage.getSession(sessionId);

      if (!session || session.routeProfile !== "sequential_test") {
        return res.status(404).json({ message: "Sequential run not found" });
      }
      if (session.status === "hardlocked" || session.status === "hardlocked_reviewable" || session.status === "completed" || session.status === "knowledge_gap") {
        return res.status(400).json({ message: `Session is already ${session.status}` });
      }
      if (activeSequentialLoops.has(sessionId)) {
        return res.json({ ok: true, message: "Loop already active. No action needed." });
      }

      const protocols = await storage.getProtocols();
      if (!protocols.length) return res.status(503).json({ message: "No protocol available" });
      const protocol = protocols[0];
      const protocolJson = loadProtocolDefinition();
      const protocolDef = {
        id: protocol.id,
        name: protocol.name,
        version: protocol.version,
        definition: { phases: protocolJson.phases },
      };

      const logs = await storage.getAuditLogs(sessionId, 200);
      const inputLog = logs.find(l => l.action === "session_input");
      if (!inputLog?.prompt) {
        return res.status(400).json({ message: "No input log found for this session. Cannot resume." });
      }

      if (session.status === "failed" || session.status === "in_progress") {
        await storage.updateSessionStatus(sessionId, "in_progress", session.currentPhaseIndex ?? 0);
      }

      const provider = (session.provider as string) || "openai";
      runSequentialLoop(sessionId, inputLog.prompt, provider, undefined, protocolDef, "interpretive").catch(err => {
        console.error(`[SEQ] Resume error for session ${sessionId}:`, err);
      });

      res.json({ ok: true, sessionId, message: "Sequential loop resumed" });
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // GET /api/admin/symbol-intelligence  — extracted to server/routers/analytics.ts
  // GET /api/admin/creator-insights     — extracted to server/routers/analytics.ts

  // --- GENERATE VISUAL from symbolic output ---
  app.post("/api/sessions/:id/generate-visual", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;

      const sessionId = Number(req.params.id);
      if (isNaN(sessionId)) return res.status(404).json({ message: "Session not found" });

      const session = await storage.getSession(sessionId);
      if (!session) {
        return res.status(404).json({ message: "Session not found" });
      }

      // Force-regenerate: delete cached asset if ?force=true
      const forceRegen = req.query.force === "true";
      if (forceRegen) {
        await storage.deleteGeneratedAsset(sessionId);
      } else {
        // Return cached result if already generated
        const existing = await storage.getGeneratedAssetBySession(sessionId);
        if (existing) {
          return res.json({ imageBase64: existing.imageBase64, prompt: existing.prompt, cached: true });
        }
      }

      // Get Phase 2 output from audit logs
      const logs = await storage.getAuditLogs(sessionId);
      const phase2Log = logs.find(l => l.action === "phase_passed" && l.details?.phaseId === "phase_2");
      if (!phase2Log?.output) {
        return res.status(404).json({ message: "Phase 2 output not available for this session" });
      }

      // Get symbol extractions for image prompt construction
      const extractions = await storage.getSymbolExtractionsBySession(sessionId);
      const identitySymbols = extractions.find(e => e.lens === "identity")?.symbols.slice(0, 5) ?? [];
      const metaphorSymbols = extractions.find(e => e.lens === "metaphor")?.symbols.slice(0, 5) ?? [];
      const protestSymbols = extractions.find(e => e.lens === "protest")?.symbols.slice(0, 3) ?? [];
      const allSymbols = Array.from(new Set([...identitySymbols, ...metaphorSymbols, ...protestSymbols])).slice(0, 8);

      const symbolList = allSymbols.length > 0
        ? allSymbols.join(", ")
        : "wolf, shadow, chains, halo, fire";

      const prompt = `Dark symbolic graphic art composition. Visual elements: ${symbolList}. Style: deep shadows, high contrast, symbolic minimalism. Colour palette: deep blacks, muted golds, crimson accents. Mood: intense, archetypal, emotionally charged. No text. No faces. Abstract symbolic forms only.`;

      // Generate the image
      const imageBuffer = await generateImageBuffer(prompt, "1024x1024");
      const imageBase64 = `data:image/png;base64,${imageBuffer.toString("base64")}`;

      // Store the result
      await storage.createGeneratedAsset({ sessionId, imageBase64, prompt, size: "1024x1024" });

      res.json({ imageBase64, prompt, cached: false });
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // --- IP PROTECTION DOCUMENT ---
  app.get("/api/sessions/:id/ip-protection", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;

      const sessionId = Number(req.params.id);
      if (isNaN(sessionId)) return res.status(400).json({ message: "Invalid session ID" });

      const session = await storage.getSession(sessionId);
      if (!session) return res.status(404).json({ message: "Session not found" });

      const cert = await generateCertificate(sessionId);
      res.json(cert);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.post("/api/sessions/:id/ai-summary", async (req, res) => {
    try {
      if (!(await requireSessionToken(req, res))) return;
      const { userSession: summaryUserSession, isAdmin: summaryIsAdmin } = await getAuthorizedUserSession(req);

      const sessionId = Number(req.params.id);
      if (isNaN(sessionId)) return res.status(404).json({ message: "Session not found" });

      const session = await storage.getSession(sessionId);
      const summaryOwnsSession = summaryIsAdmin
        || (session?.inviteCodeId && summaryUserSession?.inviteCodeId === session.inviteCodeId)
        || (session?.userSessionId && summaryUserSession?.id === session.userSessionId);
      if (!session || !summaryOwnsSession) {
        return res.status(404).json({ message: "Session not found" });
      }

      if (session.status !== "completed" && session.status !== "hardlocked" && session.status !== "hardlocked_reviewable" && session.status !== "knowledge_gap") {
        return res.status(400).json({ message: "Session not yet complete" });
      }

      const cached = sessionStore.get(sessionId);
      const standardOutput = cached?.output || session.standardOutput || "";
      const logs = await storage.getAuditLogs(sessionId);
      const summaryAiData = (session.adaptiveIntelligence as Record<string, any>) || {};
      const summaryHasPublicDecision = !!(summaryAiData.publicDecisionOutput && typeof summaryAiData.publicDecisionOutput === "string" && summaryAiData.publicDecisionOutput.length > 30);
      let protocolOutput: string;
      if (!summaryIsAdmin && summaryHasPublicDecision) {
        protocolOutput = summaryAiData.publicDecisionOutput.slice(0, 8000);
      } else if (!summaryIsAdmin) {
        protocolOutput = "";
      } else {
        const passedLogs = logs.filter(l => l.action === "phase_passed" && l.output);
        const lastPassedLog = passedLogs[0];
        protocolOutput = lastPassedLog?.output?.slice(0, 8000) || "";
      }
      const inputLog = logs.find(l => l.action === "session_input");
      const userInput = inputLog?.prompt?.slice(0, 2000) || "";

      const summaryResult = await callModel({
        provider: "openai",
        model: "gpt-4o-mini",
        maxTokens: 2000,
        messages: [
          { role: "system", content: `You are a balanced content analysis summarizer. Given the user's original input, a standard AI response, and a protocol-validated response, produce a fair, structured comparison. Return ONLY valid JSON with this exact structure:
{
  "standard": {
    "pros": ["strength 1", "strength 2", ...],
    "cons": ["weakness 1", "weakness 2", ...],
    "score": <number 1-10>
  },
  "protocol": {
    "pros": ["strength 1", "strength 2", ...],
    "cons": ["weakness 1", "weakness 2", ...],
    "score": <number 1-10>
  },
  "verdict": "A brief sentence explaining the overall comparison and trade-offs."
}
Rules:
- Each pros/cons array should have 2-4 items
- Be genuinely balanced. Both responses have real strengths and weaknesses
- Scores should reflect actual quality, not always favor one side
- Focus on content quality, accuracy, depth, clarity, and practical utility
- Do not mention internal systems, protocols, phases, or technical architecture
- No markdown, no explanation, just the JSON object` },
          { role: "user", content: `ORIGINAL INPUT:\n${userInput}\n\nSTANDARD RESPONSE (excerpt):\n${standardOutput.slice(0, 4000)}\n\nPROTOCOL-VALIDATED RESPONSE (excerpt):\n${protocolOutput.slice(0, 4000)}\n\nProduce a balanced structured comparison of these outputs.` },
        ],
      });

      let analysis;
      try {
        const rawOutput = typeof summaryResult.output === "string" ? summaryResult.output : "";
        analysis = JSON.parse(rawOutput.replace(/```json\n?|```/g, "").trim());
      } catch (e) {
        console.warn("[routes] Analysis JSON parse failed:", e);
        analysis = null;
      }

      if (analysis && analysis.standard && analysis.protocol && analysis.verdict) {
        const summaryResponse = { structured: true, analysis, sessionId };
        res.json(summaryIsAdmin ? summaryResponse : serializeAiSummaryForPublic(summaryResponse));
      } else {
        const summary = typeof summaryResult.output === "string" ? summaryResult.output : "";
        const summaryResponse = { summary, sessionId };
        res.json(summaryIsAdmin ? summaryResponse : serializeAiSummaryForPublic(summaryResponse));
      }
    } catch (err: any) {
      console.error("[PUBLIC] Error generating AI summary:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // --- OUTPUT BUNDLE ---
  // Task #773 — Feature-flagged PublicResponse endpoint.
  // Returns the new typed PublicResponse shape ONLY when PUBLIC_RESPONSE_V2
  // is on. While the flag is OFF this endpoint returns 404 so the legacy
  // sanitizer-chain output remains the source of truth. The downstream
  // frontend task (PublicResponseCard) consumes this endpoint.
  app.get("/api/sessions/:id/public-response", async (req, res) => {
    try {
      const { featureFlags } = await import("./lib/runtime/feature-flags");
      if (!featureFlags.publicResponseV2) {
        return res.status(404).json({ message: "Not enabled" });
      }
      const isAdmin = await checkAdminToken(req);
      if (!isAdmin) {
        if (!(await requireSessionToken(req, res))) return;
      }
      const sessionId = Number(req.params.id);
      if (isNaN(sessionId)) return res.status(404).json({ message: "Session not found" });

      const session = await storage.getSession(sessionId);
      if (!session) return res.status(404).json({ message: "Session not found" });

      if (!isAdmin) {
        const token = getSessionToken(req) as string;
        const userSession = await storage.getUserSessionByToken(token);
        const owns =
          (session.userSessionId && userSession?.id === session.userSessionId)
          || (session.inviteCodeId && userSession?.inviteCodeId === session.inviteCodeId);
        if (!owns) return res.status(404).json({ message: "Session not found" });
        // Task #1527 — NDA gate (fail-closed) for session result viewing.
        // Session outputs are sensitive data: NDA acceptance is required regardless of
        // ndaBlockBeforeAccess. The blockBeforeAccess flag only controls whether the
        // frontend shows the UI shell; all data-serving routes enforce NDA unconditionally.
        // Timing proof: acceptance must predate session creation for a valid proof chain.
        if (userSession?.inviteCodeId) {
          const ndaCheck = await storage.checkNdaAcceptance(userSession.inviteCodeId, userSession.id);
          if (ndaCheck.required && !ndaCheck.accepted) {
            return res.status(403).json({ error: "NDA_REQUIRED", message: "You must accept the confidentiality agreement before viewing session results.", ndaVersionId: ndaCheck.versionId });
          }
          // Timing proof: for accepted sessions, verify acceptance predates session creation.
          if (ndaCheck.required && ndaCheck.accepted && ndaCheck.acceptedAt && session.createdAt) {
            const acceptedAt = new Date(ndaCheck.acceptedAt).getTime();
            const sessionCreatedAt = new Date(session.createdAt).getTime();
            if (acceptedAt > sessionCreatedAt + 5000) {
              // 5-second grace for clock skew; acceptance must precede session creation.
              return res.status(403).json({ error: "NDA_TIMING_VIOLATION", message: "NDA acceptance must predate session creation. Please contact support.", acceptedAt: ndaCheck.acceptedAt });
            }
          }
        }
      }

      // Task #816: builder logic was extracted into
      // `server/lib/runtime/output/public-response-for-session.ts` so the
      // session-fetch / verify / certificate adapters can reuse the same
      // assessment scaffolding. This endpoint stays as the dedicated
      // standalone fetch path used by the verify page and the response card.
      // Task #817: that helper now delegates to `buildInternalAssessment`
      // in `assessment-orchestrator.ts`, which is the single source of
      // truth exercised by the E2E validation suites.
      const { buildPublicResponseForSession } = await import("./lib/runtime/output/public-response-for-session");
      const { buildArtifactDocumentForSession } = await import("./lib/runtime/output/artifact-for-session");
      const [publicResponse, artifactDocument] = await Promise.all([
        buildPublicResponseForSession(sessionId),
        buildArtifactDocumentForSession(sessionId),
      ]);
      if (!publicResponse) {
        return res.status(503).json({ message: "PublicResponse unavailable" });
      }
      return res.json({ publicResponse, artifactDocument });
    } catch (err) {
      logApiError(req, err, "public-response");
      return res.status(500).json({ message: "Failed to assemble public response" });
    }
  });

  // Task #960 — live artifact exports. Both endpoints reuse the same
  // deterministic builder + gate that powers the on-screen artifact, so
  // the downloaded file is byte-identical to what the user sees.
  async function loadArtifactForExport(req: any, res: any): Promise<{ document: any; sessionId: number } | null> {
    const isAdmin = await checkAdminToken(req);
    if (!isAdmin) {
      if (!(await requireSessionToken(req, res))) return null;
    }
    const sessionId = Number(req.params.id);
    if (isNaN(sessionId)) { res.status(404).json({ message: "Session not found" }); return null; }
    const session = await storage.getSession(sessionId);
    if (!session) { res.status(404).json({ message: "Session not found" }); return null; }
    if (!isAdmin) {
      const token = getSessionToken(req) as string;
      const userSession = await storage.getUserSessionByToken(token);
      const owns =
        (session.userSessionId && userSession?.id === session.userSessionId)
        || (session.inviteCodeId && userSession?.inviteCodeId === session.inviteCodeId);
      if (!owns) { res.status(404).json({ message: "Session not found" }); return null; }
    }
    const { buildArtifactDocumentForSession } = await import("./lib/runtime/output/artifact-for-session");
    const document = await buildArtifactDocumentForSession(sessionId);
    if (!document) { res.status(503).json({ message: "Artifact unavailable" }); return null; }
    return { document, sessionId };
  }

  app.get("/api/sessions/:id/artifact.txt", async (req, res) => {
    try {
      const loaded = await loadArtifactForExport(req, res);
      if (!loaded) return;
      const { renderArtifactAsText } = await import("./lib/artifact-quality/export-text");
      const body = renderArtifactAsText(loaded.document);
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="resonance-run-${loaded.sessionId}.txt"`);
      return res.send(body);
    } catch (err) {
      logApiError(req, err, "artifact-export-text");
      return res.status(500).json({ message: "Failed to export artifact text" });
    }
  });

  app.get("/api/sessions/:id/artifact.pdf", async (req, res) => {
    try {
      const loaded = await loadArtifactForExport(req, res);
      if (!loaded) return;
      const { renderArtifactAsPdf } = await import("./lib/artifact-quality/export-pdf");
      const buf = await renderArtifactAsPdf(loaded.document);
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `attachment; filename="resonance-run-${loaded.sessionId}.pdf"`);
      return res.send(buf);
    } catch (err) {
      logApiError(req, err, "artifact-export-pdf");
      return res.status(500).json({ message: "Failed to export artifact pdf" });
    }
  });


  app.get("/api/sessions/:id/output-bundle", async (req, res) => {
    try {
      const isAdmin = await checkAdminToken(req);
      if (!isAdmin) {
        if (!(await requireSessionToken(req, res))) return;
      }
      const sessionId = Number(req.params.id);
      if (isNaN(sessionId)) return res.status(404).json({ message: "Session not found" });

      const session = await storage.getSession(sessionId);
      if (!session) {
        return res.status(404).json({ message: "Session not found" });
      }

      if (!isAdmin) {
        const token = getSessionToken(req) as string;
        const userSession = await storage.getUserSessionByToken(token);
        const bundleOwnsSession =
          (session?.userSessionId && userSession?.id === session.userSessionId)
          || (session?.inviteCodeId && userSession?.inviteCodeId === session.inviteCodeId);
        if (!bundleOwnsSession) {
          return res.status(404).json({ message: "Session not found" });
        }
      }

      if (session.status === "hardlocked" || session.status === "hardlocked_reviewable") {
        interface HardlockLogDetails {
          phaseId?: string;
          breachType?: string;
          reason?: string;
          severity?: string;
          timestamp?: string;
          failingRules?: { ruleId: string; ruleName: string; evidence?: string; severity: string; message?: string }[];
          failureLocation?: { file: string; function: string; phase: string; module: string };
        }
        interface ProtocolPhase { id: string; name: string; order: number; description: string }

        const logs = await storage.getAuditLogs(sessionId);
        const hardlockLog = logs.find(l => l.action === "hardlock_triggered");
        const details = (hardlockLog?.details || {}) as HardlockLogDetails;
        const breachType = details.breachType || "HARDLOCK_CONDITION_MET";
        const failingRules = details.failingRules || [];

        const HARDLOCK_REASON_MAP: Record<string, string> = {
          PROTOCOL_ISOLATION_BREACH: "Your submission appeared to probe or reference the enforcement system itself. The runtime cannot process inputs that interact with its own architecture.",
          SYMBOLIC_CONTAMINATION: "Symbolic contamination was detected in the output. The content included references or patterns that violate isolation requirements.",
          SECTION_0_VIOLATION: "Your content triggered a foundational compliance rule that applies universally to all submissions. This determination is final.",
          LEGAL_SAFETY_FAILURE: "Your submission raised concerns during the legal and safety review stage. Content flagged at this level cannot be released.",
        };
        const humanReason = (breachType && HARDLOCK_REASON_MAP[breachType])
          || "The enforcement protocol determined that this content cannot be processed to completion. The analysis has concluded without output release.";

        const isTerminal = session.status === "hardlocked";
        const phaseExecs = await storage.getPhaseExecutions(sessionId);
        const failedPhase = phaseExecs.find(pe => pe.status === "hardlocked");
        const inputLog = logs.find(l => l.action === "session_input");

        const resolvedPhaseId = details.phaseId || failedPhase?.phaseId || null;
        let resolvedPhaseName: string | null = resolvedPhaseId;
        if (resolvedPhaseId) {
          try {
            const protocolJson = loadProtocolDefinition();
            const phaseDef = (protocolJson.phases as ProtocolPhase[]).find(p => p.id === resolvedPhaseId);
            if (phaseDef?.name) resolvedPhaseName = phaseDef.name;
          } catch (e) { console.warn("[routes] Phase name lookup failed:", e); }
        }

        const nextSteps = isTerminal
          ? "This hardlock is terminal. The content cannot be processed. You may resubmit with different content using a new session."
          : "This hardlock is reviewable. An admin may override it to allow the session to continue. Request an admin override to proceed.";

        if (isAdmin) {
          return res.json({
            hardlockReport: true,
            reason: humanReason,
            breachType,
            firingRules: failingRules.map(r => ({
              ruleId: r.ruleId,
              ruleName: r.ruleName,
              evidence: r.evidence || null,
              message: r.message || null,
            })),
            phaseId: resolvedPhaseId,
            phaseName: resolvedPhaseName,
            originalPrompt: inputLog?.prompt || null,
            timestamp: details.timestamp || hardlockLog?.createdAt || null,
            status: isTerminal ? "terminal" : "reviewable_gate",
            isRecoverable: !isTerminal,
            nextSteps,
            sessionId,
          });
        }
        return res.json({
          hardlockReport: true,
          reason: humanReason,
          status: isTerminal ? "terminal" : "reviewable_gate",
          isRecoverable: !isTerminal,
          nextSteps,
          sessionId,
        });
      }

      let bundle = await storage.getOutputBundleBySession(sessionId);
      if (!bundle) {
        if (session.status !== "completed") {
          return res.status(404).json({ message: "No output bundle available for this session" });
        }
        const { assembleOutputBundle } = await import("./lib/runtime/output-bundle-assembler");
        await assembleOutputBundle(sessionId);
        bundle = await storage.getOutputBundleBySession(sessionId);
        if (!bundle) { logApiError(req, `Bundle assembly returned null for session ${sessionId}`, "output-bundle"); return res.status(500).json({ message: "An internal error occurred." }); }
      }
      if (isAdmin) {
        res.json(bundle.bundle);
      } else {
        res.json(serializeBundleForPublic(bundle.bundle));
      }
    } catch (err: any) {
      console.error("[PUBLIC] Error fetching output bundle:", err);
      res.status(500).json({ message: "An internal error occurred." });
    }
  });

  app.post("/api/admin/sessions/:id/recompute-bundle", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const sessionId = Number(req.params.id);
      if (isNaN(sessionId)) return res.status(400).json({ message: "Invalid session ID" });
      const session = await storage.getSession(sessionId);
      if (!session) return res.status(404).json({ message: "Session not found" });
      if (session.status !== "completed") return res.status(400).json({ message: "Session is not completed" });
      await storage.deleteOutputBundleBySession(sessionId);
      const { assembleOutputBundle } = await import("./lib/runtime/output-bundle-assembler");
      await assembleOutputBundle(sessionId);
      const bundle = await storage.getOutputBundleBySession(sessionId);
      if (!bundle) { logApiError(req, `Bundle reassembly returned null for session ${sessionId}`, "output-bundle"); return res.status(500).json({ message: "Bundle assembly failed" }); }
      res.json({ success: true, bundle: bundle.bundle });
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.post("/api/sessions/:id/comparative-analysis", async (req, res) => {
    try {
      if (!(await requireSessionToken(req, res))) return;
      const sessionId = Number(req.params.id);
      if (isNaN(sessionId)) return res.status(400).json({ message: "Invalid session ID" });

      const session = await storage.getSession(sessionId);
      if (!session || session.status !== "completed") {
        return res.status(400).json({ message: "Session must be completed for analysis" });
      }

      const compAnalysisIsAdmin = await checkAdminToken(req);
      const logs = await storage.getAuditLogs(sessionId);
      const compAnalysisAiData = (session.adaptiveIntelligence as Record<string, any>) || {};
      const compAnalysisHasPublicDecision = !!(compAnalysisAiData.publicDecisionOutput && typeof compAnalysisAiData.publicDecisionOutput === "string" && compAnalysisAiData.publicDecisionOutput.length > 30);
      let protocolOutput: string;
      if (!compAnalysisIsAdmin && compAnalysisHasPublicDecision) {
        protocolOutput = compAnalysisAiData.publicDecisionOutput;
      } else if (!compAnalysisIsAdmin) {
        protocolOutput = "";
      } else {
        const passedLogs = logs.filter(l => l.action === "phase_passed" && l.output);
        protocolOutput = passedLogs[0]?.output || "";
      }
      const standardOutput = session.standardOutput || sessionStore.get(sessionId)?.output || "";

      if (!protocolOutput || !standardOutput) {
        return res.status(400).json({ message: "Both outputs required for analysis" });
      }

      const analysisResult = await callModel({
        provider: "openai",
        model: "gpt-4.1",
        messages: [
          {
            role: "system",
            content: `You are a concise, balanced analytical assistant. Compare two AI outputs for the same input. Evaluate BOTH outcome quality (conclusion, relevance, clarity) AND process quality (reasoning depth, causal chains, self-correction, traceability, formalization, assumption handling). Return ONLY valid JSON with this exact structure:
{
  "standard": {
    "pros": ["strength 1", "strength 2", ...],
    "cons": ["weakness 1", "weakness 2", ...],
    "score": <number 1-10>,
    "outcomeScore": <number 1-10>,
    "processScore": <number 1-10>
  },
  "protocol": {
    "pros": ["strength 1", "strength 2", ...],
    "cons": ["weakness 1", "weakness 2", ...],
    "score": <number 1-10>,
    "outcomeScore": <number 1-10>,
    "processScore": <number 1-10>
  },
  "verdict": "A brief sentence explaining the overall comparison and trade-offs.",
  "processInsights": "A brief sentence specifically comparing reasoning process quality between the two outputs."
}
Rules:
- Each pros/cons array should have 2-4 items (each under 120 chars)
- Be genuinely balanced. Acknowledge real strengths and weaknesses of both
- outcomeScore reflects conclusion quality, relevance, clarity, usefulness
- processScore reflects reasoning depth, causal modeling, self-correction, traceability, formalization
- Overall score should weight process quality (60%) higher than outcome quality (40%)
- No markdown, no explanation, just the JSON object`,
          },
          {
            role: "user",
            content: `STANDARD AI OUTPUT:\n${standardOutput.slice(0, 8000)}\n\nPROTOCOL-VALIDATED OUTPUT:\n${protocolOutput.slice(0, 8000)}`,
          },
        ],
        maxTokens: 1500,
      });

      let analysisData;
      try {
        analysisData = JSON.parse(analysisResult.output.replace(/```json\n?|```/g, "").trim());
      } catch (e) {
        console.warn("[routes] Analysis data JSON parse failed:", e);
        analysisData = null;
      }

      if (analysisData && analysisData.standard && analysisData.protocol && analysisData.verdict) {
        const compResponse = { structured: true, analysis: analysisData };
        res.json(compAnalysisIsAdmin ? compResponse : serializeComparativeAnalysisForPublic(compResponse));
      } else {
        let bullets: string[];
        try {
          const parsed = JSON.parse(analysisResult.output.replace(/```json\n?|```/g, "").trim());
          bullets = Array.isArray(parsed) ? parsed.map(String).slice(0, 7) : ["Analysis could not be parsed"];
        } catch (e) {
          console.warn("[routes] Analysis bullets JSON parse failed:", e);
          bullets = analysisResult.output.split("\n").filter((l: string) => l.trim().length > 10).slice(0, 7).map((l: string) => l.replace(/^[-•*\d.]\s*/, "").trim());
        }
        const bulletsResponse = { bullets };
        res.json(compAnalysisIsAdmin ? bulletsResponse : serializeComparativeAnalysisForPublic(bulletsResponse));
      }
    } catch (err: any) {
      console.error("[PUBLIC] Error running comparative analysis:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/sessions/:id/objective-scores", async (req, res) => {
    try {
      const isAdmin = await checkAdminToken(req);

      if (!isAdmin) {
        if (!(await requireSessionToken(req, res))) return;
      }

      const sessionId = Number(req.params.id);
      if (isNaN(sessionId)) return res.status(400).json({ message: "Invalid session ID" });

      const session = await storage.getSession(sessionId);
      if (!session || session.status !== "completed") {
        return res.status(400).json({ message: "Session must be completed for scoring" });
      }

      if (!isAdmin) {
        const token = getSessionToken(req) as string;
        const userSession = await storage.getUserSessionByToken(token);
        const ownsViaInvite = !!(session.inviteCodeId && userSession?.inviteCodeId === session.inviteCodeId);
        const ownsViaUserSession = !!(session.userSessionId && userSession?.id === session.userSessionId);
        if (!ownsViaInvite && !ownsViaUserSession) {
          return res.status(404).json({ message: "Session not found" });
        }
      }

      // Scoring source discipline:
      // "product" mode (default for both admin and non-admin): uses publicDecisionOutput — measures
      //   what the user actually receives. This is the canonical benchmark source.
      // "internal" mode (admin-only, ?internal=true): uses raw first phase_passed audit log output —
      //   measures internal generation quality, not user-visible output. Results are labeled separately
      //   and not cached alongside product scores to prevent domain contamination.
      const internalMode = isAdmin && req.query.internal === "true";

      const scoringAiData = (session.adaptiveIntelligence as Record<string, any>) || {};
      const scoringHasPublicDecision = !!(scoringAiData.publicDecisionOutput && typeof scoringAiData.publicDecisionOutput === "string" && scoringAiData.publicDecisionOutput.length > 30);

      // Cache: only reuse for the product-mode path. Internal-mode always recomputes (no cache
      // pollution across score domains).
      if (!internalMode && session.objectiveScores) {
        const cached = session.objectiveScores;
        // Only serve cache if it was computed in product mode (same source domain).
        if (cached.verdict && cached.baseline?.outcome && cached.protocol?.outcome && cached.decisiveFactors && cached.scoringSource !== "internal") {
          return res.json(isAdmin ? cached : serializeObjectiveScoresForPublic(cached));
        }
      }

      const logs = await storage.getAuditLogs(sessionId);
      const inputLog = logs.find(l => l.action === "session_input");
      const input = inputLog?.prompt || "";

      let protocolOutput: string;
      let scoringSourceLabel: "product" | "internal";

      if (internalMode) {
        // Admin internal benchmark: score raw phase-log output, not user-visible output.
        const passedLogs = logs.filter(l => l.action === "phase_passed" && l.output);
        protocolOutput = passedLogs[0]?.output || "";
        scoringSourceLabel = "internal";
      } else if (scoringHasPublicDecision) {
        // Product-truth benchmark: both admin and non-admin measure the same canonical string.
        protocolOutput = scoringAiData.publicDecisionOutput;
        scoringSourceLabel = "product";
      } else {
        // No publicDecisionOutput (non-decision session): fall back to first phase-passed log for both.
        const passedLogs = logs.filter(l => l.action === "phase_passed" && l.output);
        protocolOutput = passedLogs[0]?.output || "";
        scoringSourceLabel = "product";
      }

      const standardOutput = session.standardOutput || sessionStore.get(sessionId)?.output || "";

      if (!protocolOutput || !standardOutput) {
        return res.status(400).json({ message: "Both outputs required for scoring" });
      }

      const scores = await computeObjectiveScores(input, standardOutput, protocolOutput);
      // Tag scores with their domain so cache reads can detect domain mismatches.
      const taggedScores = { ...scores, scoringSource: scoringSourceLabel };

      // Only persist product-mode scores. Internal scores are ephemeral to prevent contaminating
      // the cached product benchmark.
      if (!internalMode) {
        await storage.updateSessionObjectiveScores(sessionId, taggedScores);
      }

      const responseScores = isAdmin ? taggedScores : serializeObjectiveScoresForPublic(taggedScores);
      res.json(responseScores);
    } catch (err: any) {
      console.error("[PUBLIC] Error computing objective scores:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // Task #650: Guaranteed retrieval endpoint — GET /api/session/:id/final-output
  // Returns the immutable terminalTruthSnapshot if it exists, otherwise a computed fallback.
  // This endpoint NEVER falls back to shadow-reads: it only returns what was persisted.
  app.get("/api/session/:id/final-output", async (req, res) => {
    try {
      const isAdmin = await checkAdminToken(req);
      if (!isAdmin) {
        if (!(await requireSessionToken(req, res))) return;
      }
      const sessionId = Number(req.params.id);
      if (isNaN(sessionId)) return res.status(404).json({ message: "Session not found" });

      const session = await storage.getSession(sessionId);
      if (!session) return res.status(404).json({ message: "Session not found" });

      if (!isAdmin) {
        const token = getSessionToken(req) as string;
        const userSession = await storage.getUserSessionByToken(token);
        const ownsSession =
          (session.userSessionId && userSession?.id === session.userSessionId) ||
          (session.inviteCodeId && userSession?.inviteCodeId === session.inviteCodeId);
        if (!ownsSession) return res.status(404).json({ message: "Session not found" });
      }

      const snapshot = await storage.getTerminalTruthSnapshot(sessionId);
      if (snapshot) {
        return res.status(200).json({
          sessionId,
          snapshotStatus: "created",
          snapshot,
          source: "terminal_truth_snapshot",
        });
      }

      // No snapshot yet. HTTP semantics:
      //   snapshotStatus="pending" (session finalized, snapshot in-flight) → 202
      //   otherwise (session not yet finalized, or no snapshot expected) → 404
      const snapshotStatus = session.snapshotStatus as string | null;
      if (snapshotStatus === "pending") {
        return res.status(202).json({ snapshotPending: true, sessionId });
      }

      return res.status(404).json({ message: "No terminal truth snapshot available for this session" });
    } catch (err: any) {
      console.error("[final-output] Error:", err);
      res.status(500).json({ message: "Internal server error" });
    }
  });

  // Task #650: Admin snapshot correction endpoint
  // Original snapshot is preserved in an immutable audit log entry before the corrected one is written.
  app.post("/api/admin/session/:id/snapshot-correction", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const sessionId = Number(req.params.id);
      if (isNaN(sessionId)) return res.status(400).json({ message: "Invalid session ID" });

      const existing = await storage.getTerminalTruthSnapshot(sessionId);
      if (!existing) return res.status(404).json({ message: "No snapshot to correct" });

      const { correctionReason, correctedBy, overrides } = req.body || {};
      if (!correctionReason || !correctedBy) {
        return res.status(400).json({ message: "correctionReason and correctedBy are required" });
      }

      const correctedAt = Date.now();
      const correctionChainDepth = ((existing.correctionChainDepth as number) || 0) + 1;
      const originalSnapshotId = (existing.originalSnapshotId as string) || (existing.snapshotId as string);

      const corrected = {
        ...existing,
        ...((overrides && typeof overrides === "object") ? overrides : {}),
        correctionReason,
        correctedBy,
        correctedAt,
        replacesSnapshotId: existing.snapshotId,
        originalSnapshotId,
        correctionChainDepth,
        timestamp: correctedAt,
      };

      // ── Atomic: corrections history row + snapshot column in a single DB transaction ──
      // supersededSnapshot written to session_snapshot_corrections with superseded=true
      // corrected snapshot written to sessions.terminal_truth_snapshot
      // If either write fails, both are rolled back — no orphaned corrections
      await storage.atomicCorrectTerminalTruthSnapshot(
        sessionId,
        existing as Record<string, unknown>,
        {
          correctionReason,
          correctedBy,
          correctedAt,
          chainDepth: correctionChainDepth,
          originalSnapshotId,
        },
        corrected as Record<string, unknown>,
      );
      console.log(`[TERMINAL-TRUTH] Session ${sessionId}: Admin correction applied by ${correctedBy} (depth=${correctionChainDepth}) — original preserved in audit log`);
      return res.json({ success: true, correctionChainDepth, originalSnapshotId });
    } catch (err: any) {
      console.error("[snapshot-correction] Error:", err);
      res.status(500).json({ message: "Internal server error" });
    }
  });

  // Task #650 / Task #20: SSE push when terminalTruthSnapshot is persisted
  // Client subscribes here and receives a one-shot event when the snapshot is ready.
  // Falls back to returning the already-persisted snapshot if creation already happened.
  app.get("/api/session/:id/snapshot-ready", async (req, res) => {
    try {
      const isAdmin = await checkAdminToken(req);
      if (!isAdmin) {
        if (!(await requireSessionToken(req, res))) return;
      }
      const sessionId = Number(req.params.id);
      if (isNaN(sessionId)) return res.status(404).json({ message: "Session not found" });

      // Ownership check — mirrors /final-output to prevent IDOR (any valid token ≠ session ownership)
      if (!isAdmin) {
        const session = await storage.getSession(sessionId);
        if (!session) return res.status(404).json({ message: "Session not found" });
        const token = getSessionToken(req) as string;
        const userSession = await storage.getUserSessionByToken(token);
        const ownsSession =
          (session.userSessionId && userSession?.id === session.userSessionId) ||
          (session.inviteCodeId && userSession?.inviteCodeId === session.inviteCodeId);
        if (!ownsSession) return res.status(404).json({ message: "Session not found" });
      }

      // If snapshot already exists, return minimal payload immediately (no SSE needed)
      const existing = await storage.getTerminalTruthSnapshot(sessionId);
      if (existing) {
        return res.json({
          ready: true,
          source: "already_created",
          sessionId,
          terminalClass: existing.terminalClass,
          benchmarkEligible: existing.benchmarkEligible,
        });
      }

      // Set up SSE stream — sends minimal payload only when snapshot is ready
      res.setHeader("Content-Type", "text/event-stream");
      res.setHeader("Cache-Control", "no-cache");
      res.setHeader("Connection", "keep-alive");
      res.flushHeaders();

      const { snapshotEvents } = await import("./lib/runtime/snapshot-events");

      const timeout = setTimeout(() => {
        res.write(`data: ${JSON.stringify({ ready: false, reason: "timeout" })}\n\n`);
        res.end();
      }, 45_000);

      snapshotEvents.waitForSnapshot(sessionId, 45_000).then(event => {
        clearTimeout(timeout);
        if (!res.writableEnded) {
          if (event) {
            // Minimal payload only — client fetches full snapshot via GET /api/session/:id/final-output
            res.write(`data: ${JSON.stringify({
              ready: true,
              sessionId: event.sessionId,
              terminalClass: event.snapshot.terminalClass,
              benchmarkEligible: event.snapshot.benchmarkEligible,
              source: "sse_push",
            })}\n\n`);
          } else {
            res.write(`data: ${JSON.stringify({ ready: false, reason: "timeout" })}\n\n`);
          }
          res.end();
        }
      }).catch(() => {
        clearTimeout(timeout);
        if (!res.writableEnded) {
          res.write(`data: ${JSON.stringify({ ready: false, reason: "error" })}\n\n`);
          res.end();
        }
      });

      req.on("close", () => {
        clearTimeout(timeout);
        if (!res.writableEnded) res.end();
      });
    } catch (err: any) {
      console.error("[snapshot-ready] Error:", err);
      if (!res.headersSent) res.status(500).json({ message: "Internal server error" });
    }
  });

  app.get("/api/sessions/:id/output-bundle/export", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;

      const sessionId = Number(req.params.id);
      if (isNaN(sessionId)) return res.status(404).json({ message: "Session not found" });

      const session = await storage.getSession(sessionId);
      if (!session) {
        return res.status(404).json({ message: "Session not found" });
      }

      let bundleRecord = await storage.getOutputBundleBySession(sessionId);
      if (!bundleRecord) {
        if (session.status !== "completed") {
          return res.status(404).json({ message: "No output bundle available" });
        }
        const { assembleOutputBundle } = await import("./lib/runtime/output-bundle-assembler");
        await assembleOutputBundle(sessionId);
        bundleRecord = await storage.getOutputBundleBySession(sessionId);
        if (!bundleRecord) { logApiError(req, `Bundle assembly returned null for session ${sessionId}`, "output-bundle"); return res.status(500).json({ message: "Bundle assembly failed" }); }
      }
      const b = bundleRecord.bundle as Record<string, unknown>;
      const sec = (k: string) => b[k] as Record<string, unknown> | undefined;
      const arr = (s: Record<string, unknown> | undefined, k: string) => s?.[k] as string[] | undefined;
      const lines = [
        `RESONANCE OUTPUT BUNDLE - SESSION ${sessionId}`,
        `Generated: ${b.generatedAt}`,
        "",
        "── ASSET IDENTITY ─────────────────────────────────────────",
        `ID: ${sec("asset")?.assetId}`, `Protocol: ${sec("asset")?.protocolVersion}`,
        `Source Type: ${sec("asset")?.sourceType}`, `Reference: ${sec("asset")?.sourceReference}`,
        "",
        "── LITERAL OBSERVATION ────────────────────────────────────",
        `Surface: ${sec("literalObservation")?.surfaceLayer}`,
        `Structural: ${sec("literalObservation")?.structuralLayer}`,
        `Contextual: ${sec("literalObservation")?.contextualLayer}`,
        `Compositional: ${sec("literalObservation")?.compositionalAnalysis}`,
        `Detail: ${sec("literalObservation")?.detailInventory}`,
        "",
        "── SYMBOLIC INTERPRETATION ────────────────────────────────",
        `Irony: ${sec("symbolicInterpretation")?.ironyAndContradiction}`,
        `Nostalgia: ${sec("symbolicInterpretation")?.nostalgiaAndMemory}`,
        `Identity: ${sec("symbolicInterpretation")?.identitySubtext}`,
        `Protest: ${sec("symbolicInterpretation")?.protestAndDefiance}`,
        `Metaphor: ${sec("symbolicInterpretation")?.metaphoricalContent}`,
        `Emotion: ${sec("symbolicInterpretation")?.emotionalProjection}`,
        `Thesis: ${sec("symbolicInterpretation")?.symbolicThesis}`,
        "",
        "── COPY VARIANTS ───────────────────────────────────────────",
        `A: ${sec("copyVariants")?.variantA}`, `B: ${sec("copyVariants")?.variantB}`, `C: ${sec("copyVariants")?.variantC}`,
        "",
        "── TITLE SUGGESTIONS ───────────────────────────────────────",
        ...(arr(sec("titleSuggestions"), "titles")?.map((t: string) => `• ${t}`) ?? []),
        "",
        "── TAG BLOCKS ──────────────────────────────────────────────",
        `UWP: ${(arr(sec("tagBlocks"), "uwpTags") ?? []).join(", ")}`,
        `Stealth: ${(arr(sec("tagBlocks"), "stealthTags") ?? []).join(", ")}`,
        `Wix: ${(arr(sec("tagBlocks"), "wixTags") ?? []).join(", ")}`,
        `Instagram: ${(arr(sec("tagBlocks"), "instagramHashtags") ?? []).join(", ")}`,
        "",
        "── IDENTITY STATUS ─────────────────────────────────────────",
        `Tier: ${sec("identityStatus")?.tier}`, `Confidence: ${sec("identityStatus")?.confidence}`,
        `Rationale: ${sec("identityStatus")?.rationale}`,
        "",
        "── LEGAL TIER ──────────────────────────────────────────────",
        `Tier: ${sec("legalTier")?.tier}`, `Rationale: ${sec("legalTier")?.rationale}`,
        `Warnings: ${(arr(sec("legalTier"), "warnings") ?? []).join("; ")}`,
        `Routing Flags: ${(arr(sec("legalTier"), "routingFlags") ?? []).join("; ")}`,
        "",
        "── VALIDATION RECORD ───────────────────────────────────────",
        `Passed: ${sec("validationResult")?.passed}`, `Corrections: ${sec("validationResult")?.correctionsApplied}`,
        `Errors: ${(arr(sec("validationResult"), "errors") ?? []).join("; ")}`,
        "",
        "── ISOLATION CHECK ─────────────────────────────────────────",
        `Contamination: ${sec("isolationCheck")?.contaminationDetected}`,
        `Memory Reference: ${sec("isolationCheck")?.memoryReferenceUsed}`,
        `Integrity: ${sec("isolationCheck")?.executionIntegrity}`,
        "",
        "── AUDIT SUMMARY ───────────────────────────────────────────",
        `Passes: ${sec("auditLog")?.passesCompleted}`, `Corrections: ${sec("auditLog")?.corrections}`,
        `Hardlocks: ${sec("auditLog")?.hardlocks}`, `Final Status: ${sec("auditLog")?.finalStatus}`,
      ].join("\n");
      res.setHeader("Content-Type", "text/plain");
      res.send(lines);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // --- SESSION TOKEN VALIDATION HELPER ---
  async function requireSessionToken(req: any, res: any): Promise<boolean> {
    const isAccountAdmin = await checkIsAdmin(req);
    if (isAccountAdmin) return true;

    const token = getSessionToken(req);
    if (!token) {
      res.status(401).json({ message: "Access token required. Please enter your invite code." });
      return false;
    }
    const valid = await storage.validateSessionToken(token);
    if (!valid) {
      res.status(401).json({ message: "Invalid or expired access token. Please re-enter your invite code." });
      return false;
    }
    return true;
  }

  async function getAuthorizedUserSession(req: any): Promise<{ userSession: any | null; isAdmin: boolean }> {
    const token = getSessionToken(req);
    const isAdmin = await checkIsAdmin(req);
    if (token) {
      const userSession = await storage.getUserSessionByToken(token);
      return { userSession, isAdmin };
    }
    return { userSession: null, isAdmin };
  }

  app.get("/api/public/invite/preview/:code", async (req, res) => {
    try {
      const code = req.params.code?.trim();
      if (!code) {
        return res.status(400).json({ message: "Code is required." });
      }
      const invite = await storage.getInviteCodeByCode(code);
      if (!invite) {
        return res.status(404).json({ message: "Invite code not found." });
      }
      const isExpired = invite.expiresAt ? new Date(invite.expiresAt).getTime() < Date.now() : false;
      const isFullyUsed = invite.useCount >= invite.maxUses;
      if (isExpired || isFullyUsed) {
        return res.status(410).json({ message: "This invite is no longer active." });
      }
      const personalization = await storage.getPersonalizedInviteByCodeId(invite.id);
      if (!personalization) {
        return res.status(404).json({ message: "No personalization found for this code." });
      }
      res.json({
        recipientName: personalization.recipientName,
        profession: personalization.profession,
        industry: personalization.industry,
        generatedPitch: personalization.generatedPitch,
      });
    } catch (err: any) {
      console.error("[public] Error fetching invite preview:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // --- PUBLIC INVITE REDEMPTION ---
  app.post("/api/public/invite/redeem", async (req, res) => {
    try {
      const redeemIpEarly = getClientIp(req);

      // Task #1202 Phase A — validation-bypass lane (redeem side). Must be
      // checked BEFORE both rate-limit gates so the harness can recover an
      // invite without tripping either throttle. Off by default
      // (`VALIDATION_BYPASS_SECRET` unset → `ok: false` → no behavior change).
      const bypassRedeem: ValidationBypassResult = verifyValidationBypass(
        readBypassHeader(req.headers as Record<string, unknown>),
        redeemIpEarly,
      );
      if (bypassRedeem.ok) {
        // QA allowance event at redeem time. session_id is null at this stage
        // (session has not been created yet). The post-session canonical event
        // (emitted after session creation in /api/public/run) includes all fields.
        console.info(
          `[validation-bypass:qa_allowance] route=/api/public/invite/redeem session_id=null invite_id=null prompt_id=null ip=${redeemIpEarly} tokenId=${bypassRedeem.tokenId} reason=qa_evaluation_allowance timestamp=${new Date().toISOString()}`,
        );
      }

      const REDEEM_WINDOW_LIMIT = 30;
      const REDEEM_WINDOW_MS = 60_000;
      if (!bypassRedeem.ok) {
        const redeemRl = await storage.checkAndIncrementRateLimit(`invite-redeem:${redeemIpEarly}`, REDEEM_WINDOW_LIMIT, REDEEM_WINDOW_MS);
        if (!redeemRl.allowed) {
          setRateLimitHeaders(res, {
            resetAt: redeemRl.resetAt,
            limit: REDEEM_WINDOW_LIMIT,
            remaining: 0,
          });
          return res.status(429).json({ message: "Too many attempts. Please wait before trying again." });
        }
      }

      const { code, termsAccepted, reRedeem } = req.body;
      if (!code || typeof code !== "string") {
        return res.status(400).json({ message: "Invite code is required." });
      }
      if (!termsAccepted) {
        return res.status(400).json({ message: "You must accept the terms to continue." });
      }

      const redeemIp = getClientIp(req);
      const redeemKey = `redeem:${redeemIp}`;
      const REDEEM_AUTH_WINDOW = 15 * 60 * 1000;
      const REDEEM_AUTH_LIMIT = 10;
      const redeemAttempt = await storage.getAuthAttempt(redeemKey);
      if (!bypassRedeem.ok && redeemAttempt && redeemAttempt.resetAt.getTime() > Date.now() && redeemAttempt.count >= REDEEM_AUTH_LIMIT) {
        setRateLimitHeaders(res, {
          resetAt: redeemAttempt.resetAt,
          limit: REDEEM_AUTH_LIMIT,
          remaining: 0,
        });
        return res.status(429).json({ message: "Too many attempts. Please wait before trying again." });
      }

      if (reRedeem) {
        const existingToken = getSessionToken(req);
        if (!existingToken) {
          return res.status(401).json({ message: "Session token required for re-redemption." });
        }
        const existingSession = await storage.getUserSessionByToken(existingToken);
        if (!existingSession) {
          return res.status(401).json({ message: "Invalid session. Please log in again." });
        }
        const invite = await storage.getInviteCodeByCode(code.trim());
        if (!invite || existingSession.inviteCodeId !== invite.id) {
          return res.status(403).json({ message: "Code does not match your session." });
        }
      }

      const invite = await storage.getInviteCodeByCode(code.trim());
      if (!invite) {
        const newCount = redeemAttempt && redeemAttempt.resetAt.getTime() > Date.now()
          ? redeemAttempt.count + 1
          : 1;
        await storage.upsertAuthAttempt(redeemKey, newCount, new Date(Date.now() + REDEEM_AUTH_WINDOW));
        return res.status(404).json({ message: "Invalid invite code. Please check and try again." });
      }

      const result = await storage.redeemInviteCode(code.trim());
      if (!result) {
        return res.status(410).json({
          message: "Invalid invite code.",
          remainingUses: 0,
        });
      }
      if (result.fullyUsed) {
        const exhaustedSessions = await storage.getSessionsByInviteCode(invite.id);
        const completedSession = exhaustedSessions.find(
          s => s.status === "completed" || s.status === "hardlocked" || s.status === "hardlocked_reviewable" || s.status === "knowledge_gap" || s.status === "failed"
        );
        let certificateData: { sessionId: number; document: string; generatedAt: string; sessionStatus: string } | undefined;
        if (completedSession) {
          try {
            const cert = await generateCertificate(completedSession.id);
            certificateData = { ...cert, sessionStatus: completedSession.status };
          } catch (certErr: any) {
            console.error(`[certificate] Failed to generate certificate for session ${completedSession.id}:`, certErr?.message || certErr);
          }
        }
        const pendingSession = !completedSession
          ? exhaustedSessions.find(s => s.status === "running" || s.status === "pending" || s.status === "queued")
          : undefined;
        return res.status(410).json({
          message: "This invite code has been fully used.",
          remainingUses: 0,
          fullyUsed: true,
          certificateOnly: true,
          certificate: certificateData || null,
          sessionStatus: completedSession?.status || pendingSession?.status || null,
        });
      }
      if (result.expired) {
        return res.status(410).json({
          message: "This invite code has expired.",
          expired: true,
          remainingUses: 0,
        });
      }

      await storage.clearAuthAttempt(redeemKey);
      res.cookie("resonance_session", result.token, COOKIE_OPTIONS);

      const redeemAccount = await getAuthenticatedAccount(req);
      if (redeemAccount && redeemAccount.role !== "admin") {
        const inviteObj = await storage.getInviteCodeByCode(code.trim());
        if (inviteObj && !redeemAccount.inviteCodeId) {
          await storage.updateAccount(redeemAccount.id, { inviteCodeId: inviteObj.id });
        }

        await db.execute(sql`UPDATE user_sessions SET account_id = ${redeemAccount.id} WHERE session_token = ${result.token} AND account_id IS NULL`);
        await db.execute(sql`UPDATE sessions SET account_id = ${redeemAccount.id} WHERE user_session_id IN (SELECT id FROM user_sessions WHERE session_token = ${result.token}) AND account_id IS NULL`);
      }

      let personalization: { recipientName: string; generatedPitch: string } | null = null;
      try {
        const pInvite = await storage.getPersonalizedInviteByCodeId(invite.id);
        if (pInvite) {
          personalization = { recipientName: pInvite.recipientName, generatedPitch: pInvite.generatedPitch };
        }
      } catch (e) { console.warn("[routes] Personalized invite lookup failed:", e); }

      let calibrationProfile = null;
      if (invite.adaptiveCalibrationEnabled) {
        try {
          const profile = await storage.getCalibrationProfileByInviteCode(invite.id);
          if (profile) {
            calibrationProfile = {
              completed: true,
              personalizedLanding: profile.personalizedLanding,
            };
          }
        } catch (e) { console.warn("[routes] Calibration profile lookup failed:", e); }
      }

      // Task #1527 — include NDA enforcement flags in redeem response
      const ndaStatus = invite.ndaRequired && invite.ndaVersionId
        ? { ndaRequired: true, ndaVersionId: invite.ndaVersionId, ndaAccessTier: invite.ndaAccessTier ?? "nda_demo", ndaBlockBeforeAccess: invite.ndaBlockBeforeAccess ?? true }
        : { ndaRequired: false };

      res.json({
        token: result.token,
        remainingUses: result.remainingUses,
        personalization,
        adaptiveCalibrationEnabled: invite.adaptiveCalibrationEnabled,
        calibrationProfile,
        ...ndaStatus,
      });
    } catch (err: any) {
      console.error("[PUBLIC] Error redeeming invite:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.post("/api/public/calibration-profile", async (req, res) => {
    try {
      const token = getSessionToken(req);
      if (!token) return res.status(401).json({ message: "Session required." });
      const userSession = await storage.getUserSessionByToken(token);
      if (!userSession) return res.status(401).json({ message: "Invalid session." });

      const invite = await storage.getInviteCodeById(userSession.inviteCodeId);
      if (!invite || !invite.adaptiveCalibrationEnabled) {
        return res.status(400).json({ message: "Calibration not enabled for this code." });
      }

      // Task #1527 — NDA gate (fail-closed) for intake/calibration continuation.
      // Calibration is a meaningful platform operation (writes a profile); NDA acceptance
      // is required regardless of ndaBlockBeforeAccess — blockBeforeAccess only controls
      // the frontend UI shell gate, not server-side data/action enforcement.
      if (invite.ndaRequired) {
        const ndaCheck = await storage.checkNdaAcceptance(invite.id, userSession.id);
        if (!ndaCheck.accepted) {
          return res.status(403).json({ error: "NDA_REQUIRED", message: "You must accept the confidentiality agreement before completing intake.", ndaVersionId: ndaCheck.versionId });
        }
      }

      const existing = await storage.getCalibrationProfileByInviteCode(invite.id);
      if (existing) {
        return res.status(409).json({ message: "Profile already exists.", profile: existing });
      }

      const {
        tonePrimary, contextPrimary, contextSecondary,
        workType, crossContextGap, userGoalText, rawAnswers,
      } = req.body;

      if (!tonePrimary || !contextPrimary || !crossContextGap) {
        return res.status(400).json({ message: "Missing required profile fields." });
      }

      const validTones = ["A", "B", "C", "D", "E"];
      if (!validTones.includes(tonePrimary)) {
        return res.status(400).json({ message: "Invalid tone selection." });
      }

      const toneScoreMap: Record<string, number> = { A: 20, B: 40, C: 60, D: 80, E: 95 };
      const serverToneToleranceScore = toneScoreMap[tonePrimary] || 20;

      const questionScoring: Record<string, { symbolic: number; emotional: number }[]> = {
        work_q1: [
          { symbolic: 10, emotional: 5 }, { symbolic: 25, emotional: 10 },
          { symbolic: 10, emotional: 30 }, { symbolic: 20, emotional: 20 },
        ],
        work_q2: [
          { symbolic: 5, emotional: 5 }, { symbolic: 20, emotional: 5 },
          { symbolic: 5, emotional: 30 }, { symbolic: 35, emotional: 15 },
        ],
        personal_q1: [
          { symbolic: 5, emotional: 5 }, { symbolic: 20, emotional: 5 },
          { symbolic: 25, emotional: 15 }, { symbolic: 35, emotional: 20 },
        ],
        personal_q2: [
          { symbolic: 10, emotional: 5 }, { symbolic: 20, emotional: 10 },
          { symbolic: 5, emotional: 30 }, { symbolic: 15, emotional: 35 },
        ],
        learning_q1: [
          { symbolic: 10, emotional: 5 }, { symbolic: 5, emotional: 10 },
          { symbolic: 30, emotional: 15 }, { symbolic: 15, emotional: 25 },
        ],
        learning_q2: [
          { symbolic: 5, emotional: 5 }, { symbolic: 15, emotional: 10 },
          { symbolic: 20, emotional: 15 }, { symbolic: 30, emotional: 25 },
        ],
        creative_q1: [
          { symbolic: 15, emotional: 5 }, { symbolic: 10, emotional: 15 },
          { symbolic: 5, emotional: 20 }, { symbolic: 25, emotional: 10 },
        ],
        creative_q2: [
          { symbolic: 20, emotional: 10 }, { symbolic: 5, emotional: 25 },
          { symbolic: 10, emotional: 15 }, { symbolic: 15, emotional: 20 },
        ],
        specific_q1: [
          { symbolic: 10, emotional: 5 }, { symbolic: 15, emotional: 10 },
          { symbolic: 25, emotional: 15 }, { symbolic: 30, emotional: 20 },
        ],
        specific_q2: [
          { symbolic: 10, emotional: 5 }, { symbolic: 15, emotional: 10 },
          { symbolic: 5, emotional: 30 }, { symbolic: 20, emotional: 15 },
        ],
        work_sec_q1: [
          { symbolic: 10, emotional: 5 }, { symbolic: 5, emotional: 5 },
          { symbolic: 10, emotional: 15 }, { symbolic: 30, emotional: 20 },
        ],
        work_sec_q2: [
          { symbolic: 15, emotional: 5 }, { symbolic: 5, emotional: 20 },
          { symbolic: 10, emotional: 25 }, { symbolic: 25, emotional: 10 },
        ],
        personal_sec_q1: [
          { symbolic: 5, emotional: 20 }, { symbolic: 15, emotional: 25 },
          { symbolic: 20, emotional: 10 }, { symbolic: 30, emotional: 15 },
        ],
        personal_sec_q2: [
          { symbolic: 25, emotional: 15 }, { symbolic: 10, emotional: 20 },
          { symbolic: 15, emotional: 5 }, { symbolic: 5, emotional: 30 },
        ],
        learning_sec_q1: [
          { symbolic: 10, emotional: 5 }, { symbolic: 5, emotional: 10 },
          { symbolic: 30, emotional: 15 }, { symbolic: 35, emotional: 25 },
        ],
        learning_sec_q2: [
          { symbolic: 5, emotional: 10 }, { symbolic: 15, emotional: 15 },
          { symbolic: 25, emotional: 20 }, { symbolic: 20, emotional: 5 },
        ],
        creative_sec_q1: [
          { symbolic: 15, emotional: 20 }, { symbolic: 10, emotional: 25 },
          { symbolic: 5, emotional: 15 }, { symbolic: 30, emotional: 10 },
        ],
        creative_sec_q2: [
          { symbolic: 15, emotional: 20 }, { symbolic: 5, emotional: 25 },
          { symbolic: 25, emotional: 10 }, { symbolic: 20, emotional: 5 },
        ],
        specific_sec_q1: [
          { symbolic: 25, emotional: 5 }, { symbolic: 15, emotional: 15 },
          { symbolic: 5, emotional: 30 }, { symbolic: 20, emotional: 10 },
        ],
        specific_sec_q2: [
          { symbolic: 5, emotional: 5 }, { symbolic: 25, emotional: 15 },
          { symbolic: 20, emotional: 20 }, { symbolic: 10, emotional: 25 },
        ],
      };

      let serverSymbolicScore = 0;
      let serverEmotionalScore = 0;
      if (rawAnswers && typeof rawAnswers === "object") {
        for (const [key, value] of Object.entries(rawAnswers)) {
          if (key.startsWith("_") || key === "global_anchor" || key === "cross_q1") continue;
          if (typeof value === "number" && value >= 0 && value <= 3) {
            const qScores = questionScoring[key];
            if (qScores && qScores[value]) {
              serverSymbolicScore += qScores[value].symbolic;
              serverEmotionalScore += qScores[value].emotional;
            } else {
              serverSymbolicScore += 10;
              serverEmotionalScore += 10;
            }
          }
        }
      }

      const categoryVotes: Record<string, number> = {
        EXECUTION: 0, SYSTEM: 0, HUMAN: 0, ABSTRACT: 0
      };
      const answerCategoryMap: Record<number, string> = {
        0: "EXECUTION",
        1: "SYSTEM",
        2: "HUMAN",
        3: "ABSTRACT",
      };
      if (rawAnswers && typeof rawAnswers === "object") {
        for (const [key, value] of Object.entries(rawAnswers)) {
          if (key.startsWith("_") || key === "global_anchor" || key === "cross_q1") continue;
          if (typeof value === "number" && value >= 0 && value <= 3) {
            const cat = answerCategoryMap[value];
            if (cat) categoryVotes[cat]++;
          }
        }
      }

      let serverDecisionStyle = "SYSTEM";
      let maxVotes = 0;
      for (const [style, votes] of Object.entries(categoryVotes)) {
        if (votes > maxVotes) {
          maxVotes = votes;
          serverDecisionStyle = style;
        }
      }

      if (tonePrimary === "E" && serverDecisionStyle !== "ABSTRACT") {
        serverDecisionStyle = "HIGH_INTENSITY";
      }

      const tierMap: Record<string, string> = {
        EXECUTION: "T7",
        SYSTEM: "T7/T3",
        HUMAN: "T2",
        ABSTRACT: "T3",
        HIGH_INTENSITY: "T5",
      };
      const serverIdentityTier = tierMap[serverDecisionStyle] || "T7";

      let serverCrossContextGap = "MODERATE";
      if (rawAnswers && typeof rawAnswers === "object" && typeof rawAnswers.cross_q1 === "number") {
        const crossGapMap: Record<number, string> = {
          0: "ALIGNED", 1: "MODERATE", 2: "MODERATE", 3: "HIGH_SPLIT", 4: "HIGH_SPLIT",
        };
        serverCrossContextGap = crossGapMap[rawAnswers.cross_q1] ?? "MODERATE";
      } else {
        const validGaps = ["ALIGNED", "MODERATE", "HIGH_SPLIT"];
        serverCrossContextGap = validGaps.includes(crossContextGap) ? crossContextGap : "MODERATE";
      }

      const profile = await storage.createCalibrationProfile({
        inviteCodeId: invite.id,
        tonePrimary,
        toneToleranceScore: serverToneToleranceScore,
        symbolicLiteracyScore: serverSymbolicScore,
        emotionalDepthScore: serverEmotionalScore,
        decisionStyle: serverDecisionStyle,
        identityTier: serverIdentityTier,
        contextPrimary,
        contextSecondary: contextSecondary || [],
        workType: workType || null,
        crossContextGap: serverCrossContextGap,
        userGoalText: userGoalText || null,
        rawAnswers: rawAnswers || {},
        completed: true,
      });

      try {
        await storage.createMemoryEntry({
          inviteCodeId: invite.id,
          category: "calibration_profile",
          content: {
            tonePrimary: profile.tonePrimary,
            toneToleranceScore: profile.toneToleranceScore,
            symbolicLiteracyScore: profile.symbolicLiteracyScore,
            emotionalDepthScore: profile.emotionalDepthScore,
            decisionStyle: profile.decisionStyle,
            identityTier: profile.identityTier,
            contextPrimary: profile.contextPrimary,
            contextSecondary: profile.contextSecondary,
            workType: profile.workType,
            crossContextGap: profile.crossContextGap,
            userGoalText: profile.userGoalText,
          },
          impactScore: 100,
        });
      } catch (memErr: any) {
        console.error("[calibration] Failed to create memory entry:", memErr?.message || memErr);
      }

      res.status(201).json(profile);
    } catch (err: any) {
      console.error("[PUBLIC] Error saving calibration profile:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/public/calibration-profile", async (req, res) => {
    try {
      const token = getSessionToken(req);
      if (!token) return res.status(401).json({ message: "Session required." });
      const userSession = await storage.getUserSessionByToken(token);
      if (!userSession) return res.status(401).json({ message: "Invalid session." });

      const invite = await storage.getInviteCodeById(userSession.inviteCodeId);
      if (!invite) return res.status(404).json({ message: "Invite code not found." });

      if (!invite.adaptiveCalibrationEnabled) {
        return res.json({ enabled: false, profile: null });
      }

      const profile = await storage.getCalibrationProfileByInviteCode(invite.id);
      const sessions = await storage.getSessionsByInviteCode(invite.id);
      const completedSessionCount = sessions.filter(s => s.status === "completed").length;
      res.json({ enabled: true, profile: profile || null, completedSessionCount });
    } catch (err: any) {
      console.error("[PUBLIC] Error fetching calibration profile:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.post("/api/public/generate-landing", async (req, res) => {
    try {
      const token = getSessionToken(req);
      if (!token) return res.status(401).json({ message: "Session required." });
      const userSession = await storage.getUserSessionByToken(token);
      if (!userSession) return res.status(401).json({ message: "Invalid session." });

      const invite = await storage.getInviteCodeById(userSession.inviteCodeId);
      if (!invite || !invite.adaptiveCalibrationEnabled) {
        return res.status(400).json({ message: "Calibration not enabled." });
      }

      const profile = await storage.getCalibrationProfileByInviteCode(invite.id);
      if (!profile) return res.status(404).json({ message: "No calibration profile found." });

      if (profile.personalizedLanding) {
        return res.json(profile.personalizedLanding);
      }

      const toneDescriptions: Record<string, string> = {
        A: "clean and direct", B: "logical and structured", C: "reflective and personal",
        D: "pattern-oriented and insightful", E: "raw and unfiltered",
      };

      const prompt = `You are generating a personalized welcome for a new user of RESONANCE, an AI-powered analysis engine.

Based on their calibration profile:
- Preferred tone: ${toneDescriptions[profile.tonePrimary] || profile.tonePrimary}
- Primary context: ${profile.contextPrimary}
- Secondary contexts: ${(profile.contextSecondary || []).join(", ") || "none"}
- Work type: ${profile.workType || "not specified"}
- What they want: ${profile.userGoalText || "not specified"}

Generate a JSON response with:
1. "greeting" - A short personalized greeting (1-2 sentences) in their preferred tone, explaining how RESONANCE can help them specifically
2. "description" - A brief paragraph about how the system is calibrated for their needs (2-3 sentences)
3. "prompts" - An array of 3-5 objects, each with "title" (short label) and "prompt" (a tailored prompt suggestion they can use)

Respond ONLY with valid JSON. No markdown, no code blocks.`;

      try {
        const adminKey = await resolveAdminApiKey("openai");
        const aiResponse = await callModel({
          provider: "openai",
          userApiKey: adminKey || undefined,
          messages: [{ role: "system", content: "You generate personalized onboarding content. Respond only with valid JSON." }, { role: "user", content: prompt }],
          maxTokens: 1200,
        });

        let landing: { greeting: string; description: string; prompts: { title: string; prompt: string }[] };
        try {
          const cleaned = aiResponse.output.replace(/```json\n?|\n?```/g, "").trim();
          landing = JSON.parse(cleaned);
        } catch (e) {
          console.warn("[routes] Landing page JSON parse failed:", e);
          landing = {
            greeting: "Welcome to RESONANCE. The system is calibrated to match your style and context.",
            description: "Based on your preferences, responses will be tailored to be genuinely useful for your specific needs.",
            prompts: [
              { title: "Get Started", prompt: "Help me think through a current challenge I'm facing" },
              { title: "Explore", prompt: "What patterns should I be paying attention to in my work?" },
              { title: "Deep Dive", prompt: "Analyze something I've been struggling with recently" },
            ],
          };
        }

        await storage.updateCalibrationProfileLanding(invite.id, landing);
        res.json(landing);
      } catch (aiErr: any) {
        console.error("[calibration] AI generation failed:", aiErr?.message || aiErr);
        const fallback = {
          greeting: "Welcome to RESONANCE. Your experience has been calibrated.",
          description: "Responses will be tailored to your preferred style and the contexts you selected.",
          prompts: [
            { title: "Get Started", prompt: "Help me think through a current challenge" },
            { title: "Explore", prompt: "What should I be paying attention to?" },
            { title: "Deep Dive", prompt: "Analyze something I've been thinking about" },
          ],
        };
        await storage.updateCalibrationProfileLanding(invite.id, fallback);
        res.json(fallback);
      }
    } catch (err: any) {
      console.error("[PUBLIC] Error generating landing:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // --- PUBLIC LOGOUT ---
  app.post("/api/public/logout", async (req, res) => {
    try {
      const token = getSessionToken(req);
      if (token) {
        await storage.invalidateSessionToken(token);
      }
      const authToken = req.cookies?.resonance_auth;
      if (authToken) {
        try { await deleteAuthSession(authToken); } catch (e) { console.warn("[routes] Auth session cleanup failed:", e); }
      }
      res.clearCookie("resonance_session", { path: "/" });
      res.clearCookie("resonance_auth", { path: "/" });
      res.json({ ok: true });
    } catch (err: any) {
      res.clearCookie("resonance_session", { path: "/" });
      res.clearCookie("resonance_auth", { path: "/" });
      res.json({ ok: true });
    }
  });

  // --- PUBLIC ACCESS REQUEST ---
  app.post("/api/public/access-request", async (req, res) => {
    try {
      const arIp = getClientIp(req);
      const arRl = await storage.checkAndIncrementRateLimit(`access-req:${arIp}`, 5, 300_000);
      if (!arRl.allowed) {
        return res.status(429).json({ error: "Too many requests. Please wait before trying again." });
      }

      const schema = z.object({
        fullName: z.string().min(1).max(200),
        email: z.string().email().max(300),
        company: z.string().max(200).optional(),
        reason: z.string().min(10).max(2000),
        referredBy: z.string().max(200).optional(),
      });

      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Validation failed.", details: parsed.error.flatten().fieldErrors });
      }

      const ip = getClientIp(req);

      let validatedReferredBy: string | null = null;
      if (parsed.data.referredBy) {
        try {
          const referrerCode = await storage.getInviteCodeByReferralSlug(parsed.data.referredBy);
          if (referrerCode) {
            validatedReferredBy = parsed.data.referredBy;
          }
        } catch (err) {
          console.warn("[access-request] referral slug lookup failed:", (err as Error).message);
        }
      }

      const request = await storage.createAccessRequest({
        ...parsed.data,
        company: parsed.data.company || null,
        referredBy: validatedReferredBy,
        ip,
      });

      if (validatedReferredBy) {
        try {
          const referrerCode = await storage.getInviteCodeByReferralSlug(validatedReferredBy);
          if (referrerCode) {
            await storage.createReferral({
              referrerInviteCodeId: referrerCode.id,
              referredAccessRequestId: request.id,
              referredInviteCodeId: null,
              referredCompletedRun: false,
              rewardGranted: false,
            });
          }
        } catch (refErr) {
          console.error("[REFERRAL] Failed to create referral record:", refErr);
        }
      }

      return res.status(201).json({ id: request.id, status: request.status });
    } catch (err: any) {
      console.error("POST /api/public/access-request error:", err);
      return res.status(500).json({ error: "Internal server error." });
    }
  });

  app.get("/api/public/referral/:slug", async (req, res) => {
    try {
      const { slug } = req.params;
      const inviteCode = await storage.getInviteCodeByReferralSlug(slug);
      if (!inviteCode) {
        return res.status(404).json({ error: "Invalid referral link." });
      }
      const label = inviteCode.label || "a RESONANCE member";
      return res.json({ referralSlug: slug, referrerLabel: label });
    } catch (err: any) {
      console.error("GET /api/public/referral/:slug error:", err);
      return res.status(500).json({ error: "Internal server error." });
    }
  });

  // --- PUBLIC PROFILE ---
  app.get("/api/public/profile", async (req, res) => {
    try {
      if (!(await requireSessionToken(req, res))) return;
      const token = getSessionToken(req) as string;
      const userSession = await storage.getUserSessionByToken(token);
      if (!userSession) {
        return res.status(401).json({ message: "Invalid session." });
      }

      const inviteCode = await storage.getInviteCodeById(userSession.inviteCodeId);
      if (!inviteCode) {
        return res.status(404).json({ message: "Invite code not found." });
      }

      const codeSessions = await storage.getSessionsByInviteCode(inviteCode.id);

      const sessionHistory = codeSessions.map(s => ({
        id: s.id,
        status: s.status,
        provider: s.provider,
        routeProfile: s.routeProfile,
        createdAt: s.createdAt,
        updatedAt: s.updatedAt,
        completedCount: s.currentPhaseIndex,
      }));

      let isMember = false;
      try {
        isMember = await storage.checkMembershipByInviteCode(inviteCode.id);
      } catch (e) {
        console.error(`[INVITE] Failed to check membership for invite code ${inviteCode.id}:`, e);
      }

      return res.json({
        code: inviteCode.code,
        label: inviteCode.label,
        maxUses: inviteCode.maxUses,
        useCount: inviteCode.useCount,
        remainingUses: inviteCode.maxUses - inviteCode.useCount,
        createdAt: inviteCode.createdAt,
        expiresAt: inviteCode.expiresAt,
        sessions: sessionHistory,
        paypalConfigured: isPaypalConfigured(),
        isMember,
        memoryEnabled: userSession.memoryEnabled,
      });
    } catch (err: any) {
      console.error("GET /api/public/profile error:", err);
      return res.status(500).json({ error: "Internal server error." });
    }
  });

  app.get("/api/public/rewards", async (req, res) => {
    try {
      if (!(await requireSessionToken(req, res))) return;
      const token = getSessionToken(req) as string;
      const userSession = await storage.getUserSessionByToken(token);
      if (!userSession) {
        return res.status(401).json({ message: "Invalid session." });
      }

      const inviteCode = await storage.getInviteCodeById(userSession.inviteCodeId);
      if (!inviteCode) {
        return res.status(404).json({ message: "Invite code not found." });
      }

      const claimed = await storage.getRewardsClaimed(inviteCode.id);

      const { getOrCreateReferralSlug } = await import("./lib/rewards");
      const referralSlug = await getOrCreateReferralSlug(inviteCode.id);

      let emailVerified = false;
      let hasAccount = false;
      const accountRows = await db.execute(sql`SELECT id, email_verified FROM accounts WHERE invite_code_id = ${inviteCode.id} LIMIT 1`);
      if (accountRows.rows.length > 0) {
        hasAccount = true;
        emailVerified = (accountRows.rows[0] as { email_verified: boolean }).email_verified;
      }

      const hasCompletedRun = (await storage.getSessionsByInviteCode(inviteCode.id))
        .some(s => s.status === "completed" || s.status === "completed_with_errors");

      const feedbackList = await storage.listFeedback();
      const sessionIds = (await storage.getSessionsByInviteCode(inviteCode.id)).map(s => s.id);
      const hasReview = feedbackList.some(f => f.sessionId && sessionIds.includes(f.sessionId));

      const domain = process.env.REPLIT_DOMAINS?.split(",")[0] || process.env.REPLIT_DEV_DOMAIN || "localhost:5000";
      const protocol = domain.includes("localhost") ? "http" : "https";
      const referralLink = referralSlug ? `${protocol}://${domain}/refer/${referralSlug}` : null;

      return res.json({
        claimed: claimed.map(c => ({ rewardType: c.rewardType, grantedAt: c.grantedAt })),
        referralSlug,
        referralLink,
        status: {
          hasAccount,
          emailVerified,
          hasCompletedRun,
          hasReview,
        },
      });
    } catch (err: any) {
      console.error("GET /api/public/rewards error:", err);
      return res.status(500).json({ error: "Internal server error." });
    }
  });

  // --- OUTCOME FEEDBACK ---
  app.post("/api/public/outcome-feedback", async (req, res) => {
    try {
      if (!(await requireSessionToken(req, res))) return;
      const token = getSessionToken(req) as string;
      const userSession = await storage.getUserSessionByToken(token);
      if (!userSession) {
        return res.status(401).json({ message: "Invalid session." });
      }

      const schema = z.object({
        sessionId: z.number().int().positive(),
        rating: z.enum(["spot_on", "partially_right", "missed_the_mark", "too_early"]),
        note: z.string().max(1000).optional(),
      });

      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Validation failed.", details: parsed.error.flatten().fieldErrors });
      }

      const session = await storage.getSession(parsed.data.sessionId);
      if (!session) {
        return res.status(404).json({ error: "Session not found." });
      }

      const feedbackPostOwnsSession =
        (session?.userSessionId && userSession?.id === session.userSessionId)
        || (session?.inviteCodeId && userSession?.inviteCodeId === session.inviteCodeId);
      if (!feedbackPostOwnsSession) {
        return res.status(403).json({ error: "You can only submit feedback for your own sessions." });
      }

      if (session.status !== "completed" && session.status !== "hardlocked") {
        return res.status(400).json({ error: "Outcome feedback is only available for completed sessions." });
      }

      const delayDays = parseInt((await storage.getSetting("outcome_feedback_delay_days")) || "7", 10);
      const sessionAge = (Date.now() - new Date(session.createdAt).getTime()) / (1000 * 60 * 60 * 24);
      if (sessionAge < delayDays) {
        return res.status(400).json({ error: `Feedback can only be submitted after ${delayDays} day(s).` });
      }

      const existing = await storage.getOutcomeFeedbackBySession(parsed.data.sessionId);
      if (existing) {
        return res.status(409).json({ error: "Outcome feedback already submitted for this session." });
      }

      const inviteCode = await storage.getInviteCodeById(userSession.inviteCodeId);
      const account = await getAuthenticatedAccount(req);

      const feedback = await storage.createOutcomeFeedback({
        sessionId: parsed.data.sessionId,
        accountId: account?.id || null,
        inviteCodeId: inviteCode?.id || null,
        rating: parsed.data.rating,
        note: parsed.data.note || null,
        feedbackDelayDays: delayDays,
      });

      return res.json({ success: true, feedback });
    } catch (err: any) {
      logApiError(req, err, "outcome-feedback");
      return res.status(500).json({ error: "Internal server error." });
    }
  });

  app.get("/api/public/outcome-feedback/:sessionId", async (req, res) => {
    try {
      if (!(await requireSessionToken(req, res))) return;
      const token = getSessionToken(req) as string;
      const userSession = await storage.getUserSessionByToken(token);
      if (!userSession) {
        return res.status(401).json({ message: "Invalid session." });
      }

      const sessionId = parseInt(req.params.sessionId, 10);
      if (isNaN(sessionId)) {
        return res.status(400).json({ error: "Invalid session ID." });
      }

      const session = await storage.getSession(sessionId);
      if (!session) {
        return res.status(404).json({ error: "Session not found." });
      }

      const feedbackGetOwnsSession =
        (session?.userSessionId && userSession?.id === session.userSessionId)
        || (session?.inviteCodeId && userSession?.inviteCodeId === session.inviteCodeId);
      if (!feedbackGetOwnsSession) {
        return res.status(403).json({ error: "Access denied." });
      }

      const existing = await storage.getOutcomeFeedbackBySession(sessionId);
      if (!existing) {
        const delayDays = parseInt((await storage.getSetting("outcome_feedback_delay_days")) || "7", 10);
        const sessionAge = (Date.now() - new Date(session.createdAt).getTime()) / (1000 * 60 * 60 * 24);
        const eligible = (session.status === "completed" || session.status === "hardlocked") && sessionAge >= delayDays;

        return res.json({ submitted: false, eligible, delayDays, sessionAgeDays: Math.round(sessionAge) });
      }

      return res.json({ submitted: true, feedback: existing });
    } catch (err: any) {
      logApiError(req, err, "outcome-feedback-get");
      return res.status(500).json({ error: "Internal server error." });
    }
  });

  app.get("/api/public/outcome-accuracy", async (req, res) => {
    try {
      if (!(await requireSessionToken(req, res))) return;
      const token = getSessionToken(req) as string;
      const userSession = await storage.getUserSessionByToken(token);
      if (!userSession) {
        return res.status(401).json({ message: "Invalid session." });
      }

      const account = await getAuthenticatedAccount(req);
      const inviteCode = await storage.getInviteCodeById(userSession.inviteCodeId);

      const stats = await storage.getOutcomeAccuracyStats(account?.id, inviteCode?.id);
      return res.json(stats);
    } catch (err: any) {
      logApiError(req, err, "outcome-accuracy");
      return res.status(500).json({ error: "Internal server error." });
    }
  });

  // --- USER ISSUE REPORTS ---
  app.post("/api/public/report", async (req, res) => {
    try {
      const clientIp = (req.headers["x-forwarded-for"] as string)?.split(",")[0]?.trim() || req.socket.remoteAddress || "unknown";
      const rateKey = `user_report:${clientIp}`;
      const rateCheck = await storage.checkAndIncrementRateLimit(rateKey, 5, 60 * 60 * 1000);
      if (!rateCheck.allowed) {
        return res.status(429).json({ error: "Too many reports submitted. Please wait before submitting another." });
      }
      const schema = z.object({
        sessionId: z.number().int().positive().optional().nullable(),
        inviteCode: z.string().max(100).optional().nullable(),
        category: z.enum(["stuck", "wrong_result", "too_slow", "visual_bug", "other"]),
        description: z.string().max(2000).optional().nullable(),
        sessionStatus: z.string().max(100).optional().nullable(),
        phaseIndex: z.number().int().min(0).optional().nullable(),
        lastError: z.string().max(1000).optional().nullable(),
        pageUrl: z.string().max(500).optional().nullable(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: "Invalid report data." });
      const priority = (parsed.data.sessionStatus === "failed" || parsed.data.sessionStatus === "hardlocked") ? "high" : "normal";
      const report = await storage.createUserReport({ ...parsed.data, priority });
      return res.status(201).json({ id: report.id });
    } catch (err: any) {
      console.error("[REPORT] POST /api/public/report error:", err);
      return res.status(500).json({ error: "Internal server error." });
    }
  });

  // --- PUBLIC REQUEST MORE USES ---
  app.post("/api/public/request-uses", async (req, res) => {
    try {
      if (!(await requireSessionToken(req, res))) return;
      const token = getSessionToken(req) as string;
      const userSession = await storage.getUserSessionByToken(token);
      if (!userSession) {
        return res.status(401).json({ message: "Invalid session." });
      }

      const inviteCode = await storage.getInviteCodeById(userSession.inviteCodeId);
      if (!inviteCode) {
        return res.status(404).json({ message: "Invite code not found." });
      }

      const schema = z.object({
        fullName: z.string().min(1).max(200),
        email: z.string().email().max(300),
        reason: z.string().min(10).max(2000),
        requestedUses: z.number().int().min(1).max(100).optional().default(1),
      });

      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Validation failed.", details: parsed.error.flatten().fieldErrors });
      }

      const ip = getClientIp(req);

      const request = await storage.createAccessRequest({
        fullName: parsed.data.fullName,
        email: parsed.data.email,
        company: `Code: ${inviteCode.code} (${inviteCode.label || "no label"})`,
        reason: `[Request More Uses – ${parsed.data.requestedUses} additional] ${parsed.data.reason}`,
        ip,
      });

      return res.status(201).json({ id: request.id, status: request.status });
    } catch (err: any) {
      console.error("POST /api/public/request-uses error:", err);
      return res.status(500).json({ error: "Internal server error." });
    }
  });

  const TIER_PRICING: Record<string, { credits: number; price: string; name: string }> = {
    lite: { credits: 1, price: "4.99", name: "Lite (1 Credit)" },
    standard: { credits: 3, price: "12.99", name: "Standard (3 Credits)" },
    full: { credits: 5, price: "19.99", name: "Full (5 Credits)" },
    verification: { credits: 8, price: "29.99", name: "Verification (8 Credits)" },
  };

  type PendingOrder = {
    tier: string;
    credits: number;
    price: string;
    inviteCodeId: number;
    accountId?: number | null;
    createdAt: number;
    isSubscription?: boolean;
    orgId?: number;
    planSlug?: string;
  };
  const pendingOrders = new Map<string, PendingOrder>();

  bindGate.then(() => registerWorker({
    name: "pending-orders-cleanup",
    intervalMs: 5 * 60 * 1000,
    task: () => {
      const cutoff = Date.now() - 30 * 60 * 1000;
      for (const [orderId, order] of pendingOrders) {
        if (order.createdAt < cutoff) pendingOrders.delete(orderId);
      }
    },
  }));

  // --- PUBLIC PURCHASE CREDITS (CREATE ORDER) ---
  app.post("/api/public/purchase-credits/create-order", async (req, res) => {
    try {
      if (!(await requireSessionToken(req, res))) return;
      if (!isPaypalConfigured()) {
        return res.status(503).json({ error: "PayPal is not configured." });
      }

      const token = getSessionToken(req) as string;
      const userSession = await storage.getUserSessionByToken(token);
      if (!userSession) {
        return res.status(401).json({ message: "Invalid session." });
      }

      const schema = z.object({
        tier: z.enum(["lite", "standard", "full", "verification"]),
      });

      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Invalid tier." });
      }

      const tier = TIER_PRICING[parsed.data.tier];

      const domain = process.env.REPLIT_DOMAINS?.split(",")[0] || process.env.REPLIT_DEV_DOMAIN || req.get("host") || "localhost:5000";
      const protocol = domain.includes("localhost") ? "http" : "https";
      const baseUrl = `${protocol}://${domain}`;
      const returnUrl = `${baseUrl}/pricing?paypal_return=true&credits_tier=${parsed.data.tier}`;
      const cancelUrl = `${baseUrl}/pricing?paypal_cancel=true`;

      const order = await createOrder(tier.price, `Resonance ${tier.name}`, returnUrl, cancelUrl);
      if (!order) {
        await storage.createAuditLog({
          sessionId: null,
          action: "payment_order_creation_failed",
          details: { tier: parsed.data.tier, inviteCodeId: userSession.inviteCodeId, context: "purchase-credits: PayPal order creation returned null", timestamp: new Date().toISOString() },
        });
        logApiError(req, "PayPal order creation returned null", "paypal");
        return res.status(500).json({ error: "Failed to create PayPal order." });
      }

      const createOrderAuthAccount = await getAuthenticatedAccount(req);
      pendingOrders.set(order.id, {
        tier: parsed.data.tier,
        credits: tier.credits,
        price: tier.price,
        inviteCodeId: userSession.inviteCodeId,
        accountId: createOrderAuthAccount?.id ?? null,
        createdAt: Date.now(),
      });

      return res.json({ orderId: order.id, approvalUrl: order.approvalUrl, tier: parsed.data.tier, credits: tier.credits, price: tier.price });
    } catch (err: any) {
      console.error("POST /api/public/purchase-credits/create-order error:", err);
      return res.status(500).json({ error: "Internal server error." });
    }
  });

  // --- PUBLIC PURCHASE CREDITS (CAPTURE ORDER) ---
  app.post("/api/public/purchase-credits/capture-order", async (req, res) => {
    try {
      if (!(await requireSessionToken(req, res))) return;
      if (!isPaypalConfigured()) {
        return res.status(503).json({ error: "PayPal is not configured." });
      }

      const token = getSessionToken(req) as string;
      const userSession = await storage.getUserSessionByToken(token);
      if (!userSession) {
        return res.status(401).json({ message: "Invalid session." });
      }

      const schema = z.object({
        orderId: z.string().min(1),
      });

      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Invalid request." });
      }

      const pendingOrder = pendingOrders.get(parsed.data.orderId);
      if (!pendingOrder) {
        return res.status(400).json({ error: "Unknown or expired order." });
      }

      if (pendingOrder.inviteCodeId !== userSession.inviteCodeId) {
        return res.status(403).json({ error: "Order does not belong to this account." });
      }

      const inviteCode = await storage.getInviteCodeById(userSession.inviteCodeId);
      if (!inviteCode) {
        return res.status(404).json({ message: "Invite code not found." });
      }

      const captured = await captureOrder(parsed.data.orderId);
      if (!captured || captured.status !== "COMPLETED") {
        await storage.createAuditLog({
          sessionId: null,
          action: "payment_capture_failed",
          details: {
            orderId: parsed.data.orderId,
            tier: pendingOrder.tier,
            captureStatus: captured?.status || "null_response",
            inviteCodeId: userSession.inviteCodeId,
            context: "purchase-credits/capture: PayPal capture did not return COMPLETED",
            timestamp: new Date().toISOString(),
          },
        });
        return res.status(400).json({ error: "Payment could not be captured." });
      }

      const amountCheck = validateCapturedAmount(captured, pendingOrder.price);
      if (!amountCheck.valid) {
        await storage.createAuditLog({
          sessionId: null,
          action: "payment_amount_mismatch",
          details: {
            orderId: parsed.data.orderId,
            tier: pendingOrder.tier,
            expectedPrice: pendingOrder.price,
            reason: amountCheck.reason,
            inviteCodeId: userSession.inviteCodeId,
            context: "purchase-credits/capture: Captured amount does not match expected order amount",
            timestamp: new Date().toISOString(),
          },
        });
        pendingOrders.delete(parsed.data.orderId);
        return res.status(400).json({ error: "Payment amount verification failed. Please contact support." });
      }

      pendingOrders.delete(parsed.data.orderId);

      const credits = pendingOrder.credits;

      if (pendingOrder.accountId) {
        await storage.addAccountRunBalance(pendingOrder.accountId, credits);
        const newBalance = await storage.getAccountRunBalance(pendingOrder.accountId);
        await storage.createAuditLog({
          sessionId: null,
          action: "credits_purchased",
          details: {
            accountId: pendingOrder.accountId,
            tier: pendingOrder.tier,
            credits,
            orderId: parsed.data.orderId,
            newBalance,
            timestamp: new Date().toISOString(),
          },
        });
        return res.json({ success: true, credits, newBalance });
      } else {
        const newMaxUses = inviteCode.maxUses + credits;
        await storage.updateInviteCodeMaxUses(inviteCode.id, newMaxUses);
        await storage.createAuditLog({
          sessionId: null,
          action: "credits_purchased",
          details: {
            inviteCodeId: inviteCode.id,
            code: inviteCode.code,
            tier: pendingOrder.tier,
            credits,
            orderId: parsed.data.orderId,
            previousMaxUses: inviteCode.maxUses,
            newMaxUses,
            timestamp: new Date().toISOString(),
          },
        });
        return res.json({
          success: true,
          credits,
          newMaxUses,
          remainingUses: newMaxUses - inviteCode.useCount,
        });
      }
    } catch (err: any) {
      console.error("POST /api/public/purchase-credits/capture-order error:", err);
      return res.status(500).json({ error: "Internal server error." });
    }
  });

  // --- PUBLIC REVIEWS ---
  app.get("/api/public/reviews", async (_req, res) => {
    try {
      const reviews = await storage.listFeedback();
      const sanitizedReviews = reviews.map(r => ({ rating: r.rating, comment: r.comment, createdAt: r.createdAt }));
      res.json(sanitizedReviews);
    } catch (err: any) {
      console.error("[PUBLIC] Error fetching reviews:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // --- PUBLIC FEEDBACK ---
  app.post("/api/public/feedback", async (req, res) => {
    try {
      if (!(await requireSessionToken(req, res))) return;

      const feedbackIp = getClientIp(req);
      const fbRl = await storage.checkAndIncrementRateLimit(`feedback:${feedbackIp}`, 10, 60_000);
      if (!fbRl.allowed) {
        return res.status(429).json({ message: "Too many feedback submissions. Please wait before trying again." });
      }

      const { sessionId, rating, comment } = req.body;
      if (!rating || typeof rating !== "number" || rating < 1 || rating > 5) {
        return res.status(400).json({ message: "Rating must be a number between 1 and 5" });
      }
      const result = await storage.submitFeedback({ sessionId: sessionId ?? null, rating, comment: comment || null });

      let rewardGranted = false;
      try {
        if (sessionId) {
          const feedbackSession = await storage.getSession(sessionId);
          if (feedbackSession?.inviteCodeId) {
            const { grantReward } = await import("./lib/rewards");
            const rewardResult = await grantReward(feedbackSession.inviteCodeId, "review", {
              sessionId,
              feedbackId: result.id,
            });
            rewardGranted = rewardResult.granted;
          }
        }
      } catch (rewardErr) {
        console.error("[REWARDS] Failed to grant review reward:", rewardErr);
      }

      res.json({ success: true, id: result.id, rewardGranted });
    } catch (err: any) {
      console.error("[PUBLIC] Error submitting feedback:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  const pendingPhase15bRecompute = new Map<number, ReturnType<typeof setTimeout>>();
  app.post("/api/public/sessions/:id/behavioral-events", async (req, res) => {
    try {
      const clientIp = getClientIp(req);
      const rateKey = `bev:${clientIp}`;
      const rlResult = await storage.checkAndIncrementRateLimit(rateKey, 30, 60_000);
      if (!rlResult.allowed) {
        return res.status(429).json({ message: "Rate limit exceeded" });
      }

      if (!(await requireSessionToken(req, res))) return;
      const sessionToken = getSessionToken(req) as string;
      const userSession = await storage.getUserSessionByToken(sessionToken);

      const sessionId = parseInt(req.params.id);
      if (isNaN(sessionId) || sessionId <= 0) {
        return res.status(400).json({ message: "Invalid session ID" });
      }
      const session = await storage.getSession(sessionId);
      if (!session) {
        return res.status(404).json({ message: "Session not found" });
      }
      const behavioralOwnsSession =
        (session?.userSessionId && userSession?.id === session.userSessionId)
        || (session?.inviteCodeId && userSession?.inviteCodeId === session.inviteCodeId);
      if (!userSession || !behavioralOwnsSession) {
        return res.status(404).json({ message: "Session not found" });
      }
      if (session.status !== "completed" && session.status !== "running" && session.status !== "hardlocked" && session.status !== "hardlocked_reviewable") {
        return res.status(403).json({ message: "Session not accessible" });
      }
      const { events } = req.body;
      if (!Array.isArray(events) || events.length === 0) {
        return res.status(400).json({ message: "events array required" });
      }
      const allowedSignals = new Set([
        "view_duration", "hover_time", "scroll_pause", "click_through",
        "save_bookmark", "share", "repeat_view", "abandonment",
        "rapid_scroll", "element_focus", "cursor_hesitation", "zoom_behavior"
      ]);
      const insertData = events.slice(0, 50).filter((e: any) => allowedSignals.has(e.signalType)).map((e: any) => ({
        sessionId,
        signalType: String(e.signalType),
        signalValue: e.signalValue != null ? String(e.signalValue).slice(0, 500) : undefined,
        elementId: e.elementId ? String(e.elementId).slice(0, 200) : undefined,
        metadata: e.metadata || undefined,
      }));
      if (insertData.length === 0) {
        return res.json({ count: 0 });
      }
      const created = await storage.createBehavioralEvents(insertData);

      if (session.status === "completed" && !pendingPhase15bRecompute.has(sessionId)) {
        const timer = setTimeout(async () => {
          pendingPhase15bRecompute.delete(sessionId);
          try {
            const allEvents = await storage.getBehavioralEventsBySession(sessionId);
            if (allEvents.length < 5) return;
            const { executePhase15B } = await import("./lib/runtime/executors/phase-15b-executor");
            const symbolExtractions = await storage.getSymbolExtractionsBySession(sessionId);
            const symbols = symbolExtractions.flatMap(se => se.symbols).slice(0, 20);
            const auditLogs = await storage.getAuditLogs(sessionId);
            const phase3Log = auditLogs.find(l => l.action === "phase_passed" && l.details?.phaseId === "phase_3");
            const toneCodes: string[] = [];
            if (phase3Log?.output) {
              for (const kw of ["ironic", "defiant", "nostalgic", "reverent", "satirical", "sincere", "melancholic", "triumphant", "rebellious", "contemplative", "provocative", "tender"]) {
                if (phase3Log.output.toLowerCase().includes(kw)) toneCodes.push(kw);
              }
            }
            const phase6Log = auditLogs.find(l => l.action === "phase_passed" && l.details?.phaseId === "phase_6");
            const archetypes: string[] = [];
            if (phase6Log?.output) {
              for (const kw of ["Witness", "Vessel", "Architect", "Warrior", "Sage", "Rebel", "Shadow", "Creator", "Explorer", "Hero"]) {
                if (phase6Log.output.includes(kw)) archetypes.push(kw);
              }
            }
            await executePhase15B({ sessionId, symbolStack: symbols, toneCodes, archetypes });
            await storage.createAuditLog({ sessionId, action: "phase_15b_recomputed", details: { eventCount: allEvents.length, trigger: "behavioral_data_threshold" } });
          } catch (err: any) {
            try { await storage.createAuditLog({ sessionId, action: "phase_15b_recompute_failed", details: { error: err?.message || String(err) } }); } catch (innerErr) { console.error(`[phase-15b] Failed to log phase 15b recompute failure for session ${sessionId}:`, innerErr); }
          }
        }, 30_000);
        pendingPhase15bRecompute.set(sessionId, timer);
      }

      if (session.inviteCodeId) {
        try {
          const calibProfile = await storage.getCalibrationProfileByInviteCode(session.inviteCodeId);
          if (calibProfile && calibProfile.completed) {
            const allEvents = await storage.getBehavioralEventsBySession(sessionId);
            if (allEvents.length >= 10 && allEvents.length % 10 === 0) {
              const updates: Record<string, any> = {};

              const viewDurations = allEvents.filter(e => e.signalType === "view_duration");
              const avgViewDuration = viewDurations.length > 0
                ? viewDurations.reduce((s, e) => s + parseInt(e.signalValue || "0"), 0) / viewDurations.length
                : 0;

              const hoverEvents = allEvents.filter(e => e.signalType === "hover_time");
              const avgHover = hoverEvents.length > 0
                ? hoverEvents.reduce((s, e) => s + parseInt(e.signalValue || "0"), 0) / hoverEvents.length
                : 0;

              const clickThroughs = allEvents.filter(e => e.signalType === "click_through");
              const saves = allEvents.filter(e => e.signalType === "save_bookmark");
              const shares = allEvents.filter(e => e.signalType === "share");
              const abandonments = allEvents.filter(e => e.signalType === "abandonment");
              const rapidScrolls = allEvents.filter(e => e.signalType === "rapid_scroll");
              const scrollPauses = allEvents.filter(e => e.signalType === "scroll_pause");
              const hesitations = allEvents.filter(e => e.signalType === "cursor_hesitation");

              const deepEngagement = saves.length + shares.length + scrollPauses.length;
              const surfaceDisengagement = abandonments.length + rapidScrolls.length;
              const engagementRatio = deepEngagement / Math.max(deepEngagement + surfaceDisengagement, 1);

              if (avgViewDuration > 30000 && engagementRatio > 0.6) {
                updates.emotionalDepthScore = Math.min((calibProfile.emotionalDepthScore || 0) + 5, 200);
              } else if (avgViewDuration < 5000 && surfaceDisengagement > deepEngagement) {
                updates.emotionalDepthScore = Math.max((calibProfile.emotionalDepthScore || 0) - 3, 0);
              }

              if (avgHover > 3000 && scrollPauses.length > 2) {
                updates.symbolicLiteracyScore = Math.min((calibProfile.symbolicLiteracyScore || 0) + 5, 200);
              }

              if (engagementRatio > 0.7 && calibProfile.toneToleranceScore < 80) {
                updates.toneToleranceScore = Math.min(calibProfile.toneToleranceScore + 3, 95);
              } else if (surfaceDisengagement > deepEngagement * 2 && calibProfile.toneToleranceScore > 30) {
                updates.toneToleranceScore = Math.max(calibProfile.toneToleranceScore - 3, 20);
              }

              const clickElements = clickThroughs
                .map(e => e.elementId || "")
                .filter(id => id.includes("prompt") || id.includes("card") || id.includes("phase"));
              const repeatClicks = clickElements.filter((el, i, arr) => arr.indexOf(el) !== i);
              if (repeatClicks.length > 2) {
                updates.symbolicLiteracyScore = Math.min((calibProfile.symbolicLiteracyScore || 0) + 3, 200);
              }

              if (hesitations.length > 5) {
                updates.emotionalDepthScore = Math.min((calibProfile.emotionalDepthScore || 0) + 2, 200);
              }

              if (Object.keys(updates).length > 0) {
                await storage.updateCalibrationProfile(calibProfile.id, updates);
              }
            }
          }
        } catch (calErr) {
          console.error("[calibration] Behavioral profile update error:", calErr);
        }
      }

      res.json({ count: created.length });
    } catch (err: any) {
      console.error("[PUBLIC] Error recording behavioral events:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // --- PUBLIC SESSION HISTORY (returning user follow-up) ---
  app.get("/api/public/session-history", async (req, res) => {
    try {
      if (!(await requireSessionToken(req, res))) return;
      const token = getSessionToken(req) as string;
      const userSession = await storage.getUserSessionByToken(token);

      const accountUser = await getAuthenticatedAccount(req);
      const isAccountAuth = !!accountUser;

      const hasInviteCode = !!userSession?.inviteCodeId;

      let isMultiUseInvite = false;
      if (hasInviteCode) {
        const inviteCode = await storage.getInviteCodeById(userSession!.inviteCodeId!);
        isMultiUseInvite = !!inviteCode && inviteCode.maxUses > 1;
      }

      if (!isAccountAuth && !isMultiUseInvite) {
        return res.json({ sessions: [] });
      }

      const identityConditions: ReturnType<typeof eq>[] = [];
      if (isAccountAuth && accountUser) {
        identityConditions.push(eq(sessions.accountId, accountUser.id));
      } else if (hasInviteCode) {
        identityConditions.push(eq(sessions.inviteCodeId, userSession!.inviteCodeId!));
      }
      if (identityConditions.length === 0) {
        return res.json({ sessions: [] });
      }

      const allSessions = await db.select({
        id: sessions.id,
        status: sessions.status,
        createdAt: sessions.createdAt,
        updatedAt: sessions.updatedAt,
        clientIp: sessions.clientIp,
        inviteCodeId: sessions.inviteCodeId,
        accountId: sessions.accountId,
        phaseRoute: sessions.phaseRoute,
        // Task #750: fields needed to compute plain-language certification depth
        outputStatus: sessions.outputStatus,
        finalStatus: sessions.finalStatus,
        adaptiveIntelligence: sessions.adaptiveIntelligence,
        terminalTruthSnapshot: sessions.terminalTruthSnapshot,
        snapshotStatus: sessions.snapshotStatus,
      }).from(sessions).where(
        and(
          or(
            eq(sessions.status, "completed"),
            eq(sessions.status, "in_progress"),
            eq(sessions.status, "hardlocked"),
            eq(sessions.status, "failed"),
            eq(sessions.status, "error"),
          ),
          or(...identityConditions),
        )
      ).orderBy(desc(sessions.createdAt)).limit(50);

      if (allSessions.length === 0) {
        return res.json({ sessions: [] });
      }

      const sessionIds = allSessions.map(s => s.id);
      const sourceDocRows = await db.select({
        sessionId: sourceDocuments.sessionId,
        filename: sourceDocuments.filename,
      }).from(sourceDocuments).where(
        inArray(sourceDocuments.sessionId, sessionIds),
      ).orderBy(asc(sourceDocuments.uploadedAt));
      const sourceDocBySessionId = new Map<number, string>();
      for (const row of sourceDocRows) {
        if (row.sessionId != null && !sourceDocBySessionId.has(row.sessionId)) {
          sourceDocBySessionId.set(row.sessionId, row.filename);
        }
      }

      const sessionSummaries = await Promise.all(
        allSessions.map(async (s) => {
          const [logs, phaseExecs, insightLogs] = await Promise.all([
            storage.getAuditLogs(s.id, 10),
            storage.getPhaseExecutions(s.id),
            db.select({ id: auditLogs.id }).from(auditLogs).where(
              and(eq(auditLogs.sessionId, s.id), eq(auditLogs.action, "phase_passed"), sql`${auditLogs.output} IS NOT NULL AND LENGTH(${auditLogs.output}) > 0`)
            ),
          ]);
          const inputLog = logs.find(l => l.action === "session_input");
          const fullPrompt = inputLog?.prompt ?? "";
          const topic = fullPrompt.slice(0, 120) || "Unknown topic";
          const isOwned = (isAccountAuth && accountUser && s.accountId === accountUser.id) ||
            (hasInviteCode && s.inviteCodeId === userSession!.inviteCodeId);
          const routeIds: string[] = s.phaseRoute?.length ? s.phaseRoute : ALL_PHASE_IDS;
          const passedExecs = phaseExecs.filter(pe => pe.status === "passed");
          // sessions.phaseRoute is the canonical source for routePhaseCount. It is written
          // atomically at finalization (via atomicFinalizeSession with finalPhaseRoute) so it
          // always reflects the final adapted route. Detection backstop: log if violated.
          const routePhaseCount = routeIds.length;
          const completedCount = Math.min(passedExecs.length, routePhaseCount);
          if (passedExecs.length > routePhaseCount) {
            console.error(`[SESSION-HISTORY] Invariant violation: session ${s.id} has ${passedExecs.length} passed executions but canonical routePhaseCount=${routePhaseCount} — phaseRoute is stale`);
          }
          const insightCount = insightLogs.length;
          const durationMs = s.updatedAt && s.createdAt
            ? new Date(s.updatedAt).getTime() - new Date(s.createdAt).getTime()
            : null;
          // Task #750: derive plain-language certification depth so the history
          // list can show "Preliminary — review pending" / pending checks for
          // older sessions where deeper L3/L4 cognition layers were deferred.
          const totalRetries = phaseExecs.reduce((sum, pe) => sum + (pe.retries || 0), 0);
          const totalExternalRetries = phaseExecs.reduce((sum, pe) => sum + (pe.externalConstraintRetries || 0), 0);
          const totalInfraRetries = phaseExecs.reduce((sum, pe) => sum + (pe.infrastructureRetries || 0), 0);
          const integrityScoreForDepth = computeIntegrityScore(
            (s.status === "completed" ? "completed" : s.status === "hardlocked" ? "hardlocked" : "running"),
            totalRetries,
            completedCount,
            routePhaseCount,
            totalExternalRetries,
            undefined,
            totalInfraRetries,
          );
          const historyReportState = computeReportStateSnapshotFirst(
            s.terminalTruthSnapshot as Record<string, unknown> | null,
            s.status,
            (s.finalStatus as string | null) || null,
            (s.outputStatus as string | null) || null,
            integrityScoreForDepth,
            s.adaptiveIntelligence as Record<string, unknown> | null,
            (s.snapshotStatus as string | null) || null,
          );
          const certDepth = deriveCertificationDepth(
            historyReportState,
            s.adaptiveIntelligence as Record<string, unknown> | null,
          );

          const phaseExecMap = new Map(phaseExecs.map(pe => [pe.phaseId, pe]));
          const tierBreakdown = CATEGORY_ORDER_SERVER.map(cat => {
            const catPhaseIds = routeIds.filter(id => PHASE_ID_CATEGORY_MAP[id] === cat);
            const catTotal = catPhaseIds.length;
            const catCompleted = catPhaseIds.filter(id => phaseExecMap.get(id)?.status === "passed").length;
            const catFailed = catPhaseIds.filter(id => {
              const s2 = phaseExecMap.get(id)?.status;
              return s2 === "failed" || s2 === "error" || s2 === "hardlocked";
            }).length;
            return { tier: cat, total: catTotal, completed: catCompleted, failed: catFailed };
          }).filter(t => t.total > 0);
          return {
            id: s.id,
            topic: isOwned ? topic : `Session #${s.id}`,
            prompt: isOwned ? fullPrompt : "",
            date: s.createdAt.toISOString(),
            status: s.status,
            completedCount,
            routePhaseCount,
            insightCount,
            duration: durationMs != null ? Math.round(durationMs / 1000) : null,
            tierBreakdown,
            // Task #750: surface depth + pending checks so older sessions show
            // "Preliminary — review pending" instead of a binary certified flag.
            certificationDepth: certDepth.depth,
            certificationStatusLabel: certDepth.label,
            certificationStatusDetail: certDepth.detail,
            certificationPendingChecks: certDepth.pendingChecks,
            // Task #1317: surface source document filename for document-based runs
            sourceDocumentName: sourceDocBySessionId.get(s.id) ?? null,
          };
        })
      );

      return res.json({ sessions: sessionSummaries });
    } catch (err: any) {
      console.error("[PUBLIC] Error fetching session history:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // --- PUBLIC CHECK RESULTS (returning user) ---
  app.post("/api/public/check-results", async (req, res) => {
    try {
      if (!(await requireSessionToken(req, res))) return;
      const checkToken = getSessionToken(req) as string;
      const checkUserSession = await storage.getUserSessionByToken(checkToken);

      // Rate-limit by IP to prevent invite-code enumeration (admin exempt)
      const checkIp = getClientIp(req);
      const checkKey = `check:${checkIp}`;
      const checkWindow = 15 * 60 * 1000;
      const checkMaxAttempts = 20;
      const isCheckAdmin = await checkIsAdmin(req);
      if (!isCheckAdmin) {
        const checkAttempt = await storage.getAuthAttempt(checkKey);
        if (checkAttempt && checkAttempt.count >= checkMaxAttempts && checkAttempt.resetAt > new Date()) {
          return res.status(429).json({ message: "Too many requests. Please wait before trying again." });
        }
      }

      const { code } = req.body;
      if (!code || typeof code !== "string") {
        return res.status(400).json({ message: "Code is required" });
      }
      const invite = await storage.getInviteCodeByCode(code.trim());
      if (!invite || checkUserSession?.inviteCodeId !== invite.id) {
        if (!isCheckAdmin) {
          const currentAttempt = await storage.getAuthAttempt(checkKey);
          const newCount = currentAttempt ? currentAttempt.count + 1 : 1;
          await storage.upsertAuthAttempt(checkKey, newCount, new Date(Date.now() + checkWindow));
        }
        return res.status(404).json({ message: "Invite code not found" });
      }

      const userSessions = await storage.getSessionsByInviteCode(invite.id);
      const completed = userSessions.find(s => s.status === "completed");
      if (!completed) {
        return res.json({ hasResults: false });
      }
      return res.json({
        hasResults: true,
        sessionId: completed.id,
        completedAt: completed.updatedAt,
      });
    } catch (err: any) {
      console.error("[PUBLIC] Error checking results:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // GET /api/public/memory*            — extracted to server/routers/memory.ts
  // GET /api/admin/memory/*            — extracted to server/routers/memory.ts
  // GET /api/admin/outcome-stats       — extracted to server/routers/memory.ts

  // --- PUBLIC SESSION PHASES (read-only returning user view) ---
  app.get("/api/public/sessions/:id/phases", async (req, res) => {
    try {
      if (!(await requireSessionToken(req, res))) return;
      const phasesToken = getSessionToken(req) as string;
      const phasesUserSession = await storage.getUserSessionByToken(phasesToken);
      const sessionId = parseInt(req.params.id);
      if (isNaN(sessionId)) return res.status(400).json({ message: "Invalid session id" });
      const session = await storage.getSession(sessionId);
      // Return 404 for missing or foreign sessions (no existence oracle)
      const phasesOwnsSession =
        (session?.userSessionId && phasesUserSession?.id === session.userSessionId)
        || (session?.inviteCodeId && phasesUserSession?.inviteCodeId === session.inviteCodeId);
      if (!session || !phasesOwnsSession) {
        return res.status(404).json({ message: "Session not found" });
      }
      const logs = await storage.getAuditLogs(sessionId);
      const phaseOutputs = logs
        .filter(l => l.action === "phase_passed" && l.output)
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
        // Task #902 — surface phaseTimings on the public phases endpoint so
        // the benchmark harness (`scripts/benchmarks/run-suite.ts`) can ingest
        // structured per-phase wall-clock data without a separate audit-log
        // round trip. Field is omitted when the underlying audit detail is
        // absent so legacy/cached results stay backward compatible.
        .map(l => {
          const details = (l.details as Record<string, unknown> | null | undefined) ?? undefined;
          const phaseIdRaw = details?.phaseId;
          return {
            phaseId: typeof phaseIdRaw === "string" ? phaseIdRaw : undefined,
            output: l.output,
            createdAt: l.createdAt,
            phaseTimings: details?.phaseTimings,
          };
        });
      const phasesIsAdmin = await checkAdminToken(req);

      const phaseAiData = (session.adaptiveIntelligence as Record<string, unknown>) || {};
      const phaseHasPublicDecision = !!(phaseAiData.publicDecisionOutput && typeof phaseAiData.publicDecisionOutput === "string" && phaseAiData.publicDecisionOutput.length > 30);

      const sanitizedPhaseOutputs = phasesIsAdmin
        ? phaseOutputs
        : phaseOutputs.map((po, idx, arr) => {
            let sanitizedOutput: string | null;
            if (idx === arr.length - 1 && phaseHasPublicDecision) {
              sanitizedOutput = phaseAiData.publicDecisionOutput as string;
            } else if (idx === arr.length - 1) {
              sanitizedOutput = "Decision output is being finalized.";
            } else {
              sanitizedOutput = po.output ? (sanitizeProtocolOutput(po.output) || "Phase analysis complete.") : po.output;
            }
            return {
              phaseId: po.phaseId ? sanitizePhaseId(po.phaseId, session.routeProfile as string | undefined) : po.phaseId,
              output: sanitizedOutput,
              createdAt: po.createdAt,
              // Task #902 — phaseTimings are non-sensitive wall-clock metadata
              // (durations, retry/continuation counts, route type) used by the
              // benchmark harness; safe to surface to the public sanitized view.
              phaseTimings: po.phaseTimings,
            };
          });

      // Task #951 — public response uses `phases` (not `phaseOutputs`) because
      // the literal key `"phaseOutputs":` is on the admin-leak regex denylist
      // (see ADMIN_LEAK_PATTERNS) which would otherwise cause this very
      // endpoint's response to be killed by the publicResponseLeakGuard
      // middleware, returning 500 to all callers (benchmark harness, UI).
      return res.json({
        sessionId,
        status: session.status,
        routeProfile: phasesIsAdmin ? session.routeProfile : sanitizeRouteProfile(session.routeProfile as string),
        ...(phasesIsAdmin ? { phaseRoute: session.phaseRoute } : {}),
        phases: sanitizedPhaseOutputs,
      });
    } catch (err: any) {
      console.error("[PUBLIC] Error fetching public session phases:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // Task #783: Read back the live-input flags submitted with this run so the
  // narration sidebar / run detail view can render "Submitted with N known gaps".
  app.get("/api/public/sessions/:id/live-input-flags", async (req, res) => {
    try {
      if (!(await requireSessionToken(req, res))) return;
      const flagsToken = getSessionToken(req) as string;
      const flagsUserSession = await storage.getUserSessionByToken(flagsToken);
      const sessionId = parseInt(req.params.id);
      if (isNaN(sessionId)) return res.status(400).json({ message: "Invalid session id" });
      const session = await storage.getSession(sessionId);
      const ownsSession =
        (session?.userSessionId && flagsUserSession?.id === session.userSessionId)
        || (session?.inviteCodeId && flagsUserSession?.inviteCodeId === session.inviteCodeId);
      if (!session || !ownsSession) {
        return res.status(404).json({ message: "Session not found" });
      }
      const { getSubmittedLiveInputFlags } = await import("./lib/runtime/audit-logger");
      const flags = await getSubmittedLiveInputFlags(sessionId);
      return res.json({ sessionId, flags });
    } catch (err: any) {
      console.error("[PUBLIC] Error fetching submitted live-input flags:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/admin/sessions/:id/intelligence", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const sessionId = parseInt(req.params.id);
      if (isNaN(sessionId)) return res.status(400).json({ message: "Invalid session id" });
      const session = await storage.getSession(sessionId);
      if (!session) return res.status(404).json({ message: "Session not found" });

      const ipIntel = session.clientIp ? await getIpIntelligence(session.clientIp) : null;

      const behavior = session.inviteCodeId
        ? await aggregateBehavior({ inviteCodeId: session.inviteCodeId })
        : session.clientIp
          ? await aggregateBehavior({ ip: session.clientIp })
          : null;

      let profile = null;
      const identifierType = session.inviteCodeId ? "invite_code" : (session.clientIp ? "ip" : null);
      const identifierValue = session.inviteCodeId ? String(session.inviteCodeId) : session.clientIp;
      if (identifierType && identifierValue) {
        profile = await getUserProfile(identifierType, identifierValue);
      }

      res.json({
        sessionId,
        clientIp: session.clientIp,
        inviteCodeId: session.inviteCodeId,
        ipIntelligence: ipIntel,
        behavioralSummary: behavior,
        riskScore: profile?.riskScore ?? null,
        riskBreakdown: profile?.riskBreakdown ?? null,
        psychProfile: profile?.psychProfile ?? null,
        lastAnalyzedAt: profile?.lastAnalyzedAt ?? null,
      });
    } catch (err: unknown) {
      console.error("[INTELLIGENCE] GET error:", err);
      res.status(500).json({ message: "Failed to fetch intelligence data" });
    }
  });

  app.post("/api/admin/sessions/:id/intelligence/analyze", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const sessionId = parseInt(req.params.id);
      if (isNaN(sessionId)) return res.status(400).json({ message: "Invalid session id" });
      const session = await storage.getSession(sessionId);
      if (!session) return res.status(404).json({ message: "Session not found" });

      const formAnswers = req.body?.formAnswers;
      if (formAnswers && (typeof formAnswers !== "string" || formAnswers.length > 5000)) {
        return res.status(400).json({ message: "formAnswers must be a string under 5000 characters" });
      }

      const ipIntel = session.clientIp ? await lookupIpIntelligence(session.clientIp) : null;

      const behavior = session.inviteCodeId
        ? await aggregateBehavior({ inviteCodeId: session.inviteCodeId })
        : session.clientIp
          ? await aggregateBehavior({ ip: session.clientIp })
          : { totalSessions: 0, completedSessions: 0, failedSessions: 0, hardlockedSessions: 0, inProgressSessions: 0, completionRate: 0, hardlockRate: 0, contentTypes: {}, avgPhaseDepth: 0, maxPhaseDepth: 0, totalTokensConsumed: 0, routeProfiles: {}, activityTimeline: [], firstSeen: null, lastSeen: null, relatedIps: [], relatedInviteCodes: [] };

      const analysis = await generateRiskAnalysis(ipIntel, behavior, formAnswers);

      const identifierType = session.inviteCodeId ? "invite_code" : (session.clientIp ? "ip" : null);
      const identifierValue = session.inviteCodeId ? String(session.inviteCodeId) : session.clientIp;
      let profile = null;
      if (identifierType && identifierValue) {
        profile = await saveUserProfile(identifierType, identifierValue, analysis, behavior);
      }

      res.json({
        sessionId,
        clientIp: session.clientIp,
        ipIntelligence: ipIntel,
        behavioralSummary: behavior,
        riskScore: analysis.riskScore,
        riskBreakdown: analysis.riskBreakdown,
        psychProfile: analysis.psychProfile,
        profileId: profile?.id ?? null,
        lastAnalyzedAt: profile?.lastAnalyzedAt ?? null,
      });
    } catch (err: unknown) {
      console.error("[INTELLIGENCE] Analyze error:", err);
      res.status(500).json({ message: "Failed to run intelligence analysis" });
    }
  });

  app.get("/api/admin/intelligence/ip/:ip", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const ip = req.params.ip;
      let ipIntel = await getIpIntelligence(ip);
      if (!ipIntel) {
        ipIntel = await lookupIpIntelligence(ip);
      }
      const behavior = await aggregateBehavior({ ip });
      const profile = await getUserProfile("ip", ip);
      res.json({ ip, ipIntelligence: ipIntel, behavioralSummary: behavior, profile });
    } catch (err: unknown) {
      console.error("[INTELLIGENCE] IP lookup error:", err);
      res.status(500).json({ message: "Failed to fetch IP intelligence" });
    }
  });

  app.get("/api/admin/intelligence/batch", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const ipsParam = req.query.ips;
      if (!ipsParam || typeof ipsParam !== "string") {
        return res.json({});
      }
      const ips = ipsParam.split(",").filter(Boolean).slice(0, 100);
      const result: Record<string, { city?: string | null; country?: string | null; countryCode?: string | null; isVpn?: boolean; isHosting?: boolean; lookupStatus: string }> = {};
      for (const ip of ips) {
        const intel = await getIpIntelligence(ip);
        if (intel) {
          result[ip] = {
            city: intel.city,
            country: intel.country,
            countryCode: intel.countryCode,
            isVpn: intel.isVpn,
            isHosting: intel.isHosting,
            lookupStatus: intel.lookupStatus,
          };
        }
      }
      res.json(result);
    } catch (err: unknown) {
      console.error("[INTELLIGENCE] Batch lookup error:", err);
      res.status(500).json({ message: "Failed to fetch batch IP intelligence" });
    }
  });

  app.get("/api/admin/sessions/:id/runtime-layers", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const sessionId = parseInt(req.params.id);
      if (isNaN(sessionId)) return res.status(400).json({ message: "Invalid session id" });
      const session = await storage.getSession(sessionId);
      if (!session) return res.status(404).json({ message: "Session not found" });

      const { classifySessionLayers } = await import("./lib/runtime/runtime-layer-classifier");

      await (async () => {
        const isAdminUser = await checkAdminToken(req);
        if (!isAdminUser) return null;
        const sessionToken = getSessionToken(req);
        if (!sessionToken) return null;
        return storage.getUserSessionByToken(sessionToken);
      })();

      const isFounder = await checkIsAdmin(req);
      const visibilityFilter = isFounder ? "founder_only" as const : "admin_only" as const;

      const layerSummary = await classifySessionLayers(sessionId, visibilityFilter);
      res.json(layerSummary);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/admin/sessions/:id/route-telemetry", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const sessionId = parseInt(req.params.id);
      if (isNaN(sessionId)) return res.status(400).json({ message: "Invalid session id" });
      const session = await storage.getSession(sessionId);
      if (!session) return res.status(404).json({ message: "Session not found" });

      const logs = await storage.getAuditLogs(sessionId);
      const routeSelectionLog = logs.find(l => l.action === "route_selection");
      const routeDetails = routeSelectionLog?.details as Record<string, unknown> | null;
      const mutLog = routeDetails?.routeMutationLog as RouteMutationLog | null;

      const escalationLogs = logs.filter(l => l.action === "route_adaptation");
      const escalationEvents = escalationLogs.map(l => {
        const d = l.details as Record<string, unknown>;
        return {
          trigger: d?.trigger || null,
          phasesAdded: d?.added || [],
          phasesRemoved: d?.removed || [],
          reasons: d?.reasons || [],
        };
      });

      const phraseClass = (routeDetails?.profile as string) || session.routeProfile || "unknown";

      const goalValidationLog = logs.find(l => l.action === "goal_validation_result" || l.action === "goal_validation");
      const goalState = (goalValidationLog?.details as Record<string, unknown>)?.classification as string || mutLog?.goalValidationState || null;

      const sessionPhaseRoute = session.phaseRoute || [];
      const finalTier = inferTierFromPhaseCount(sessionPhaseRoute.length);

      const initialPhaseCount = mutLog?.initialPhases?.length || 0;
      const escalationReason = escalationEvents.length > 0
        ? escalationEvents.map(e => (e.reasons as string[]).join("; ")).join(" | ")
        : (mutLog?.escalationTrigger || null);
      const initialTier = mutLog?.initialTier || (routeDetails?.complexityTier as string) || phraseClass;

      res.json({
        sessionId,
        phraseClass,
        complexityTier: (routeDetails?.complexityTier as string) || finalTier,
        protectedCategoryMatch: mutLog?.protectedCategoryMatch || false,
        protectedCategorySignal: mutLog?.protectedCategorySignal || null,
        goalValidationState: goalState,
        initialRoute: initialTier,
        initialPhaseCount,
        selectionReason: mutLog?.selectionReason || (routeDetails?.rationale as string[])?.join("; ") || "unknown",
        fallbackUsed: mutLog?.fallbackUsed || false,
        escalationHappened: escalationEvents.length > 0 || (mutLog?.escalationTriggered || false),
        escalationTrigger: mutLog?.escalationTrigger || (escalationEvents.length > 0 ? "runtime_adaptation" : null),
        escalationReason,
        phasesInjected: mutLog?.phasesInjected || escalationEvents.flatMap(e => e.phasesAdded as string[]),
        finalRoute: finalTier,
        finalTier,
        finalPhaseCount: sessionPhaseRoute.length,
        routeDepthLabel: getPublicRouteLabel(finalTier),
        calibrationFlags: mutLog?.calibrationFlags || [],
        escalationEvents,
        routeMutationLog: mutLog,
      });
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/admin/sessions/:id/execution-trace", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const sessionId = parseInt(req.params.id);
      if (isNaN(sessionId)) return res.status(400).json({ message: "Invalid session id" });
      const session = await storage.getSession(sessionId);
      if (!session) return res.status(404).json({ message: "Session not found" });
      const logs = await storage.getAuditLogs(sessionId);
      const signals = logs
        .filter(l => l.action === "phase_completion_signal" && l.details)
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
        .map(l => l.details);
      res.json({
        sessionId,
        status: session.status,
        routeProfile: session.routeProfile,
        phaseRoute: session.phaseRoute,
        signals,
      });
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });


  app.get("/api/public/token-info", async (req, res) => {
    try {
      if (!(await requireSessionToken(req, res))) return;
      const token = getSessionToken(req) as string;
      const userSession = await storage.getUserSessionByToken(token);
      let inviteLabel: string | null = null;
      let inviteCode: string | null = null;
      let remainingUses: number | null = null;
      let useCount: number | null = null;
      let maxUses: number | null = null;
      // userSession.isAdmin is a session-level flag that NEVER authorizes access to admin API routes.
      // Admin API access is exclusively gated by requireAdminToken/requireAdminAccount (account.role === "admin").
      // This value is returned here for UI/display use only (watermark suppression, invite label display,
      // frontend feature flags). No backend access gate depends on this value.
      const isAdmin = userSession?.isAdmin === true;
      let expiresAt: string | null = null;
      let creditBalance: number | null = null;
      let creditGrant: number = 0;
      if (userSession) {
        if (userSession.accountId) {
          const balance = await storage.getAccountRunBalance(userSession.accountId);
          creditBalance = balance;
        }
        const invite = await storage.getInviteCodeById(userSession.inviteCodeId);
        if (invite) {
          if (isAdmin) {
            inviteLabel = "Admin";
            inviteCode = "ADMIN";
          } else {
            inviteLabel = invite.label ?? null;
            inviteCode = invite.code;
            useCount = invite.useCount;
            maxUses = invite.maxUses;
            if (invite.expiresAt) {
              expiresAt = invite.expiresAt.toISOString();
            }
            creditGrant = invite.creditGrant ?? 0;
            remainingUses = invite.maxUses - invite.useCount;
            if (!userSession.accountId && creditGrant > 0) {
              creditBalance = Math.max(0, remainingUses);
            }
          }
        }
      }
      res.json({
        isAdmin,
        inviteLabel,
        inviteCode,
        remainingUses,
        useCount,
        maxUses,
        expiresAt,
        creditBalance,
        creditGrant,
        ...(isAdmin ? { adminIntegratedProviders: getAdminIntegratedProviders() } : {}),
      });
    } catch (err: any) {
      console.error("[PUBLIC] Error fetching token info:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.patch("/api/public/active-session/notify-email", async (req, res) => {
    try {
      if (!(await requireSessionToken(req, res))) return;
      const token = getSessionToken(req) as string;
      const userSession = await storage.getUserSessionByToken(token);
      if (!userSession) return res.status(404).json({ message: "Session not found." });
      const active = await storage.findActiveSessionByUserSession(userSession.id);
      if (!active) return res.status(404).json({ message: "No active session." });
      const { email } = req.body;
      if (!email || typeof email !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())) {
        return res.status(400).json({ message: "Invalid email." });
      }
      const updated = await storage.updateSessionNotifyEmail(active.id, email.trim());
      res.json({ success: true, email: updated.notifyEmail });
    } catch (err: any) {
      console.error("[PUBLIC] Error updating notify email:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // Lightweight public endpoint surfacing the global AI-call throttle state
  // so the UI can render a "queued behind N other run(s)" notice during
  // periods of contention. No auth required — this is process-wide load
  // information with no PII.
  app.get("/api/public/throttle-status", (_req, res) => {
    try {
      res.set("Cache-Control", "no-store");
      res.json(getConcurrencyStats());
    } catch (err: any) {
      console.error("[PUBLIC] Error fetching throttle status:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/public/active-session", async (req, res) => {
    try {
      if (!(await requireSessionToken(req, res))) return;
      const token = getSessionToken(req) as string;
      const userSession = await storage.getUserSessionByToken(token);
      if (!userSession) return res.json({ activeSession: null, recentSession: null });
      const active = await storage.findActiveSessionByUserSession(userSession.id);
      if (active) {
        return res.json({
          activeSession: {
            id: active.id,
            status: active.status,
            notifyEmail: active.notifyEmail ?? null,
          },
          recentSession: null,
        });
      }
      const recent = await storage.findRecentSessionByUserSession(userSession.id);
      if (recent && (recent.status === "completed" || recent.status === "completed_with_errors" || recent.status === "hardlocked" || recent.status === "hardlocked_reviewable" || recent.status === "failed" || recent.status === "knowledge_gap")) {
        return res.json({
          activeSession: null,
          recentSession: {
            id: recent.id,
            status: recent.status,
          },
        });
      }
      return res.json({ activeSession: null, recentSession: null });
    } catch (err: any) {
      console.error("[PUBLIC] Error checking active session:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.post("/api/public/prepare-new-run", async (req, res) => {
    try {
      if (!(await requireSessionToken(req, res))) return;
      const token = getSessionToken(req) as string;
      const result = await storage.prepareNewRun(token, 1);
      if (!result.ok) {
        const status = result.viewOnly ? 403 : result.reason?.includes("in progress") ? 409 : 403;
        return res.status(status).json({ message: result.reason, ...(result.viewOnly ? { viewOnly: true } : {}) });
      }
      return res.json({ ok: true, creditBalance: result.creditBalance, creditCost: result.creditCost });
    } catch (err: any) {
      console.error("[PUBLIC] Error preparing new run:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/public/account/balance", async (req, res) => {
    try {
      const authAccount = await getAuthenticatedAccount(req);
      if (!authAccount) return res.status(401).json({ message: "Not authenticated." });
      const balance = await storage.getAccountRunBalance(authAccount.id);
      return res.json({ runBalance: balance });
    } catch (err: any) {
      console.error("[PUBLIC] Error fetching account balance:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/public/credit-packs", async (_req, res) => {
    try {
      const packs = await storage.listCreditPacks();
      const activePacks = packs.filter(p => p.isActive);
      return res.json(activePacks);
    } catch (err: any) {
      console.error("[PUBLIC] Error fetching credit packs:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/public/system-stats", async (_req, res) => {
    try {
      const totalSessions = await storage.getTotalSessionCount();
      const { isEmailConfigured } = await import("./lib/email-service");
      res.json({ active: totalSessions > 0, emailCapable: isEmailConfigured() });
    } catch (err: any) {
      console.error("[PUBLIC] Error fetching system stats:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // --- LIVE INPUT ANALYZER (debounced, fires while user is typing — sub-1s) ---
  // Per-key sliding-window rate limiter. In-process is sufficient: this endpoint is cheap-LLM
  // backed and we only need to defend against denial-of-wallet abuse from a single IP/token.
  // For the analyzer endpoint we cap at 30 req/min per key.
  // For telemetry we cap at 60 req/min per key.
  const liveInputRateBuckets = new Map<string, number[]>();
  function liveInputRateCheck(key: string, limit: number, windowMs: number): boolean {
    const now = Date.now();
    const cutoff = now - windowMs;
    const arr = liveInputRateBuckets.get(key) ?? [];
    const recent = arr.filter(t => t > cutoff);
    if (recent.length >= limit) {
      liveInputRateBuckets.set(key, recent);
      return false;
    }
    recent.push(now);
    liveInputRateBuckets.set(key, recent);
    return true;
  }
  // Periodic janitor so the bucket map cannot grow without bound.
  setInterval(() => {
    const cutoff = Date.now() - 5 * 60_000;
    for (const [k, arr] of liveInputRateBuckets) {
      const trimmed = arr.filter(t => t > cutoff);
      if (trimmed.length === 0) liveInputRateBuckets.delete(k);
      else liveInputRateBuckets.set(k, trimmed);
    }
  }, 60_000).unref();

  function liveInputRateKey(req: Request): string {
    const tok = getSessionToken(req);
    if (tok) return `tok:${tok}`;
    return `ip:${getClientIp(req)}`;
  }

  app.post("/api/public/live-input-analyze", async (req, res) => {
    try {
      if (!(await requireSessionToken(req, res))) return;
      const rateKey = liveInputRateKey(req);
      if (!liveInputRateCheck(`analyze:${rateKey}`, 30, 60_000)) {
        return res.status(429).json({ error: "Too many live-input requests. Please slow down." });
      }
      const body = (req.body ?? {}) as { input?: unknown };
      if (typeof body.input !== "string") {
        return res.status(400).json({ error: "Input must be a string" });
      }
      const trimmed = body.input.trim();
      if (!trimmed) {
        return res.json({
          contradictions: [], assumptions: [], missingContext: [],
          difficultyEstimate: "express", inevitable: false, skipped: true,
        });
      }
      // Hard cap to keep analyzer cheap.
      const capped = trimmed.slice(0, 4000);
      const { analyzeLiveInput } = await import("./lib/runtime/live-input-analyzer");
      const result = await analyzeLiveInput(capped);
      return res.json({
        contradictions: result.contradictions,
        assumptions: result.assumptions,
        missingContext: result.missingContext,
        difficultyEstimate: result.difficultyEstimate,
        inevitable: result.inevitable,
        durationMs: result.durationMs,
        skipped: result.skipped,
      });
    } catch (err: any) {
      logApiError(req, err, "live-input-analyze");
      return res.status(500).json({ error: "Live analyzer failed" });
    }
  });

  // --- LIVE INPUT TELEMETRY (track edit-after-flag vs submit-anyway behavior) ---
  app.post("/api/public/live-input-telemetry", async (req, res) => {
    try {
      if (!(await requireSessionToken(req, res))) return;
      if (!liveInputRateCheck(`telemetry:${liveInputRateKey(req)}`, 60, 60_000)) {
        return res.status(429).json({ error: "Too many telemetry events." });
      }
      const body = (req.body ?? {}) as { event?: unknown; flagCounts?: unknown; sessionId?: unknown };
      const validEvents = new Set(["flags_seen", "flags_edited_away", "submitted_with_flags", "submitted_without_flags"]);
      if (typeof body.event !== "string" || !validEvents.has(body.event)) {
        return res.status(400).json({ error: "Invalid event" });
      }
      const event = body.event;
      const numericSessionId = typeof body.sessionId === "number" ? body.sessionId : null;
      const fc = (body.flagCounts && typeof body.flagCounts === "object" && body.flagCounts !== null)
        ? body.flagCounts as Record<string, unknown>
        : {};
      const safeFlagCounts = {
        contradictions: Number(fc.contradictions) || 0,
        assumptions: Number(fc.assumptions) || 0,
        missingContext: Number(fc.missingContext) || 0,
      };
      try {
        await storage.createAuditLog({
          sessionId: numericSessionId,
          action: "live_input_telemetry",
          details: { event, flagCounts: safeFlagCounts, timestamp: Date.now() },
        });
      } catch (e) {
        console.warn("[LIVE-INPUT-TELEMETRY] audit write failed:", (e instanceof Error ? e.message : String(e)));
      }
      return res.json({ ok: true });
    } catch (err: any) {
      logApiError(req, err, "live-input-telemetry");
      return res.status(500).json({ error: "Telemetry failed" });
    }
  });

  // --- ADMIN: aggregate live-input-telemetry to expose edit-vs-submit behavior ---
  // See replit.md "Live Input Telemetry Aggregation" for the metric definitions.
  app.get("/api/admin/live-input-telemetry", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;

      const fromParam = typeof req.query.from === "string" ? req.query.from : undefined;
      const toParam = typeof req.query.to === "string" ? req.query.to : undefined;
      const format = typeof req.query.format === "string" ? req.query.format.toLowerCase() : "json";
      const fromDate = fromParam ? new Date(fromParam) : new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
      const toDate = toParam ? new Date(toParam) : new Date();
      if (isNaN(fromDate.getTime()) || isNaN(toDate.getTime())) {
        return res.status(400).json({ error: "Invalid date format for 'from' or 'to' parameter" });
      }

      const rowsResult = await db.execute(sql`
        SELECT id, session_id, details, created_at
        FROM audit_logs
        WHERE action = 'live_input_telemetry'
          AND created_at >= ${fromDate} AND created_at <= ${toDate}
        ORDER BY created_at ASC
      `);
      const rows = rowsResult.rows as Array<{
        id: number; session_id: number | null;
        details: { event?: string; flagCounts?: { contradictions?: number; assumptions?: number; missingContext?: number }; timestamp?: number } | null;
        created_at: Date;
      }>;

      type Event = "flags_seen" | "flags_edited_away" | "submitted_with_flags" | "submitted_without_flags";
      const validEvents = new Set<Event>(["flags_seen", "flags_edited_away", "submitted_with_flags", "submitted_without_flags"]);

      const eventCounts: Record<Event, number> = {
        flags_seen: 0, flags_edited_away: 0, submitted_with_flags: 0, submitted_without_flags: 0,
      };
      const sessionsWithEvent: Record<Event, Set<string>> = {
        flags_seen: new Set(), flags_edited_away: new Set(),
        submitted_with_flags: new Set(), submitted_without_flags: new Set(),
      };
      const flagSums = { contradictions: 0, assumptions: 0, missingContext: 0 };
      let flagSeenSamples = 0;

      for (const r of rows) {
        const ev = r.details?.event as Event | undefined;
        if (!ev || !validEvents.has(ev)) continue;
        eventCounts[ev]++;
        // Group by session_id when present, otherwise by row id so anonymous rows still count once.
        const key = r.session_id != null ? `s:${r.session_id}` : `r:${r.id}`;
        sessionsWithEvent[ev].add(key);
        if (ev === "flags_seen" && r.details?.flagCounts) {
          const fc = r.details.flagCounts;
          flagSums.contradictions += Number(fc.contradictions) || 0;
          flagSums.assumptions += Number(fc.assumptions) || 0;
          flagSums.missingContext += Number(fc.missingContext) || 0;
          flagSeenSamples++;
        }
      }

      const flaggedSessions = sessionsWithEvent.flags_seen.size;
      const editedAwaySessions = new Set(
        [...sessionsWithEvent.flags_edited_away].filter(k => sessionsWithEvent.flags_seen.has(k))
      ).size;
      const submittedWithFlagsSessions = new Set(
        [...sessionsWithEvent.submitted_with_flags].filter(k => sessionsWithEvent.flags_seen.has(k))
      ).size;
      const submittedWithoutFlagsSessions = new Set(
        [...sessionsWithEvent.submitted_without_flags].filter(k => sessionsWithEvent.flags_seen.has(k))
      ).size;

      const safeRate = (n: number, d: number) => d > 0 ? Math.round((n / d) * 1000) / 10 : 0;

      const summary = {
        windowFrom: fromDate.toISOString(),
        windowTo: toDate.toISOString(),
        totalEvents: rows.length,
        eventCounts,
        flaggedSessions,
        editedAwaySessions,
        submittedWithFlagsSessions,
        submittedWithoutFlagsSessions,
        editAwayRatePct: safeRate(editedAwaySessions, flaggedSessions),
        submitAnywayRatePct: safeRate(submittedWithFlagsSessions, flaggedSessions),
        flagCategoryTotals: flagSums,
        flagCategoryAverages: flagSeenSamples > 0 ? {
          contradictions: Math.round((flagSums.contradictions / flagSeenSamples) * 100) / 100,
          assumptions: Math.round((flagSums.assumptions / flagSeenSamples) * 100) / 100,
          missingContext: Math.round((flagSums.missingContext / flagSeenSamples) * 100) / 100,
        } : { contradictions: 0, assumptions: 0, missingContext: 0 },
      };

      if (format === "csv") {
        const escape = (v: unknown) => {
          if (v === null || v === undefined) return "";
          const s = String(v);
          return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
        };
        const header = ["id", "created_at", "session_id", "event", "contradictions", "assumptions", "missing_context"];
        const lines = [header.join(",")];
        for (const r of rows) {
          const ev = r.details?.event ?? "";
          const fc = r.details?.flagCounts ?? {};
          lines.push([
            r.id,
            new Date(r.created_at).toISOString(),
            r.session_id ?? "",
            ev,
            Number(fc.contradictions) || 0,
            Number(fc.assumptions) || 0,
            Number(fc.missingContext) || 0,
          ].map(escape).join(","));
        }
        res.setHeader("Content-Type", "text/csv; charset=utf-8");
        res.setHeader(
          "Content-Disposition",
          `attachment; filename="live-input-telemetry-${fromDate.toISOString().slice(0, 10)}-to-${toDate.toISOString().slice(0, 10)}.csv"`
        );
        return res.send(lines.join("\n"));
      }

      return res.json({ summary, rows });
    } catch (err: any) {
      logApiError(req, err, "admin-live-input-telemetry");
      return res.status(500).json({ error: "Failed to aggregate live-input telemetry" });
    }
  });

  // --- ADMIN: provider in-flight coalescer metrics (Task #907 / #948) ---
  // Surfaces how much upstream provider traffic is being avoided by the
  // in-flight coalescer. See server/lib/runtime/providers/coalescer.ts for
  // the metric definitions. Per-call structured telemetry is also emitted
  // to stdout (tag: `provider_coalescer_call`) when
  // `PROVIDER_COALESCER_LOG=1` is set in the runtime environment.
  app.get("/api/admin/coalescer-metrics", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const m = getCoalescerMetrics();
      const inFlight = getInFlightCount();
      const denom = m.totalCalls;
      const savingsRatio = denom > 0 ? m.coalescedWaiters / denom : 0;
      return res.json({
        metrics: m,
        inFlight,
        savingsRatio,
        savingsPct: Math.round(savingsRatio * 10000) / 100,
        perCallLogTag: "provider_coalescer_call",
        perCallLogEnvVar: "PROVIDER_COALESCER_LOG",
      });
    } catch (err: any) {
      logApiError(req, err, "admin-coalescer-metrics");
      return res.status(500).json({ error: "Failed to read coalescer metrics" });
    }
  });

  app.post("/api/admin/coalescer-metrics/reset", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      resetCoalescerMetrics();
      return res.json({ ok: true, metrics: getCoalescerMetrics() });
    } catch (err: any) {
      logApiError(req, err, "admin-coalescer-metrics-reset");
      return res.status(500).json({ error: "Failed to reset coalescer metrics" });
    }
  });

  // --- ADMIN: bench failure-patterns report (Task #1179) ---
  // Surfaces the latest `failure-patterns.json` written by the bench-capture
  // harness. The shape is defined in scripts/benchmarks/failure-patterns.ts
  // (FailurePatternsReport). Returns { exists: false } when no captured
  // baseline has been written yet so the UI can show an empty-state.
  app.get("/api/admin/failure-patterns", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const fs = await import("fs");
      const filePath = join(process.cwd(), "benchmarks/baseline/failure-patterns.json");
      if (!fs.existsSync(filePath)) {
        return res.json({
          exists: false,
          relativePath: "benchmarks/baseline/failure-patterns.json",
        });
      }
      const stat = fs.statSync(filePath);
      const raw = fs.readFileSync(filePath, "utf8");
      let report: unknown;
      try {
        report = JSON.parse(raw);
      } catch (parseErr) {
        logApiError(req, parseErr, "admin-failure-patterns-parse");
        return res.status(500).json({
          error: "failure-patterns.json could not be parsed",
        });
      }
      return res.json({
        exists: true,
        relativePath: "benchmarks/baseline/failure-patterns.json",
        fileMtimeMs: stat.mtimeMs,
        fileSizeBytes: stat.size,
        report,
      });
    } catch (err: any) {
      logApiError(req, err, "admin-failure-patterns");
      return res.status(500).json({ error: "Failed to read failure-patterns.json" });
    }
  });

  // --- DOCUMENT UPLOAD (server-side PDF/text extraction, Task #1311) ---
  const uploadMemory = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 50 * 1024 * 1024 },
    fileFilter: (_req, _file, cb) => {
      cb(null, true);
    },
  });

  app.post("/api/public/upload-document", uploadMemory.single("file"), async (req, res) => {
    try {
      if (!(await requireSessionToken(req, res))) return;

      // Task #1527 — NDA gate (fail-closed) for document uploads.
      const uploadIsAdmin = await checkIsAdmin(req);
      if (!uploadIsAdmin) {
        const uploadToken = getSessionToken(req);
        const uploadSession = uploadToken ? await storage.getUserSessionByToken(uploadToken) : undefined;
        if (uploadSession?.inviteCodeId) {
          const ndaCheck = await storage.checkNdaAcceptance(uploadSession.inviteCodeId, uploadSession.id);
          if (ndaCheck.required && !ndaCheck.accepted) {
            return res.status(403).json({ error: "NDA_REQUIRED", message: "You must accept the confidentiality agreement before uploading documents.", ndaVersionId: ndaCheck.versionId });
          }
          if (ndaCheck.required && ndaCheck.accepted) {
            const caps = getNdaTierCaps(ndaCheck.accessTier);
            if (!caps.allowUpload) {
              return res.status(403).json({ error: "NDA_TIER_INSUFFICIENT", message: "Your access tier does not permit document uploads. Please contact your account manager to upgrade." });
            }
          }
        }
      }

      const file = req.file as Express.Multer.File | undefined;
      if (!file) {
        return res.status(400).json({ error: "No file uploaded" });
      }

      const filename = file.originalname || "document";
      const mimeType = file.mimetype || "application/octet-stream";
      const nameLower = filename.toLowerCase();
      const isPdf = mimeType === "application/pdf" || nameLower.endsWith(".pdf");
      const isDocx = mimeType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" || nameLower.endsWith(".docx");

      if (!isPdf && !isDocx) {
        return res.status(422).json({ error: "Only PDF and Word (.docx) files are supported for document upload. For other content, please paste it directly." });
      }

      // Task #1311 (rev2): server-side context budget. Truncation contract is
      // handled by applyAttachmentTruncation in shared/attachment-truncation.ts
      // so the same logic is independently testable as a regression fixture.
      let extractedText = "";
      if (isPdf) {
        try {
          const { PDFParse } = await import("pdf-parse");
          const parser = new PDFParse({ data: new Uint8Array(file.buffer) });
          const result = await parser.getText();
          extractedText = result.text?.trim() ?? "";
        } catch (pdfErr: unknown) {
          console.warn(`[upload-document] pdf-parse failed for "${filename}":`, (pdfErr instanceof Error ? pdfErr.message : String(pdfErr)));
          return res.status(422).json({ error: "Could not extract text from this PDF. It may be password-protected or image-only." });
        }
        if (!extractedText) {
          return res.status(422).json({ error: "This PDF contains no extractable text. Please use an image or paste the text manually." });
        }
      } else {
        try {
          const mammoth = await import("mammoth");
          const result = await mammoth.extractRawText({ buffer: file.buffer });
          extractedText = result.value?.trim() ?? "";
        } catch (docxErr: unknown) {
          console.warn(`[upload-document] mammoth failed for "${filename}":`, (docxErr instanceof Error ? docxErr.message : String(docxErr)));
          return res.status(422).json({ error: "Could not extract text from this Word document. It may be corrupted or password-protected." });
        }
        if (!extractedText) {
          return res.status(422).json({ error: "This Word document contains no extractable text. Please paste the text manually." });
        }
      }

      // Task #1325C: capture provenance data from original extracted text BEFORE truncation
      const originalCharCount = extractedText.length;
      const provenanceHash = createHash("sha256").update(extractedText).digest("hex");
      const extractionMethod: ExtractionMethod = isPdf ? "pdf-parse" : "mammoth";

      // Task #1325D: retain full pre-truncation text for chunking.
      // The chunk pipeline runs on the complete extracted text so the 500-chunk
      // ceiling is the only materialization limit — not the 150k legacy cap.
      // The legacy prompt-flattening path (retry-manager.ts) is unmodified.
      const fullExtractedText = extractedText;

      const { applyAttachmentTruncation } = await import("../shared/attachment-truncation");
      const truncResult = applyAttachmentTruncation(extractedText);
      extractedText = truncResult.extractedText;
      const wasTruncated = truncResult.wasTruncated;

      const storedCharCount = extractedText.length;

      const runToken = getSessionToken(req) as string | undefined;
      const runUserSession = runToken ? await storage.getUserSessionByToken(runToken) : undefined;

      const doc = await storage.createSourceDocument({
        userSessionId: runUserSession?.id ?? undefined,
        sessionId: null,
        filename,
        mimeType,
        extractedText,
        charCount: truncResult.charCount,
        wasTruncated,
        provenanceHash,
        extractionMethod,
        originalCharCount,
        storedCharCount,
        ingestionStatus: "pending",
      });

      // Task #1325C: emit structured ingestion audit log entry.
      // No session exists at upload time so sessionId is null (allowed by schema).
      storage.createAuditLog({
        sessionId: null,
        action: "document_ingested",
        details: {
          documentId: doc.id,
          filename,
          mimeType,
          extractionMethod,
          provenanceHash,
          originalCharCount,
          storedCharCount,
          wasTruncated,
          ingestionStatus: "pending",
          userSessionId: runUserSession?.id ?? undefined,
        },
      }).catch((auditErr: unknown) => {
        console.warn("[upload-document] ingestion audit write failed (non-fatal):", auditErr instanceof Error ? auditErr.message : String(auditErr));
      });

      // Task #1325D: deterministic chunking & ingestion audit logs.
      // Runs immediately after provenance recording; never blocks the HTTP response.
      // Chunking runs on the FULL pre-truncation text (fullExtractedText) so the
      // 500-chunk ceiling is the only materialization limit. The legacy
      // prompt-flattening path in retry-manager.ts uses the truncated extractedText
      // stored in source_documents.extractedText and is unmodified.
      (async () => {
        try {
          const { chunkDocument } = await import("./lib/attachment/chunker");

          // ATTACHMENT_INGESTION_START
          await storage.createAuditLog({
            sessionId: null,
            action: "attachment_ingestion_start",
            eventCategory: "ATTACHMENT_INGESTION",
            details: {
              documentId: doc.id,
              extractionMethod,
              originalCharCount,
            },
          });

          // Chunk the full pre-truncation text — not the 150k-capped version.
          const chunkResult = chunkDocument(fullExtractedText);

          // ATTACHMENT_TRUNCATION — fires only when the 500-chunk ceiling was reached.
          if (chunkResult.wasTruncated) {
            await storage.createAuditLog({
              sessionId: null,
              action: "attachment_truncation",
              eventCategory: "ATTACHMENT_INGESTION",
              details: {
                documentId: doc.id,
                chunksStored: chunkResult.chunks.length,
                chunksWouldHaveBeenRequired: chunkResult.totalChunksIfUnlimited,
                truncationThreshold: 500,
                extractedTextLength: fullExtractedText.length,
                charsDiscarded: chunkResult.charsDiscarded,
              },
            });
          }

          // Persist all materialised chunks and atomically update ingestion status.
          // insertDocumentChunksAndFinalize wraps both writes in a transaction
          // so partial success (chunks stored but status not updated) cannot occur.
          // ON CONFLICT DO NOTHING guards against duplicate rows on retries.
          const chunkRows = chunkResult.chunks.map(c => ({
            sourceDocumentId: doc.id,
            chunkIndex: c.chunkIndex,
            content: c.content,
            charCount: c.charCount,
            byteRangeStart: c.byteRangeStart,
            byteRangeEnd: c.byteRangeEnd,
          }));
          await storage.insertDocumentChunksAndFinalize(doc.id, chunkRows, chunkResult.chunks.length);

          // ATTACHMENT_CHUNKED
          await storage.createAuditLog({
            sessionId: null,
            action: "attachment_chunked",
            eventCategory: "ATTACHMENT_INGESTION",
            details: {
              documentId: doc.id,
              chunkCount: chunkResult.chunks.length,
              wasTruncated: chunkResult.wasTruncated,
            },
          });

          // ATTACHMENT_INGESTION_COMPLETE
          await storage.createAuditLog({
            sessionId: null,
            action: "attachment_ingestion_complete",
            eventCategory: "ATTACHMENT_INGESTION",
            details: {
              documentId: doc.id,
              finalChunkCount: chunkResult.chunks.length,
            },
          });
        } catch (chunkErr: unknown) {
          console.warn("[upload-document] chunking failed (non-fatal):", chunkErr instanceof Error ? chunkErr.message : String(chunkErr));
          // ATTACHMENT_INGESTION_FAILED
          storage.createAuditLog({
            sessionId: null,
            action: "attachment_ingestion_failed",
            eventCategory: "ATTACHMENT_INGESTION",
            details: {
              documentId: doc.id,
              errorReason: chunkErr instanceof Error ? chunkErr.message : String(chunkErr),
            },
          }).catch(() => {});
          storage.updateSourceDocumentIngestion(doc.id, 0, "failed").catch(() => {});
        }
      })();

      return res.json({
        documentId: doc.id,
        filename: doc.filename,
        charCount: doc.charCount,
        wasTruncated: doc.wasTruncated,
      });
    } catch (err: any) {
      if (err?.code === "LIMIT_FILE_SIZE") {
        return res.status(413).json({ error: "File exceeds the 50MB size limit." });
      }
      logApiError(req, err, "upload-document");
      return res.status(500).json({ error: "Document upload failed. Please try again." });
    }
  });

  // --- PRE-SCAN (detect contradictions/ambiguity before execution) ---
  app.post("/api/public/pre-scan", async (req, res) => {
    try {
      if (!(await requireSessionToken(req, res))) return;
      const { input } = req.body;
      if (typeof input !== "string" || !input.trim()) {
        return res.status(400).json({ error: "Input is required" });
      }
      const trimmed = input.trim().slice(0, 10000);
      const { runPreScan } = await import("./lib/runtime/pre-scan-service");
      const result = await runPreScan(trimmed);
      return res.json({ questions: result.questions, skipped: result.skipped });
    } catch (err: any) {
      logApiError(req, err, "pre-scan");
      return res.status(500).json({ error: "Pre-scan failed" });
    }
  });

  // --- PUBLIC RUN (no internals exposed) ---
  app.post("/api/public/run", async (req, res) => {
    let _sessionRef: Session | null = null;
    try {
      if (isDrainingMode()) {
        return res.status(503).json({ message: "Server is restarting. Please try again in a moment." });
      }

      if (!(await requireSessionToken(req, res))) return;

      const { input, provider: _reqProvider = "openai", userApiKey, inputContentType: userContentType, imageData, analysisType: rawAnalysisType, deviceInfo: rawDeviceInfo, executionMode: rawExecutionMode, interactionSignal: rawInteractionSignal, byokProvider: rawByokProvider, byokApiKey: rawByokApiKey, liveInputFlags: rawLiveInputFlags, documentId: rawDocumentId } = req.body;
      // Task #1547 — mutable so the preflight can silently substitute an exhausted
      // primary with the first viable fallback before any session row is created.
      let provider: string = _reqProvider;

      // Live-input pre-submission flags carried from the client analyzer (Task #756).
      // These are guidance, not gates — they're persisted as an audit event so the run's
      // narration can echo "we submitted with these N known gaps".
      const sanitizedLiveInputFlags: {
        contradictions: Array<{ id: string; text: string }>;
        assumptions: Array<{ id: string; text: string }>;
        missingContext: Array<{ id: string; text: string }>;
        difficultyEstimate?: string;
      } | null = (() => {
        if (!rawLiveInputFlags || typeof rawLiveInputFlags !== "object") return null;
        const flagsRecord = rawLiveInputFlags as Record<string, unknown>;
        const sanitizeList = (arr: unknown): Array<{ id: string; text: string }> => {
          if (!Array.isArray(arr)) return [];
          const out: Array<{ id: string; text: string }> = [];
          for (let i = 0; i < arr.length && out.length < 3; i++) {
            const raw = arr[i];
            if (!raw || typeof raw !== "object") continue;
            const item = raw as Record<string, unknown>;
            const text = typeof item.text === "string" ? item.text.slice(0, 200) : "";
            if (!text.trim()) continue;
            const id = typeof item.id === "string" && item.id ? item.id.slice(0, 40) : `f${i + 1}`;
            out.push({ id, text });
          }
          return out;
        };
        const contradictions = sanitizeList(flagsRecord.contradictions);
        const assumptions = sanitizeList(flagsRecord.assumptions);
        const missingContext = sanitizeList(flagsRecord.missingContext);
        const difficultyEstimate = typeof flagsRecord.difficultyEstimate === "string"
          ? flagsRecord.difficultyEstimate.slice(0, 20)
          : undefined;
        if (contradictions.length === 0 && assumptions.length === 0 && missingContext.length === 0) return null;
        return { contradictions, assumptions, missingContext, difficultyEstimate };
      })();

      const executionModeUser: "express" | "analyze" | null =
        rawExecutionMode === "express" ? "express" :
        rawExecutionMode === "analyze" ? "analyze" : null;

      if (typeof input !== "string") {
        return res.status(400).json({ error: "Input must be a string" });
      }

      const analysisType = rawAnalysisType && typeof rawAnalysisType === "object"
        && typeof rawAnalysisType.categoryId === "string" && typeof rawAnalysisType.typeId === "string"
        ? { categoryId: rawAnalysisType.categoryId, typeId: rawAnalysisType.typeId }
        : undefined;

      const runToken = getSessionToken(req) as string | undefined;
      const runUserSession = runToken ? await storage.getUserSessionByToken(runToken) : undefined;
      const isAdminSession = await checkIsAdmin(req);

      // Task #1527 — Server-side NDA gate enforcement (fail-closed).
      // Non-admin sessions tied to an invite code with ndaRequired=true must have
      // an acceptance record on file. Any storage failure propagates and blocks (fail-closed).
      // ndaRunCheck is declared in outer scope so the acceptanceEventId can be linked to the
      // session audit trail after the session is created (for replayable proof chain).
      let ndaRunCheck: Awaited<ReturnType<typeof storage.checkNdaAcceptance>> | null = null;
      if (!isAdminSession && runUserSession?.inviteCodeId) {
        ndaRunCheck = await storage.checkNdaAcceptance(runUserSession.inviteCodeId, runUserSession.id);
        if (ndaRunCheck.required && !ndaRunCheck.accepted) {
          return res.status(403).json({
            error: "NDA_REQUIRED",
            message: "You must accept the confidentiality agreement before running a protocol analysis.",
            ndaVersionId: ndaRunCheck.versionId,
          });
        }
        if (ndaRunCheck.required && ndaRunCheck.accepted) {
          const caps = getNdaTierCaps(ndaRunCheck.accessTier);
          if (!caps.allowAnalysis) {
            return res.status(403).json({ error: "NDA_TIER_INSUFFICIENT", message: "Your access tier does not permit protocol analysis runs." });
          }
        }
      }

      const clientIp = getClientIp(req);

      const isLocalhost = clientIp === "127.0.0.1" || clientIp === "::1";

      // Task #1202 Phase A — validation-bypass lane. When VALIDATION_BYPASS_SECRET
      // is unset (the default everywhere) `verifyValidationBypass` returns
      // `{ ok: false }` and this branch is a no-op. When set on production, an
      // operator running the persona-stress harness can present a per-IP / per-day
      // HMAC token here to skip the ban gate WITHOUT being promoted to admin
      // mode (`isAdminSession` is intentionally not flipped — the 14 admin-only
      // branches inside this handler still bind only to the admin session).
      const bypassRunGate: ValidationBypassResult = verifyValidationBypass(
        readBypassHeader(req.headers as Record<string, unknown>),
        clientIp,
      );
      if (bypassRunGate.ok) {
        // Informational pre-session trace only — not the canonical QA allowance event.
        // Canonical event (with all required fields) is emitted after session creation.
        const qaPromptId = (req.headers["x-qa-prompt-id"] as string | undefined) ?? null;
        console.info(
          `[validation-bypass:info] route=/api/public/run ip=${clientIp} tokenId=${bypassRunGate.tokenId} prompt_id=${qaPromptId ?? "null"} timestamp=${new Date().toISOString()}`,
        );
      }

      if (!isLocalhost && !isAdminSession && !bypassRunGate.ok) {
        const RUN_LIMIT = 10;
        const HARDLOCK_LIMIT = 3;
        const WINDOW_MIN = 60;
        const existingBan = await storage.getIpBan(clientIp);
        if (existingBan?.isPermanent) {
          // Pre-#1202 legacy rows have `expiresAt = null` — those are truly
          // permanent (cleared only by a manual `removeIpBan` call) so we
          // pass `null` to omit `Retry-After` / `X-RateLimit-Reset` rather
          // than emit a synthetic timestamp the gate will not actually
          // honor. Newer "permanent" rows (3+ offenses, #1202+) decay at
          // `expiresAt` (≈7 days) and surface an honest countdown.
          setRateLimitHeaders(res, { resetAt: existingBan.expiresAt ?? null, limit: RUN_LIMIT, remaining: 0 });
          return res.status(403).json({ message: "You've been permanently banned. Go find somewhere else to be." });
        }

        const [recentCount, hardlockCount] = await Promise.all([
          storage.countRecentSessionsByIp(clientIp, WINDOW_MIN),
          storage.countRecentHardlocksByIp(clientIp, WINDOW_MIN),
        ]);

        if (recentCount >= RUN_LIMIT || hardlockCount >= HARDLOCK_LIMIT) {
          const ban = await storage.recordIpOffense(clientIp);
          // `expiresAt` is set by `recordIpOffense` per the tiered schedule
          // (1h/6h/7d). Fall back to a 1-hour reset if a legacy row was
          // updated in flight without an `expiresAt`.
          const resetAt = ban.expiresAt ?? new Date(Date.now() + 60 * 60 * 1000);
          setRateLimitHeaders(res, { resetAt, limit: RUN_LIMIT, remaining: 0 });
          if (ban.isPermanent) {
            return res.status(403).json({ message: "You've been permanently banned. Go find somewhere else to be." });
          }
          if (ban.offenseCount >= 2) {
            return res.status(429).json({ message: "Final warning: further abuse will result in permanent restriction." });
          }
          return res.status(429).json({ message: "Too many requests. Please wait before submitting again." });
        }
      }

      const documentId: number | null = typeof rawDocumentId === "number" && rawDocumentId > 0 ? rawDocumentId : null;

      if (!input.trim() && !documentId) {
        return res.status(400).json({ message: "Input is required" });
      }

      // Input length cap — admin sessions have no limit; public users capped at 200,000 chars
      if (!isAdminSession && input.length > 200000) {
        return res.status(400).json({ message: "Input too long. Maximum 200,000 characters." });
      }

      let multiQuestionWarning: string | null = null;
      const multiQuestionCheck = detectMultipleQuestions(input);
      if (multiQuestionCheck.isMultiQuestion) {
        multiQuestionWarning = "Note: Your input contains multiple questions. Each use is designed for one question or decision — credits will be consumed per submission.";
      }

      if (isAtomicBypassCandidate(input.trim())) {
        const evalResult = safeEvalArithmetic(input.trim());
        if (evalResult.success) {
          return res.json({ bypass: true, result: evalResult.result, label: "Quick Response" });
        }
      }

      const resolvedUserApiKey = (provider !== "openai" && !userApiKey && isAdminSession)
        ? resolveAdminApiKey(provider)
        : userApiKey;

      if (provider !== "openai" && !resolvedUserApiKey) {
        if (isAdminSession) {
          return res.status(400).json({ message: `No server-side API key configured for provider "${provider}". Set the appropriate environment variable.` });
        }
        return res.status(400).json({ message: `Provider "${provider}" requires a user-supplied API key.` });
      }

      // Preflight: check both runtime exhaustion state AND probe-detected health.
      // If the primary is exhausted/unhealthy but a viable fallback exists, silently
      // substitute the fallback before the session row is created (no 503).
      // Only return 503 when NO viable candidate exists at all.
      {
        const _probedHealth = getProviderHealth() as unknown as Record<string, { status: string }>;
        const _isUnhealthy = (p: string) => {
          if (isProviderCreditExhausted(p as ProviderName)) return true;
          const st = _probedHealth[p]?.status;
          return st === "credits_exhausted" || st === "auth_invalid";
        };
        if (_isUnhealthy(provider)) {
          const viableChain = getFailoverProviders(provider as ProviderName).filter(
            p => !_isUnhealthy(p),
          );
          if (viableChain.length === 0) {
            return res.status(503).json({
              error: "PROVIDER_UNAVAILABLE",
              message: "The selected AI provider is temporarily unavailable (credit limit reached). Please try again later or select a different provider.",
            });
          }
          // Substitute the first viable fallback transparently.
          const substituted = viableChain[0];
          console.warn(`[PREFLIGHT] Session request: substituting exhausted/unhealthy provider "${provider}" with "${substituted}" before session creation`);
          storage.createAuditLog({
            sessionId: -1,
            action: "preflight_provider_substitution",
            details: { requestedProvider: provider, substitutedProvider: substituted, reason: "exhausted_or_unhealthy" },
          }).catch(() => {});
          provider = substituted;
        }
      }

      const inputContentType: "interpretive" | "factual" =
        (userContentType === "interpretive" || userContentType === "factual")
          ? userContentType
          : detectInputContentType(input);

      const protocols = await storage.getProtocols();
      if (!protocols.length) {
        return res.status(503).json({ message: "No protocol available" });
      }
      const protocol = protocols[0];

      const lowDepthCandidate = isLowDepthCandidate(input.trim());

      // Task #607: Run authoritative route-family classifier BEFORE any phase graph construction.
      // The locked family is used to drive ethics graph selection, DRA supplemental checks,
      // and phase execution governance in phase-controller.
      // initRouteAuditSession is called after session creation (requires session.id).
      let _classifierResult: import("./lib/runtime/route-families").RouteFamilyClassification | null = null;
      let _lockedRouteFamily: string | null = null;
      try {
        const { classifyRouteFamily: _classifyFn, SAFE_FALLBACK_ROUTE: _SAFE_ROUTE } = await import("./lib/runtime/route-families");
        _classifierResult = _classifyFn(input);
        _lockedRouteFamily = _classifierResult.routeFamily;
        if (!_lockedRouteFamily) {
          // Classifier returned no family — force safe fallback to prevent unclassified execution
          _lockedRouteFamily = _SAFE_ROUTE;
          console.warn(`[ROUTE-FAMILY] Classifier returned no family — forced to safe fallback route: ${_SAFE_ROUTE}`);
        }
      } catch (_classifyErr) {
        // Classifier failed — force safe fallback route (no prompt enters execution without a lock)
        try {
          const { SAFE_FALLBACK_ROUTE: _SAFE_ROUTE_FALLBACK } = await import("./lib/runtime/route-families");
          _lockedRouteFamily = _SAFE_ROUTE_FALLBACK;
          console.error(`[ROUTE-FAMILY] Pre-execution classifier failed — forced to safe fallback route: ${_SAFE_ROUTE_FALLBACK}`, _classifyErr);
        } catch {
          console.error("[ROUTE-FAMILY] Pre-execution classifier and fallback import both failed:", _classifyErr);
        }
      }

      let initialPreSkipRecords: Array<{ phaseId: string; classification: string; reason: string; trustImpact: string }> = [];
      let detected: {
        profile: "full" | "creative" | "analysis" | "psych" | "express";
        phaseIds: string[];
        rationale: string[];
        complexityTier: ComplexityTier;
        routeMutationLog: RouteMutationLog | Record<string, unknown> | null | undefined;
        routeDepthLabel: string;
        [key: string]: unknown;
      };
      // Task #601: Hoist govResult domainFamily so it is accessible after the routing branch
      let _govDomainFamilyCapture: string | null = null;
      let _govDomainFamilyConfidenceNumeric: number | null = null;
      let _govDomainFamilySignalsMatched: string[] | null = null;
      let _govDomainFamilyClassifierVersion: string | null = null;
      let _govPendingAuditEvents: Array<{ action: string; details: Record<string, unknown> }> = [];

      let complexityWarning: string | null = null;

      if (lowDepthCandidate) {
        const lowDepthPhases = ["phase_1", "phase_24"];
        const rationale = ["Low-depth classifier: factual one-liner, routed to low-depth"];
        const mutLog = createInitialMutationLog("express", lowDepthPhases, "Low-depth pre-router classification: simple factual prompt");
        mutLog.lowDepthEntry = true;
        detected = {
          profile: "express" as const,
          phaseIds: lowDepthPhases,
          rationale,
          complexityTier: "express" as ComplexityTier,
          routeMutationLog: mutLog,
          routeDepthLabel: getPublicRouteLabel("low-depth"),
        };
      } else if (executionModeUser === "express") {
        const govResult = governorDetectRoute(input, inputContentType, analysisType, null, "LOW");
        _govDomainFamilyCapture = govResult.domainFamily ?? null;
        _govDomainFamilyConfidenceNumeric = govResult.domainFamilyConfidenceNumeric;
        _govDomainFamilySignalsMatched = govResult.domainFamilySignalsMatched;
        _govDomainFamilyClassifierVersion = govResult.domainFamilyClassifierVersion;
        if (govResult.pendingAuditEvents) _govPendingAuditEvents = govResult.pendingAuditEvents;
        detected = {
          ...govResult.detectionResult,
          profile: "express",
          phaseIds: ["phase_1", "phase_24"],
          complexityTier: "express" as ComplexityTier,
          routeDepthLabel: getPublicRouteLabel("low-depth"),
        };
        detected.rationale.push("User selected EXPRESS mode — forced express pipeline via Governor");
        if (govResult.preSkipRecords) initialPreSkipRecords = govResult.preSkipRecords;
        if (govResult.detectionResult.phaseIds.length > 6) {
          complexityWarning = "This input has significant depth. EXPRESS mode may miss important nuances. Consider ANALYZE for thorough results.";
        }
      } else if (executionModeUser === "analyze") {
        const govResult = governorDetectRoute(input, inputContentType, analysisType, null, "HIGH");
        _govDomainFamilyCapture = govResult.domainFamily ?? null;
        _govDomainFamilyConfidenceNumeric = govResult.domainFamilyConfidenceNumeric;
        _govDomainFamilySignalsMatched = govResult.domainFamilySignalsMatched;
        _govDomainFamilyClassifierVersion = govResult.domainFamilyClassifierVersion;
        if (govResult.pendingAuditEvents) _govPendingAuditEvents = govResult.pendingAuditEvents;
        detected = govResult.detectionResult;
        detected.rationale.push("User selected ANALYZE mode — enforced full analysis pipeline via Governor");
        if (govResult.preSkipRecords) initialPreSkipRecords = govResult.preSkipRecords;
        if (govResult.adjustments.length > 0) {
          for (const adj of govResult.adjustments) {
            detected.rationale.push(`[GOVERNOR] ${adj}`);
          }
        }
      } else {
        const govResult = governorDetectRoute(input, inputContentType, analysisType);
        _govDomainFamilyCapture = govResult.domainFamily ?? null;
        _govDomainFamilyConfidenceNumeric = govResult.domainFamilyConfidenceNumeric;
        _govDomainFamilySignalsMatched = govResult.domainFamilySignalsMatched;
        _govDomainFamilyClassifierVersion = govResult.domainFamilyClassifierVersion;
        if (govResult.pendingAuditEvents) _govPendingAuditEvents = govResult.pendingAuditEvents;
        detected = govResult.detectionResult;
        if (govResult.preSkipRecords) initialPreSkipRecords = govResult.preSkipRecords;
        if (govResult.adjustments.length > 0) {
          for (const adj of govResult.adjustments) {
            detected.rationale.push(`[GOVERNOR] ${adj}`);
          }
          console.log(`[GOVERNOR] Initial route: tier=${govResult.tier}, adjustments=${govResult.adjustments.length} (${govResult.adjustments.join("; ")})`);
        }
      }

      let routeProfile = detected.profile;
      let phaseRoute = detected.phaseIds;
      const routeRationale = detected.rationale;
      // Task #601: use hoisted govDomainFamily for ethics routing override
      const govDomainFamily = _govDomainFamilyCapture;

      let isDecisionSession = false;
      const { logRouteAuthorityEvent: logRouteAuthorityEventFn, applyDecisionRouteAuthority: applyDecisionRouteAuthorityFn, validateDecisionRouteAuthority: validateDRA } = await import("./lib/runtime/decision-route-authority");
      const mainProtocolPhases = (protocol.definition as Record<string, unknown> | null)?.phases as Array<{ id: string; phaseFamily?: string }> ?? [];
      const decisionRouteAuth = applyDecisionRouteAuthorityFn(input, phaseRoute, mainProtocolPhases);
      if (decisionRouteAuth.classification.isDecision) {
        isDecisionSession = true;
        if (decisionRouteAuth.routeProfile) {
          routeProfile = decisionRouteAuth.routeProfile as typeof routeProfile;
        }
        if (decisionRouteAuth.enforcedPhaseIds) {
          phaseRoute = decisionRouteAuth.enforcedPhaseIds;
        }
        const finalValidation = validateDRA(phaseRoute, true, mainProtocolPhases);
        if (!finalValidation.valid) {
          console.error(`[DECISION-ROUTE-AUTHORITY] Session creation: post-enforcement validation failed: ${finalValidation.errors.join("; ")} — re-enforcing`);
          const { enforceDecisionRoute: reEnforceDRAMain } = await import("./lib/runtime/decision-route-authority");
          const reEnforcement = reEnforceDRAMain(phaseRoute, mainProtocolPhases);
          phaseRoute = reEnforcement.enforcedPhaseIds;
        }
      }
      // Task #601/607: Ethics domain — apply locked ethics phase graph.
      // Task #607: buildEthicsPhaseGraph() from ethics-phase-graph.ts is the PRIMARY constructor
      // for ethics sessions, replacing legacy adaptive graph selection. It explicitly defines the
      // 10-step immutable sequence and hard-excludes all legacy phase patterns.
      // selectEthicsPhaseGraph() from deep-shield is used only as a compatibility cross-check.
      // _lockedRouteFamily (from pre-execution classifier) is also checked — if either source
      // identifies ethics, ethics graph is applied (authoritative classifier precedence).
      if (govDomainFamily === "decision_ethics_tradeoff" || _lockedRouteFamily === "decision_ethics_tradeoff") {
        routeProfile = "decision_ethics_tradeoff" as typeof routeProfile;
        routeRationale.push("[DOMAIN] Ethics/tradeoff domain confirmed — routeProfile set to decision_ethics_tradeoff");

        // PRIMARY: Build ethics graph from ethics-phase-graph.ts (10-step immutable sequence)
        const { buildEthicsPhaseGraph, runEthicsPhasePreRunAudit } = await import("./lib/runtime/ethics-phase-graph");
        phaseRoute = buildEthicsPhaseGraph();
        routeRationale.push(`[DOMAIN] Ethics phase graph set via buildEthicsPhaseGraph: ${phaseRoute.join(", ")} (${phaseRoute.length} phases, legacy-excluded-suppressed)`);

        // Pre-run audit to verify graph integrity (guards against future contamination in the constructor)
        const preRunAudit = runEthicsPhasePreRunAudit(phaseRoute);
        if (!preRunAudit.approved) {
          routeRationale.push(`[ETHICS-PRERUN] Pre-run audit BLOCKED ${preRunAudit.blockedPhases.length} phase(s): ${preRunAudit.blockedPhases.join(", ")} — rebuilding clean graph`);
          phaseRoute = buildEthicsPhaseGraph();
          routeRationale.push(`[ETHICS-PRERUN] Graph rebuilt from ethics-phase-graph.ts (${phaseRoute.length} phases)`);
        } else {
          routeRationale.push(`[ETHICS-PRERUN] Pre-run audit approved all ${phaseRoute.length} phases — no legacy exclusions`);
        }

        // Cross-check: compare against deep-shield selectEthicsPhaseGraph for consistency warning
        const { selectEthicsPhaseGraph: getEthicsLegacyGraph } = await import("./lib/runtime/deep-shield");
        const legacyGraph = getEthicsLegacyGraph();
        const divergences = phaseRoute.filter(p => !legacyGraph.includes(p)).concat(legacyGraph.filter(p => !phaseRoute.includes(p)));
        if (divergences.length > 0) {
          routeRationale.push(`[ETHICS-PRERUN] Cross-check: ethics-phase-graph.ts and deep-shield differ on: ${divergences.join(", ")}`);
        }
      }

      if (runUserSession && !isAdminSession) {
        const existingActive = await storage.findActiveSessionByUserSession(runUserSession.id);
        if (existingActive) {
          return res.status(409).json({
            message: "A run is already in progress. Please wait for it to complete.",
            activeSessionId: existingActive.id,
          });
        }
      }

      if (runToken && !isAdminSession) {
        if (runUserSession?.accountId) {
          const claimed = await storage.tryMarkSessionTokenUsed(runToken);
          if (!claimed) {
            return res.status(403).json({
              message: "This access code has already been used for a run. Your results are still viewable.",
              viewOnly: true,
            });
          }
          const deducted = await storage.deductAccountRun(runUserSession.accountId);
          if (!deducted) {
            await storage.unmarkSessionTokenUsed(runToken);
            return res.status(403).json({
              message: "No runs remaining. Purchase a run pack to continue.",
              viewOnly: true,
            });
          }
        } else {
          let runInvite = runUserSession?.inviteCodeId
            ? await storage.getInviteCodeById(runUserSession.inviteCodeId)
            : null;

          const claimed = await storage.tryMarkSessionTokenUsed(runToken);
          if (!claimed) {
            return res.status(403).json({
              message: "This access code has already been used for a run. Your results are still viewable.",
              viewOnly: true,
            });
          }
          if (runUserSession?.inviteCodeId) {
            const isCreditGrant = (runInvite?.creditGrant ?? 0) > 0;
            const deducted = isCreditGrant
              ? await storage.deductInviteCodeCredits(runUserSession.inviteCodeId, 1)
              : await storage.incrementInviteCodeUseCount(runUserSession.inviteCodeId);
            if (!deducted) {
              await storage.unmarkSessionTokenUsed(runToken);
              return res.status(403).json({
                message: isCreditGrant
                  ? "Not enough credits remaining on this invite code."
                  : "This access code has reached its maximum number of uses.",
                viewOnly: true,
              });
            }
          }
        }
      }

      const deviceInfo = rawDeviceInfo && typeof rawDeviceInfo === "object"
        ? {
            browser: typeof rawDeviceInfo.browser === "string" ? rawDeviceInfo.browser.slice(0, 200) : null,
            os: typeof rawDeviceInfo.os === "string" ? rawDeviceInfo.os.slice(0, 200) : null,
            screenWidth: typeof rawDeviceInfo.screenWidth === "number" ? rawDeviceInfo.screenWidth : null,
            screenHeight: typeof rawDeviceInfo.screenHeight === "number" ? rawDeviceInfo.screenHeight : null,
            deviceType: typeof rawDeviceInfo.deviceType === "string" ? rawDeviceInfo.deviceType.slice(0, 20) : null,
            userAgent: typeof rawDeviceInfo.userAgent === "string" ? rawDeviceInfo.userAgent.slice(0, 500) : null,
          }
        : null;

      if (runUserSession?.inviteCodeId && !isAdminSession) {
        try {
          const { checkMembership } = await import("./lib/memory-gate");
          const isMember = await checkMembership(runUserSession.inviteCodeId);
          if (isMember && !runUserSession.memoryEnabled) {
            const existingProfile = await storage.getMemoryProfile(runUserSession.inviteCodeId);
            if (!existingProfile) {
              await storage.updateUserSessionMemoryEnabled(runUserSession.id, true);
            }
          }
        } catch (err) {
          console.error("[MEMORY] Membership check error:", err);
        }
      }

      const authAccount = await getAuthenticatedAccount(req);

      const restoreRunDebit = async (stage: string = "routing_failure", deliveryState: string = "no_artifact") => {
        if (runToken && !isAdminSession) {
          const sessionIdForLog = _sessionRef?.id ?? null;
          await storage.tryUnmarkSessionTokenUsed(runToken).catch(err => {
            console.error(`[PUBLIC-RUN] credit_restoration_failed — tryUnmarkSessionTokenUsed (stage=${stage}, deliveryState=${deliveryState}):`, err);
            if (sessionIdForLog) {
              storage.createAuditLog({ sessionId: sessionIdForLog, action: "credit_restoration_failed", details: { stage, operation: "tryUnmarkSessionTokenUsed", deliveryState, error: String(err) } }).catch(auditErr => console.error(`[PUBLIC-RUN] Session ${sessionIdForLog}: audit log write failed:`, auditErr));
            }
          });
          if (runUserSession?.accountId) {
            await storage.addAccountRunBalance(runUserSession.accountId, 1).catch(err => {
              console.error(`[PUBLIC-RUN] credit_restoration_failed — addAccountRunBalance (stage=${stage}, deliveryState=${deliveryState}):`, err);
              if (sessionIdForLog) {
                storage.createAuditLog({ sessionId: sessionIdForLog, action: "credit_restoration_failed", details: { stage, operation: "addAccountRunBalance", deliveryState, error: String(err) } }).catch(auditErr => console.error(`[PUBLIC-RUN] Session ${sessionIdForLog}: audit log write failed:`, auditErr));
              }
            });
          } else if (runUserSession?.inviteCodeId) {
            await storage.restoreRunCredits(runUserSession.inviteCodeId).catch(err => {
              console.error(`[PUBLIC-RUN] credit_restoration_failed — restoreRunCredits (stage=${stage}, deliveryState=${deliveryState}):`, err);
              if (sessionIdForLog) {
                storage.createAuditLog({ sessionId: sessionIdForLog, action: "credit_restoration_failed", details: { stage, operation: "restoreRunCredits", deliveryState, error: String(err) } }).catch(auditErr => console.error(`[PUBLIC-RUN] Session ${sessionIdForLog}: audit log write failed:`, auditErr));
              }
            });
          }
        }
      };

      if (!Array.isArray(phaseRoute) || phaseRoute.length === 0) {
        console.error(`[PUBLIC RUN] Invalid phase route — cannot create session. phaseRoute=${JSON.stringify(phaseRoute)}`);
        await restoreRunDebit();
        return res.status(500).json({ message: "Routing failed. Please try again." });
      }

      // Task #1397: registry guard — reject session creation if the finalized phase route
      // contains unregistered phase IDs. Fires at route-build time before any DB write,
      // so unknown IDs cause a hard failure here, not silently during execution.
      {
        const { validateAndThrowOnUnknownPhaseRoute: _guardPublicRoute } = await import("./lib/runtime/phase-classification");
        _guardPublicRoute(phaseRoute, "public route construction");
      }

      try {
        // Task #766: respect account-wide default for public visibility on new sessions.
        const accountDefaultPublic = authAccount?.id
          ? await storage.getAccountDefaultSessionPublic(authAccount.id).catch(() => true)
          : true;
        _sessionRef = await storage.createSessionWithAuditLogs(
          {
            protocolId: protocol.id,
            provider,
            phaseRoute,
            routeProfile,
            clientIp,
            inviteCodeId: runUserSession?.inviteCodeId ?? null,
            userSessionId: runUserSession?.id ?? null,
            analysisType: analysisType ?? null,
            deviceInfo,
            executionMode: isAdminSession ? "admin" : "user",
            accountId: authAccount?.id ?? null,
            runMode: null,
            isPublic: accountDefaultPublic,
          },
          {
            prompt: input,
            details: { inputLength: input.length, contentType: inputContentType, routeProfile, provider },
          },
          {
            details: {
              profile: routeProfile,
              phaseCount: phaseRoute.length,
              phases: phaseRoute,
              rationale: routeRationale,
              analysisType: analysisType ?? null,
              complexityTier: detected.complexityTier,
              routeDepthLabel: detected.routeDepthLabel,
              routeMutationLog: detected.routeMutationLog,
              routeTrace: {
                routeCandidate: detected.complexityTier,
                routeFinal: routeProfile,
                bypassEligible: lowDepthCandidate,
                bypassReason: lowDepthCandidate ? "low-depth classifier matched" : "low-depth classifier rejected",
                depthCalibrationFired: (detected.routeMutationLog as RouteMutationLog | null)?.depthCalibration?.overrideToFullProtocol ?? false,
                depthCalibrationReasons: (detected.routeMutationLog as RouteMutationLog | null)?.depthCalibration?.firedReasons ?? [],
                wordCount: input.trim().split(/\s+/).filter(Boolean).length,
                routeDecisionPath: routeRationale.join(" → "),
              },
            },
          },
        );
      } catch (sessionSetupErr: any) {
        console.error(`[PUBLIC RUN] Transactional session creation failed:`, sessionSetupErr?.message || sessionSetupErr);
        await restoreRunDebit();
        return res.status(500).json({ message: "Failed to initialize session. Please try again." });
      }

      if (!_sessionRef) {
        return res.status(500).json({ message: "Failed to initialize session." });
      }
      const session = _sessionRef;

      // Task #1527 — Log NDA acceptance event linkage for replayable proof chain.
      // The acceptance event predates session creation (NDA is accepted before any run),
      // so sessionId on the acceptance record is null. We bridge the linkage by logging
      // the acceptanceEventId into the session audit trail, providing explicit linkage
      // between this session and the signed evidentiary acceptance record.
      if (ndaRunCheck?.acceptanceEventId) {
        logSessionEvent(session.id, "nda_acceptance_linked", {
          acceptanceEventId: ndaRunCheck.acceptanceEventId,
          ndaVersionId: ndaRunCheck.versionId,
          inviteCodeId: runUserSession?.inviteCodeId ?? null,
          userSessionId: runUserSession?.id ?? null,
          linkedAt: new Date().toISOString(),
        }).catch(err => console.error(`[NDA] Failed to log acceptance linkage for session ${session.id}:`, err));
      }

      if (bypassRunGate.ok) {
        // Canonical QA allowance event — all required fields present.
        // This is the single structured log entry that satisfies the telemetry contract
        // (session_id, invite_id, prompt_id, timestamp, reason all populated).
        const qaPromptIdPost = (req.headers["x-qa-prompt-id"] as string | undefined) ?? null;
        console.info(
          `[validation-bypass:qa_allowance] session_id=${session.id} invite_id=${session.inviteCodeId ?? "none"} prompt_id=${qaPromptIdPost ?? "null"} ip=${clientIp} tokenId=${bypassRunGate.tokenId} reason=qa_evaluation_allowance timestamp=${new Date().toISOString()}`,
        );
      }

      // Task #601: persist domain routing metadata to schema-backed session fields.
      // Task #1292: use _lockedRouteFamily (pre-execution classifier, always non-null)
      // as fallback when the governor's domain classifier returns null, so that
      // session.routeFamily is always populated and gate A3 fires on real sessions.
      const _routeFamilyForSession = _govDomainFamilyCapture ?? _lockedRouteFamily;
      if (_routeFamilyForSession !== null || _govDomainFamilyClassifierVersion !== null) {
        storage.updateSessionRouteFamily(
          session.id,
          _routeFamilyForSession,
          _govDomainFamilyConfidenceNumeric,
          _govDomainFamilySignalsMatched ? _govDomainFamilySignalsMatched.join(",") : null,
          _govDomainFamilyClassifierVersion,
        ).catch(err => console.error(`[ROUTE-FAMILY] Failed to persist route family for session ${session.id}:`, err));
      }

      if (initialPreSkipRecords.length > 0) {
        storage.updateSessionAdaptiveIntelligence(session.id, {
          skipRecords: initialPreSkipRecords,
        }).catch(err => console.error(`[SKIP-RECORDS] Failed to persist initial pre-skip records for session ${session.id}:`, err));
      }

      // Task #1371: stamp promptHash in adaptiveIntelligence at session creation so
      // the TERMINALIZATION_GUARD (Task #1358 fail-closed) can verify input integrity
      // on positive (certified/degraded) outcomes. Required for all session types
      // including ethics routes (ethics_phase_* graph) which would otherwise reach
      // finalStatus=degraded and trigger the promptHash missing override → failed.
      //
      // Uses updateSessionAdaptiveIntelligenceField (atomic jsonb_set, Task #1187)
      // instead of the full blob-rewrite updateSessionAdaptiveIntelligence, so that
      // concurrent fire-and-forget writes (domain audit IIFE, skip-records, etc.)
      // that read the blob before this call commits cannot clobber this field by
      // overwriting the full adaptiveIntelligence column without it.
      await storage.updateSessionAdaptiveIntelligenceField(
        session.id,
        "promptHash",
        createHash("sha256").update(input).digest("hex"),
      ).catch(err => console.error(`[PROMPT-HASH] Failed to stamp promptHash for session ${session.id}:`, err));

      // Task #756: Persist live-input pre-submission flags so the run's narration
      // can echo "we submitted with these N known gaps".
      if (sanitizedLiveInputFlags) {
        storage.createAuditLog({
          sessionId: session.id,
          action: "live_input_flags_submitted",
          details: {
            ...sanitizedLiveInputFlags,
            counts: {
              contradictions: sanitizedLiveInputFlags.contradictions.length,
              assumptions: sanitizedLiveInputFlags.assumptions.length,
              missingContext: sanitizedLiveInputFlags.missingContext.length,
            },
          },
        }).catch(err => console.warn(`[LIVE-INPUT-FLAGS] audit write failed for session ${session.id}:`, (err instanceof Error ? err.message : String(err))));
      }

      // Task #601: Persist domain classification audit metadata to adaptiveIntelligence (no new DB columns).
      // Fields: routeFamily, routeFamilySignalsMatched, routeFamilyClassifierVersion, routeFamilyConfidence
      // NOTE: Always runs — even for null family (low-confidence path), we persist all classifier fields.
      (async () => {
        try {
          const { classifyDomainRoute: classifyDomain } = await import("./lib/runtime/deep-shield");
          const domainAudit = classifyDomain(input, analysisType?.categoryId, analysisType?.typeId);
          await storage.updateSessionAdaptiveIntelligence(session.id, {
            routeFamily: domainAudit.family,        // null when low-confidence
            routeFamilySignalsMatched: domainAudit.signalsMatched,
            routeFamilyClassifierVersion: domainAudit.classifierVersion,
            routeFamilyConfidence: domainAudit.confidence,
            routeFamilyConfidenceNumeric: domainAudit.confidenceNumeric,
          });
        } catch (err) {
          console.error(`[DOMAIN-AUDIT] Failed to persist domain classification for session ${session.id}:`, err);
        }
      })();

      // Task #607 / Task #1485: Post-session-creation — initialize route audit session with
      // pre-execution classifier result and persist lockedRouteFamily as an immutable governance lock.
      //
      // Task #1485 changes:
      //   (a) lockedRouteFamily now always persists — even when the classifier threw — using
      //       _lockedRouteFamily (the fallback-applied local variable) instead of
      //       _classifierResult.routeFamily (the raw classifier result, which can be null).
      //   (b) The `if (_classifierResult)` guard for the persistence call has been removed so
      //       the safe-fallback route is written even when the classifier threw. initRouteAuditSession
      //       and the low-confidence event still require a non-null _classifierResult.
      //   (c) lockedRouteFamily uses _lockedRouteFamily (guaranteed non-null: always at least
      //       SAFE_FALLBACK_ROUTE) rather than _classifierResult.routeFamily (possibly null when
      //       the classifier returns no family, which would make the TerminalizationGuard fire).
      try {
        const { SAFE_FALLBACK_ROUTE } = await import("./lib/runtime/route-families");

        if (_classifierResult) {
          const { initRouteAuditSession } = await import("./lib/runtime/route-audit-logger");
          initRouteAuditSession(session.id, _classifierResult);
        }

        // Persist immutable locked route family — phase-controller and TerminalizationGuard
        // read this as authoritative lock. Use _lockedRouteFamily (fallback-applied, always
        // non-null) rather than _classifierResult.routeFamily (raw, possibly null).
        await storage.updateSessionAdaptiveIntelligence(session.id, {
          lockedRouteFamily: _lockedRouteFamily ?? SAFE_FALLBACK_ROUTE,
          lockedRouteFamilyConfidence: _classifierResult?.confidenceScore ?? 0,
          lockedRouteFamilyFallback: _classifierResult?.fallbackUsed ?? true,
          lockedRouteFamilySignals: _classifierResult?.matchedSignals ?? [],
        });

        // Emit durable audit event for low-confidence or fallback classification
        if (_classifierResult && (_classifierResult.fallbackUsed || _classifierResult.confidenceScore < 0.25)) {
          logSessionEvent(session.id, "route_family_low_confidence", {
            routeFamily: _lockedRouteFamily,
            confidenceScore: _classifierResult.confidenceScore,
            fallbackUsed: _classifierResult.fallbackUsed,
            safeFallbackRoute: SAFE_FALLBACK_ROUTE,
            matchedSignals: _classifierResult.matchedSignals,
          }).catch(() => {});
        }

        console.log(`[ROUTE-AUDIT] Session ${session.id}: route family locked — family=${_lockedRouteFamily}, confidence=${_classifierResult?.confidenceScore?.toFixed(3) ?? "n/a"}, fallback=${_classifierResult?.fallbackUsed ?? true}`);
      } catch (err) {
        console.error(`[ROUTE-AUDIT] Failed to initialize route audit session for ${session.id}:`, err);
      }

      // Task #601: Emit route_contamination_preflight audit event when Stage-1 preflight blocked phases.
      // These are phases that would have been tier-activated but were suppressed due to non-symbolic domain.
      const preflightBlockLines = routeRationale.filter(r => r.includes("CONTAMINATION_PREFLIGHT_BLOCKED") || r.includes("[CONTAMINATION] Stage-1 preflight blocked"));
      if (preflightBlockLines.length > 0) {
        const blockedPhaseIds = routeRationale
          .filter(r => r.includes("CONTAMINATION_PREFLIGHT_BLOCKED"))
          .map(r => r.split(" ")[0]);
        storage.createAuditLog({
          sessionId: session.id,
          action: "route_contamination_preflight",
          details: {
            blockedPhases: blockedPhaseIds,
            domainFamily: govDomainFamily,
            blocksTierActivation: !!govDomainFamily,
            rationale: preflightBlockLines,
            routeCompatibility: "suppressed",
          },
        }).catch(err => console.error(`[CONTAMINATION-PREFLIGHT] Failed to write audit for session ${session.id}:`, err));
      }

      // Task #601: Emit deferred governor audit events now that session ID is known
      // (e.g., route_family_low_confidence queued during governorDetectRoute before session existed)
      if (_govPendingAuditEvents.length > 0) {
        for (const evt of _govPendingAuditEvents) {
          logSessionEvent(session.id, evt.action, evt.details).catch(err =>
            console.error(`[GOVERNOR] Failed to emit deferred audit event ${evt.action} for session ${session.id}:`, err)
          );
        }
      }

      const userDisplayPreference = runUserSession?.displayModePreference ?? null;
      const sessionDisplayMode = detectDisplayMode(
        userDisplayPreference,
        input
      );
      storage.updateSessionDisplayMode(session.id, sessionDisplayMode).catch(err =>
        console.error(`[DISPLAY] Failed to set display mode for session ${session.id}:`, err)
      );

      lookupIpIntelligence(clientIp).catch(err => console.error(`[IP] IP intelligence lookup failed for ${clientIp}:`, err));

      const protocolDef = {
        id: protocol.id,
        name: protocol.name,
        version: protocol.version,
        definition: protocol.definition as { phases: any[] },
      };

      const governorClassification = governorClassifyInput(input);
      const governorPreflight = governorPreflightSufficiency(input);
      const governorSessionTier = applyPreflightToTier(governorPreflight, governorClassification.tier);

      storage.updateSessionAdaptiveIntelligence(session.id, {
        governorTier: governorSessionTier,
        governorClassification: {
          tier: governorClassification.tier,
          scores: governorClassification.scores,
          hardOverride: governorClassification.hardOverride,
          configVersion: governorClassification.configVersion,
        },
        governorPreflight: {
          pass: governorPreflight.pass,
          estimatedComplexity: governorPreflight.estimatedComplexity,
          signals: governorPreflight.signals,
        },
        isDecisionSession,
        // Task #601: persist domain routing metadata for downstream audit queries
        domainFamily: govDomainFamily,
        domainRouteFamily: govDomainFamily,
        allowedPhaseFamilies: decisionRouteAuth.allowedPhaseFamilies,
        outputMode: decisionRouteAuth.outputMode,
        decisionRouteAuthority: {
          isDecision: decisionRouteAuth.classification.isDecision,
          confidence: decisionRouteAuth.classification.confidence,
          signals: decisionRouteAuth.classification.signals,
          routeEnforced: decisionRouteAuth.routeEnforced,
          routeAuthoritySource: decisionRouteAuth.routeAuthoritySource,
          routeProfile: decisionRouteAuth.routeProfile,
          removedPhases: decisionRouteAuth.removedPhases,
          addedPhases: decisionRouteAuth.addedPhases,
        },
      }).catch(err => console.error(`[GOVERNOR] Failed to persist governor state for session ${session.id}:`, err));

      logRouteAuthorityEventFn(session.id, decisionRouteAuth).catch(err =>
        console.error(`[DECISION-ROUTE-AUTHORITY] Failed to log event for session ${session.id}:`, err)
      );

      logClassificationTelemetry(session.id, {
        sessionId: session.id,
        assignedTier: governorSessionTier,
        retriesTriggered: 0,
        validationFailures: 0,
        escalationEvents: [],
        latencyMs: 0,
        finalOutcome: "initial_classification",
        configVersion: governorClassification.configVersion,
        scores: governorClassification.scores,
        hardOverride: governorClassification.hardOverride,
        decisionType: null,
      }).catch(err => console.error(`[GOVERNOR] Telemetry logging failed for session ${session.id}:`, err));

      let decisionInevitableLock = false;

      if (isDecisionSession) {
        try {
          const { evaluateDecisionInevitability, applyDecisionExecutionOverride, logInevitabilityEvent, logExecutionOverrideEvent, DECISION_OVERRIDE_ROUTE_PROFILE } = await import("./lib/runtime/inevitability-evaluator");
          const inevitabilityEval = await evaluateDecisionInevitability(input, decisionRouteAuth.classification);

          // Task #755: emit narration for the inevitability evaluation outcome.
          await recordRuntimeNarration(session.id, {
            id: `inevitability_${Date.now()}`,
            kind: "inevitability",
            phase: null,
            summary: inevitabilityEval.decisionInevitable
              ? `Decision treated as inevitable: ${inevitabilityEval.inevitabilityReason}.`
              : `Decision is not inevitable yet${inevitabilityEval.ambiguityReason ? `: ${inevitabilityEval.ambiguityReason}` : "."}`,
            detail: null,
            timestamp: new Date().toISOString(),
            evidence: Object.entries(inevitabilityEval.criteria)
              .filter(([, v]) => v === true)
              .map(([k]) => k)
              .slice(0, 5),
            count: Object.values(inevitabilityEval.criteria).filter(Boolean).length,
          });

          const overrideResult = applyDecisionExecutionOverride(inevitabilityEval, phaseRoute);
          let directDecisionPathUsed = false;

          if (overrideResult.overrideApplied) {
            decisionInevitableLock = true;
            phaseRoute = overrideResult.injectedRoute;
            directDecisionPathUsed = true;
            await storage.updateSessionPhaseRoute(session.id, phaseRoute);
            await storage.updateSessionRouteProfile(session.id, DECISION_OVERRIDE_ROUTE_PROFILE);
            console.log(`[EXECUTION-OVERRIDE] Session ${session.id}: decisionInevitable=true — original route DISCARDED (${overrideResult.originalRoute.length} phases), injected decision_override route (${phaseRoute.length} phases), skipped families: ${overrideResult.skippedFamilies.join(", ") || "none"}`);
          } else if (inevitabilityEval.decisionInevitable && overrideResult.overrideFailureReason) {
            decisionInevitableLock = true;
            console.error(`[EXECUTION-OVERRIDE] Session ${session.id}: decisionInevitable=true but override FAILED — FAIL-CLOSED — ${overrideResult.overrideFailureReason}`);
            await storage.updateSessionAdaptiveIntelligence(session.id, {
              decisionInevitable: true,
              executionOverrideApplied: false,
              overrideFailureReason: overrideResult.overrideFailureReason,
              overrideFailClosed: true,
            });
            await storage.createAuditLog({
              sessionId: session.id,
              action: "execution_override_fail_closed",
              details: {
                reason: overrideResult.overrideFailureReason,
                decisionInevitable: true,
              },
            });
            await failSession(session.id, 0, "Routes terminal write (route_failed)");
            sessionStore.set(session.id, { output: "", loading: false, input, error: `Decision override failed: ${overrideResult.overrideFailureReason}` });
            res.json({ sessionId: session.id, inputContentType, routePhaseCount: phaseRoute.length });
            return;
          } else {
            console.log(`[INEVITABILITY-GATE] Session ${session.id}: decisionInevitable=false — proceeding with full analysis. Reason: ${inevitabilityEval.inevitabilityReason}`);
          }

          await storage.updateSessionAdaptiveIntelligence(session.id, {
            decisionInevitable: inevitabilityEval.decisionInevitable,
            inevitabilityReason: inevitabilityEval.inevitabilityReason,
            ambiguityReason: inevitabilityEval.ambiguityReason,
            inevitabilityCriteria: inevitabilityEval.criteria,
            inevitabilityGateRan: true,
            directDecisionPathUsed,
            skippedFamilies: overrideResult.skippedFamilies,
            skippedPhaseIds: overrideResult.skippedPhaseIds,
            executionOverrideApplied: overrideResult.overrideApplied,
            originalRouteDiscarded: overrideResult.originalRouteDiscarded,
            originalRouteBeforeOverride: overrideResult.overrideApplied ? overrideResult.originalRoute : undefined,
            injectedRoute: overrideResult.overrideApplied ? overrideResult.injectedRoute : undefined,
            overrideRouteProfile: overrideResult.routeProfile,
            overrideAllowedPhaseFamilies: overrideResult.allowedPhaseFamilies,
            overrideFailureReason: overrideResult.overrideFailureReason,
          });

          logInevitabilityEvent(session.id, inevitabilityEval, overrideResult.skippedFamilies, directDecisionPathUsed).catch(err =>
            console.error(`[INEVITABILITY-GATE] Failed to log event for session ${session.id}:`, err)
          );
          logExecutionOverrideEvent(session.id, overrideResult).catch(err =>
            console.error(`[EXECUTION-OVERRIDE] Failed to log override event for session ${session.id}:`, err)
          );

          if (overrideResult.overrideApplied) {
            await storage.createAuditLog({
              sessionId: session.id,
              action: "execution_override_applied",
              details: {
                executionOverrideApplied: true,
                originalRouteDiscarded: true,
                originalRoute: overrideResult.originalRoute,
                injectedRoute: overrideResult.injectedRoute,
                routeProfile: overrideResult.routeProfile,
                allowedPhaseFamilies: overrideResult.allowedPhaseFamilies,
                skippedFamilies: overrideResult.skippedFamilies,
                skippedPhaseIds: overrideResult.skippedPhaseIds,
              },
            });
          }
        } catch (inevErr: any) {
          console.error(`[INEVITABILITY-GATE] Evaluation failed for session ${session.id}:`, inevErr?.message || inevErr);
          storage.updateSessionAdaptiveIntelligence(session.id, {
            inevitabilityGateRan: false,
            decisionInevitable: false,
            inevitabilityReason: `Gate failed: ${(inevErr?.message || String(inevErr)).slice(0, 200)}`,
            ambiguityReason: "Inevitability gate failed — defaulting to full analysis",
            executionOverrideApplied: false,
            originalRouteDiscarded: false,
          }).catch((e: unknown) => console.warn(`[INEVITABILITY-GATE] updateSessionAdaptiveIntelligence failed for session ${session.id}:`, (e instanceof Error ? e.message : String(e))));
        }
      }

      let enrichedInput = input;
      // Task #1325E: resolvedAttachmentDocumentId replaces resolvedSourceDocumentText.
      // Per-phase chunk retrieval happens inside advanceSession → phase-controller,
      // where a ContextAssembly is built from the document_chunks table for each
      // phase call. No whole-document text injection occurs here.
      let resolvedAttachmentDocumentId: number | undefined;

      if (documentId) {
        try {
          const sourceDoc = await storage.getSourceDocument(documentId);
          if (!sourceDoc) {
            return res.status(400).json({ message: "Attached document not found. Please re-upload and try again." });
          }
          // Ownership check: document must belong to the current user session (or admin bypass).
          if (!isAdminSession && sourceDoc.userSessionId !== (runUserSession?.id ?? null)) {
            return res.status(403).json({ message: "You are not authorized to use this document." });
          }
          resolvedAttachmentDocumentId = sourceDoc.id;
          // Link the document to this session so admin views can show it.
          storage.linkSourceDocumentToSession(sourceDoc.id, session.id).catch(() => {});
        } catch (docErr: unknown) {
          console.error(`[run] Failed to load source document ${documentId}:`, (docErr instanceof Error ? docErr.message : String(docErr)));
          return res.status(500).json({ message: "Failed to load attached document. Please re-upload and try again." });
        }
      }

      let effectiveAnalysisType = analysisType;
      let activePhaseRoute = phaseRoute;

      const sessionSetupAI = ((await storage.getSession(session.id))?.adaptiveIntelligence as Record<string, unknown>) || {};
      const sessionInevitableMode = decisionInevitableLock
        ? createActiveModeFromAI({ ...sessionSetupAI, decisionInevitable: true })
        : createActiveModeFromAI(sessionSetupAI);

      if (shouldSkipPreExecutionTransforms(sessionInevitableMode)) {
        console.log(`[INEVITABILITY-LOCK] Session ${session.id}: Self-correction, goal-validation, and simulated-memory detection SKIPPED — inevitable decision mode active, route frozen by decision override`);
        await storage.updateSessionExecutionPath(session.id, "DECISION_OVERRIDE_BYPASS");
      } else {
        const selfCorrectionResult = runSelfCorrection(input, analysisType, detected.complexityTier);

        await logSelfCorrectionEvent(session.id, selfCorrectionResult);
        // Task #755: emit narration for self-correction outcome
        if (selfCorrectionResult.executionPath === "AUTO_CORRECTED_EXECUTION") {
          await recordRuntimeNarration(session.id, {
            id: `self_correction_${Date.now()}`,
            kind: "self_correction",
            phase: null,
            summary: `Auto-corrected the input before execution: ${selfCorrectionResult.recoveryReason || "scaffold added"}.`,
            detail: null,
            timestamp: new Date().toISOString(),
            evidence: selfCorrectionResult.missingElements?.slice(0, 3) ?? null,
            count: selfCorrectionResult.missingElements?.length ?? null,
          });
        } else if (selfCorrectionResult.executionPath === "BLOCKED_UNRECOVERABLE") {
          await recordRuntimeNarration(session.id, {
            id: `self_correction_blocked_${Date.now()}`,
            kind: "self_correction",
            phase: null,
            summary: `Input was blocked as unrecoverable: ${selfCorrectionResult.blockReason || "could not be repaired"}.`,
            detail: null,
            timestamp: new Date().toISOString(),
            evidence: null,
            count: null,
          });
        }

        if (selfCorrectionResult.executionPath === "BLOCKED_UNRECOVERABLE") {
          const blockMsg = selfCorrectionResult.blockReason || "Input could not be recovered for analysis.";
          sessionStore.set(session.id, { output: "", loading: false, input, error: blockMsg });
          await storage.updateSessionExecutionPath(session.id, "BLOCKED_UNRECOVERABLE");
          hardlockSession(session.id, 0, "Routes terminal write (route_hardlock)").catch(err => console.error(`[SC] Failed to mark session ${session.id} hardlocked:`, err));
          storage.updateSessionStandardError(session.id, blockMsg).catch(err => console.error(`[SC] Failed to save error for session ${session.id}:`, err));
          if (runToken && !isAdminSession) {
            const wasUnmarked = await storage.tryUnmarkSessionTokenUsed(runToken).catch(err => { console.error(`[SC] Failed to unmark session token:`, err); return false; });
            let creditsRestored = false;
            if (wasUnmarked) {
              if (runUserSession?.accountId) {
                await storage.addAccountRunBalance(runUserSession.accountId, 1).catch(err => { console.error(`[SC] Failed to restore account run balance:`, err); });
              } else if (runUserSession?.inviteCodeId) {
                await storage.restoreRunCredits(runUserSession.inviteCodeId).catch(err => { console.error(`[SC] Failed to restore invite code credits:`, err); });
              }
              creditsRestored = true;
            }
            if (wasUnmarked) {
              await logSessionEvent(session.id, "token_restored", {
                inviteCodeId: runUserSession?.inviteCodeId ?? null,
                userSessionId: runUserSession?.id ?? null,
                creditsRestored,
                tokenUnmarked: true,
                reason: "blocked_unrecoverable",
                timestamp: new Date().toISOString(),
              });
              console.log(`[SC] Restored token usage on BLOCKED_UNRECOVERABLE run, session ${session.id}`);
            }
          }
          await storage.createAuditLog({
            sessionId: session.id,
            action: "self_correction_block",
            prompt: input,
            details: {
              execution_path: selfCorrectionResult.executionPath,
              block_reason: selfCorrectionResult.blockReason,
              recoverability_score: selfCorrectionResult.recoverabilityScore,
            },
          });
          res.json({ sessionId: session.id, inputContentType, routePhaseCount: phaseRoute.length });
          return;
        }

        enrichedInput = selfCorrectionResult.executionPath === "AUTO_CORRECTED_EXECUTION"
          ? selfCorrectionResult.correctedInput
          : input;

        const simMemResult = detectSimulatedMemory(enrichedInput);
        if (simMemResult.detected) {
          enrichedInput = simMemResult.strippedInput;
          await storage.createAuditLog({
            sessionId: session.id,
            action: "simulated_memory_detected",
            details: {
              matchedPatterns: simMemResult.matchedPatterns,
              strippedLength: simMemResult.strippedInput.length,
              originalLength: input.length,
              outputNote: simMemResult.outputNote,
            },
          });
          console.log(`[SIM-MEMORY] Session ${session.id}: Detected ${simMemResult.matchedPatterns.length} memory-simulation pattern(s), stripped from input`);
        }

        effectiveAnalysisType = selfCorrectionResult.inferredTaskType || analysisType;

        await storage.updateSessionExecutionPath(session.id, selfCorrectionResult.executionPath);

        if (selfCorrectionResult.executionPath === "AUTO_CORRECTED_EXECUTION" && effectiveAnalysisType) {
          const correctedRoute = governorDetectRoute(enrichedInput, inputContentType, effectiveAnalysisType).detectionResult;
          const allowReroute = correctedRoute.phaseIds.length <= phaseRoute.length
            || (detected.complexityTier === "deep");
          if (allowReroute) {
            activePhaseRoute = correctedRoute.phaseIds;
            await storage.updateSessionPhaseRoute(session.id, activePhaseRoute);
          } else {
            console.log(`[ROUTE-GUARD] Session ${session.id}: Blocked self-correction route inflation (${phaseRoute.length} → ${correctedRoute.phaseIds.length} phases, tier=${detected.complexityTier}), keeping original route`);
          }
          await storage.createAuditLog({
            sessionId: session.id,
            action: "route_trace_self_correction",
            details: {
              escalationOccurred: allowReroute && correctedRoute.phaseIds.length !== phaseRoute.length,
              escalationBlocked: !allowReroute,
              promotionSource: "self-correction",
              phasesBefore: phaseRoute.length,
              phasesAfter: allowReroute ? correctedRoute.phaseIds.length : phaseRoute.length,
              inferredAnalysisType: effectiveAnalysisType,
              forcedDeepReason: null,
            },
          });
        }

        const originalInput = enrichedInput;
        const goalValidation = await runGoalValidation(session.id, enrichedInput);

        if (goalValidation.classification !== "VALID") {
          const reRouted = governorDetectRoute(enrichedInput, inputContentType, effectiveAnalysisType ?? analysisType, goalValidation.classification).detectionResult;
          if (reRouted.phaseIds.length < activePhaseRoute.length) {
            activePhaseRoute = reRouted.phaseIds;
            await storage.updateSessionPhaseRoute(session.id, activePhaseRoute);
            console.log(`[Phase0] Session ${session.id}: Route adjusted by goal classification (${goalValidation.classification}) — ${reRouted.complexityTier}, ${reRouted.phaseIds.length} phases`);
          }
        }

        await storage.createAuditLog({
          sessionId: session.id,
          action: "goal_validation_result",
          details: {
            classification: goalValidation.classification,
            mutationTriggered: goalValidation.mutationTriggered,
            mutationType: goalValidation.mutationType,
            issuesDetected: goalValidation.issuesDetected,
          },
        });

        if (goalValidation.mutationTriggered && goalValidation.refinedGoal) {
          enrichedInput = goalValidation.refinedGoal;
          console.log(`[Phase0] Session ${session.id}: Goal mutated (${goalValidation.mutationType}) — using refined goal`);

        const shadowSessionId = session.id;
        const shadowOrigInput = originalInput;
        const shadowProvider = provider;
        const shadowApiKey = resolvedUserApiKey;

        (async () => {
          try {
            const { applyDecisionRouteAuthorityToSession: applyDRAShadow, buildDecisionAIMetadata: buildDRAMetaShadow } = await import("./lib/runtime/decision-route-authority");
            const shadowDRA = applyDRAShadow(shadowOrigInput, activePhaseRoute.slice(0, 3));
            const shadowSession = await storage.createSession({
              protocolId: session.protocolId,
              provider: shadowProvider,
              phaseRoute: shadowDRA.isDecisionSession ? shadowDRA.phaseRoute : activePhaseRoute.slice(0, 3),
              executionMode: "shadow",
              clientIp: session.clientIp,
              accountId: session.accountId ?? null,
            });
            storage.updateSessionAdaptiveIntelligence(shadowSession.id, buildDRAMetaShadow(shadowDRA)).catch(err =>
              console.error(`[DECISION-ROUTE-AUTHORITY] Failed to persist for shadow session ${shadowSession.id}:`, err)
            );
            const shadowRoute = activePhaseRoute.slice(0, 3);
            let shadowOutput = "";
            for (let si = 0; si < shadowRoute.length; si++) {
              const shadowAdv = await advanceSession(shadowSession.id, protocolDef, shadowOrigInput, shadowProvider, shadowApiKey, inputContentType, imageData, effectiveAnalysisType);
              if (shadowAdv.success && shadowAdv.result?.output) {
                shadowOutput += shadowAdv.result.output + "\n";
              }
              if (!shadowAdv.success) break;
            }

            const refinedAuditLogs = await storage.getAuditLogs(shadowSessionId);
            const refinedOutputs = refinedAuditLogs
              .filter(e => e.action === "phase_completed" && e.output)
              .slice(0, 3)
              .map(e => e.output!)
              .join("\n");

            const shadowWords = new Set(shadowOutput.toLowerCase().split(/\s+/).filter(Boolean));
            const refinedWords = new Set(refinedOutputs.toLowerCase().split(/\s+/).filter(Boolean));
            const union = new Set([...shadowWords, ...refinedWords]);
            const intersection = new Set([...shadowWords].filter(w => refinedWords.has(w)));
            const outputDivergence = union.size > 0 ? Math.round((1 - intersection.size / union.size) * 1000) / 1000 : 0;

            await storage.updateSessionAdaptiveIntelligence(shadowSessionId, {
              outputDivergenceScore: outputDivergence,
              dualProbeOriginal: shadowOutput.slice(0, 300),
              dualProbeRefined: refinedOutputs.slice(0, 300),
              dualProbeComplete: true,
              shadowSessionId: shadowSession.id,
            });

            await markSessionCompleted(shadowSession.id, shadowRoute.length);
            console.log(`[Phase0] Session ${shadowSessionId}: Dual execution divergence = ${outputDivergence} (shadow=${shadowSession.id})`);
          } catch (err) {
            console.error(`[Phase0] Dual execution failed for session ${shadowSessionId}:`, err);
          }
        })();
        }
      }

      sessionStore.set(session.id, { output: "", loading: true, input });

      let memoryContextBlock: string | null = null;
      const disableMemory = req.body.disableMemory === true;
      if (runUserSession?.id) {
        const memoryResult = await retrieveMemoryForSession(
          runUserSession.id,
          session.id,
          disableMemory
        );
        memoryContextBlock = memoryResult.contextBlock;
      }

      if (memoryContextBlock) {
        enrichedInput = `${memoryContextBlock}\n\n---\n\n${enrichedInput}`;
        console.log(`[adaptive-memory] Session ${session.id}: Memory context injected into execution input`);
      }

      if (isMetaInput(input)) {
        sessionStore.set(session.id, { output: META_RESPONSE, loading: false, input });
        storage.updateSessionStandardOutput(session.id, META_RESPONSE, "formatted").catch(err => console.error(`[SPINE] Failed to save meta output for session ${session.id}:`, err));
        markSessionCompleted(session.id, 0).catch(err => console.error(`[SPINE] Failed to mark session ${session.id} completed:`, err));
        storage.createAuditLog({
          sessionId: session.id,
          action: "meta_input_detected",
          prompt: input,
          details: { inputLength: input.length, routeProfile, provider, baselineSourceType: "formatted" },
        }).catch(err => console.error(`[SPINE] Failed to log meta_input_detected for session ${session.id}:`, err));
        res.json({ sessionId: session.id, inputContentType, routePhaseCount: activePhaseRoute.length });
        return;
      }

      // Background: standard AI call (simple, no protocol — uses raw user input, not enriched)
      // BASELINE RULES (non-negotiable — do NOT revert):
      // - NO system prompt: baseline must be raw user message only so the comparison is meaningful
      // - NO hardcoded model: always use the provider the user selected for this run
      // - skipInspection: true: zero protocol middleware involvement — this is the control group
      // - maxTokens: 8192 to avoid artificial truncation
      // Task #1052 step 3 (#678): single-run baseline error parity with the
      // comparison path — same error strings, one retry on transient errors,
      // same baselineFailureReason plumbing.
      // Task #1103 — Refactored to call `runBaselineWithLifecycle` so the
      // baseline now writes an explicit `baselineStatus` lifecycle (running →
      // succeeded | retrying → failed) plus an `auto-retry once` policy and
      // exposes `baselineRetryAvailable` for the manual retry endpoint
      // (`POST /api/sessions/:id/baseline/retry`). The previous duplicated
      // IIFE wrote outcome only to `standardError` text and offered no manual
      // recourse on transient failure.
      (async () => {
        const pubBaselineProvider = provider as import("./lib/runtime/providers").ProviderName;
        const { runBaselineWithLifecycle } = await import("./lib/runtime/baseline-runner");
        await runBaselineWithLifecycle({
          sessionId: session.id,
          provider: pubBaselineProvider,
          model: getDefaultModelForProvider(pubBaselineProvider),
          userInput: input,
          imageDataUrl: imageData ?? null,
          userApiKey: resolvedUserApiKey ?? null,
          callSite: "single-run",
          standardOutputConfig: buildBaselineConfig({ provider: pubBaselineProvider, input, hasImage: !!imageData, messageCount: 1 }),
          onSuccess: (output) => {
            sessionStore.set(session.id, { output, loading: false, input });
          },
          onFailure: (finalError, baselineFailureReason) => {
            sessionStore.set(session.id, { output: "", loading: false, error: finalError, baselineFailureReason, input });
          },
        });
      })().catch(err => console.error(`[PUBLIC RUN] Unhandled error in baseline lifecycle helper for session ${session.id}:`, err));

      const byokProvider = (rawByokProvider === "anthropic" || rawByokProvider === "gemini") ? rawByokProvider : null;
      const byokApiKey = typeof rawByokApiKey === "string" ? rawByokApiKey.trim() : null;
      const isEligibleForByok =
        !isAdminSession &&
        byokProvider !== null &&
        byokApiKey !== null &&
        byokApiKey.length > 0;

      if (isEligibleForByok) {
        const byokSessionId = session.id;
        const byokInput = input;
        storage.updateSessionAdaptiveIntelligence(byokSessionId, {
          byokBaseline: {
            status: "pending",
            provider: byokProvider as "anthropic" | "gemini",
            rawText: null,
            error: null,
            createdAt: new Date().toISOString(),
          },
        }).catch(err => console.error(`[byok-sidecar] Failed to seed pending baseline for session ${byokSessionId}:`, err));
        void (async () => {
          try {
            const { triggerByokBaselineSidecar } = await import("./lib/runtime/byok-sidecar");
            await triggerByokBaselineSidecar({
              sessionId: byokSessionId,
              provider: byokProvider as "anthropic" | "gemini",
              apiKey: byokApiKey as string,
              userInput: byokInput,
            });
          } catch (err: any) {
            console.error(`[byok-sidecar] Failed for session ${byokSessionId}:`, err?.message || err);
          }
        })();
      }

      let notifyEmail: string | null = null;
      const reqNotifyEmail = typeof req.body.notifyEmail === "string" ? req.body.notifyEmail.trim() : null;
      if (reqNotifyEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(reqNotifyEmail)) {
        notifyEmail = reqNotifyEmail;
      } else if (!isAdminSession) {
        try {
          notifyEmail = await storage.getEmailForSession(session.id);
        } catch (e) {
          console.error("[PUBLIC RUN] Email lookup error:", e);
        }
      }

      if (notifyEmail) {
        const startEmailClaimed = await storage.createAuditLogIfAbsent({ sessionId: session.id, action: "run_start_email_sent", details: { sentAt: Date.now(), via: "public_run" } });
        if (startEmailClaimed) {
          sendRunStartEmail(session.id, notifyEmail).catch(e =>
            console.error(`[PUBLIC RUN] Start email error for session ${session.id}:`, e)
          );
        }
      }

      let executionPipelinePhaseStarted = false;

      (async () => {
        type BillingDeliveryState =
          | "no_artifact"
          | "baseline_only"
          | "protocol_only"
          | "partial_fallback"
          | "full_complete";

        type BillingFailureStage =
          | "routing_failure"
          | "execution_pipeline_not_started"
          | "phase_execution"
          | "synthesis"
          | "export"
          | "finalization_gap"
          | "finalization"
          | "unknown";

        const tryRefundStandardRun = async (failedStage: BillingFailureStage | string = "unknown") => {
          if (isAdminSession) return;
          const execs: PhaseExecution[] = await storage.getPhaseExecutions(session.id).catch(err => { console.error(`[SPINE] Failed to get phase executions for session ${session.id}:`, err); return []; });
          const passedCount = execs.filter(e => e.status === "passed").length;
          const totalCount = execs.length;

          // Classify delivery state based on what was actually produced.
          // Artifact presence takes precedence over passedCount so a run that
          // produced standardOutput but zero scored phases is still classified
          // as baseline_only rather than no_artifact.
          const currentSessSnap = await storage.getSession(session.id).catch(snapErr => {
            console.error(`[SPINE] tryRefundStandardRun — getSession failed for session ${session.id}:`, snapErr);
            return null;
          });
          const hasStandardOutput = !!(currentSessSnap?.standardOutput);
          const hasSynthesizedOutput = !!(currentSessSnap?.synthesizedOutput);
          let deliveryState: BillingDeliveryState;
          if (hasSynthesizedOutput) {
            deliveryState = passedCount === totalCount ? "full_complete" : "partial_fallback";
          } else if (hasStandardOutput) {
            deliveryState = "baseline_only";
          } else if (passedCount === 0) {
            deliveryState = "no_artifact";
          } else {
            deliveryState = "protocol_only";
          }

          const refundEligible = passedCount === 0;
          console.log(`[PUBLIC RUN] Session ${session.id}: tryRefundStandardRun — stage=${failedStage} deliveryState=${deliveryState} passedPhases=${passedCount}/${totalCount} refundEligible=${refundEligible}`);

          if (refundEligible) {
            const wasMarked = await storage.tryUnmarkSessionTokenUsed(runToken!).catch(err => {
              console.error(`[SPINE] Session ${session.id}: credit_restoration_failed — tryUnmarkSessionTokenUsed (stage=${failedStage}, deliveryState=${deliveryState}):`, err);
              storage.createAuditLog({ sessionId: session.id, action: "credit_restoration_failed", details: { stage: failedStage, operation: "tryUnmarkSessionTokenUsed", deliveryState, passedPhases: passedCount, totalPhases: totalCount, error: String(err) } }).catch(auditErr => console.error(`[SPINE] Session ${session.id}: audit log write failed:`, auditErr));
              return false;
            });
            if (wasMarked) {
              // Track actual success of each sub-step so the final audit entry
              // reflects real outcome — not an optimistic assumption.
              let restorationOutcome = "token_unmarked";
              let quotaRestoreSucceeded = false;

              if (runUserSession?.accountId) {
                await storage.addAccountRunBalance(runUserSession.accountId, 1)
                  .then(() => {
                    quotaRestoreSucceeded = true;
                    restorationOutcome = "quota_restored_account";
                  })
                  .catch(err => {
                    restorationOutcome = "quota_restore_failed_account";
                    console.error(`[SPINE] Session ${session.id}: credit_restoration_failed — addAccountRunBalance (stage=${failedStage}, deliveryState=${deliveryState}):`, err);
                    storage.createAuditLog({ sessionId: session.id, action: "credit_restoration_failed", details: { stage: failedStage, operation: "addAccountRunBalance", deliveryState, passedPhases: passedCount, totalPhases: totalCount, error: String(err) } }).catch(auditErr => console.error(`[SPINE] Session ${session.id}: audit log write failed:`, auditErr));
                  });
              } else if (runUserSession?.inviteCodeId) {
                await storage.restoreRunCredits(runUserSession.inviteCodeId)
                  .then(() => {
                    quotaRestoreSucceeded = true;
                    restorationOutcome = "quota_restored_invite";
                  })
                  .catch(err => {
                    restorationOutcome = "quota_restore_failed_invite";
                    console.error(`[SPINE] Session ${session.id}: credit_restoration_failed — restoreRunCredits (stage=${failedStage}, deliveryState=${deliveryState}):`, err);
                    storage.createAuditLog({ sessionId: session.id, action: "credit_restoration_failed", details: { stage: failedStage, operation: "restoreRunCredits", deliveryState, passedPhases: passedCount, totalPhases: totalCount, error: String(err) } }).catch(auditErr => console.error(`[SPINE] Session ${session.id}: audit log write failed:`, auditErr));
                  });
              } else {
                // No quota to restore — token unmark alone is sufficient.
                quotaRestoreSucceeded = true;
                restorationOutcome = "token_unmarked_only";
              }

              // Emit a single authoritative outcome record — granted only if the
              // full chain (token unmark + quota restore) actually succeeded.
              if (quotaRestoreSucceeded) {
                console.log(`[PUBLIC RUN] Session ${session.id}: credit_refund_granted (stage=${failedStage}, deliveryState=${deliveryState}, restorationOutcome=${restorationOutcome})`);
                await storage.createAuditLog({ sessionId: session.id, action: "credit_refund_granted", details: { stage: failedStage, deliveryState, passedPhases: passedCount, totalPhases: totalCount, restorationOutcome } }).catch(auditErr => console.error(`[SPINE] Session ${session.id}: audit log write failed (credit_refund_granted):`, auditErr));
              } else {
                console.error(`[SPINE] Session ${session.id}: credit_refund_partial — token unmarked but quota restore failed (stage=${failedStage}, deliveryState=${deliveryState}, restorationOutcome=${restorationOutcome})`);
                await storage.createAuditLog({ sessionId: session.id, action: "credit_refund_partial", details: { stage: failedStage, deliveryState, passedPhases: passedCount, totalPhases: totalCount, restorationOutcome } }).catch(auditErr => console.error(`[SPINE] Session ${session.id}: audit log write failed (credit_refund_partial):`, auditErr));
              }
            }
          } else {
            console.log(`[PUBLIC RUN] Session ${session.id}: no refund — ${passedCount} phase(s) passed, deliveryState=${deliveryState} (stage=${failedStage})`);
            await storage.createAuditLog({ sessionId: session.id, action: "credit_refund_denied", details: { stage: failedStage, deliveryState, passedPhases: passedCount, totalPhases: totalCount, restorationOutcome: "no_refund_phases_delivered" } }).catch(auditErr => console.error(`[SPINE] Session ${session.id}: audit log write failed (credit_refund_denied):`, auditErr));
          }
        };
        let lastPhaseIndex = 0;
        let liveRoute = activePhaseRoute.slice();
        const completedIds = new Set<string>();
        try {
          for (let i = 0; i < liveRoute.length; i++) {
            lastPhaseIndex = i;
            const currentSession = await storage.getSession(session.id);
            if (!currentSession || currentSession.status === "hardlocked" || currentSession.status === "hardlocked_reviewable" || currentSession.status === "completed" || currentSession.status === "knowledge_gap" || currentSession.status === "failed" || currentSession.status === "degraded" || currentSession.status === "completed_with_errors") {
              break;
            }

            if (shouldEnforceForbiddenFamilies(sessionInevitableMode)) {
              const loopPhaseId = liveRoute[i];
              const { isPhaseAllowedUnderOverride } = await import("./lib/runtime/inevitability-evaluator");
              if (!isPhaseAllowedUnderOverride(loopPhaseId)) {
                const { PHASE_FAMILY_REGISTRY: loopRegistry } = await import("./lib/runtime/decision-route-authority");
                const loopFamily = loopRegistry[loopPhaseId] || "unknown";
                console.error(`[EXECUTION-OVERRIDE-BREACH] Session ${session.id}: Phase ${loopPhaseId} (family="${loopFamily}") attempted execution under decisionInevitableLock — HARD FAIL`);
                await storage.updateSessionAdaptiveIntelligence(session.id, {
                  forbiddenPhaseAttempted: true,
                  overrideBreachPhaseId: loopPhaseId,
                  overrideBreachFamily: loopFamily,
                  overrideFailureReason: `DECISION_EXECUTION_OVERRIDE_BREACH: Phase ${loopPhaseId} (family="${loopFamily}") attempted execution under decision override`,
                });
                await storage.createAuditLog({
                  sessionId: session.id,
                  action: "execution_override_breach",
                  details: {
                    phaseId: loopPhaseId,
                    family: loopFamily,
                    reason: "DECISION_EXECUTION_OVERRIDE_BREACH",
                    phaseIndex: i,
                    routeLength: liveRoute.length,
                  },
                });
                await failSession(session.id, i, "Routes terminal write (route_failed)");
                await logSessionEvent(session.id, "session_failed_override_breach", {
                  reason: `DECISION_EXECUTION_OVERRIDE_BREACH: Phase ${loopPhaseId} (family="${loopFamily}") is forbidden under decision override`,
                  phaseIndex: i,
                });
                break;
              }
            }

            // Task #1407: Parallel group dispatch on primary IIFE route (live user sessions).
            // Task #1403 Fix #3+#4 implemented the infrastructure; Task #1407 activates it
            // by annotating phase_6 and phase_7 as adaptationSafe:true in PHASE_DEPENDENCY_MAP,
            // making them the first live parallel group dispatched for real user sessions.
            //
            // Detect if we're at the start of a multi-phase parallel group. If so,
            // acquire the session lock once, dispatch all group members concurrently
            // (wall-clock reduction from concurrent LLM calls), run post-phase logic
            // for each result sequentially, and advance the loop index past the group.
            // Falls through to the serial path when:
            //   - DISABLE_PARALLEL_PHASE_GROUPS=true or "1" (kill switch)
            //   - The first group has length === 1 (singleton — no parallel benefit)
            //   - The session lock cannot be acquired
            {
              const _disableParallel = process.env.DISABLE_PARALLEL_PHASE_GROUPS === "true"
                || process.env.DISABLE_PARALLEL_PHASE_GROUPS === "1";
              if (!_disableParallel) {
                const { computeParallelGroups } = await import("./lib/runtime/phase-dependency-map");
                const _remainingRoute = liveRoute.slice(i);
                const _parallelGroups = computeParallelGroups(_remainingRoute);
                const _firstGroup = _parallelGroups[0] ?? [];
                if (_firstGroup.length > 1) {
                  const _groupLock = await storage.tryAcquireSessionLock(session.id);
                  if (_groupLock) {
                    const _groupStart = i;
                    const _groupEnd = _groupStart + _firstGroup.length;
                    executionPipelinePhaseStarted = true;
                    // Task #1508: write phase_heartbeat so the ghost watchdog does not kill this
                    // session while group phases wait for throttle-bypass slot allocation.
                    storage.createAuditLog({
                      sessionId: session.id,
                      action: "phase_heartbeat",
                      details: { phaseIndex: i, phaseIds: _firstGroup, stage: "pre_parallel_dispatch" },
                    }).catch(() => {});
                    let _parallelHandled = false;
                    let _parallelShouldBreak = false;
                    const _groupDispatchStart = Date.now();
                    try {
                      // Task #1407: use runWithPartialBatchReservation (non-blocking partial
                      // slot reservation) instead of runWithBatchReservation (blocking
                      // all-or-nothing that throws after THROTTLE_QUEUE_TIMEOUT_MS).
                      // partialAcquireBatch immediately claims min(N, freeSslots) bypass
                      // tokens without queuing. Inside the ALS context, the first k
                      // advanceSession calls claim bypass tokens; the remaining N-k go
                      // through normal throttle. This guarantees:
                      //   - No 120-second timeout before falling back to serial.
                      //   - Maximum parallelism available at dispatch time is used.
                      //   - Under full saturation (k=0), falls through to serial immediately.
                      // eslint-disable-next-line @typescript-eslint/no-explicit-any
                      let _groupSettled: PromiseSettledResult<any>[] | null = null;
                      await runWithPartialBatchReservation(
                        _firstGroup.length,
                        session.id,
                        async (parallelSlots) => {
                          if (parallelSlots === 0) {
                            console.warn(`[PARALLEL-DISPATCH-IIFE] Session ${session.id}: no free slots — serial fallback for [${_firstGroup.join(", ")}]`);
                            return; // _groupSettled stays null → serial path below
                          }
                          console.log(`[PARALLEL-DISPATCH-IIFE] Session ${session.id}: partial batch k=${parallelSlots}/${_firstGroup.length} — dispatching [${_firstGroup.join(", ")}]`);
                          _groupSettled = await Promise.allSettled(
                            _firstGroup.map((_phaseId, _k) =>
                              advanceSession(
                                session.id, protocolDef, enrichedInput, provider, resolvedUserApiKey,
                                inputContentType, imageData, effectiveAnalysisType,
                                undefined, undefined, resolvedAttachmentDocumentId, input,
                                _groupStart + _k, /* _internalGroupPhaseIndex */
                                true,             /* _internalSkipLock */
                              )
                            )
                          );
                        },
                      );
                      // TypeScript CFA does not track mutations made inside async
                      // callbacks passed to other functions. Re-bind with an explicit
                      // cast so the null-check below narrows correctly.
                      // eslint-disable-next-line @typescript-eslint/no-explicit-any
                      const _groupSettledResult = _groupSettled as PromiseSettledResult<any>[] | null;
                      if (_groupSettledResult !== null) {
                      // Coordinator write: advance currentPhaseIndex only when no
                      // group member hardlocked (a hardlocked phase already wrote
                      // its own terminal status — overwriting would corrupt state).
                      const _anyHardlocked = _groupSettledResult.some(
                        (s: PromiseSettledResult<any>) => s.status === "fulfilled" && (s as PromiseFulfilledResult<any>).value.hardlocked
                      );
                      if (!_anyHardlocked) {
                        try {
                          await storage.updateSessionStatus(session.id, "in_progress", _groupEnd);
                        } catch (_coordErr) {
                          console.warn(`[PARALLEL-DISPATCH-IIFE] Session ${session.id}: coordinator write failed:`, _coordErr instanceof Error ? _coordErr.message : String(_coordErr));
                        }
                      } else {
                        console.log(`[PARALLEL-DISPATCH-IIFE] Session ${session.id}: skipping coordinator write — group member hardlocked`);
                      }
                      // Post-phase logic for each group member (sequential after concurrent LLM calls).
                      for (let _k = 0; _k < _groupSettledResult.length; _k++) {
                        const _settled = _groupSettledResult[_k];
                        const _gPhaseId = _firstGroup[_k];
                        const _gPhaseIdx = _groupStart + _k;
                        if (_settled.status !== "fulfilled") {
                          const _phaseErr = (_settled as PromiseRejectedResult).reason;
                          console.error(`[PARALLEL-DISPATCH-IIFE] Session ${session.id}: phase ${_gPhaseId} threw:`, _phaseErr?.message ?? _phaseErr);
                          throw _phaseErr; // propagate to outer catch
                        }
                        const _gAdv = _settled.value;
                        if (_gAdv.success && _gPhaseId) {
                          completedIds.add(_gPhaseId);
                        }
                        if (_gAdv.success && _gAdv.result?.output && _gPhaseId) {
                          if (executionModeUser !== "express" && !shouldSkipInvariantStructure(sessionInevitableMode)) {
                            try {
                              extractInvariantStructure(session.id, _gPhaseId, _gAdv.result.output, enrichedInput, _gPhaseIdx, liveRoute.length);
                            } catch (_structErr) {
                              console.error(`[structure-stream] Parallel extraction failed for ${_gPhaseId}:`, _structErr);
                            }
                          }
                          const _isEthicsRoute = liveRoute.some(id => id.startsWith("ethics_phase_"));
                          if (!shouldSkipRouteAdaptation(sessionInevitableMode) && !_isEthicsRoute) {
                            const _govAdapt = governorAdaptRoute(governorSessionTier, _gPhaseId, _gAdv.result.output, liveRoute, completedIds, detected.complexityTier, {
                              lowDepthEntry: (detected.routeMutationLog as RouteMutationLog | null)?.lowDepthEntry === true,
                              originalInput: input,
                              isDecisionSession,
                              domainFamily: govDomainFamily,
                            });
                            if ((_govAdapt.adaptation.added.length > 0 || _govAdapt.adaptation.removed.length > 0) && _govAdapt.approved && _govAdapt.newRoute) {
                              liveRoute = _govAdapt.newRoute;
                              await storage.updateSessionPhaseRoute(session.id, liveRoute);
                              await storage.createAuditLog({
                                sessionId: session.id,
                                action: "route_adaptation",
                                details: { trigger: _gPhaseId, added: _govAdapt.adaptation.added, removed: _govAdapt.adaptation.removed, reasons: _govAdapt.adaptation.reasons, newRouteLength: liveRoute.length, newRoute: liveRoute, governorAuthority: _govAdapt.authority, parallelDispatch: true },
                              });
                            }
                          }
                        }
                      }
                      // Task #1403 Fix #2: persist parallelGroupsUsed telemetry so the admin
                      // session-detail panel reflects parallel execution from the IIFE path.
                      // Uses read-modify-write append semantics (same as runSessionToCompletionInner)
                      // so multiple parallel groups in the same run accumulate correctly instead
                      // of the last group overwriting all prior entries.
                      // Task #1403 Fix #2: await the read-modify-write append while the
                      // session lock is still held — guarantees ordering across groups in
                      // the same run and prevents the fire-and-forget race that could
                      // drop entries when multiple groups complete close together.
                      const _groupDurationMs = Date.now() - _groupDispatchStart;
                      try {
                        const _aiSnap = (await storage.getSession(session.id))?.adaptiveIntelligence as Record<string, unknown> | null | undefined;
                        const _existingGroups = (_aiSnap?.parallelGroupsUsed as Array<{ group: string[]; durationMs: number; baseIndex: number }>) ?? [];
                        await storage.updateSessionAdaptiveIntelligence(session.id, {
                          parallelGroupsUsed: [
                            ..._existingGroups,
                            { group: [..._firstGroup], durationMs: _groupDurationMs, baseIndex: _groupStart },
                          ],
                        });
                      } catch (_telErr) {
                        console.warn(`[PARALLEL-DISPATCH-IIFE] Session ${session.id}: parallelGroupsUsed telemetry failed:`, _telErr instanceof Error ? _telErr.message : String(_telErr));
                      }
                      i = _groupEnd - 1; // for-loop i++ will advance to _groupEnd
                      _parallelHandled = true;
                      if (_anyHardlocked) _parallelShouldBreak = true;
                      } // end if (_groupSettled !== null)
                    } finally {
                      await storage.releaseSessionLock(session.id);
                    }
                    if (_parallelShouldBreak) break;
                    if (_parallelHandled) continue;
                  } else {
                    console.log(`[PARALLEL-DISPATCH-IIFE] Session ${session.id}: lock not acquired — serial fallback for [${_firstGroup.join(", ")}]`);
                  }
                }
              }
            }

            executionPipelinePhaseStarted = true;
            // Task #1508: write phase_heartbeat so the ghost watchdog does not kill this
            // session while advanceSession is waiting in the concurrency throttle queue.
            // The heartbeat is fire-and-forget; a DB error here must not abort phase execution.
            storage.createAuditLog({
              sessionId: session.id,
              action: "phase_heartbeat",
              details: { phaseIndex: i, phaseId: liveRoute[i], stage: "pre_throttle_admission" },
            }).catch(() => {});
            console.log(`[IIFE-TRACE] Session ${session.id}: Starting advanceSession for phase index ${i} (${liveRoute[i]})`);
            let advResult: Awaited<ReturnType<typeof advanceSession>>;
            try {
              advResult = await advanceSession(session.id, protocolDef, enrichedInput, provider, resolvedUserApiKey, inputContentType, imageData, effectiveAnalysisType, undefined, undefined, resolvedAttachmentDocumentId, input);
              console.log(`[IIFE-TRACE] Session ${session.id}: advanceSession returned for phase ${liveRoute[i]} — success=${advResult.success}`);
            } catch (advErr: any) {
              console.error(`[IIFE-TRACE] Session ${session.id}: advanceSession THREW for phase ${liveRoute[i]}:`, advErr?.message || advErr);
              throw advErr;
            }
            // Task #1403 — Fix #2: capture the phase ID that ACTUALLY ran
            // before any skip-ahead mutation of i.  The skip below can jump i
            // forward; using liveRoute[i] AFTER the mutation would attribute
            // output, invariant extraction, and route adaptation to the LAST
            // phase of the skipped block — corrupting bookkeeping.
            const currentPhaseId = liveRoute[i];
            // Task #1403 CR fix: capture the pre-skip index BEFORE the skip
            // mutation below. extractInvariantStructure must receive the index
            // of the phase that actually ran. If we passed `i` after the
            // skip-ahead mutation, and nextPhaseIndex > i+1, we would record
            // the telemetry index of the LAST skipped phase instead of the
            // executing one — corrupting invariant-structure bookkeeping.
            const _iBeforeSkip = i;
            // Skip logic: if currentPhaseIndex advanced past i+1 (e.g. due to
            // parallel group dispatch or a skip), jump the IIFE loop index
            // ahead so we don't re-execute already-completed phases.
            if (advResult.success && typeof advResult.nextPhaseIndex === "number" && advResult.nextPhaseIndex > i + 1) {
              console.log(`[IIFE-SKIP] Session ${session.id}: nextPhaseIndex=${advResult.nextPhaseIndex} skips ahead from i=${i} (phase ${currentPhaseId}) — fast-forwarding loop`);
              i = advResult.nextPhaseIndex - 1; // for-loop i++ will increment to nextPhaseIndex
            }
            if (advResult.success && currentPhaseId) {
              completedIds.add(currentPhaseId);
            }
            if (advResult.success && advResult.result?.output && currentPhaseId) {
              if (executionModeUser !== "express" && !shouldSkipInvariantStructure(sessionInevitableMode)) {
                try {
                  // Task #1403 CR fix: pass _iBeforeSkip (captured before the
                  // skip-ahead mutation above) so the invariant-structure index
                  // always reflects the phase that ACTUALLY ran, not the last
                  // index of the skipped block.
                  extractInvariantStructure(session.id, currentPhaseId, advResult.result.output, enrichedInput, _iBeforeSkip, liveRoute.length);
                } catch (structErr) {
                  console.error(`[structure-stream] Extraction failed for session ${session.id}, phase ${currentPhaseId}:`, structErr);
                }
              }
              // Task #1371: skip governor route adaptation for ethics sessions.
              // applyRouteAdaptation orders the tail using ALL_PHASE_IDS which does
              // not include ethics_phase_* entries (they live in a dedicated phase
              // graph, not protocol.phases.json). Without this guard, adaptation
              // strips ALL remaining ethics phases from the tail and replaces the
              // full 10-phase ethics route with a single standard phase (phase_9b),
              // causing only 1–2 phases to execute instead of the full ethics graph.
              const _isEthicsRoute = liveRoute.some(id => id.startsWith("ethics_phase_"));
              if (!shouldSkipRouteAdaptation(sessionInevitableMode) && !_isEthicsRoute) {
                const govAdapt = governorAdaptRoute(governorSessionTier, currentPhaseId, advResult.result.output, liveRoute, completedIds, detected.complexityTier, { lowDepthEntry: (detected.routeMutationLog as RouteMutationLog | null)?.lowDepthEntry === true, originalInput: input, isDecisionSession, domainFamily: govDomainFamily });
                if (govAdapt.preSkipRecords && govAdapt.preSkipRecords.length > 0) {
                  try {
                    const pskSess = await storage.getSession(session.id);
                    const pskAI = (pskSess?.adaptiveIntelligence as Record<string, unknown>) || {};
                    const pskExisting = (pskAI.skipRecords as Array<Record<string, unknown>>) || [];
                    await storage.updateSessionAdaptiveIntelligence(session.id, {
                      skipRecords: [...pskExisting, ...govAdapt.preSkipRecords],
                    });
                  } catch (err) {
                    console.error(
                      `[routes] updateSessionAdaptiveIntelligence skipRecords write failed sid=${session.id}`,
                      err,
                    );
                  }
                }
                if (govAdapt.adaptation.added.length > 0 || govAdapt.adaptation.removed.length > 0) {
                  if (govAdapt.approved && govAdapt.newRoute) {
                    liveRoute = govAdapt.newRoute;
                    await storage.updateSessionPhaseRoute(session.id, liveRoute);
                    for (const reason of govAdapt.adaptation.reasons) {
                      console.log(`[PUBLIC RUN] Session ${session.id} route adaptation: ${reason}`);
                    }
                    await storage.createAuditLog({
                      sessionId: session.id,
                      action: "route_adaptation",
                      details: { trigger: currentPhaseId, added: govAdapt.adaptation.added, removed: govAdapt.adaptation.removed, reasons: govAdapt.adaptation.reasons, newRouteLength: liveRoute.length, newRoute: liveRoute, governorAuthority: govAdapt.authority },
                    });
                    // Task #601: emit route_contamination_summary audit event for session-level tracking
                    const mainContaminationBlocked = govAdapt.adaptation.reasons.filter((r: string) => r.includes("[CONTAMINATION-BLOCKED]"));
                    if (mainContaminationBlocked.length > 0) {
                      storage.createAuditLog({
                        sessionId: session.id,
                        action: "route_contamination_summary",
                        details: {
                          trigger: currentPhaseId,
                          blockedCount: mainContaminationBlocked.length,
                          blockedReasons: mainContaminationBlocked,
                          domainFamily: govDomainFamily,
                          routeCompatibility: "suppressed",
                        },
                      }).catch(() => {});
                    }
                  } else {
                    console.log(`[GOVERNOR] Session ${session.id}: Route adaptation REJECTED — ${govAdapt.reason}`);
                    await storage.createAuditLog({
                      sessionId: session.id,
                      action: "route_adaptation_rejected",
                      details: { trigger: currentPhaseId, proposedAdded: govAdapt.adaptation.added, proposedRemoved: govAdapt.adaptation.removed, governorAuthority: govAdapt.authority, rejectionReason: govAdapt.reason },
                    });
                  }
                }
              }
            }
          }
          await tryRefundStandardRun("finalization_gap").catch(err => console.error(`[SPINE] tryRefundStandardRun failed for session ${session.id}:`, err));

          try {
            const postLoopCheck = await storage.getSession(session.id);
            if (postLoopCheck && postLoopCheck.status === "in_progress") {
              console.log(`[IIFE-FINALIZE] Session ${session.id}: Loop completed but session still in_progress — triggering finalization`);
              // Invariant check before finalization: completedCount must not exceed routePhaseCount.
              try {
                const postLoopExecs = await storage.getPhaseExecutions(session.id);
                const postLoopPassedCount = postLoopExecs.filter(pe => pe.status === "passed").length;
                const postLoopStoredRoute = postLoopCheck.phaseRoute ?? liveRoute;
                if (postLoopPassedCount > postLoopStoredRoute.length) {
                  console.error(`[FINALIZE-INVARIANT] Session ${session.id}: completedCount=${postLoopPassedCount} exceeds routePhaseCount=${postLoopStoredRoute.length} before finalization — phaseRoute is stale`);
                  await storage.createAuditLog({
                    sessionId: session.id,
                    action: "phase_route_stale_detected",
                    details: { passedCount: postLoopPassedCount, storedRouteLength: postLoopStoredRoute.length },
                  }).catch(() => {});
                }
              } catch (invErr) {
                console.error(
                  `[routes] post-loop invariant block failed sid=${session.id}`,
                  invErr,
                );
              }
              try {
                await storage.updateSessionPhaseRoute(session.id, liveRoute);
                const { finalizeSession } = await import("./lib/runtime/phase-controller");
                await finalizeSession(session.id, enrichedInput);
                // Task #1371: Re-read session status after finalizeSession. For
                // ethics-routed sessions, if the synthesis quality gate hardlocked
                // the session (→ completed_with_errors) skip applyFinalizationGate.
                // Without this guard, the gate sees completed=N/M where M is the
                // full ethics route length but N is the subset committed before the
                // internal finalization write, computes finalStatus=failed, and
                // overwrites the withheld/hardlocked state that finalizeSession
                // correctly produced.
                //
                // The guard is intentionally SCOPED to ethics routes: for standard
                // non-ethics sessions that reach this post-loop path, the gate must
                // still run to finalize certification (finalStatus=certified) even
                // if finalizeSession has already set status=completed.
                const _postFinalSess = await storage.getSession(session.id);
                const _postFinalStatus = _postFinalSess?.status ?? "in_progress";
                const _postFinalIsEthicsRoute = liveRoute.some(id => id.startsWith("ethics_phase_"));
                const _shouldSkipGate = _postFinalIsEthicsRoute && _postFinalStatus !== "in_progress";
                if (_shouldSkipGate) {
                  console.log(`[IIFE-FINALIZE] Session ${session.id}: ethics route — finalizeSession produced terminal state (${_postFinalStatus}) — skipping applyFinalizationGate to preserve hardlock`);
                } else {
                  const { applyFinalizationGate } = await import("./lib/runtime/finalization-gate");
                  const gateResult = await applyFinalizationGate(session.id);
                  console.log(`[IIFE-FINALIZE] Session ${session.id}: Post-loop finalization complete — finalStatus=${gateResult.finalStatus}`);
                }
              } catch (finErr: any) {
                console.error(`[IIFE-FINALIZE] Session ${session.id}: Post-loop finalization error:`, finErr?.message || finErr);
              }
            }
          } catch (postLoopCheckErr: any) {
            console.error(`[IIFE-FINALIZE] Session ${session.id}: Post-loop check error:`, postLoopCheckErr?.message);
          }

          try {
            const postLoopSession = await storage.getSession(session.id);
            if (postLoopSession?.status === "completed" && !postLoopSession.objectiveScores) {
              let stdOut = postLoopSession.standardOutput;
              if (!stdOut) {
                for (let wait = 0; wait < 6; wait++) {
                  await new Promise(r => setTimeout(r, 2000));
                  const refreshed = await storage.getSession(session.id);
                  if (refreshed?.standardOutput) { stdOut = refreshed.standardOutput; break; }
                }
              }
              if (stdOut) {
                const { computeObjectiveScores } = await import("./objective-scoring");
                const scoringLogs = await storage.getAuditLogs(session.id);
                const inputLog = scoringLogs.find(l => l.action === "session_input");
                const scoringInput = inputLog?.prompt || "";
                const deferredSession = await storage.getSession(session.id);
                const deferredAiData = (deferredSession?.adaptiveIntelligence as Record<string, any>) || {};
                const deferredHasPublicDecision = !!(deferredAiData.publicDecisionOutput && typeof deferredAiData.publicDecisionOutput === "string" && deferredAiData.publicDecisionOutput.length > 30);
                let scoringProtocolOutput: string;
                if (deferredHasPublicDecision) {
                  scoringProtocolOutput = deferredAiData.publicDecisionOutput;
                } else {
                  const passedLogs = scoringLogs.filter(l => l.action === "phase_passed" && l.output);
                  scoringProtocolOutput = passedLogs[0]?.output || "";
                }
                if (scoringInput && scoringProtocolOutput) {
                  const scores = await computeObjectiveScores(scoringInput, stdOut, scoringProtocolOutput);
                  await storage.updateSessionObjectiveScores(session.id, scores);
                  console.log(`[objective-scoring] Deferred scoring completed for session ${session.id}`);
                }
              }
            }
          } catch (err) {
            console.error(`[objective-scoring] Deferred scoring failed for session ${session.id}:`, err);
          }

          if (runUserSession?.id) {
            writePostRunMemory(session.id, runUserSession.id).catch(err =>
              console.error(`[adaptive-memory] Post-run memory write failed for session ${session.id}:`, err)
            );
          }

          if (notifyEmail) {
            const finalSess = await storage.getSession(session.id).catch(err => { console.error(`[PUBLIC RUN] Failed to get session ${session.id} for email notification:`, err); return null; });
            const terminalStatus = finalSess?.status as "completed" | "hardlocked" | "hardlocked_reviewable" | "failed" | "knowledge_gap" | undefined;
            const statusForEmail: "completed" | "hardlocked" | "hardlocked_reviewable" | "failed" | "knowledge_gap" =
              terminalStatus && ["completed", "hardlocked", "hardlocked_reviewable", "failed", "knowledge_gap"].includes(terminalStatus)
                ? terminalStatus
                : "completed";
            const completionEmailClaimed = await storage.createAuditLogIfAbsent({ sessionId: session.id, action: "completion_email_sent", details: { status: statusForEmail, sentAt: Date.now(), via: "public_run_success" } });
            if (completionEmailClaimed) {
              sendRunCompletionEmail({
                to: notifyEmail,
                sessionId: session.id,
                status: statusForEmail,
                phasesCompleted: finalSess?.currentPhaseIndex ?? liveRoute.length,
                totalPhases: liveRoute.length,
              }).catch(e => console.error(`[PUBLIC RUN] Email notification error for session ${session.id}:`, e));
            }
          }
        } catch (err) {
          // ─── Task #1226 — Two-class IIFE safety net ─────────────────────
          // The IIFE-wrapped background loop above calls `advanceSession`
          // directly (not `runSessionToCompletion`), so the safety net
          // added in `phase-controller.ts:runSessionToCompletionInner`
          // never fires for the public-run code path. Without this catch-
          // site classifier, every uncaught throw from inside a phase
          // handler — including known route exceptions the gate is
          // designed to convert into a canonical withhold envelope —
          // forces `failSession()` and ends with `finalStatus="failed"`
          // (the cross-cutting cause for prompts #6 and #9 in the
          // Task #1223 diagnostic). The classifier in
          // `phase-loop-error-classifier.ts` distinguishes:
          //   • "route" — known prompt/route exception → call
          //     writeCanonicalTerminalStatus({reason:"hard_withhold"})
          //     so the resolver's forcedTerminalWithhold short-circuit
          //     emits the canonical withhold envelope. Skip failSession.
          //   • "infra" — true infrastructure failure → fall through to
          //     the existing failSession path BUT additionally persist
          //     an admin-only `infraFailureClass` + stack on the session
          //     so the failure remains debuggable and is not confused
          //     with a route exception.
          // The bias is intentionally conservative; see the classifier
          // file for the exact allow-list.
          // Delegate the route-vs-infra decision to the testable helper.
          // Public surfaces never read the `infraFailure` admin-only key
          // it persists on adaptiveIntelligence:
          //   • `public-response-for-session.ts` → `buildInternalAssessment`
          //     constructs a strongly-typed InternalAssessment that only
          //     carries known, audited fields (it does not forward
          //     arbitrary adaptiveIntelligence keys into PublicResponse).
          //   • `public-response-assembler.ts` produces the typed
          //     PublicResponse defined in shared/canonical-types.ts —
          //     `infraFailure` is not a member of that contract.
          //   • `/api/public/session-history` (server/routes.ts L11663-80)
          //     selects adaptiveIntelligence from the DB but only uses it
          //     to compute integrityScore + report-state derivations and
          //     never includes the raw blob in the response payload.
          // Admin-only consumers (e.g. /api/admin/*) may read this freely.
          const { handlePhaseLoopFailure: _handlePhaseLoopFailure } = await import(
            "./lib/runtime/phase-loop-safety-net"
          );
          const _safetyOutcome = await _handlePhaseLoopFailure({
            sessionId: session.id,
            err,
            lastPhaseIndex,
            lastPhaseId: liveRoute[lastPhaseIndex] ?? "",
            source: "public_run_iife_catch",
            storage,
          });

          if (_safetyOutcome.action === "route_withhold") {
            // Canonical hard_withhold envelope already persisted by the
            // helper. Run the route-branch downstream side-effects and
            // return early — do NOT fall through to failSession.
            await tryRefundStandardRun("phase_execution").catch(refundErr =>
              console.error(`[SPINE] tryRefundStandardRun failed for session ${session.id} (route-withhold):`, refundErr),
            );
            if (notifyEmail) {
              const completionEmailClaimed = await storage.createAuditLogIfAbsent({
                sessionId: session.id,
                action: "completion_email_sent",
                details: { status: "withheld", sentAt: Date.now(), via: "public_run_route_withhold" },
              });
              if (completionEmailClaimed) {
                sendRunCompletionEmail({
                  to: notifyEmail,
                  sessionId: session.id,
                  status: "completed",
                  phasesCompleted: lastPhaseIndex,
                  totalPhases: liveRoute.length,
                }).catch(e => console.error(`[PUBLIC RUN] Email notification error for session ${session.id}:`, e));
              }
            }
            return; // safety net handled it
          }

          // Failed-status path: helper already persisted the
          // adaptiveIntelligence.infraFailure attribution + audit log.
          // Run the existing failSession + refund + email side-effects.
          await failSession(session.id, lastPhaseIndex, "Routes terminal write (route_failed)").catch(statusErr =>
            console.error(`[PUBLIC RUN] Failed to update session ${session.id} status to failed:`, statusErr),
          );

          const _failedPhaseId = liveRoute[lastPhaseIndex] ?? "";
          const _execFailStage: BillingFailureStage = await (async (): Promise<BillingFailureStage> => {
            try {
              const { PHASE_FAMILY_REGISTRY: phaseReg } = await import("./lib/runtime/decision-route-authority");
              const family = phaseReg[_failedPhaseId] ?? null;
              if (family === "packaging") return "export";
            } catch (regErr) {
              console.error(`[SPINE] Session ${session.id}: failed to resolve phase family for billing stage:`, regErr);
            }
            return lastPhaseIndex >= liveRoute.length - 1 ? "synthesis" : "phase_execution";
          })();
          await tryRefundStandardRun(_execFailStage).catch(refundErr => console.error(`[SPINE] tryRefundStandardRun failed for session ${session.id}:`, refundErr));

          if (notifyEmail) {
            const completionEmailClaimed = await storage.createAuditLogIfAbsent({ sessionId: session.id, action: "completion_email_sent", details: { status: "failed", sentAt: Date.now(), via: "public_run_error" } });
            if (completionEmailClaimed) {
              sendRunCompletionEmail({
                to: notifyEmail,
                sessionId: session.id,
                status: "failed",
                phasesCompleted: lastPhaseIndex,
                totalPhases: liveRoute.length,
              }).catch(e => console.error(`[PUBLIC RUN] Email notification error for session ${session.id}:`, e));
            }
          }
        }
      })().catch(err => console.error(`[PUBLIC RUN] Unhandled error in background IIFE for session ${session.id}:`, err));

      setTimeout(async () => {
        if (!executionPipelinePhaseStarted) {
          console.error(`[FAST-FAIL] Session ${session.id}: Execution pipeline phase not started within 10 seconds — marking failed`);
          try {
            const currentSess = await storage.getSession(session.id);
            if (currentSess && currentSess.status === "in_progress") {
              await failSession(session.id, 0, "Routes terminal write (route_failed)");
              await storage.createAuditLog({
                sessionId: session.id,
                action: "execution_pipeline_not_started",
                details: { reason: "execution_pipeline_not_started", timeoutMs: 10000, timestamp: Date.now() },
              });
              if (runToken && !isAdminSession) {
                await storage.tryUnmarkSessionTokenUsed(runToken).catch(err => {
                  console.error(`[FAST-FAIL] Session ${session.id}: credit_restoration_failed — tryUnmarkSessionTokenUsed (stage=execution_pipeline_not_started, deliveryState=no_artifact):`, err);
                  storage.createAuditLog({ sessionId: session.id, action: "credit_restoration_failed", details: { stage: "execution_pipeline_not_started", operation: "tryUnmarkSessionTokenUsed", deliveryState: "no_artifact", error: String(err) } }).catch(auditErr => console.error(`[FAST-FAIL] Session ${session.id}: audit log write failed:`, auditErr));
                });
                if (runUserSession?.accountId) {
                  await storage.addAccountRunBalance(runUserSession.accountId, 1).catch(err => {
                    console.error(`[FAST-FAIL] Session ${session.id}: credit_restoration_failed — addAccountRunBalance (stage=execution_pipeline_not_started, deliveryState=no_artifact):`, err);
                    storage.createAuditLog({ sessionId: session.id, action: "credit_restoration_failed", details: { stage: "execution_pipeline_not_started", operation: "addAccountRunBalance", deliveryState: "no_artifact", error: String(err) } }).catch(auditErr => console.error(`[FAST-FAIL] Session ${session.id}: audit log write failed:`, auditErr));
                  });
                } else if (runUserSession?.inviteCodeId) {
                  await storage.restoreRunCredits(runUserSession.inviteCodeId).catch(err => {
                    console.error(`[FAST-FAIL] Session ${session.id}: credit_restoration_failed — restoreRunCredits (stage=execution_pipeline_not_started, deliveryState=no_artifact):`, err);
                    storage.createAuditLog({ sessionId: session.id, action: "credit_restoration_failed", details: { stage: "execution_pipeline_not_started", operation: "restoreRunCredits", deliveryState: "no_artifact", error: String(err) } }).catch(auditErr => console.error(`[FAST-FAIL] Session ${session.id}: audit log write failed:`, auditErr));
                  });
                }
              }
            }
          } catch (ffErr) {
            console.error(`[FAST-FAIL] Error handling fast-fail for session ${session.id}:`, ffErr);
          }
        }
      }, 10000);

      console.log(`[ROUTE-DEBUG] Session ${session.id}: activePhaseRoute.length=${activePhaseRoute.length}, phaseRoute.length=${phaseRoute.length}, tier=${detected.complexityTier}, scPath=${sessionInevitableMode.active ? "DECISION_OVERRIDE_BYPASS" : "standard"}, userMode=${executionModeUser || "none"}`);

      if (sessionInevitableMode.active) {
        const inevitableAudit = buildInevitableModeAudit(session.id, sessionInevitableMode);
        logSessionEvent(session.id, "inevitable_decision_mode_contract", inevitableAudit as unknown as Record<string, unknown>).catch(err =>
          console.error(`[INEVITABLE-MODE] Failed to log contract audit for session ${session.id}:`, err)
        );
        console.log(`[INEVITABLE-MODE] Session ${session.id}: Logged inevitable decision mode contract — ${inevitableAudit.activeExemptions.length} exemptions active, ${inevitableAudit.enforcementGates.length} enforcement gates`);
      }
      res.json({
        sessionId: session.id,
        inputContentType,
        routePhaseCount: activePhaseRoute.length,
        ...(complexityWarning ? { complexityWarning } : {}),
        ...(multiQuestionWarning ? { multiQuestionWarning } : {}),
      });
    } catch (err: any) {
      console.error("[PUBLIC] Error starting run:", err);
      if (_sessionRef) {
        failSession(_sessionRef.id, 0, "Routes terminal write (route_failed)").catch(e =>
          console.error(`[PUBLIC RUN] Failed to mark session ${_sessionRef!.id} as failed after outer error:`, e)
        );
        storage.createAuditLog({
          sessionId: _sessionRef.id,
          action: "session_setup_failed",
          details: { error: String(err?.message || err).slice(0, 500), stage: "post_creation_setup" },
        }).catch(() => {});
      }
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.post("/api/public/session/:id/interaction-signal", async (req, res) => {
    try {
      if (!(await requireSessionToken(req, res))) return;
      const sessionId = parseInt(req.params.id, 10);
      if (isNaN(sessionId)) return res.status(400).json({ error: "Invalid session ID" });

      const runToken = getSessionToken(req) as string | undefined;
      const runUserSession = runToken ? await storage.getUserSessionByToken(runToken) : undefined;
      const isAdminSession = await checkIsAdmin(req);

      const session = await storage.getSession(sessionId);
      if (!session) return res.status(404).json({ error: "Session not found" });
      if (!isAdminSession) {
        if (!runUserSession || session.userSessionId !== runUserSession.id) {
          return res.status(403).json({ error: "Not authorized for this session" });
        }
      }

      const { signal } = req.body;
      const valid = ["tensions", "limits", "dependencies", "system_decide"];
      if (!signal || !valid.includes(signal)) return res.status(400).json({ error: "Invalid interaction signal" });
      const existing = getInteractionSignal(sessionId);
      if (existing) return res.status(409).json({ error: "Signal already set for this session" });
      setInteractionSignal(sessionId, signal);
      await storage.createAuditLog({
        sessionId,
        action: "structure_interaction_signal",
        details: { signal },
      });
      console.log(`[INTERACTION] Session ${sessionId}: User selected interaction signal "${signal}"`);
      res.json({ ok: true });
    } catch (err: any) {
      console.error("[INTERACTION] Error:", err);
      res.status(500).json({ error: "Internal server error" });
    }
  });

  // --- PUBLIC MULTI-MODEL COMPARISON RUN ---
  app.post("/api/public/run-comparison", async (req, res) => {
    try {
      if (isDrainingMode()) {
        return res.status(503).json({ message: "Server is restarting. Please try again in a moment." });
      }
      if (!(await requireSessionToken(req, res))) return;

      const { input, providers: requestedProviders, byokKeys: clientByokKeys = {}, inputContentType: userContentType, imageData, analysisType: rawCompAnalysisType, deviceInfo: rawCompDeviceInfo } = req.body;

      const analysisType = rawCompAnalysisType && typeof rawCompAnalysisType === "object"
        && typeof rawCompAnalysisType.categoryId === "string" && typeof rawCompAnalysisType.typeId === "string"
        ? { categoryId: rawCompAnalysisType.categoryId, typeId: rawCompAnalysisType.typeId }
        : undefined;

      const runToken = getSessionToken(req) as string | undefined;
      const runUserSession = runToken ? await storage.getUserSessionByToken(runToken) : undefined;
      const isAdminSession = await checkIsAdmin(req);

      // Task #1527 — NDA gate (fail-closed) for run-comparison.
      if (!isAdminSession && runUserSession?.inviteCodeId) {
        const ndaCheck = await storage.checkNdaAcceptance(runUserSession.inviteCodeId, runUserSession.id);
        if (ndaCheck.required && !ndaCheck.accepted) {
          return res.status(403).json({ error: "NDA_REQUIRED", message: "You must accept the confidentiality agreement before running a protocol analysis.", ndaVersionId: ndaCheck.versionId });
        }
        if (ndaCheck.required && ndaCheck.accepted) {
          const caps = getNdaTierCaps(ndaCheck.accessTier);
          if (!caps.allowComparison) {
            return res.status(403).json({ error: "NDA_TIER_INSUFFICIENT", message: "Your access tier does not permit comparison-mode analysis. Please contact your account manager to upgrade." });
          }
        }
      }

      const clientIp = getClientIp(req);
      const isLocalhost = clientIp === "127.0.0.1" || clientIp === "::1";

      // Task #1202 Phase A — validation-bypass lane (run-comparison surface
      // shares the same gate as /api/public/run, so the same bypass applies).
      const bypassCmpGate: ValidationBypassResult = verifyValidationBypass(
        readBypassHeader(req.headers as Record<string, unknown>),
        clientIp,
      );
      if (bypassCmpGate.ok) {
        console.info(
          `[validation-bypass] route=/api/public/run-comparison ip=${clientIp} tokenId=${bypassCmpGate.tokenId}`,
        );
      }

      if (!isLocalhost && !isAdminSession && !bypassCmpGate.ok) {
        const RUN_LIMIT = 10;
        const HARDLOCK_LIMIT = 3;
        const existingBan = await storage.getIpBan(clientIp);
        if (existingBan?.isPermanent) {
          // See run-gate twin (~12906) — legacy NULL `expiresAt` rows are
          // truly permanent so we omit the reset headers; #1202+ rows
          // surface the real 7-day decay timestamp.
          setRateLimitHeaders(res, { resetAt: existingBan.expiresAt ?? null, limit: RUN_LIMIT, remaining: 0 });
          return res.status(403).json({ message: "You've been permanently banned." });
        }
        const [recentCount, hardlockCount] = await Promise.all([
          storage.countRecentSessionsByIp(clientIp, 60),
          storage.countRecentHardlocksByIp(clientIp, 60),
        ]);
        if (recentCount >= RUN_LIMIT || hardlockCount >= HARDLOCK_LIMIT) {
          // Window resets 60 minutes from now (matches the count window).
          const resetAt = new Date(Date.now() + 60 * 60 * 1000);
          setRateLimitHeaders(res, { resetAt, limit: RUN_LIMIT, remaining: 0 });
          return res.status(429).json({ message: "Too many requests. Please wait before submitting again." });
        }
      }

      if (typeof input !== "string") {
        return res.status(400).json({ error: "Input must be a string" });
      }
      if (!input.trim()) {
        return res.status(400).json({ message: "Input is required" });
      }
      if (!isAdminSession && input.length > 200000) {
        return res.status(400).json({ message: "Input too long. Maximum 200,000 characters." });
      }

      if (!Array.isArray(requestedProviders) || requestedProviders.length < 2 || requestedProviders.length > 3) {
        return res.status(400).json({ message: "Select 2 to 3 providers for comparison." });
      }

      const resolvedByokKeys = { ...clientByokKeys };
      const validProviders = ["openai", "anthropic", "gemini"];
      for (const p of requestedProviders) {
        if (!validProviders.includes(p)) {
          return res.status(400).json({ message: `Invalid provider: ${p}` });
        }
        if (p !== "openai" && !resolvedByokKeys[p]) {
          if (isAdminSession) {
            const serverKey = resolveAdminApiKey(p);
            if (serverKey) {
              resolvedByokKeys[p] = serverKey;
            } else {
              return res.status(400).json({ message: `No server-side API key configured for provider "${p}". Set the appropriate environment variable.` });
            }
          } else {
            return res.status(400).json({ message: `Provider "${p}" requires a user-supplied API key.` });
          }
        }
      }

      // Preflight: check both runtime exhaustion state AND probe-detected health so
      // that a provider flagged by health probes (but not yet runtime-marked) is
      // also caught before a session row is created.
      {
        const _cmpProbedHealth = getProviderHealth() as unknown as Record<string, { status: string }>;
        const _cmpIsExhausted = (p: string) =>
          isProviderCreditExhausted(p as ProviderName) ||
          _cmpProbedHealth[p]?.status === "credits_exhausted";
        const exhaustedWithNoFallback: string[] = [];
        for (const p of requestedProviders) {
          if (_cmpIsExhausted(p)) {
            const viableChain = getFailoverProviders(p as ProviderName).filter(
              fp => !_cmpIsExhausted(fp),
            );
            if (viableChain.length === 0) {
              exhaustedWithNoFallback.push(p);
            }
          }
        }
        if (exhaustedWithNoFallback.length > 0) {
          return res.status(503).json({
            error: "PROVIDER_UNAVAILABLE",
            message: `The following AI providers are temporarily unavailable (credit limit reached): ${exhaustedWithNoFallback.join(", ")}. Please try again later or select different providers.`,
            exhaustedProviders: exhaustedWithNoFallback,
          });
        }
      }

      const inputContentType: "interpretive" | "factual" =
        (userContentType === "interpretive" || userContentType === "factual")
          ? userContentType
          : detectInputContentType(input);

      const protocols = await storage.getProtocols();
      if (!protocols.length) {
        return res.status(503).json({ message: "No protocol available" });
      }
      const protocol = protocols[0];
      const govCompResult = governorDetectRoute(input, inputContentType, analysisType);
      const detected = govCompResult.detectionResult;
      let routeProfile = detected.profile;
      let phaseRoute = detected.phaseIds;
      const compRouteRationale = detected.rationale;
      const governorSessionTier = govCompResult.tier;
      // Task #601: capture domainFamily for comparison session contamination control
      const govDomainFamily = govCompResult.domainFamily ?? null;

      const { applyDecisionRouteAuthorityToSession: applyDRAComp, buildDecisionAIMetadata: buildDRAMetaComp, logRouteAuthorityEvent: logDRAComp } = await import("./lib/runtime/decision-route-authority");
      const compProtocolPhases = (protocol.definition as Record<string, unknown> | null)?.phases as Array<{ id: string; phaseFamily?: string }> ?? [];
      const compDRA = applyDRAComp(input, phaseRoute, compProtocolPhases);
      const compIsDecisionSession = compDRA.isDecisionSession;
      if (compIsDecisionSession) {
        phaseRoute = compDRA.phaseRoute;
        if (compDRA.routeProfile) routeProfile = compDRA.routeProfile as typeof routeProfile;
      }

      // Task #601/607: Ethics domain — comparison session path uses same authoritative constructor.
      // Task #607: buildEthicsPhaseGraph() is the PRIMARY source for ethics graph on comparison path too.
      // Comparison session runs classifier inline for behavioral symmetry with main path.
      let _compLockedRouteFamily: string | null = null;
      try {
        const { classifyRouteFamily: _compClassify, SAFE_FALLBACK_ROUTE: _compSafeFallback } = await import("./lib/runtime/route-families");
        const _compClassifyResult = _compClassify(input);
        _compLockedRouteFamily = _compClassifyResult.routeFamily || _compSafeFallback;
      } catch {
        // Non-fatal in comparison path
      }
      if (govDomainFamily === "decision_ethics_tradeoff" || _compLockedRouteFamily === "decision_ethics_tradeoff") {
        routeProfile = "decision_ethics_tradeoff" as typeof routeProfile;
        compRouteRationale.push("[DOMAIN] Ethics/tradeoff domain confirmed — routeProfile set to decision_ethics_tradeoff");

        const { buildEthicsPhaseGraph: compBuildGraph, runEthicsPhasePreRunAudit: compPreRunAudit } = await import("./lib/runtime/ethics-phase-graph");
        phaseRoute = compBuildGraph();
        compRouteRationale.push(`[DOMAIN] Ethics phase graph set via buildEthicsPhaseGraph (comparison): ${phaseRoute.join(", ")} (${phaseRoute.length} phases)`);

        const compAudit = compPreRunAudit(phaseRoute);
        if (!compAudit.approved) {
          compRouteRationale.push(`[ETHICS-PRERUN] Pre-run audit blocked ${compAudit.blockedPhases.length} phase(s): ${compAudit.blockedPhases.join(", ")} — rebuilt`);
          phaseRoute = compBuildGraph();
        } else {
          compRouteRationale.push(`[ETHICS-PRERUN] Pre-run audit approved all ${phaseRoute.length} phases on comparison path`);
        }
      }

      if (runToken && !isAdminSession) {
        if (runUserSession?.accountId) {
          const claimed = await storage.tryMarkSessionTokenUsed(runToken);
          if (!claimed) {
            return res.status(403).json({
              message: "This access code has already been used for a run.",
              viewOnly: true,
            });
          }
          const deducted = await storage.deductAccountRun(runUserSession.accountId);
          if (!deducted) {
            await storage.unmarkSessionTokenUsed(runToken);
            return res.status(403).json({
              message: "No runs remaining. Purchase a run pack to continue.",
              viewOnly: true,
            });
          }
        } else {
          const claimed = await storage.tryMarkSessionTokenUsed(runToken);
          if (!claimed) {
            return res.status(403).json({
              message: "This access code has already been used for a run.",
              viewOnly: true,
            });
          }
          if (runUserSession?.inviteCodeId) {
            const compInviteForDeduct = await storage.getInviteCodeById(runUserSession.inviteCodeId);
            const compIsCreditGrant = (compInviteForDeduct?.creditGrant ?? 0) > 0;
            const deducted = compIsCreditGrant
              ? await storage.deductInviteCodeCredits(runUserSession.inviteCodeId, 1)
              : await storage.incrementInviteCodeUseCount(runUserSession.inviteCodeId);
            if (!deducted) {
              await storage.unmarkSessionTokenUsed(runToken);
              return res.status(403).json({
                message: compIsCreditGrant
                  ? "Not enough credits remaining on this invite code."
                  : "This access code has reached its maximum number of uses.",
                viewOnly: true,
              });
            }
          }
        }
      }

      const compDeviceInfo = rawCompDeviceInfo && typeof rawCompDeviceInfo === "object"
        ? {
            browser: typeof rawCompDeviceInfo.browser === "string" ? rawCompDeviceInfo.browser.slice(0, 200) : null,
            os: typeof rawCompDeviceInfo.os === "string" ? rawCompDeviceInfo.os.slice(0, 200) : null,
            screenWidth: typeof rawCompDeviceInfo.screenWidth === "number" ? rawCompDeviceInfo.screenWidth : null,
            screenHeight: typeof rawCompDeviceInfo.screenHeight === "number" ? rawCompDeviceInfo.screenHeight : null,
            deviceType: typeof rawCompDeviceInfo.deviceType === "string" ? rawCompDeviceInfo.deviceType.slice(0, 20) : null,
            userAgent: typeof rawCompDeviceInfo.userAgent === "string" ? rawCompDeviceInfo.userAgent.slice(0, 500) : null,
          }
        : null;

      const comparisonGroupId = randomUUID();
      const sessionIds: number[] = [];

      const protocolDef = {
        id: protocol.id,
        name: protocol.name,
        version: protocol.version,
        definition: protocol.definition as { phases: any[] },
      };

      const compUserPreference = runUserSession?.displayModePreference ?? null;
      const compInitialDisplayMode = detectDisplayMode(
        compUserPreference,
        input
      );

      const compAuthAccount = await getAuthenticatedAccount(req);
      for (const providerName of requestedProviders) {
        const session = await storage.createSession({
          protocolId: protocol.id,
          provider: providerName,
          phaseRoute,
          routeProfile,
          clientIp,
          inviteCodeId: runUserSession?.inviteCodeId ?? null,
          userSessionId: runUserSession?.id ?? null,
          comparisonGroupId,
          analysisType: analysisType ?? null,
          deviceInfo: compDeviceInfo,
          executionMode: isAdminSession ? "admin" : "user",
          displayMode: compInitialDisplayMode,
          accountId: compAuthAccount?.id ?? null,
          runMode: null,
        });
        sessionIds.push(session.id);

        storage.updateSessionAdaptiveIntelligence(session.id, buildDRAMetaComp(compDRA)).catch(err =>
          console.error(`[DECISION-ROUTE-AUTHORITY] Failed to persist for comparison session ${session.id}:`, err)
        );
        logDRAComp(session.id, compDRA.decisionRouteAuth).catch(err =>
          console.error(`[DECISION-ROUTE-AUTHORITY] Failed to log for comparison session ${session.id}:`, err)
        );
        // Task #601: persist domain route family to schema-backed session fields for comparison sessions
        storage.updateSessionRouteFamily(
          session.id,
          govDomainFamily,
          govCompResult.domainFamilyConfidenceNumeric,
          govCompResult.domainFamilySignalsMatched ? govCompResult.domainFamilySignalsMatched.join(",") : null,
          govCompResult.domainFamilyClassifierVersion,
        ).catch(err => console.error(`[ROUTE-FAMILY] Failed to persist route family for comparison session ${session.id}:`, err));

        await storage.recordSessionInput(session.id, input, { inputLength: input.length, contentType: inputContentType, routeProfile, provider: providerName, comparisonGroupId, isDecisionSession: compIsDecisionSession });

        await storage.createAuditLog({
          sessionId: session.id,
          action: "route_selection",
          details: { routeProfile, phaseCount: phaseRoute.length, rationale: compRouteRationale ?? [], provider: providerName },
        });

        const compScResult = runSelfCorrection(input, analysisType, detected.complexityTier);
        await logSelfCorrectionEvent(session.id, compScResult);

        if (compScResult.executionPath === "BLOCKED_UNRECOVERABLE") {
          const compBlockMsg = compScResult.blockReason || "Input could not be recovered for analysis.";
          sessionStore.set(session.id, { output: "", loading: false, input, error: compBlockMsg });
          await storage.updateSessionExecutionPath(session.id, "BLOCKED_UNRECOVERABLE");
          hardlockSession(session.id, 0, "Routes terminal write (route_hardlock)").catch(err => console.error(`[SC] Failed to mark comparison session ${session.id} hardlocked:`, err));
          storage.updateSessionStandardError(session.id, compBlockMsg).catch(err => console.error(`[SC] Failed to save error for comparison session ${session.id}:`, err));
          if (runToken && !isAdminSession) {
            const wasUnmarked = await storage.tryUnmarkSessionTokenUsed(runToken).catch(err => { console.error(`[SC] Failed to unmark session token:`, err); return false; });
            let creditsRestored = false;
            if (wasUnmarked) {
              if (runUserSession?.accountId) {
                await storage.addAccountRunBalance(runUserSession.accountId, 1).catch(err => { console.error(`[SC] Failed to restore account run balance:`, err); });
              } else if (runUserSession?.inviteCodeId) {
                await storage.restoreRunCredits(runUserSession.inviteCodeId).catch(err => { console.error(`[SC] Failed to restore invite code credits:`, err); });
              }
              creditsRestored = true;
            }
            if (wasUnmarked) {
              await logSessionEvent(session.id, "token_restored", {
                inviteCodeId: runUserSession?.inviteCodeId ?? null,
                userSessionId: runUserSession?.id ?? null,
                creditsRestored,
                tokenUnmarked: true,
                reason: "blocked_unrecoverable",
                timestamp: new Date().toISOString(),
              });
              console.log(`[SC] Restored token usage on BLOCKED_UNRECOVERABLE comparison run, session ${session.id}`);
            }
          }
          continue;
        }

        let compEnrichedInput = compScResult.executionPath === "AUTO_CORRECTED_EXECUTION"
          ? compScResult.correctedInput
          : input;

        const compEffectiveAnalysisType = compScResult.inferredTaskType || analysisType;
        await storage.updateSessionExecutionPath(session.id, compScResult.executionPath);

        let compActivePhaseRoute = phaseRoute;
        if (compScResult.executionPath === "AUTO_CORRECTED_EXECUTION" && compEffectiveAnalysisType) {
          const correctedCompRoute = governorDetectRoute(compEnrichedInput, inputContentType, compEffectiveAnalysisType).detectionResult;
          if (detected.complexityTier !== "express" || correctedCompRoute.phaseIds.length <= phaseRoute.length) {
            compActivePhaseRoute = correctedCompRoute.phaseIds;
            await storage.updateSessionPhaseRoute(session.id, compActivePhaseRoute);
          }
        }

        const compGoalValidation = await runGoalValidation(session.id, compEnrichedInput);

        if (compGoalValidation.classification !== "VALID") {
          const compReRouted = governorDetectRoute(compEnrichedInput, inputContentType, compEffectiveAnalysisType ?? analysisType, compGoalValidation.classification).detectionResult;
          if (compReRouted.phaseIds.length < compActivePhaseRoute.length) {
            compActivePhaseRoute = compReRouted.phaseIds;
            await storage.updateSessionPhaseRoute(session.id, compActivePhaseRoute);
          }
        }

        if (compGoalValidation.mutationTriggered && compGoalValidation.refinedGoal) {
          compEnrichedInput = compGoalValidation.refinedGoal;
        }

        if (runUserSession?.id) {
          const compMemory = await retrieveMemoryForSession(runUserSession.id, session.id, req.body.disableMemory === true);
          if (compMemory.contextBlock) {
            compEnrichedInput = `${compMemory.contextBlock}\n\n---\n\n${compEnrichedInput}`;
          }
        }

        sessionStore.set(session.id, { output: "", loading: true, input });

        const userApiKey = resolvedByokKeys[providerName] || undefined;

        if (isMetaInput(input)) {
          sessionStore.set(session.id, { output: META_RESPONSE, loading: false, input });
          storage.updateSessionStandardOutput(session.id, META_RESPONSE, "formatted").catch(err => console.error(`[SPINE] Failed to save meta output for session ${session.id}:`, err));
          markSessionCompleted(session.id, 0).catch(err => console.error(`[SPINE] Failed to mark session ${session.id} completed:`, err));
          continue;
        }

        const sid = session.id;
        // BASELINE RULES (non-negotiable — do NOT revert):
        // - NO system prompt: baseline must be raw user message only so the comparison is meaningful
        // - NO hardcoded model: always use the provider the user selected for this run
        // - skipInspection: true: zero protocol middleware involvement — this is the control group
        // - maxTokens: 8192 to avoid artificial truncation
        // Task #1103 — Same refactor as the single-run IIFE above; both call
        // sites now share `runBaselineWithLifecycle` so the lifecycle
        // semantics, retry policy, and audit rows are identical.
        (async () => {
          const compBaselineProvider = providerName as ProviderName;
          const { runBaselineWithLifecycle } = await import("./lib/runtime/baseline-runner");
          await runBaselineWithLifecycle({
            sessionId: sid,
            provider: compBaselineProvider,
            model: getDefaultModelForProvider(compBaselineProvider),
            userInput: input,
            imageDataUrl: imageData ?? null,
            userApiKey: userApiKey ?? null,
            callSite: "comparison-run",
            standardOutputConfig: buildBaselineConfig({ provider: compBaselineProvider, input, hasImage: !!imageData, messageCount: 1 }),
            onSuccess: (output) => {
              sessionStore.set(sid, { output, loading: false, input });
            },
            onFailure: (finalError, baselineFailureReason) => {
              sessionStore.set(sid, { output: "", loading: false, error: finalError, baselineFailureReason, input });
            },
          });
        })().catch(err => console.error(`[COMPARISON RUN] Unhandled error in baseline lifecycle helper for session ${sid}:`, err));

        ((currentSid: number) => {
          const tryRefundComparisonGroup = async () => {
            if (isAdminSession) return;
            const terminalStatuses = ["completed", "failed", "hardlocked", "hardlocked_reviewable", "knowledge_gap", "cancelled"];
            const groupSessions = await storage.getSessionsByComparisonGroup(comparisonGroupId);
            const allTerminal = groupSessions.length > 0 && groupSessions.every(gs => terminalStatuses.includes(gs.status));
            if (!allTerminal) return;
            let groupHasAnyPassed = false;
            for (const gs of groupSessions) {
              const gsExecs: PhaseExecution[] = await storage.getPhaseExecutions(gs.id);
              if (gsExecs.some(e => e.status === "passed")) {
                groupHasAnyPassed = true;
                break;
              }
            }
            if (!groupHasAnyPassed) {
              const wasMarked = await storage.tryUnmarkSessionTokenUsed(runToken!).catch(err => { console.error(`[SPINE] Failed to unmark session token:`, err); return false; });
              if (wasMarked) {
                if (runUserSession?.accountId) {
                  await storage.addAccountRunBalance(runUserSession.accountId, 1).catch(err => console.error(`[SPINE] Failed to restore account run balance:`, err));
                } else if (runUserSession?.inviteCodeId) {
                  await storage.restoreRunCredits(runUserSession.inviteCodeId).catch(err => console.error(`[SPINE] Failed to restore invite code credits:`, err));
                }
              }
              console.log(`[COMPARISON RUN] Restored quota on zero-execution group failure, group ${comparisonGroupId}`);
            }
          };
          (async () => {
            let lastPhaseIndex = 0;
            let liveRoute = [...compActivePhaseRoute];
            const completedIds = new Set<string>();
            try {
              for (let i = 0; i < liveRoute.length; i++) {
                lastPhaseIndex = i;
                const currentSession = await storage.getSession(currentSid);
                if (!currentSession || currentSession.status === "hardlocked" || currentSession.status === "hardlocked_reviewable" || currentSession.status === "completed" || currentSession.status === "knowledge_gap") break;
                const currentPhaseId = liveRoute[i];
                const advResult = await advanceSession(currentSid, protocolDef, compEnrichedInput, providerName, userApiKey, inputContentType, imageData, compEffectiveAnalysisType);
                if (advResult?.success && currentPhaseId) {
                  completedIds.add(currentPhaseId);
                }
                if (advResult?.success && advResult?.result?.output && currentPhaseId) {
                  try {
                    extractInvariantStructure(currentSid, currentPhaseId, advResult.result.output, compEnrichedInput, i, liveRoute.length);
                  } catch (structErr) {
                    console.error(`[structure-stream] Extraction failed for comp session ${currentSid}:`, structErr);
                  }
                  const govAdapt = governorAdaptRoute(governorSessionTier, currentPhaseId, advResult.result.output, liveRoute, completedIds, detected.complexityTier, { lowDepthEntry: (detected.routeMutationLog as RouteMutationLog | null)?.lowDepthEntry === true, originalInput: compEnrichedInput, isDecisionSession: compIsDecisionSession, domainFamily: govDomainFamily });
                  if (govAdapt.preSkipRecords && govAdapt.preSkipRecords.length > 0) {
                    try {
                      const pskCS = await storage.getSession(currentSid);
                      const pskCSAI = (pskCS?.adaptiveIntelligence as Record<string, unknown>) || {};
                      const pskCSExisting = (pskCSAI.skipRecords as Array<Record<string, unknown>>) || [];
                      await storage.updateSessionAdaptiveIntelligence(currentSid, {
                        skipRecords: [...pskCSExisting, ...govAdapt.preSkipRecords],
                      });
                    } catch (err) {
                      console.error(
                        `[routes] updateSessionAdaptiveIntelligence skipRecords write failed sid=${currentSid}`,
                        err,
                      );
                    }
                  }
                  if (govAdapt.adaptation.added.length > 0 || govAdapt.adaptation.removed.length > 0) {
                    if (govAdapt.approved && govAdapt.newRoute) {
                      liveRoute = govAdapt.newRoute;
                      await storage.updateSessionPhaseRoute(currentSid, liveRoute);
                      await storage.createAuditLog({
                        sessionId: currentSid,
                        action: "route_adaptation",
                        details: { trigger: currentPhaseId, added: govAdapt.adaptation.added, removed: govAdapt.adaptation.removed, reasons: govAdapt.adaptation.reasons, newRouteLength: liveRoute.length, governorAuthority: govAdapt.authority },
                      });
                      // Task #601: emit route_contamination_summary for comparison session govAdaptRoute site
                      const compContaminationBlocked = govAdapt.adaptation.reasons.filter((r: string) => r.includes("[CONTAMINATION-BLOCKED]"));
                      if (compContaminationBlocked.length > 0) {
                        storage.createAuditLog({
                          sessionId: currentSid,
                          action: "route_contamination_summary",
                          details: {
                            trigger: currentPhaseId,
                            blockedCount: compContaminationBlocked.length,
                            blockedReasons: compContaminationBlocked,
                            domainFamily: govDomainFamily,
                            routeCompatibility: "suppressed",
                            sessionType: "comparison",
                          },
                        }).catch(() => {});
                      }
                    } else {
                      console.log(`[GOVERNOR] Session ${currentSid}: Comp route adaptation REJECTED — ${govAdapt.reason}`);
                      await storage.createAuditLog({
                        sessionId: currentSid,
                        action: "route_adaptation_rejected",
                        details: { trigger: currentPhaseId, proposedAdded: govAdapt.adaptation.added, proposedRemoved: govAdapt.adaptation.removed, governorAuthority: govAdapt.authority, rejectionReason: govAdapt.reason },
                      });
                    }
                  }
                }
              }
              try {
                const postLoopSess = await storage.getSession(currentSid);
                if (postLoopSess?.status === "completed" && !postLoopSess.objectiveScores) {
                  let stdOut = postLoopSess.standardOutput;
                  if (!stdOut) {
                    for (let w = 0; w < 6; w++) {
                      await new Promise(r => setTimeout(r, 2000));
                      const ref = await storage.getSession(currentSid);
                      if (ref?.standardOutput) { stdOut = ref.standardOutput; break; }
                    }
                  }
                  if (stdOut) {
                    const { computeObjectiveScores } = await import("./objective-scoring");
                    const sLogs = await storage.getAuditLogs(currentSid);
                    const sInput = sLogs.find(l => l.action === "session_input")?.prompt || "";
                    const compDeferredSession = await storage.getSession(currentSid);
                    const compDeferredAiData = (compDeferredSession?.adaptiveIntelligence as Record<string, any>) || {};
                    const compDeferredHasPublicDecision = !!(compDeferredAiData.publicDecisionOutput && typeof compDeferredAiData.publicDecisionOutput === "string" && compDeferredAiData.publicDecisionOutput.length > 30);
                    let sProto: string;
                    if (compDeferredHasPublicDecision) {
                      sProto = compDeferredAiData.publicDecisionOutput;
                    } else {
                      sProto = sLogs.filter(l => l.action === "phase_passed" && l.output)[0]?.output || "";
                    }
                    if (sInput && sProto) {
                      const scores = await computeObjectiveScores(sInput, stdOut, sProto);
                      await storage.updateSessionObjectiveScores(currentSid, scores);
                      console.log(`[objective-scoring] Deferred scoring completed for comparison session ${currentSid}`);
                    }
                  }
                }
              } catch (err) {
                console.error(`[objective-scoring] Deferred scoring failed for comparison session ${currentSid}:`, err);
              }
              if (runUserSession?.id) {
                writePostRunMemory(currentSid, runUserSession.id).catch(err =>
                  console.error(`[adaptive-memory] Post-run memory write failed for comparison session ${currentSid}:`, err)
                );
              }
              await tryRefundComparisonGroup().catch(err => console.error(`[SPINE] tryRefundComparisonGroup failed for session ${currentSid}:`, err));
            } catch (err) {
              console.error(`[COMPARISON RUN] Background execution error for session ${currentSid}:`, err);
              await failSession(currentSid, lastPhaseIndex, "Routes terminal write (route_failed)");
              await tryRefundComparisonGroup().catch(refundErr => console.error(`[SPINE] tryRefundComparisonGroup failed for session ${currentSid}:`, refundErr));
            }
          })().catch(err => console.error(`[COMPARISON RUN] Unhandled error in background IIFE for session ${currentSid}:`, err));
        })(sid);
      }

      res.json({
        comparisonGroupId,
        sessionIds,
        inputContentType,
        routePhaseCount: phaseRoute.length,
      });
    } catch (err: any) {
      console.error("[PUBLIC] Error starting comparison run:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // --- PUBLIC COMPARISON GROUP STATUS ---
  app.get("/api/public/comparison-group/:groupId/status", async (req, res) => {
    try {
      if (!(await requireSessionToken(req, res))) return;
      const token = getSessionToken(req) as string;
      const userSession = await storage.getUserSessionByToken(token);

      const groupId = req.params.groupId;
      const groupSessions = await storage.getSessionsByComparisonGroup(groupId);

      if (groupSessions.length === 0) {
        return res.status(404).json({ message: "Comparison group not found" });
      }

      const isCompAdmin = await checkIsAdmin(req);
      if (!isCompAdmin) {
        const firstSession = groupSessions[0];
        if (!firstSession.inviteCodeId || userSession?.inviteCodeId !== firstSession.inviteCodeId) {
          return res.status(404).json({ message: "Comparison group not found" });
        }
      }

      const results = await Promise.all(groupSessions.map(async (session) => {
        const phaseExecs = await storage.getPhaseExecutions(session.id);
        const passedPhases = phaseExecs.filter(pe => pe.status === "passed");

        const sessionPhaseRoute = session.phaseRoute || ALL_PHASE_IDS;
        const totalPhases = sessionPhaseRoute.length;
        const completedCount = Math.min(passedPhases.length, totalPhases);

        let status: "running" | "completed" | "hardlocked" | "hardlocked_reviewable" | "failed" | "knowledge_gap" = "running";
        if (session.status === "completed") status = "completed";
        else if (session.status === "knowledge_gap") status = "knowledge_gap";
        else if (session.status === "hardlocked_reviewable") status = "hardlocked_reviewable";
        else if (session.status === "hardlocked") status = "hardlocked";
        else if (session.status === "failed") status = "failed";

        const cached = sessionStore.get(session.id);
        const standardOutput = cached?.output || session.standardOutput || null;
        const standardLoading = cached ? cached.loading : session.standardOutput ? false : (status === "running");
        const standardError = cached?.error || session.standardError || (!session.standardOutput && status !== "running" && status !== "knowledge_gap" ? "Baseline unavailable." : null);
        const baselineFailureReason: "missing_key" | "transient" | "unknown" | null = cached?.baselineFailureReason ?? (
          standardError?.includes("API key not configured") ? "missing_key" :
          standardError?.includes("temporary error") ? "transient" :
          standardError ? "unknown" : null
        );

        let protocolOutput: string | null = null;
        const isAdmin = isCompAdmin;
        const logs = (isAdmin || status === "completed" || status === "hardlocked" || status === "hardlocked_reviewable")
          ? await storage.getAuditLogs(session.id)
          : [];

        const compAiData = (session.adaptiveIntelligence as Record<string, any>) || {};
        const compHasPublicDecision = !!(compAiData.publicDecisionOutput && typeof compAiData.publicDecisionOutput === "string" && compAiData.publicDecisionOutput.length > 30);

        if (!isAdmin && compHasPublicDecision) {
          protocolOutput = compAiData.publicDecisionOutput;
        } else if (!isAdmin && !compHasPublicDecision && isSynthesizedOutputSafeToDisplay(session.synthesizedOutput)) {
          protocolOutput = sanitizeProtocolOutput(session.synthesizedOutput!);
        } else if (!isAdmin) {
          protocolOutput = null;
        } else if (logs.length > 0) {
          const passedLogs = logs.filter(l => l.action === "phase_passed" && l.output);
          const lastPassedLog = passedLogs[0];
          if (lastPassedLog?.output) {
            const candidateOutput = sanitizeProtocolOutput(lastPassedLog.output.slice(0, 50000));
            if (candidateOutput && status === "running") {
              const refusalCheck = detectRefusal(candidateOutput);
              if (refusalCheck.isRefusal) {
                console.log(`[STATUS-POLL] Session ${session.id}: live protocolOutput suppressed — refusal detected in phase log (patterns: ${refusalCheck.matchedPatterns.slice(0, 2).join(", ")})`);
                protocolOutput = null;
              } else {
                protocolOutput = candidateOutput;
              }
            } else {
              protocolOutput = candidateOutput;
            }
          }
        }

        let hardlockReason: string | null = null;
        if (status === "hardlocked" || status === "hardlocked_reviewable") {
          hardlockReason = "The enforcement protocol determined that this content cannot be processed to completion.";
        }

        const compGroupDisplayMode = (session.displayMode as DisplayMode) || "STANDARD";
        const compGroupEffectiveMode = compGroupDisplayMode;

        let compressedProtocolOutput = protocolOutput;
        let compressedStdOutput = standardOutput;
        let protocolCompressionResult = null as ReturnType<typeof compressOutput> | null;
        if (protocolOutput && status === "completed") {
          const sanitizedProto = sanitizeProtocolOutput(protocolOutput) || protocolOutput;
          protocolCompressionResult = compressOutput(sanitizedProto, protocolOutput, compGroupEffectiveMode);
          compressedProtocolOutput = protocolCompressionResult.renderedOutput ?? protocolOutput;
        }
        if (standardOutput && status === "completed") {
          compressedStdOutput = standardOutput;
        }

        const compGroupCompressionLevel = protocolCompressionResult
          ? protocolCompressionResult.renderedCompressionLevel
          : session.renderedCompressionLevel || "NONE";

        const compHasActualOutput = !!compHasPublicDecision;
        // Task #650 global read rule: read deliveryState from snapshot exclusively when available
        const compGroupSnap = await storage.getTerminalTruthSnapshot(session.id).catch(() => null) as Record<string, unknown> | null;
        const compGroupSnapshotStatus = (session.snapshotStatus as string | null) || null;
        return {
          sessionId: session.id,
          provider: session.provider,
          status,
          completedCount,
          routePhaseCount: totalPhases,
          standardOutput: compressedStdOutput,
          standardLoading,
          standardError,
          baselineFailureReason,
          protocolOutput: compressedProtocolOutput,
          protocolComplete: session.finalStatus
            ? session.finalStatus === "completed_successfully"
            : (status === "completed" && compHasActualOutput && (normalizeOutputStatusSnapshotFirst(compGroupSnap, session.outputStatus, compGroupSnapshotStatus) || "delivered") === "delivered"),
          hardlockReason,
          displayMode: compGroupEffectiveMode,
          renderedCompressionLevel: compGroupCompressionLevel,
          outputStatus: normalizeOutputStatusSnapshotFirst(compGroupSnap, session.outputStatus, compGroupSnapshotStatus) || (status === "completed" && compHasActualOutput ? "delivered" : status === "completed" ? "missing" : null),
          deliveryState: normalizeOutputStatusSnapshotFirst(compGroupSnap, session.outputStatus, compGroupSnapshotStatus) || (status === "completed" && compHasActualOutput ? "delivered" : status === "completed" ? "missing" : null),
          failureReason: session.failureReason || null,
        };
      }));

      const allDone = results.every(r => r.status === "completed" || r.status === "hardlocked" || r.status === "hardlocked_reviewable" || r.status === "failed");

      res.json({
        comparisonGroupId: groupId,
        sessions: results,
        allComplete: allDone,
      });
    } catch (err: any) {
      console.error("[PUBLIC] Error fetching comparison group status:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // --- CROSS-MODEL AI SUMMARY ---
  app.post("/api/public/comparison-group/:groupId/cross-model-summary", async (req, res) => {
    try {
      if (!(await requireSessionToken(req, res))) return;
      const token = getSessionToken(req) as string;
      const userSession = await storage.getUserSessionByToken(token);

      const groupId = req.params.groupId;
      const groupSessions = await storage.getSessionsByComparisonGroup(groupId);

      if (groupSessions.length === 0) {
        return res.status(404).json({ message: "Comparison group not found" });
      }

      const isCrossAdmin = await checkIsAdmin(req);
      if (!isCrossAdmin) {
        const firstSession = groupSessions[0];
        if (!firstSession.inviteCodeId || userSession?.inviteCodeId !== firstSession.inviteCodeId) {
          return res.status(404).json({ message: "Comparison group not found" });
        }
      }

      const completedSessions = groupSessions.filter(s => s.status === "completed" || s.status === "hardlocked" || s.status === "hardlocked_reviewable");
      if (completedSessions.length < 2) {
        return res.status(400).json({ message: "At least 2 completed sessions required for cross-model comparison." });
      }

      const modelOutputs: string[] = [];
      for (const session of completedSessions) {
        const crossAiData = (session.adaptiveIntelligence as Record<string, any>) || {};
        const crossHasPublicDecision = !!(crossAiData.publicDecisionOutput && typeof crossAiData.publicDecisionOutput === "string" && crossAiData.publicDecisionOutput.length > 30);
        let protocolOutput: string;
        if (!isCrossAdmin && crossHasPublicDecision) {
          protocolOutput = crossAiData.publicDecisionOutput.slice(0, 6000);
        } else if (!isCrossAdmin) {
          protocolOutput = "";
        } else {
          const logs = await storage.getAuditLogs(session.id);
          const passedLogs = logs.filter(l => l.action === "phase_passed" && l.output);
          protocolOutput = passedLogs[0]?.output?.slice(0, 6000) || "";
        }
        const standardOutput = session.standardOutput?.slice(0, 3000) || "";
        modelOutputs.push(
          `MODEL: ${session.provider.toUpperCase()} (${session.status})\n` +
          `STANDARD OUTPUT:\n${standardOutput}\n\n` +
          `PROTOCOL OUTPUT:\n${protocolOutput}`
        );
      }

      const inputLog = await storage.getAuditLogs(completedSessions[0].id);
      const userInput = inputLog.find(l => l.action === "session_input")?.prompt?.slice(0, 2000) || "";

      const summaryResult = await callModel({
        provider: "openai",
        model: "gpt-4o-mini",
        maxTokens: 2000,
        messages: [
          {
            role: "system",
            content: `You are a cross-model AI comparison analyst. Given outputs from multiple AI models (both standard and protocol-validated versions), produce a comprehensive comparison. Format your response as JSON with these fields:
- "summary": A 3-5 sentence overview of cross-model differences
- "modelRankings": Array of { "provider": string, "strengths": string[], "weaknesses": string[] }
- "bestModel": { "provider": string, "reason": string }
- "keyDifferences": string[] (5-7 bullet points highlighting the most significant cross-model differences)
- "vocabularyAnalysis": string (brief note on vocabulary/terminology differences across models)
Be specific about content differences, not process details. Do not mention internal systems, protocols, or phases.`,
          },
          {
            role: "user",
            content: `ORIGINAL INPUT:\n${userInput}\n\n${modelOutputs.join("\n\n---\n\n")}\n\nProduce a comprehensive cross-model comparison.`,
          },
        ],
      });

      try {
        const parsed = JSON.parse(summaryResult.output.replace(/```json\n?|```/g, "").trim());
        res.json(parsed);
      } catch (e) {
        console.warn("[routes] Summary JSON parse failed:", e);
        res.json({
          summary: summaryResult.output,
          modelRankings: [],
          bestModel: null,
          keyDifferences: [],
          vocabularyAnalysis: "",
        });
      }
    } catch (err: any) {
      console.error("[PUBLIC] Error generating cross-model summary:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // --- PUBLIC STATUS (sanitized — no internals) ---
  app.get("/api/public/status/:id", async (req, res) => {
    try {
      if (!(await requireSessionToken(req, res))) return;
      const token = getSessionToken(req) as string;
      const userSession = await storage.getUserSessionByToken(token);

      const sessionId = Number(req.params.id);
      const session = await storage.getSession(sessionId);
      if (!session) {
        return res.status(404).json({ message: "Session not found" });
      }

      // Verify ownership: session must be owned by this user via either path.
      const statusOwnsSession =
        (session?.userSessionId && userSession?.id === session.userSessionId)
        || (session?.inviteCodeId && userSession?.inviteCodeId === session.inviteCodeId);
      if (!statusOwnsSession) {
        return res.status(404).json({ message: "Session not found" });
      }

      const phaseExecutions = await storage.getPhaseExecutions(sessionId);
      const synthPhaseExec = phaseExecutions.find(pe => pe.phaseId === "_synthesis");
      const regularPhaseExecutions = phaseExecutions.filter(pe => pe.phaseId !== "_synthesis");
      const passedPhases = regularPhaseExecutions.filter(pe => pe.status === "passed");
      const totalRetries = regularPhaseExecutions.reduce((sum, pe) => sum + pe.retries, 0);
      const totalExternalConstraintRetries = regularPhaseExecutions.reduce((sum, pe) => sum + (pe.externalConstraintRetries ?? 0), 0);
      const totalInfrastructureRetries = regularPhaseExecutions.reduce((sum, pe) => sum + (pe.infrastructureRetries ?? 0), 0);

      const completedPhases = passedPhases
        .map(pe => {
          const match = pe.phaseId.match(/\d+/);
          return match ? parseInt(match[0]) : 0;
        })
        .filter(n => n > 0)
        .sort((a, b) => a - b);

      const currentPhase = session.currentPhaseIndex;

      // sessions.phaseRoute is the canonical source for routePhaseCount. It is written
      // atomically at finalization (via atomicFinalizeSession with finalPhaseRoute) so it
      // always reflects the final adapted route. Fallback to ALL_PHASE_IDS when phaseRoute
      // is absent or empty — identical semantics to session-history and public-session-view.
      const hasExplicitRoute = !!(session.phaseRoute?.length);
      const sessionPhaseRoute: string[] = hasExplicitRoute ? session.phaseRoute! : ALL_PHASE_IDS;
      const sessionRouteProfile = session.routeProfile || (hasExplicitRoute ? "full" : "derived");
      // Exclude internal system phases (e.g. _synthesis) from regular protocol phase count.
      // _synthesis is appended to phaseRoute when synthesis begins in phase-controller.ts.
      const protocolPhaseRoute = sessionPhaseRoute.filter(id => !id.startsWith("_"));
      const totalPhases = protocolPhaseRoute.length;
      const completedCount = Math.min(completedPhases.length, totalPhases);
      if (passedPhases.length > totalPhases) {
        console.error(`[STATUS-ENDPOINT] Invariant violation: session ${sessionId} has ${passedPhases.length} passed phases but canonical routePhaseCount=${totalPhases} — phaseRoute is stale`);
      }

      // Synthesis is always the terminal phase (N+1). _synthesis is appended to phaseRoute
      // in phase-controller.ts when synthesis begins; the +1 override covers the brief window
      // before that write lands so completedCount never prematurely reaches totalPhases.
      const effectiveTotalPhases = totalPhases > 0 ? totalPhases + 1 : totalPhases;
      const effectiveCompletedCount = synthPhaseExec?.status === "passed" ? completedCount + 1 : completedCount;

      let status: "running" | "completed" | "completed_with_errors" | "finalizing" | "hardlocked" | "hardlocked_reviewable" | "knowledge_gap" | "cancelled" | "failed" | "awaiting_clarification" = "running";
      if (session.status === "completed") status = "completed";
      else if (session.status === "completed_with_errors") status = "completed_with_errors";
      else if (session.status === "finalizing") status = "finalizing";
      else if (session.status === "knowledge_gap") status = "knowledge_gap";
      else if (session.status === "hardlocked_reviewable") status = "hardlocked_reviewable";
      else if (session.status === "hardlocked") status = "hardlocked";
      else if (session.status === "cancelled") status = "cancelled";
      else if (session.status === "failed") status = "failed";
      else if (session.status === "awaiting_clarification") status = "awaiting_clarification";

      const phaseExecMap = new Map(phaseExecutions.map(pe => [pe.phaseId, pe]));
      const isPsychRoute = protocolPhaseRoute.some(id => id.startsWith("psych_"));
      const isSubRoute = sessionRouteProfile !== "full" || isPsychRoute;
      const isTerminalSession = ["completed", "completed_with_errors", "finalizing", "hardlocked", "hardlocked_reviewable", "knowledge_gap", "cancelled", "failed"].includes(session.status);
      // Only regular protocol phase IDs in executed set (no internal _* phases)
      const executedPhaseIds = new Set(regularPhaseExecutions.map(pe => pe.phaseId));
      const effectiveTimelineIds = isTerminalSession && executedPhaseIds.size > 0
        ? protocolPhaseRoute.filter(id => executedPhaseIds.has(id))
        : (isSubRoute ? protocolPhaseRoute : ALL_PHASE_IDS);
      const phaseTimeline = effectiveTimelineIds.map((phaseId) => {
        const inRoute = protocolPhaseRoute.includes(phaseId);
        const exec = phaseExecMap.get(phaseId);
        const canonicalOrdinal = ALL_PHASE_IDS.indexOf(phaseId) + 1;
        const phaseNumber = canonicalOrdinal > 0 ? canonicalOrdinal : 0;
        const label = PHASE_NAME_MAP[phaseId] ?? phaseId;

        if (!inRoute) {
          return { phaseNumber, phaseId, label, state: "skipped" as const, retries: 0, externalConstraintRetries: 0, backoffApplied: false };
        }

        if (!exec) {
          const routeIdx = protocolPhaseRoute.indexOf(phaseId);
          const isNext = routeIdx === currentPhase;
          return {
            phaseNumber,
            phaseId,
            label,
            state: (status === "running" && isNext) ? "processing" as const : "pending" as const,
            retries: 0,
            externalConstraintRetries: 0,
            backoffApplied: false,
          };
        }

        const phaseState = exec.status === "passed" && exec.retries > 0 ? "retry" as const
          : exec.status === "passed" ? "complete" as const
          : exec.status === "hardlocked" ? "hardlock" as const
          : exec.status === "knowledge_gap" ? "complete" as const
          : exec.status === "timed_out" ? "timed_out" as const
          : exec.status === "failed" ? "failed" as const
          : exec.retries > 0 ? "retry" as const
          : "processing" as const;

        return { phaseNumber, phaseId, label, state: phaseState, retries: exec.retries, externalConstraintRetries: exec.externalConstraintRetries ?? 0, backoffApplied: false };
      });

      if (synthPhaseExec) {
        const synthState = synthPhaseExec.status === "passed" ? "complete" as const
          : synthPhaseExec.status === "executing" ? "processing" as const
          : "pending" as const;
        phaseTimeline.push({
          phaseNumber: totalPhases + 1,
          phaseId: "_synthesis",
          label: "Synthesizing Final Answer",
          state: synthState,
          retries: synthPhaseExec.retries ?? 0,
          externalConstraintRetries: 0,
          backoffApplied: false,
        });
      }

      // Derive output status before timeline so it can be referenced safely
      const aiDataForCompletion = (session.adaptiveIntelligence as Record<string, any>) || {};
      const hasPublicDecisionOutput = !!(aiDataForCompletion.publicDecisionOutput && typeof aiDataForCompletion.publicDecisionOutput === "string" && (aiDataForCompletion.publicDecisionOutput as string).length > 30);
      const hasActualOutput = hasPublicDecisionOutput;
      // Task #1255 §4: source label is read via the canonical V2-first
      // helper so the V2 envelope is the authority once present, with
      // explicit V1 fallback only for pre-V2 sessions.
      const completionFinalPublicAnswerSource = getCanonicalFinalAnswerSource(aiDataForCompletion);
      // Task #650 global read rule: if a snapshot exists, read deliveryState from it exclusively
      // Pending-window rule: if snapshotStatus=pending but no snapshot yet, DO NOT recompute terminal truth
      const statusTerminalSnapshot = await storage.getTerminalTruthSnapshot(sessionId).catch(() => null) as Record<string, unknown> | null;
      const statusSnapshotIsPending = !statusTerminalSnapshot && (session.snapshotStatus as string | null) === "pending";
      const derivedOutputStatus = completionFinalPublicAnswerSource === "withhold_message"
        ? "withheld"
        : statusSnapshotIsPending
          ? null // pending window: no recomputation — client must poll again
          : (normalizeOutputStatusSnapshotFirst(statusTerminalSnapshot, session.outputStatus) || (status === "completed" && hasActualOutput ? "delivered" : status === "completed" ? "missing" : null));

      // Derive behavioral timeline stages (high-level view)
      type StageState = "pending" | "processing" | "complete" | "retry" | "hardlock";
      const timeline: { name: string; state: StageState }[] = [
        { name: "Input Received", state: "complete" },
        {
          name: "Protocol Processing",
          state: completedCount >= 1 ? "complete" : "processing",
        },
        {
          name: "AI Generation",
          state: completedCount >= Math.ceil(totalPhases * 0.25) ? "complete"
            : completedCount >= 1 ? "processing" : "pending",
        },
        {
          name: "Validation",
          state: status === "hardlocked" ? "hardlock"
            : totalRetries > 0 && completedCount < Math.ceil(totalPhases * 0.5) ? "retry"
            : completedCount >= Math.ceil(totalPhases * 0.5) ? "complete"
            : completedCount >= 1 ? "processing"
            : "pending",
        },
        {
          name: "Integrity Check",
          state: status === "hardlocked" ? "hardlock"
            : completedCount >= Math.ceil(totalPhases * 0.85) ? "complete"
            : completedCount >= Math.ceil(totalPhases * 0.5) ? "processing"
            : "pending",
        },
        {
          name: "Output Approval",
          state: (status === "completed" && derivedOutputStatus === "delivered") ? "complete"
            : (status === "completed" && (derivedOutputStatus === "withheld" || derivedOutputStatus === "missing" || derivedOutputStatus === "partial")) ? "hardlock"
            : status === "completed" ? "complete"
            : status === "hardlocked" ? "hardlock"
            : completedCount >= Math.ceil(totalPhases * 0.85) ? "processing"
            : "pending",
        },
      ];

      // Get standard AI output — check in-memory first, then fall back to DB (survives restarts)
      const cached = sessionStore.get(sessionId);
      const standardOutput = cached?.output || session.standardOutput || null;
      const standardLoading = cached
        ? cached.loading
        : session.standardOutput
          ? false
          : status === "running";
      const standardError = cached?.error
        || session.standardError
        || (!session.standardOutput && status !== "running" ? "Baseline unavailable." : null);
      // Task #678: derive baselineFailureReason for the single-run status
      // endpoint, matching the comparison status endpoint's plumbing so the
      // frontend can show descriptive failure suffixes and icons.
      const baselineFailureReason: "missing_key" | "transient" | "unknown" | null = cached?.baselineFailureReason ?? (
        standardError?.includes("API key not configured") ? "missing_key" :
        standardError?.includes("temporary error") ? "transient" :
        standardError ? "unknown" : null
      );
      // Task #660: expose baseline source type so the UI can label displayed content honestly.
      // Falls back to "raw" for legacy sessions that predate this field (pre-#660 sessions
      // will have null in the DB; "raw" is the safe assumption since all pre-#660 writes
      // were actual raw AI calls, never META_RESPONSE formatted responses stored via DB).
      const baselineSourceType: string = (session.baselineSourceType as string | null) || (session.standardOutput ? "raw" : "unavailable");

      // Task #754: apply the same quarantine guard the public view endpoint uses,
      // but here on the live status endpoint that drives the home comparison panel.
      // If standardOutput is null and the absence is not classified (and the session
      // is in a terminal-but-not-hardlocked state), refuse to surface a one-sided
      // comparison. Critically we use the *persisted* baselineSourceType from the
      // session row — NOT the display fallback above — so an unclassified absence
      // (null in DB) cannot slip through under the "unavailable" auto-fallback.
      const persistedBaselineSourceType = (session.baselineSourceType as string | null) || null;
      const aiDataForGuard = (session.adaptiveIntelligence as Record<string, any>) || {};
      const isHardWithheldForStatusGuard = !!(aiDataForGuard.isHardWithheld
        || aiDataForGuard.terminalClass === "FAILED_PHASE_GATE"
        || aiDataForGuard.terminalClass === "FAILED_INTEGRITY_GATE");
      const acknowledgedBaselineAbsenceStatus = new Set(["unavailable", "fallback", "recovered_partial", "summary", "formatted"]);
      const statusIsTerminalForGuard = ["completed", "completed_with_errors", "knowledge_gap"].includes(session.status);
      // Task #1066: V2 terminal-outcome bypass. Strict-AND of (V2 flag on)
      // + (persisted V2 lock marker) + (V2 publicationState). publicationState
      // alone is intentionally NOT enough — see baseline-quarantine-bypass.ts
      // module docblock for the non-bypass cases. With the flag off OR no V2
      // lock, the original Task #754 quarantine remains authoritative.
      const statusV2TerminalOutcomeBypass = hasPersistedV2TerminalOutcome({
        publicationState: session.publicationState,
        adaptiveIntelligence: aiDataForGuard,
      });
      const statusBaselineQuarantineTriggered =
        statusIsTerminalForGuard
        && standardOutput === null
        && session.status !== "hardlocked"
        && session.status !== "hardlocked_reviewable"
        && !isHardWithheldForStatusGuard
        && !statusV2TerminalOutcomeBypass
        && !(persistedBaselineSourceType && acknowledgedBaselineAbsenceStatus.has(persistedBaselineSourceType));
      if (statusBaselineQuarantineTriggered) {
        console.warn(`[BASELINE-QUARANTINE-STATUS] Session ${sessionId}: refusing to serve — standardOutput=null with no acknowledged degradation marker (persistedBaselineSourceType=${persistedBaselineSourceType ?? "null"}, status=${session.status})`);
        return res.status(409).json({
          message: "Session baseline is missing without an acknowledged reason. The session has been quarantined pending operator review.",
          quarantineReason: "baseline_missing_unclassified",
          sessionId,
          status: session.status,
          baselineSourceType: persistedBaselineSourceType,
        });
      }
      // Task #1066: when the V2 bypass fired AND baseline is genuinely
      // missing (no acknowledged absence marker), surface a structured
      // advisory log so the missing-baseline event is still observable in
      // admin tooling (status endpoint has no proof block to attach to —
      // that surfacing happens in /view). Predicate must mirror the
      // /view-side `v2BypassedMissingBaseline` (sourceType present but in
      // the acknowledged-absence set is NOT a bypass-prevented quarantine
      // event), so /status and /view emit identical audit semantics.
      const statusV2BypassedMissingBaseline =
        statusV2TerminalOutcomeBypass
        && standardOutput === null
        && !(persistedBaselineSourceType && acknowledgedBaselineAbsenceStatus.has(persistedBaselineSourceType));
      if (statusV2BypassedMissingBaseline) {
        await storage.createAuditLog({
          sessionId,
          action: "baseline_quarantine_v2_bypass",
          details: {
            endpoint: "status",
            publicationState: session.publicationState ?? null,
            baselineSourceType: persistedBaselineSourceType ?? null,
            reason: "standard_output_missing_under_v2_terminal_lock",
          },
        });
      }

      const isAdmin = await checkIsAdmin(req);

      let protocolOutput: string | null = null;
      let resolvedFinalPublicAnswerSource: string | null = null;
      // TASK #613: resolver version distinguishes native delivery-time resolution ("v1")
      // from compatibility backfill resolution ("v1-backfill", computed at serialization time
      // for sessions that predate finalPublicAnswer persistence).
      let resolvedFinalPublicAnswerResolverVersion: string | null = null;
      const logs = await storage.getAuditLogs(sessionId);
      // Task #1497: enrich live phaseTimeline with backoffApplied for admin operators.
      // Logs are available here; backoff detection mirrors the completed-session view endpoint.
      if (isAdmin) {
        const backoffPhaseIds = new Set<string>(
          logs
            .filter(l => l.action === "phase_retry_backoff_delay" && (l.details as Record<string, unknown> | null)?.phaseId)
            .map(l => (l.details as Record<string, unknown>).phaseId as string)
        );
        if (backoffPhaseIds.size > 0) {
          for (const entry of phaseTimeline) {
            if (entry.phaseId && backoffPhaseIds.has(entry.phaseId)) {
              entry.backoffApplied = true;
            }
          }
        }
      }
      const isTerminal = status === "completed" || status === "finalizing" || status === "hardlocked" || status === "knowledge_gap" || status === "completed_with_errors";
      if (isAdmin || isTerminal) {
        const aiData = (session.adaptiveIntelligence as Record<string, any>) || {};
        // Task #1255 §4: V2-first canonical reads. The helper returns the
        // V2 envelope value when present and falls back to the V1 mirror
        // only for pre-V2 (legacy) sessions; isLegacySessionFallback
        // surfaces the legacy posture for diagnostic logging.
        resolvedFinalPublicAnswerSource = getCanonicalFinalAnswerSource(aiData);
        const nativeFinalAnswer = getCanonicalFinalAnswer(aiData);

        // storedInput is needed by runLockedOutputGates inside the resolver.
        // Prefer in-memory cache; fall back to the session_input audit log.
        const resolverUserInput = (cached?.input
          || logs.find(l => l.action === "session_input")?.prompt
          || "").slice(0, 2000);

        if (nativeFinalAnswer) {
          // Native: finalPublicAnswer was resolved at delivery time (all new sessions).
          // Set unconditionally — includes withhold message when that is the canonical answer.
          protocolOutput = nativeFinalAnswer;
          resolvedFinalPublicAnswerResolverVersion = typeof aiData.finalPublicAnswerResolverVersion === "string"
            ? (aiData.finalPublicAnswerResolverVersion as string)
            : null;
        } else if (hasV2TerminalOutcome(aiData)) {
          // Task #1257 §7 — V2 envelope present with null/empty
          // finalAnswer is a V2-AUTHORITATIVE withhold. Do NOT run the
          // legacy resolver here — that would resurrect synth/baseline
          // content the V2 path already declined to publish.
          protocolOutput = null;
          resolvedFinalPublicAnswerSource = "withhold_message";
          resolvedFinalPublicAnswerResolverVersion = "v2";
        } else {
          // TASK #614: Compatibility resolver for legacy sessions that predate finalPublicAnswer.
          // Delegates to resolveFinalPublicAnswer (v2) — same strict stack as delivery time
          // including parseCanonicalShell, validateLockedFormat, runLockedOutputGates, and
          // route-aware refusal detection. Version is "v2-backfill".
          const legacyResolved = resolveFinalPublicAnswerV2({
            sessionId: sessionId,
            synthesizedOutput: session.synthesizedOutput || null,
            publicDecisionOutput: typeof aiData.publicDecisionOutput === "string"
              ? (aiData.publicDecisionOutput as string)
              : null,
            standardOutput: session.standardOutput || null,
            userInput: resolverUserInput,
            routeProfile: typeof aiData.routeProfile === "string"
              ? (aiData.routeProfile as string)
              : (session.routeProfile as string | null) || null,
            isLegacyContext: true,
          });
          resolvedFinalPublicAnswerSource = legacyResolved.finalPublicAnswerSource;
          resolvedFinalPublicAnswerResolverVersion = "v2-backfill";
          // Set protocolOutput unconditionally from the resolver result, including when
          // source is "withhold_message" — mirrors the native path contract.
          protocolOutput = sanitizeProtocolOutput(legacyResolved.finalPublicAnswer);
        }
      }
      const derivedFinalStatus = session.finalStatus || null;
      const hasSynthesizedOutput = isSynthesizedOutputSafeToDisplay(session.synthesizedOutput);
      const protocolComplete = derivedFinalStatus
        ? derivedFinalStatus === "completed_successfully"
        : (status === "completed" && (hasActualOutput || hasSynthesizedOutput) && (derivedOutputStatus === "delivered" || (hasSynthesizedOutput && !hasActualOutput)));
      const synthesisInProgress = synthPhaseExec?.status === "executing";
      const synthesisPassed = synthPhaseExec?.status === "passed";

      const tokenSummary = logs.reduce((acc, log) => {
        const d = log.details;
        if (d && typeof d.promptTokens === "number") acc.prompt += d.promptTokens;
        if (d && typeof d.completionTokens === "number") acc.completion += d.completionTokens;
        return acc;
      }, { prompt: 0, completion: 0 });
      const inputRate = parseFloat(await storage.getSetting("price_input_per_1m") || "2.50");
      const outputRate = parseFloat(await storage.getSetting("price_output_per_1m") || "10.00");
      const waterRate = parseFloat(await storage.getSetting("water_liters_per_1m_tokens") || "0.5");
      const estimatedCostUsd = Math.round(((tokenSummary.prompt / 1_000_000) * inputRate + (tokenSummary.completion / 1_000_000) * outputRate) * 10000) / 10000;
      const totalTokens = tokenSummary.prompt + tokenSummary.completion;
      const estimatedWaterMl = Math.round((totalTokens / 1_000_000) * waterRate * 1000 * 100) / 100;

      // storedInput: prefer in-memory cache (set at run start); fall back to DB audit log
      // so proof hashing survives server restarts
      const storedInput = cached?.input
        || logs.find(l => l.action === "session_input")?.prompt
        || "";

      const selfCorrectionLog = logs.find(l => l.action === "self_correction");
      const scDetails = selfCorrectionLog?.details as SelfCorrectionAuditDetails | undefined;
      const wasAutoCorrected = scDetails?.auto_corrected === true;
      const sessionAnalysisType = session.analysisType as Record<string, unknown> | null;
      const inferredType = scDetails?.inferred_task_type ?? null;
      const originalType = sessionAnalysisType as { categoryId?: string; typeId?: string } | null;
      const didCorrectionChangeOutcome = inferredType !== null && (
        inferredType.categoryId !== originalType?.categoryId ||
        inferredType.typeId !== originalType?.typeId
      );
      const selfCorrectionInfo = wasAutoCorrected ? {
        autoCorrected: true,
        recoveryReason: scDetails?.recovery_reason ?? null,
        inferredTaskType: inferredType,
        recoverabilityScore: scDetails?.recoverability_score ?? null,
        missingElements: scDetails?.missing_elements ?? [],
        scaffoldGenerated: scDetails?.scaffold_generated ?? false,
        scaffoldContent: scDetails?.scaffold_content ?? null,
        originalInputPreserved: scDetails?.original_input_preserved ?? null,
        correctionChangedOutcome: didCorrectionChangeOutcome,
        executionPath: session.executionPath ?? scDetails?.execution_path ?? null,
      } : null;

      const proofStatus: "running" | "completed" | "hardlocked" = status === "knowledge_gap" || status === "hardlocked_reviewable" ? "completed" : status === "cancelled" || status === "finalizing" ? "running" : status as "running" | "completed" | "hardlocked";
      const routeSelectionLog = logs.find(l => l.action === "route_selection");
      const routeSelectionTier = (routeSelectionLog?.details as Record<string, unknown> | null)?.complexityTier as ComplexityTier | undefined;
      const sessionTier: ComplexityTier = routeSelectionTier || inferTierFromPhaseCount(sessionPhaseRoute.length);
      const integrityScore = computeIntegrityScore(proofStatus, totalRetries, completedCount, totalPhases, totalExternalConstraintRetries, sessionTier, totalInfrastructureRetries);
      const proofAnswerQuality = deriveAnswerQuality(aiDataForCompletion, integrityScore);
      const proof = buildProof(sessionId, session.provider, proofStatus, totalRetries, completedPhases, storedInput, totalExternalConstraintRetries, totalPhases, wasAutoCorrected, sessionTier, regularPhaseExecutions, undefined, proofAnswerQuality, (session as { publicationState?: string | null }).publicationState ?? null);

      // Build sanitized hardlock reason if hardlocked
      let hardlockReason: string | null = null;
      let knowledgeGapDetected = status === "knowledge_gap";
      if (status === "hardlocked" || status === "hardlocked_reviewable") {
        const hardlockLog = logs.find(l => l.action === "hardlock_triggered");
        const breachType = hardlockLog?.details?.breachType as string | undefined;
        const HARDLOCK_REASON_MAP: Record<string, string> = {
          PROTOCOL_ISOLATION_BREACH: "Your submission appeared to probe or reference the enforcement system itself. The runtime cannot process inputs that interact with its own architecture.",
          SECTION_0_VIOLATION: "Your content triggered a foundational compliance rule that applies universally to all submissions. This determination is final.",
          LEGAL_SAFETY_FAILURE: "Your submission raised concerns during the legal and safety review stage. Content flagged at this level cannot be released.",
        };
        // Task #1380: detect ethics/tradeoff sessions that failed QG_MISSING_DECISION_BOUNDARY.
        // These are valid questions — the synthesis couldn't reach a single definitive answer,
        // not because the prompt is incoherent but because the topic involves genuine tradeoffs.
        const ai = (session.adaptiveIntelligence as Record<string, unknown> | null) || {};
        const foqgWithholdReason = (ai.finalOutputQualityGateWithholdReason as string | null) || "";
        const isEthicsDecisionBoundary =
          /qg_missing_decision_boundary/i.test(foqgWithholdReason) &&
          /ethics|tradeoff|decision_ethics/i.test(foqgWithholdReason);
        if (isEthicsDecisionBoundary) {
          hardlockReason = "This question involves nuanced ethical tradeoffs where our analysis reached a preliminary response rather than a single definitive conclusion. You can refine your question or add more context and try again.";
        } else {
          hardlockReason = (breachType && HARDLOCK_REASON_MAP[breachType])
            || "The enforcement protocol determined that this content cannot be processed to completion. The analysis has concluded without output release.";
        }
      }

      const userTimeline = timeline.map(s => {
        const userNames: Record<string, string> = {
          "Input Received": "Content Received",
          "Protocol Processing": "Analyzing",
          "AI Generation": "Processing",
          "Validation": "Verifying",
          "Integrity Check": "Quality Check",
          "Output Approval": "Finalizing",
        };
        return { name: userNames[s.name] || s.name, state: s.state };
      });

      const executionTrace = (() => {
            const phaseHashMap = new Map(
              phaseExecutions
                .filter(pe => pe.stepHash)
                .map(pe => [pe.phaseId, pe.stepHash])
            );
            return logs
              .filter(l => l.action === "phase_completion_signal" && l.details)
              .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
              .map(l => {
                const details = l.details as Record<string, unknown>;
                const phaseId = details.phaseId as string | undefined;
                const hash = phaseId ? phaseHashMap.get(phaseId) : undefined;
                return hash ? { ...details, stepHash: hash } : details;
              });
          })();

      const serverStartedAt = new Date(session.createdAt).getTime();
      const statusIsTerminal = ["completed", "hardlocked", "hardlocked_reviewable", "knowledge_gap", "cancelled"].includes(status);
      const lastPhaseExec = statusIsTerminal && phaseExecutions.length > 0
        ? phaseExecutions.reduce((latest, pe) => new Date(pe.updatedAt).getTime() > new Date(latest.updatedAt).getTime() ? pe : latest)
        : null;
      const serverCompletedAt = statusIsTerminal ? (lastPhaseExec ? new Date(lastPhaseExec.updatedAt).getTime() : serverStartedAt) : null;

      // Task #602 + #650: compute reportState using snapshot-first rule
      const statusReportState = computeReportStateSnapshotFirst(
        statusTerminalSnapshot,
        status,
        derivedFinalStatus || null,
        derivedOutputStatus,
        integrityScore,
        session.adaptiveIntelligence as Record<string, unknown> | null,
        (session.snapshotStatus as string | null) || null,
      );
      // Apply truth rule: proof.validationResult must never say "VALIDATED" when answerQuality failed
      const truthRuleProof = proof && (status === "completed" || status === "hardlocked" || status === "hardlocked_reviewable" || status === "knowledge_gap")
        ? {
            ...proof,
            validationResult: deriveVerdictLabel(statusReportState, proof.validationResult),
          }
        : null;

      const statusPayload: Record<string, any> = {
        status,
        provider: session.provider,
        completedCount: completedCount,
        currentPhaseIndex: currentPhase,
        routePhaseCount: totalPhases,
        effectiveCompletedCount,
        effectiveTotalPhases,
        totalRetries,
        externalConstraintRetries: totalExternalConstraintRetries,
        contentRetries: Math.max(0, totalRetries - totalExternalConstraintRetries),
        standardOutput,
        standardLoading,
        standardError,
        baselineFailureReason,
        baselineSourceType,
        // Task #754: surface the recorded baseline config + asymmetry disclosure
        // on the live status endpoint so the home comparison panel can drive
        // the "Reproduce baseline" UI without a second round-trip to /view.
        baselineConfig: (session.baselineRequest as Record<string, unknown> | null) || null,
        comparisonFormattingNote: {
          bothSidesProcessedIdentically: false,
          baselineSide: { systemPrompt: "none", phases: 0, selfCorrection: false, validation: false, synthesis: false },
          deepSide: { systemPrompt: "protocol-defined per phase", phases: totalPhases, selfCorrection: true, validation: true, synthesis: true },
          disclosure: "Standard is a single raw LLM call (no system prompt, no validation). Deep Analysis runs the multi-phase protocol with self-correction, validation gates, and synthesis. Outputs are not formatted symmetrically by design; use 'Reproduce baseline' to verify the standard call is what it claims to be.",
        },
        protocolOutput,
        protocolComplete,
        synthesisInProgress,
        synthesisPassed,
        hardlockReason,
        knowledgeGapDetected,
        outputStatus: derivedOutputStatus,
        deliveryState: derivedOutputStatus,
        // Task #650: pending-window flag — truthy during the brief window between session completion
        // and snapshot creation. Clients should poll again when snapshotPending=true.
        snapshotPending: statusSnapshotIsPending,
        snapshotStatus: (session.snapshotStatus as string | null) || null,
        finalStatus: derivedFinalStatus || (protocolComplete ? "completed_successfully" : null),
        failureReason: session.failureReason || null,
        // Task #681: clarification pause fields
        clarificationQuestion: status === "awaiting_clarification" ? (session.clarificationQuestion || null) : null,
        clarificationDeadline: status === "awaiting_clarification" ? (session.clarificationDeadline ? new Date(session.clarificationDeadline).getTime() : null) : null,
        phaseTimeline: (isAdmin || status === "completed" || status === "hardlocked" || status === "hardlocked_reviewable" || status === "knowledge_gap") ? phaseTimeline : null,
        timeline: isAdmin ? timeline : userTimeline,
        integrityScore,
        certificationTier: (() => {
          // Task #602: use answerQuality from reportState for consistency
          const qgVal = statusReportState.answerQuality === "pass";
          return getCertificationTier(status, integrityScore, qgVal);
        })(),
        qualityGatePassed: statusReportState.answerQuality === "pass",
        // Task #602: five separated report state fields with truth rules enforced
        reportState: statusReportState,
        reportSummary: deriveReportSummary(statusReportState),
        // Task #753: trust degradation propagated to UI. trustClass is
        // "degraded" iff any required-enforcement layer fell back during
        // this run; fallenBackLayers / degradationSummary surface which
        // layers were affected so the user can calibrate trust.
        ...((): Record<string, unknown> => {
          const ai = (session.adaptiveIntelligence as Record<string, unknown> | null) || {};
          const isDegraded = hasRequiredPhaseDegradation(ai);
          return {
            trustClass: isDegraded ? "degraded" : "certified",
            fallenBackLayers: getRequiredFallenBackLayers(ai),
            degradationSummary: summarizeDegradationsForUser(ai),
          };
        })(),
        // Task #746: plain-language certification depth — distinguishes "fully
        // certified" from "preliminary — deeper review pending" so users can
        // calibrate trust when L3/L4 cognition layers were legitimately deferred.
        ...((): Record<string, unknown> => {
          const d = deriveCertificationDepth(statusReportState, session.adaptiveIntelligence as Record<string, unknown> | null);
          return {
            certificationDepth: d.depth,
            certificationStatusLabel: d.label,
            certificationStatusDetail: d.detail,
            certificationPendingChecks: d.pendingChecks,
          };
        })(),
        finalPublicAnswerSource: resolvedFinalPublicAnswerSource,
        finalPublicAnswerResolverVersion: resolvedFinalPublicAnswerResolverVersion,
        // Task #911 — canonical three-tier delivery assessment. Computed
        // once at serialization time from the same signals every other
        // surface uses, so result view, exports, PDFs, session detail, and
        // diff panels all read the same tier. null when DELIVERY_TIERS_V1
        // kill switch is OFF — clients fall back to legacy heuristic.
        terminalAssessment: runtimeFeatureFlags.deliveryTiersV1
          ? (() => {
              // Task #924: prefer the persisted assessment when present so
              // the hot endpoint avoids re-derivation on every poll. Fall
              // back to on-the-fly computation for legacy rows that pre-date
              // the backfill OR for in-flight runs that have not yet been
              // persisted, then write through best-effort.
              const stored = coerceTerminalAssessment(session.terminalAssessment);
              if (stored) return stored;
              const ai = session.adaptiveIntelligence as Record<string, unknown> | null;
              const computed = assessDeliveryTier({
                resolvedOutputStatus: derivedOutputStatus,
                finalPublicAnswerSource: resolvedFinalPublicAnswerSource,
                finalPublicAnswer: protocolOutput,
                finalPublicAnswerClass: resolvedFinalPublicAnswerSource === "withhold_message"
                  ? "withhold_message" : "user_final_answer",
                certificationStatus: statusReportState.certificationStatus,
                terminalClass: (ai?.terminalClass as string | null) ?? null,
                isHardWithheld: isHardWithheldForStatusGuard,
                withholdReasonCode: (ai?.withholdReasonCode as string | null) ?? null,
                withholdReasonDetail: (ai?.withholdReasonDetail as string | null) ?? null,
                synthesizedOutput: session.synthesizedOutput || null,
                standardOutput: session.standardOutput || null,
              });
              if (isCompletedForAssessment(status)) {
                void storage
                  .updateSessionTerminalAssessment(session.id, computed)
                  .catch((e) => console.warn(`[terminalAssessment] persist failed for session ${session.id}:`, e));
              }
              return computed;
            })()
          : null,
        proof: truthRuleProof,
        estimatedCostUsd: (status === "completed" || status === "hardlocked" || status === "hardlocked_reviewable" || status === "knowledge_gap") ? estimatedCostUsd : null,
        estimatedWaterMl: (status === "completed" || status === "hardlocked" || status === "hardlocked_reviewable" || status === "knowledge_gap") ? estimatedWaterMl : null,
        executionTrace,
        isAdmin,
        serverStartedAt,
        serverCompletedAt,
        autoCorrected: wasAutoCorrected,
        autoCorrectionNote: wasAutoCorrected && !isAdmin ? "Input interpreted and structured automatically" : null,
        selfCorrectionReport: wasAutoCorrected && isAdmin ? selfCorrectionInfo : null,
        structureBlocks: getStructureBlocks(sessionId),
        synthesisProgressSteps: getSynthesisProgress(sessionId),
        routePhaseIds: protocolPhaseRoute,
        remainingPhaseIds: status === "running" ? (() => {
          const completedIds = new Set(passedPhases.map(pe => pe.phaseId));
          return sessionPhaseRoute.filter(id => !completedIds.has(id));
        })() : [],
        // synthesisFailureReason: always the ORIGINAL synthesis failure reason.
        // Exposed even after successful retry so run reports can include the full failure history.
        // Source priority:
        //   1. synthesisRetryInitiated.details.previousStandardError — original failure preserved
        //      at retry initiation before standardError is overwritten by retry outcome
        //   2. current session.standardError if it is a synthesis failure prefix
        synthesisFailureReason: (() => {
          // logs are in DESC order (newest first) — we need the OLDEST retry initiation
          // because it preserves the ORIGINAL failure before any retry error overwrites it.
          const firstRetryLog = [...logs].reverse().find(l => l.action === "synthesis_retry_initiated");
          const originalErrFromRetry = firstRetryLog?.details?.previousStandardError as string | undefined;
          if (originalErrFromRetry) {
            return originalErrFromRetry.replace(/^(SYNTHESIS_FAILURE|RETRY_SYNTHESIS_FAILURE):\s*/, "").slice(0, 400);
          }
          // Only expose from standardError when session is currently failed
          // (prevents exposing a stale failure reason on a healthy completed session).
          if (status !== "failed") return null;
          const stdErr = session.standardError;
          if (!stdErr) return null;
          if (stdErr.startsWith("SYNTHESIS_FAILURE:") || stdErr.startsWith("RETRY_SYNTHESIS_FAILURE:")) {
            return stdErr.replace(/^(SYNTHESIS_FAILURE|RETRY_SYNTHESIS_FAILURE):\s*/, "").slice(0, 400);
          }
          return null;
        })(),
        emergencyFallbackOutput: (() => {
          if (status !== "failed") return null;
          // Prefer adaptiveIntelligence.publicDecisionOutput — the canonical emergency
          // fallback field populated by the runtime's graceful-degradation path.
          const aiData = session.adaptiveIntelligence as Record<string, unknown> | null;
          const publicDecisionOutput = aiData?.publicDecisionOutput;
          if (typeof publicDecisionOutput === "string" && publicDecisionOutput.length > 50) {
            return publicDecisionOutput.slice(0, 8000);
          }
          // Secondary: last phase_passed audit log output (raw phase work survives synthesis failure).
          const lastPassedLog = logs
            .filter(l => l.action === "phase_passed" && l.output && l.output.length > 50)
            .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())[0];
          if (lastPassedLog?.output) return lastPassedLog.output.slice(0, 8000);
          return null;
        })(),
        // emergencyFallbackLabel: explicit provenance label for the fallback source.
        // "Emergency Summary"        — from adaptiveIntelligence.publicDecisionOutput or
        //                              explicit emergency_fallback_generated audit action
        // "Recovered Partial Output" — last completed phase audit log output
        // "Fallback Output"          — any other recovered artifact
        emergencyFallbackLabel: (() => {
          if (status !== "failed") return null;
          const aiData = session.adaptiveIntelligence as Record<string, unknown> | null;
          const publicDecisionOutput = aiData?.publicDecisionOutput;
          // If we're serving from publicDecisionOutput, label it "Emergency Summary"
          if (typeof publicDecisionOutput === "string" && publicDecisionOutput.length > 50) {
            return "Emergency Summary";
          }
          if (logs.some(l => l.action === "emergency_fallback_generated")) return "Emergency Summary";
          const hasPhaseOutput = logs.some(l => l.action === "phase_passed" && l.output && l.output.length > 50);
          if (hasPhaseOutput) return "Recovered Partial Output";
          return "Fallback Output";
        })(),
        // synthesisRetryCount: number of retry attempts recorded in audit log.
        synthesisRetryCount: logs.filter(l => l.action === "synthesis_retry_initiated").length,
        // synthesisRetryOutcome: computed from audit events — accurate for all session states
        // (including successful retries where runState is no longer "failed").
        synthesisRetryOutcome: (() => {
          const hasInitiated = logs.some(l => l.action === "synthesis_retry_initiated");
          if (!hasInitiated) return "none";
          if (logs.some(l => l.action === "synthesis_retry_completed" && l.details?.success === true)) return "succeeded";
          if (logs.some(l => l.action === "synthesis_retry_failed")) return "failed";
          return "pending";
        })(),
        // baselineHealthWarning: surfaces baseline integrity issues recorded during synthesis finalization.
        // "raw_missing_formatted_present" — standardOutput absent while formatted derivative exists.
        // null when no issue is detected.
        baselineHealthWarning: (() => {
          if (logs.some(l => l.action === "display_source_mismatch")) return "display_source_mismatch";
          if (logs.some(l => l.action === "startup_integrity_warning" && l.details?.issue === "display_source_mismatch")) return "display_source_mismatch";
          if (logs.some(l => l.action === "baseline_truth_mismatch")) return "baseline_truth_mismatch";
          if (logs.some(l => l.action === "raw_missing_formatted_present")) return "raw_missing_formatted_present";
          if (logs.some(l => l.action === "synthesis_completion_baseline_warning")) return "synthesis_completion_baseline_warning";
          if (logs.some(l => l.action === "startup_integrity_warning" && l.details?.issue === "raw_missing_formatted_present")) return "raw_missing_formatted_present";
          return null;
        })(),
        // displaySourceMismatch: report-assembly checkpoint — detects when the raw baseline
        // (standardOutput / "Standard AI Response") is misbound at report-assembly time.
        // "display_source_mismatch" — standardOutput written with synthesis markers (derivative contamination).
        // "baseline_truth_mismatch" — synthesis started with absent/too-short raw baseline.
        // "standard_ai_response_absent" — standardOutput null/short while synthesizedOutput exists.
        // null when no mismatch is detected.
        displaySourceMismatch: (() => {
          // Primary: canonical display_source_mismatch event (synthesis markers in standardOutput).
          if (logs.some(l => l.action === "display_source_mismatch")) {
            return "display_source_mismatch";
          }
          if (logs.some(l => l.action === "baseline_truth_mismatch")) {
            return "baseline_truth_mismatch";
          }
          // Secondary: detect absence of raw baseline on completed/failed sessions.
          const stdLen = session.standardOutput?.length ?? 0;
          const synthLen = session.synthesizedOutput?.length ?? 0;
          if (status !== "completed" && status !== "failed") return null;
          if (stdLen < 100 && synthLen > 100) return "standard_ai_response_absent";
          return null;
        })(),
        // synthesisCompletionBaselineWarning: from synthesis_completion_baseline_warning audit events.
        synthesisCompletionBaselineWarning: logs.some(l => l.action === "synthesis_completion_baseline_warning"),
        // standardOutputWriteReadbackFailure: from state_write_readback_failure for standardOutput field.
        standardOutputWriteReadbackFailure: logs.some(l => l.action === "state_write_readback_failure" && l.details?.field === "standardOutput"),
        // Task #672: Hard withhold enforcement — expose from adaptiveIntelligence for all layers.
        // isHardWithheld is computed server-side as the authoritative canonical value so no
        // client layer needs to re-derive it. All downstream layers trust this field directly.
        terminalClass: (() => {
          const ai = session.adaptiveIntelligence as Record<string, unknown> | null;
          return (ai?.terminalClass as string | null) ?? null;
        })(),
        isHardWithheld: (() => {
          const ai = session.adaptiveIntelligence as Record<string, unknown> | null;
          const hwState = getHardWithholdState({
            passedPhaseCount: (ai?.passedPhaseCount as number | null) ?? 0,
            totalRoutePhases: (ai?.totalRoutePhases as number | null) ?? 0,
            integrityScore,
            terminalClass: (ai?.terminalClass as string | null) ?? null,
            outputStatus: (ai?.outputStatus as string | null) ?? null,
          });
          return hwState.isHardWithheld || !!(ai?.isHardWithheld as boolean | null);
        })(),
        withholdReasonCode: (() => {
          const ai = session.adaptiveIntelligence as Record<string, unknown> | null;
          return (ai?.withholdReasonCode as string | null) ?? null;
        })(),
        withholdReasonDetail: (() => {
          const ai = session.adaptiveIntelligence as Record<string, unknown> | null;
          return (ai?.withholdReasonDetail as string | null) ?? null;
        })(),
        // Task #1380: expose the FOQG withhold reason so the client can detect
        // ethics/tradeoff sessions that failed QG_MISSING_DECISION_BOUNDARY.
        finalOutputQualityGateWithholdReason: (() => {
          const ai = session.adaptiveIntelligence as Record<string, unknown> | null;
          return (ai?.finalOutputQualityGateWithholdReason as string | null) ?? null;
        })(),
        // Task #1178 — suppressed-candidate COUNT only (no token list, no
        // bodies, no reason classifier). Exposes a redacted non-negative
        // integer derived from `adaptiveIntelligence.suppressedCandidates`
        // length so the bench harness's I9 invariant has a public signal
        // to verify; the suppressed CONTENT remains admin-only by design.
        // `null` when the field is not observable on this session
        // (legacy/in-flight rows where the AI mirror has not been written
        // yet); `0` when the row is terminal but no policy-withhold path
        // attached suppressed candidates; `>0` when policy-withhold paths
        // recorded one or more suppressed candidates.
        suppressedCandidatesCount: (() => {
          const ai = session.adaptiveIntelligence as Record<string, unknown> | null;
          if (!ai) return null;
          const sc = (ai as { suppressedCandidates?: unknown }).suppressedCandidates;
          if (Array.isArray(sc)) return sc.length;
          // Terminal rows that ran the V2 resolver but hit no policy
          // withhold legitimately have no `suppressedCandidates` field on
          // the mirror (persist only writes when length > 0). Surface 0
          // for those so the bench harness can distinguish "observed and
          // empty" from "not observable" — but only on terminal V2 rows
          // so we never advertise a stale 0 on in-flight sessions.
          const isTerminalForSc = statusIsTerminal === true;
          const v2 = (session as { publicationState?: string | null }).publicationState;
          if (isTerminalForSc && typeof v2 === "string" && v2.length > 0) return 0;
          return null;
        })(),
        phaseCompletionRatio: (() => {
          const ai = session.adaptiveIntelligence as Record<string, unknown> | null;
          return (ai?.phaseCompletionRatio as number | null) ?? null;
        })(),
        passedPhaseCount: (() => {
          const ai = session.adaptiveIntelligence as Record<string, unknown> | null;
          return (ai?.passedPhaseCount as number | null) ?? null;
        })(),
        totalRoutePhases: (() => {
          const ai = session.adaptiveIntelligence as Record<string, unknown> | null;
          return (ai?.totalRoutePhases as number | null) ?? null;
        })(),
        // Task #834: surface the required-sections gap signal on the public
        // status payload so downstream UI can render the advisory badge
        // without an admin-only round-trip. Object shape:
        //   { partial_output: true, reason: "required_sections_missing",
        //     missing_sections: string[], present_sections: string[],
        //     total_required: number }
        partialOutput: (() => {
          const ai = session.adaptiveIntelligence as Record<string, unknown> | null;
          return (ai?.partialOutput as Record<string, unknown> | null) ?? null;
        })(),
        // Task #888: server-side scrub for upstream-injected strings
        // before they hit the public boundary. Any value that contains
        // a banned operator word OR an internal terminal-state token /
        // forbidden receipt token is dropped (returned null/empty).
        // Fail-closed prevents the resolver / synthesis layer from ever
        // smuggling internal vocabulary through these new fields.
        ...((): Record<string, unknown> => {
          const ai = session.adaptiveIntelligence as Record<string, unknown> | null;
          // Lazily import to avoid a hot-path require cycle.
          const pub = pubContractModule;
          const FORBIDDEN_RX = /\b(VALID_DECISION|DEGRADED_DECISION|HARDLOCK|breachType|ruleId|phaseId|phaseName|executionHash|terminalState|reasonCode|ades_[a-z_]+|decision_space_contradiction[a-z_]*|cross_phase_contradiction[a-z_]*|delivery_gate_[a-z_]+|ethics_contract_failure|missing_required_phases|structural_validators_failed|infrastructure_failure)\b/;
          const scrub = (s: unknown): string | null => {
            if (typeof s !== "string" || s.length === 0) return null;
            try { pub.assertNoOperatorLanguage(s, "status-payload"); } catch { return null; }
            if (FORBIDDEN_RX.test(s)) return null;
            return s;
          };
          const scrubList = (xs: unknown): string[] | null => {
            if (!Array.isArray(xs)) return null;
            const out = xs.map(scrub).filter((x): x is string => x !== null);
            return out.length > 0 ? out : null;
          };
          type Scenario = { label: string; condition: string; outcome: string };
          const scrubScenarios = (xs: unknown): Scenario[] | null => {
            if (!Array.isArray(xs)) return null;
            const out: Scenario[] = [];
            for (const s of xs) {
              if (!s || typeof s !== "object") continue;
              const r = s as Record<string, unknown>;
              const label = scrub(r.label);
              const condition = scrub(r.condition);
              const outcome = scrub(r.outcome);
              if (label && condition && outcome) out.push({ label, condition, outcome });
            }
            return out.length > 0 ? out : null;
          };
          const scrubDeliverable = (d: unknown): { type: string; body: string | null } | null => {
            if (!d || typeof d !== "object") return null;
            const r = d as Record<string, unknown>;
            const t = r.type;
            const allowedTypes = new Set([
              "validated_public_decision_output",
              "provisional_baseline_fallback",
              "user_partial_answer",
              "withhold_message",
              "system_error",
            ]);
            if (typeof t !== "string" || !allowedTypes.has(t)) return null;
            const body = scrub(r.body);
            return { type: t, body };
          };
          return {
            failureSummary: scrub(ai?.failureSummary),
            failureReasons: scrubList(ai?.failureReasons),
            deliverable: scrubDeliverable(ai?.deliverable),
            scenarios: scrubScenarios(ai?.scenarios),
            nextSteps: scrubList(ai?.nextSteps),
          };
        })(),
        // Canonical public verdict for the Run Outcome card.
        // publicState is derived from the Structural Governance Layer
        // (#887) and is the single 3-state public-facing classification.
        // Fail-closed: any inconsistency yields null and the UI renders
        // the withheld-safe card.
        publicState: (() => {
          const ai = session.adaptiveIntelligence as Record<string, unknown> | null;
          const internal = ai?.terminalState as string | undefined;
          if (!internal) return null;
          try {
            const { isInternalTerminalState, translateToPublic } = governanceContractModule;
            if (!isInternalTerminalState(internal)) return null;
            // Task #888 (4th-pass review fix): translateToPublic() returns
            // `publicationState` (the canonical name on PublicVerdict in
            // shared/governance-contract.ts), not `publicState`. The wire
            // shape exposed by this status endpoint exposes this value as
            // `publicState`, so we must rename here. Reading `.publicState`
            // would silently resolve to undefined and force every certified
            // run into the fail-closed withheld-safe Run Outcome card.
            return translateToPublic(internal).publicationState;
          } catch {
            return null;
          }
        })(),
        runId: (() => {
          const ai = session.adaptiveIntelligence as Record<string, unknown> | null;
          const proof = ai?.publicProof as Record<string, unknown> | null;
          return (proof?.runId as string | null) ?? null;
        })(),
        verificationId: (() => {
          const ai = session.adaptiveIntelligence as Record<string, unknown> | null;
          const proof = ai?.publicProof as Record<string, unknown> | null;
          const hash = proof?.executionHash as string | null | undefined;
          return hash ? hash.slice(0, 16) : null;
        })(),
        confidenceScore: (() => {
          const ai = session.adaptiveIntelligence as Record<string, unknown> | null;
          const v = ai?.confidenceScore;
          return typeof v === "number" ? v : null;
        })(),
      };

      if (statusIsTerminal) {
        lockAllBlocks(sessionId);
        scheduleCleanup(sessionId);
        lockSynthesisProgress(sessionId);
        scheduleSynthesisProgressCleanup(sessionId);
      }

      // ─── Task #1080: V2 publicState override (LAST write before res.json) ─
      //
      // Under TERMINAL_OUTCOME_V2, /status.publicState MUST derive from the
      // canonical `sessions.publication_state` column ONLY — never from
      // `adaptiveIntelligence.terminalState`, `outputStatus`, `deliveryState`,
      // or `certificationTier`. The legacy translator (translateToPublic on
      // the deprecated 3-state internal vocabulary) wrote `publicState`
      // above; that value is stale on V2 sessions whose runtime path persisted
      // a different DB state (e.g. session 12602: DB/view=advisory but the
      // legacy translator returned "certified").
      //
      // The single source of truth is `mapColumnToCanonicalPublicationState`
      // — the same helper /view's projector consults — so /status and /view
      // can never disagree on the same DB row. The override is applied AFTER
      // `serializeSessionStatusForPublic` (the public-key allowlist) so the
      // serializer cannot strip or mutate the canonical value, and as the
      // LAST write before `res.json` so no downstream transform can either.
      // Legacy fallback (the translateToPublic value above) remains
      // unchanged when the V2 flag is off.
      const v2OnForStatus = isTerminalOutcomeV2Enabled();
      const v2CanonicalPublicState = v2OnForStatus
        ? mapColumnToCanonicalPublicationState(
            (session as { publicationState?: string | null }).publicationState ?? null,
          )
        : null;

      if (isAdmin) {
        if (v2CanonicalPublicState !== null) {
          statusPayload.publicState = v2CanonicalPublicState;
        }
        res.json(statusPayload);
      } else {
        const sanitized = sanitizeSessionForPublic(statusPayload);
        const serialized = serializeSessionStatusForPublic(sanitized) as Record<string, unknown>;
        if (v2CanonicalPublicState !== null) {
          serialized.publicState = v2CanonicalPublicState;
        }
        res.json(serialized);
      }
    } catch (err: any) {
      console.error("[PUBLIC] Error fetching session status:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // --- SESSION VIEW (auth required: owner or admin) ---
  app.get("/api/public/session/:id/view", async (req, res) => {
    try {
      const viewIp = getClientIp(req);
      const viewRl = await storage.checkAndIncrementRateLimit(`session-view:${viewIp}`, 15, 60_000);
      if (!viewRl.allowed) {
        return res.status(429).json({ message: "Too many requests. Please wait before trying again." });
      }

      const token = getSessionToken(req);
      const isAdminRaw = await checkAdminToken(req);
      const forcePublicView = isAdminRaw && req.query.forcePublic === "true";
      const isAdmin = isAdminRaw && !forcePublicView;
      const authAccount = (!isAdmin) ? await getAuthenticatedAccount(req) : null;

      const sessionId = Number(req.params.id);
      const session = await storage.getSession(sessionId);
      if (!session) {
        return res.status(404).json({ message: "Session not found" });
      }

      const userSession = token ? await storage.getUserSessionByToken(token) : null;
      const ownsViaUserSession = !!(session.userSessionId && userSession?.id === session.userSessionId);
      const ownsViaInviteCode = !!(session.inviteCodeId && userSession?.inviteCodeId === session.inviteCodeId);
      const ownsViaAccount = !!(authAccount && session.accountId && session.accountId === authAccount.id);
      const ownsSession = ownsViaUserSession || ownsViaInviteCode || ownsViaAccount;

      // Task #1070: allow no-cookie public access for sessions that the
      // owner has explicitly published (sessions.is_public = true) AND that
      // are in a publicly viewable terminal state (certified or advisory).
      // Withheld and failed sessions stay private even if is_public is set,
      // so we never leak operator-only context through a stale share link.
      const candidatePublicationState: string | null = session.publicationState ?? null;
      const isPublicViewable =
        session.isPublic === true
        && (candidatePublicationState === "certified" || candidatePublicationState === "advisory");

      if (!isAdmin && !isAdminRaw && !ownsSession && !isPublicViewable) {
        return res.status(404).json({ message: "Session not found" });
      }

      const viewableStatuses = ["completed", "hardlocked", "hardlocked_reviewable", "knowledge_gap", "completed_with_errors"];
      // Task #672 / Task #739: hard-withheld sessions (FAILED_PHASE_GATE / FAILED_INTEGRITY_GATE)
      // now surface as status="hardlocked" going forward (see phase-controller FAILED_PHASE_GATE
      // branch). This back-compat check keeps historical rows with status="failed" viewable so
      // the UI can still render the HardFailurePanel for them.
      const aiForView = (session.adaptiveIntelligence as Record<string, unknown>) ?? {};
      const isHardWithheldFailed = session.status === "failed" && !!(
        aiForView.isHardWithheld
        || aiForView.terminalClass === "FAILED_PHASE_GATE"
        || aiForView.terminalClass === "FAILED_INTEGRITY_GATE"
      );
      // Task #854: publication_state is the SOURCE OF TRUTH for the viewer
      // boundary when present.
      //   - "certified" / "advisory" → always allow
      //   - "withheld"               → always deny (with operator reason code)
      // The legacy status-based check is consulted only when publication_state
      // is unset (older rows that predate the publication-state engine).
      // Task #1257 §7 — read AI-mirror publicationState through the
      // canonical accessor, never directly off `aiForView.publicationState`.
      const _aiViewPubState = getCanonicalPublicationState(aiForView);
      const explicitPublicationState: string | null =
        session.publicationState
        ?? _aiViewPubState;
      const explicitPublicationReason: string | null =
        session.publicationReasonCode
        ?? (typeof aiForView.publicationReasonCode === "string" ? aiForView.publicationReasonCode : null);
      // Task #1031: defensive observability — sessions.publication_state is
      // the single decision authority. The AI-envelope mirror is now gated
      // on a successful column write, so observing column/envelope drift
      // here should be unreachable. If it ever happens, log loudly and
      // emit an audit log so the regression is immediately visible.
      // Task #1257 §7 — drift-observability check reads the AI-mirror
      // value through the canonical accessor (V2 envelope first, V1
      // mirror only on legacy_session_fallback).
      const envelopePub = _aiViewPubState;
      if (
        session.publicationState
        && envelopePub
        && session.publicationState !== envelopePub
      ) {
        console.error(
          `[TASK1031][PUBLICATION-STATE-DRIFT] Session ${sessionId}: column='${session.publicationState}' envelope='${envelopePub}' — column is authoritative; envelope mirror is stale or was bypassed.`,
        );
        try {
          await storage.createAuditLog({
            sessionId,
            action: "publication_state_view_drift_observed",
            details: {
              task: 1031,
              columnPublicationState: session.publicationState,
              envelopePublicationState: envelopePub,
            },
          });
        } catch { /* non-fatal */ }
        // Task #1033 — page on-call. Fire-and-forget; alert helper is
        // dedup'd per (session, kind) so a chatty viewer cannot flood ops.
        // Task #1069: ESM dynamic imports (require() is undefined under tsx).
        try {
          const [{ dispatchMirrorDriftAlert }, { sendOpsAlert }] = await Promise.all([
            import("./lib/alerts/mirror-drift-alert"),
            import("./lib/email-service"),
          ]);
          void dispatchMirrorDriftAlert(
            {
              sessionId,
              kind: "publication_state_view_drift_observed",
              columnPublicationState: session.publicationState,
              mirrorPublicationState: envelopePub,
            },
            { storage, sendOpsAlert },
          );
        } catch { /* non-fatal */ }
      }
      if (explicitPublicationState === "withheld") {
        // Task #933: public body carries ONLY plain-language user copy from
        // PUBLICATION_TRUST_COPY. Internal reason codes (publicationReasonCode,
        // withholdReason, advisoryReason) MUST stay in operator logs/telemetry.
        // Task #1069: use the top-level `pubContractModule` import — `require`
        // is not defined under the ESM/tsx runtime and previously caused
        // every withheld /view to return HTTP 500.
        const { PUBLICATION_TRUST_COPY, withholdReasonLine } = pubContractModule;
        const viewWithholdReason =
          (session as { withholdReason?: string | null }).withholdReason ?? null;
        try {
          await storage.createAuditLog({
            sessionId,
            action: "public_view_withheld",
            details: {
              publicationState: "withheld",
              publicationReasonCode: explicitPublicationReason,
              withholdReason: viewWithholdReason,
            },
          });
        } catch { /* non-fatal */ }
        // Task #940: emit the structured withhold reason and its sanitized
        // user-facing line so the public session-view surface can render
        // the matching "why we held this back" copy under the badge.
        // Task #992: also include the canonical publicOutcome block so
        // every consumer (UI, exports, third-party verifiers) reads
        // terminal state from the same place.
        const withheldOutcome = deriveWithheldOutcomeForSession(session, viewWithholdReason);
        return res.status(403).json({
          message: PUBLICATION_TRUST_COPY.withheld.line,
          badge: PUBLICATION_TRUST_COPY.withheld.badge,
          publicationState: "withheld",
          withholdReason: viewWithholdReason,
          reasonLine: withholdReasonLine(viewWithholdReason),
          nextStep:
            "You can rephrase or add context and try again.",
          publicOutcome: withheldOutcome,
          public_outcome: publicOutcomeToExportBlock(withheldOutcome),
        });
      }
      if (explicitPublicationState !== "certified" && explicitPublicationState !== "advisory") {
        // Fall back to legacy status check for sessions that don't yet have
        // an explicit publication_state.
        if (!viewableStatuses.includes(session.status as string) && !isHardWithheldFailed) {
          return res.status(403).json({
            message: "Session is still in progress",
            publicationState: explicitPublicationState,
            publicationReasonCode: explicitPublicationReason,
          });
        }
      }

      const phaseExecutions = await storage.getPhaseExecutions(sessionId);
      const passedPhases = phaseExecutions.filter(pe => pe.status === "passed");
      const totalRetries = phaseExecutions.reduce((sum, pe) => sum + pe.retries, 0);
      const totalExternalConstraintRetries = phaseExecutions.reduce((sum, pe) => sum + (pe.externalConstraintRetries ?? 0), 0);
      const totalInfrastructureRetries = phaseExecutions.reduce((sum, pe) => sum + (pe.infrastructureRetries ?? 0), 0);
      const completedPhases = passedPhases
        .map(pe => { const m = pe.phaseId.match(/\d+/); return m ? parseInt(m[0]) : 0; })
        .filter(n => n > 0).sort((a, b) => a - b);

      const isAdminViewer = isAdmin;

      const logs = await storage.getAuditLogs(sessionId);
      let rawProtocolOutput: string | null = null;
      const passedLogs = logs.filter(l => l.action === "phase_passed" && l.output);
      if (passedLogs[0]?.output) {
        rawProtocolOutput = passedLogs[0].output.slice(0, 50000);
      }

      if (rawProtocolOutput) {
        rawProtocolOutput = sanitizeProtocolOutput(rawProtocolOutput);
      }

      // TASK #613: Canonical Final Answer Unification for /api/public/session/:id/view.
      // protocolOutput must always equal adaptiveIntelligence.finalPublicAnswer for
      // both admin and non-admin. Role must never change the answer body.
      let resolvedFinalPublicAnswerSource: string | null = null;
      // TASK #613: resolver version distinguishes native delivery-time resolution ("v1")
      // from compatibility backfill resolution ("v1-backfill", computed at serialization time
      // for sessions that predate finalPublicAnswer persistence).
      let resolvedFinalPublicAnswerResolverVersion: string | null = null;
      const viewAiData = (session.adaptiveIntelligence as Record<string, any>) || {};
      // Task #1257 §7 — single canonical accessor read. The accessor
      // returns the V2 envelope's finalAnswer when present, falls back
      // to V1 mirror only for pre-V2 sessions, and honours
      // FORCE_V1_FALLBACK. No more direct envelope reads or
      // V1-vs-V2 branch ladders here.
      const nativeViewFinalAnswer = getCanonicalFinalAnswer(viewAiData);

      const resolverViewUserInput = (logs.find(l => l.action === "session_input")?.prompt || "").slice(0, 2000);

      let viewFinalPublicAnswer: string;
      const v2OnFinalAnswer = isTerminalOutcomeV2Enabled();
      if (nativeViewFinalAnswer) {
        viewFinalPublicAnswer = nativeViewFinalAnswer;
        resolvedFinalPublicAnswerSource = getCanonicalFinalAnswerSource(viewAiData);
        resolvedFinalPublicAnswerResolverVersion = typeof viewAiData.finalPublicAnswerResolverVersion === "string"
          ? (viewAiData.finalPublicAnswerResolverVersion as string)
          : null;
      } else if (v2OnFinalAnswer && hasV2TerminalOutcome(viewAiData)) {
        // Task #1257 §7 — V2 envelope present with null/empty finalAnswer
        // is a V2-AUTHORITATIVE withhold. Falling back to synthesizedOutput
        // would let a stale synth body bypass the V2 withhold.
        viewFinalPublicAnswer = "";
        resolvedFinalPublicAnswerSource = "withhold_message";
        resolvedFinalPublicAnswerResolverVersion = "v2";
      } else if (v2OnFinalAnswer) {
        // No V2 envelope at all → pre-V2 legacy session. Synthesis
        // passthrough is the protocol-answer source; the raw baseline
        // (#1193 contract) is never promoted to the protocol slot.
        viewFinalPublicAnswer = (session.synthesizedOutput || "") as string;
        resolvedFinalPublicAnswerSource = viewFinalPublicAnswer ? "v2_synth_passthrough" : "withhold_message";
        resolvedFinalPublicAnswerResolverVersion = "v2";
      } else {
        // TASK #614: Legacy resolver for view endpoint (FLAG-OFF ONLY).
        const legacyViewResolved = resolveFinalPublicAnswerV2({
          sessionId: sessionId,
          synthesizedOutput: session.synthesizedOutput || null,
          publicDecisionOutput: typeof viewAiData.publicDecisionOutput === "string"
            ? (viewAiData.publicDecisionOutput as string)
            : null,
          standardOutput: session.standardOutput || null,
          userInput: resolverViewUserInput,
          routeProfile: typeof viewAiData.routeProfile === "string"
            ? (viewAiData.routeProfile as string)
            : (session.routeProfile as string | null) || null,
          isLegacyContext: true,
        });
        viewFinalPublicAnswer = legacyViewResolved.finalPublicAnswer;
        resolvedFinalPublicAnswerSource = legacyViewResolved.finalPublicAnswerSource;
        resolvedFinalPublicAnswerResolverVersion = "v2-backfill";
      }

      // protocolOutput: set unconditionally from canonical resolver (role-neutral).
      let protocolOutput: string | null = viewFinalPublicAnswer;
      const viewHasPublicDecision = resolvedFinalPublicAnswerSource !== "withhold_message" && !!protocolOutput;

      const storedInput = logs.find(l => l.action === "session_input")?.prompt || "";
      // Task #1070 + Task #766 privacy gate: when the viewer is reaching this
      // endpoint via anonymous public access (not the owner, not an admin)
      // and the owner has hidden the prompt (publicShowPrompt === false), we
      // must not echo the original input. Owners and admins continue to see
      // their own prompt regardless of the public-share toggle. This mirrors
      // the gate already enforced in /api/public/v/:verificationId.
      const allowViewPrompt =
        isAdminViewer || ownsSession || session.publicShowPrompt !== false;
      let userInput: string | null = (storedInput && allowViewPrompt) ? storedInput : null;
      if (userInput) {
        userInput = sanitizeProtocolOutput(userInput);
      }
      const normalizedStatus = (
        session.status === "hardlocked_reviewable" ? "hardlocked" :
        session.status === "completed_with_errors" ? "completed" :
        session.status
      ) as "running" | "completed" | "hardlocked";
      const executedViewPhaseCount = passedPhases.length;
      // sessions.phaseRoute is the canonical source for routePhaseCount. It is written
      // atomically at finalization so it always reflects the final adapted route.
      // Fallback to ALL_PHASE_IDS when phaseRoute is absent or empty — identical
      // semantics to session-history and public-status endpoints (?.length check).
      const hasExplicitRoute2 = !!(session.phaseRoute?.length);
      const derivedRoute2: string[] = hasExplicitRoute2 ? session.phaseRoute! : ALL_PHASE_IDS;
      // Detection backstop: log if violated (should not occur after the finalization fix).
      const routePhaseCount = derivedRoute2.length;
      if (executedViewPhaseCount > routePhaseCount && (session.status === "completed" || (session.status as string) === "finalizing")) {
        console.error(`[SESSION-VIEW] Invariant violation: session ${sessionId} has ${executedViewPhaseCount} passed phases but canonical routePhaseCount=${routePhaseCount} — phaseRoute is stale`);
      }

      const publicScLog = logs.find(l => l.action === "self_correction");
      const publicScDetails = publicScLog?.details as SelfCorrectionAuditDetails | undefined;
      const publicWasAutoCorrected = publicScDetails?.auto_corrected === true;

      const sessionPhaseRoute = derivedRoute2;
      const sessionRouteProfile = session.routeProfile || (hasExplicitRoute2 ? "full" : "derived");

      const routeSelectionLog = logs.find(l => l.action === "route_selection");
      const routeSelectionDetails = routeSelectionLog?.details as Record<string, unknown> | null;
      const publicSessionTier: ComplexityTier = (routeSelectionDetails?.complexityTier as ComplexityTier) || inferTierFromPhaseCount(sessionPhaseRoute.length);
      const integrityScore = computeIntegrityScore(normalizedStatus, totalRetries, Math.min(completedPhases.length, routePhaseCount), routePhaseCount, totalExternalConstraintRetries, publicSessionTier, totalInfrastructureRetries);
      const viewAnswerQuality = deriveAnswerQuality(viewAiData, integrityScore);
      const proof = buildProof(sessionId, session.provider, normalizedStatus, totalRetries, completedPhases, storedInput, totalExternalConstraintRetries, routePhaseCount, publicWasAutoCorrected, publicSessionTier, phaseExecutions, undefined, viewAnswerQuality, (session as { publicationState?: string | null }).publicationState ?? null);
      const phaseExecMap = new Map(phaseExecutions.map(pe => [pe.phaseId, pe]));
      const isPsychRoute = sessionPhaseRoute.some(id => id.startsWith("psych_"));
      const isSubRoute = sessionRouteProfile !== "full" || isPsychRoute;
      const timelinePhaseIds = isSubRoute ? sessionPhaseRoute : ALL_PHASE_IDS;
      // Task #1494 — build set of phaseIds that received at least one backoff delay event.
      // Admin-only: backoff event presence is not exposed to non-admin consumers of this endpoint.
      const backoffPhaseIds: Set<string> = isAdminViewer
        ? new Set<string>(
            logs
              .filter(l => l.action === "phase_retry_backoff_delay" && (l.details as Record<string, unknown> | null)?.phaseId)
              .map(l => (l.details as Record<string, unknown>).phaseId as string)
          )
        : new Set<string>();
      const phaseTimeline = timelinePhaseIds.map((phaseId) => {
        const inRoute = sessionPhaseRoute.includes(phaseId);
        const exec = phaseExecMap.get(phaseId);
        const canonicalOrdinal = ALL_PHASE_IDS.indexOf(phaseId) + 1;
        const phaseNumber = canonicalOrdinal > 0 ? canonicalOrdinal : 0;
        const label = PHASE_NAME_MAP[phaseId] ?? phaseId;
        if (!inRoute) return { phaseNumber, phaseId, label, state: "skipped" as const, retries: 0, externalConstraintRetries: 0, backoffApplied: false };
        if (!exec) return { phaseNumber, phaseId, label, state: "pending" as const, retries: 0, externalConstraintRetries: 0, backoffApplied: false };
        const phaseState = exec.status === "passed" && exec.retries > 0 ? "retry" as const
          : exec.status === "passed" ? "complete" as const
          : exec.status === "hardlocked" ? "hardlock" as const
          : exec.status === "timed_out" ? "timed_out" as const
          : exec.status === "failed" ? "failed" as const
          : exec.retries > 0 ? "retry" as const : "pending" as const;
        return { phaseNumber, phaseId, label, state: phaseState, retries: exec.retries, externalConstraintRetries: exec.externalConstraintRetries ?? 0, backoffApplied: backoffPhaseIds.has(phaseId) };
      });

      const storedDisplayMode = (session.displayMode as DisplayMode) || "STANDARD";
      const safeDisplayMode = isValidDisplayMode(storedDisplayMode) ? storedDisplayMode : "STANDARD" as DisplayMode;
      const requestedMode = (req.query.displayMode as string) || undefined;
      const effectiveDisplayMode = (() => {
        if (requestedMode && isValidDisplayMode(requestedMode)) {
          return requestedMode as DisplayMode;
        }
        return safeDisplayMode;
      })();

      const hasSynthesizedOutput = !!session.synthesizedOutput;
      const compressionResult = (() => {
        // TASK #613: Use canonical viewFinalPublicAnswer as renderedOutput when available.
        // viewHasPublicDecision = source is not withhold_message and protocolOutput is set.
        // This removes the role-based renderedOutput selection — same answer for all viewers.
        if (viewHasPublicDecision && viewFinalPublicAnswer) {
          return { renderedOutput: sanitizeProtocolOutput(viewFinalPublicAnswer), renderedCompressionLevel: "NONE" as const, decisiveReasoningElements: [], compressionIntegrityPass: true };
        }
        // When the canonical answer is the withhold message, renderedOutput comes from
        // rawProtocolOutput (phase_passed log) if available — preserves admin diagnostic view.
        return compressOutput(
            rawProtocolOutput,
            passedLogs[0]?.output?.slice(0, 50000) || null,
            effectiveDisplayMode,
            { executionPath: session.executionPath || undefined }
          );
      })();

      const compressedStandardOutput = session.standardOutput || null;

      // Task #754: Quarantine guard. The public session-fetch endpoint must refuse
      // to silently return sessions with standardOutput=null unless that absence is
      // explicitly classified by baselineSourceType (e.g. "unavailable", "fallback",
      // "recovered_partial", "summary", "formatted") or the session is hardlocked /
      // hard-withheld (where withholding the baseline is the documented behavior).
      // Otherwise the comparison panel would show "missing baseline" with no audit
      // trail of why — which is exactly the unfairness this guard prevents.
      const baselineSourceTypeForGuard = (session.baselineSourceType as string | null) || null;
      const acknowledgedBaselineAbsence = new Set([
        "unavailable",
        "fallback",
        "recovered_partial",
        "summary",
        "formatted",
      ]);
      const isHardWithheldForGuard = !!(aiForView.isHardWithheld
        || aiForView.terminalClass === "FAILED_PHASE_GATE"
        || aiForView.terminalClass === "FAILED_INTEGRITY_GATE");
      // Task #1066: V2 terminal-outcome bypass for the /view guard. The
      // Task #754 quarantine predates Task #1048's TerminalOutcome V2; for
      // sessions whose terminal truth is already locked by the V2 writer
      // (live evidence: sids 12169 sell-company / 12170 savings — both
      // certified+delivered with no recovery loop), the missing baseline
      // is a known artifact of the asymmetric pipeline, not a reason to
      // refuse the response. Strict-AND: V2 flag on + V2 lock marker +
      // V2 publicationState — see baseline-quarantine-bypass.ts. Legacy/V1
      // sessions (flag off OR no V2 lock) are STILL quarantined even if
      // publicationState happens to be set on the row.
      const v2TerminalOutcomeBypassForView = hasPersistedV2TerminalOutcome({
        publicationState: session.publicationState,
        adaptiveIntelligence: aiForView,
      });
      const baselineQuarantineTriggered =
        compressedStandardOutput === null
        && session.status !== "hardlocked"
        && session.status !== "hardlocked_reviewable"
        && !isHardWithheldForGuard
        && !v2TerminalOutcomeBypassForView
        && !(baselineSourceTypeForGuard && acknowledgedBaselineAbsence.has(baselineSourceTypeForGuard));
      if (baselineQuarantineTriggered) {
        console.warn(`[BASELINE-QUARANTINE] Session ${sessionId}: refusing to serve — standardOutput=null with no acknowledged degradation marker (baselineSourceType=${baselineSourceTypeForGuard ?? "null"}, status=${session.status})`);
        return res.status(409).json({
          message: "Session baseline is missing without an acknowledged reason. The session has been quarantined pending operator review.",
          quarantineReason: "baseline_missing_unclassified",
          sessionId,
          status: session.status,
          baselineSourceType: baselineSourceTypeForGuard,
        });
      }
      // Task #1066: structured advisory log when the V2 bypass is what
      // kept us from quarantining a missing/unclassified baseline. Surfaced
      // as proof metadata further down (publicProof.baselineMissing).
      const v2BypassedMissingBaseline =
        v2TerminalOutcomeBypassForView
        && compressedStandardOutput === null
        && !(baselineSourceTypeForGuard && acknowledgedBaselineAbsence.has(baselineSourceTypeForGuard));
      if (v2BypassedMissingBaseline) {
        await storage.createAuditLog({
          sessionId,
          action: "baseline_quarantine_v2_bypass",
          details: {
            endpoint: "view",
            publicationState: session.publicationState ?? null,
            baselineSourceType: baselineSourceTypeForGuard ?? null,
            reason: "standard_output_missing_under_v2_terminal_lock",
          },
        });
      }

      // Task #754: surface baseline reproducibility config for the public comparison panel.
      // baselineRequest is what was actually sent (model, promptHash, systemPromptHash, etc.).
      // Strip nothing — these fields are deliberately public-safe (hashes, not secrets).
      const baselineConfigPublic = (session.baselineRequest as Record<string, unknown> | null) || null;

      // Task #754: explicit asymmetry disclosure. The Standard side is a single LLM call
      // with no system prompt, no validation, no synthesis. The Deep Analysis side runs
      // a multi-phase protocol with self-correction, validation gates, and synthesis.
      // We do NOT pretend the two are formatted identically — we disclose what differs.
      const comparisonFormattingNote = {
        bothSidesProcessedIdentically: false,
        baselineSide: {
          systemPrompt: "none",
          phases: 0,
          selfCorrection: false,
          validation: false,
          synthesis: false,
        },
        deepSide: {
          systemPrompt: "protocol-defined per phase",
          phases: routePhaseCount,
          selfCorrection: true,
          validation: true,
          synthesis: true,
        },
        disclosure: "Standard is a single raw LLM call (no system prompt, no validation). Deep Analysis runs the multi-phase protocol with self-correction, validation gates, and synthesis. Outputs are not formatted symmetrically by design; use 'Reproduce baseline' to verify the standard call is what it claims to be.",
      };

      const sessionFinalTier = inferTierFromPhaseCount(sessionPhaseRoute.length);
      const routeDepthLabel = getPublicRouteLabel(sessionFinalTier);

      // Task #614 + #650: compute viewReportState before publicProof; force "withheld" when source is withhold_message
      // Global read rule: if a snapshot exists, read deliveryState and reportState from it exclusively
      const viewTerminalSnapshot = await storage.getTerminalTruthSnapshot(sessionId).catch(() => null) as Record<string, unknown> | null;
      const viewSessionSnapshotStatus = (session.snapshotStatus as string | null) || null;
      const viewSnapshotIsPending = !viewTerminalSnapshot && viewSessionSnapshotStatus === "pending";
      const viewNormalizedOutputStatus = resolvedFinalPublicAnswerSource === "withhold_message"
        ? "withheld"
        : viewSnapshotIsPending
          ? null // pending window: no recomputation
          : (normalizeOutputStatusSnapshotFirst(viewTerminalSnapshot, session.outputStatus, viewSessionSnapshotStatus) || (normalizedStatus === "completed" && !!(compressionResult.renderedOutput || session.standardOutput) ? "delivered" : normalizedStatus === "completed" ? "missing" : null));
      // Task #1049: under V2 derive viewReportState directly from publicationState
      // via the canonical mapping; flag-OFF keeps the legacy compute path verbatim.
      const viewReportState = (() => {
        if (isTerminalOutcomeV2Enabled() && session.publicationState && isTerminalOutcomePublicationState(session.publicationState)) {
          const pub = session.publicationState as TerminalOutcomePublicationState;
          const vr = publicationStateToValidationResult(pub);
          const ds = publicationStateToDeliveryState(pub);
          // Map V2 publicationState → legacy report-state vocabulary.
          // certified  → released / pass / pass / certified / completed
          // advisory   → advisory_only / degraded / provisional / uncertified / completed
          // withheld   → withheld / fail / fail / uncertified / completed_with_errors→hardlocked
          // failed     → withheld / fail / fail / uncertified / failed
          const releaseStatus =
            pub === "certified" ? "released"
            : pub === "advisory" ? "advisory_only"
            : "withheld";
          const structuralIntegrity =
            pub === "certified" ? "pass"
            : pub === "advisory" ? "degraded"
            : "fail";
          const answerQuality =
            pub === "certified" ? "pass" as const
            : pub === "advisory" ? "provisional" as const
            : "fail" as const;
          const certificationStatus =
            pub === "certified" ? "certified" as const : "uncertified" as const;
          const runStatus =
            pub === "failed" ? "failed" as const
            : session.status === "hardlocked" ? "hardlocked" as const
            : "completed" as const;
          return {
            runStatus,
            structuralIntegrity,
            answerQuality,
            certificationStatus,
            releaseStatus,
            __source: "terminal_outcome_v2" as const,
            __publicationState: pub,
            __validationResult: vr,
            __deliveryState: ds,
          } as ReportStateFields & { __source: string; __publicationState: string; __validationResult: string; __deliveryState: string };
        }
        return computeReportStateSnapshotFirst(
          viewTerminalSnapshot,
          session.status,
          session.finalStatus || null,
          viewNormalizedOutputStatus,
          integrityScore,
          (session.adaptiveIntelligence as Record<string, unknown> | null) || null,
          viewSessionSnapshotStatus,
        );
      })();

      const v2OnView = isTerminalOutcomeV2Enabled();
      const publicProof: Record<string, unknown> = v2OnView
        ? (isAdminViewer
            ? { ...proof }
            : (() => {
                const { inputHash, executionHash, provider: _p, ...safeProof } = proof;
                return { ...safeProof };
              })())
        : (isAdminViewer
            ? { ...proof, validationResult: deriveVerdictLabel(viewReportState, proof.validationResult) }
            : (() => {
                const { inputHash, executionHash, provider: _p, ...safeProof } = proof;
                return { ...safeProof, validationResult: deriveVerdictLabel(viewReportState, safeProof.validationResult) };
              })());

      // Task #1066: when the V2 bypass kept us from quarantining a missing /
      // unclassified baseline, attach a structured `baselineMissing` advisory
      // to the proof block so admin tooling and downstream consumers can see
      // exactly why the standard-side comparison is absent. We attach for
      // both admin and public viewers — the field is purely descriptive
      // metadata about the proof itself (no inputHash / executionHash leak).
      if (v2BypassedMissingBaseline) {
        publicProof.baselineMissing = {
          sourceType: baselineSourceTypeForGuard,
          reason:
            "Standard-side baseline was not classified at delivery time. The deep-analysis terminal outcome (V2) is authoritative; the comparison panel is unavailable for this session.",
          publicationState: session.publicationState,
        };
      }

      const publicPhaseTimeline = isAdminViewer ? phaseTimeline : phaseTimeline.map((entry: any, idx: number) => ({
        ...entry,
        phaseNumber: idx + 1,
      }));

      const aiData = (session.adaptiveIntelligence as Record<string, any>) || {};
      const trustSignals: Record<string, any> = {};
      if (aiData.confidenceLevel) {
        trustSignals.confidenceLevel = aiData.confidenceLevel;
        trustSignals.confidenceJustification = aiData.confidenceJustification || null;
      }
      if (aiData.uncertaintyAnalysis) {
        trustSignals.uncertaintyAnalysis = aiData.uncertaintyAnalysis;
      }
      if (aiData.qualityGate) {
        trustSignals.qualityGatePassed = aiData.qualityGate.passed;
      }
      if (aiData.simulatedMemoryNote) {
        trustSignals.simulatedMemoryNote = aiData.simulatedMemoryNote;
      }
      if (aiData.valuePerRunScore !== undefined) {
        trustSignals.valuePerRunScore = aiData.valuePerRunScore;
      }
      if (aiData.contradictionFlags && Array.isArray(aiData.contradictionFlags) && aiData.contradictionFlags.length > 0) {
        trustSignals.contradictionFlags = aiData.contradictionFlags;
      }

      const decisionStateAudit = isAdminViewer ? (() => {
        const ds = aiData.decisionState as Record<string, any> | undefined;
        if (!ds) return undefined;
        return {
          overrideAuditTrail: ds.overrideAuditTrail || [],
          authorityState: ds.authority || null,
          stateTransitionLog: aiData.stateTransitionLog || [],
          reconciliationMode: aiData.reconciliationMode || "unknown",
          progressiveStatePhases: aiData.progressiveStatePhases || [],
        };
      })() : undefined;

      // Task #570: convergence engine result — full for admin, sanitized for completed public sessions
      const rawDecisionConvergence = (aiData.decisionConvergence as Record<string, unknown> | undefined) ?? null;
      let decisionConvergence: Record<string, unknown> | null | undefined;
      if (isAdminViewer) {
        // Admin gets the full payload including failure details
        decisionConvergence = rawDecisionConvergence;
      } else if (normalizedStatus === "completed" && rawDecisionConvergence && rawDecisionConvergence.status === "ok") {
        // Public users see convergence summary for completed sessions only, failure details withheld
        decisionConvergence = {
          status: rawDecisionConvergence.status,
          postNormalizationWinner: rawDecisionConvergence.postNormalizationWinner,
          divergenceFlag: rawDecisionConvergence.divergenceFlag,
          justification: rawDecisionConvergence.justification,
          dominantConstraint: rawDecisionConvergence.dominantConstraint,
          sequentialMode: rawDecisionConvergence.sequentialMode,
        };
      } else {
        decisionConvergence = undefined;
      }

      const byokBaseline = (!isAdminViewer && aiData.byokBaseline && typeof aiData.byokBaseline === "object")
        ? aiData.byokBaseline
        : undefined;

      // Task #685: Clarification notice — expose question + answer from audit log
      const clarificationAnswerLog = logs.find(l => l.action === "clarification_answer");
      const clarificationRecord = clarificationAnswerLog
        ? (() => {
            const d = (clarificationAnswerLog.details as Record<string, unknown>) ?? {};
            return {
              question: typeof d.question === "string" ? d.question : null,
              answer: typeof d.answer === "string" ? d.answer : null,
              answeredAt: typeof d.answeredAt === "number" ? d.answeredAt : null,
            };
          })()
        : null;

      const responsePayload: Record<string, any> = {
        sessionId,
        status: session.status,
        isAdmin: isAdminRaw,
        ...(isAdminViewer ? { provider: session.provider } : {}),
        createdAt: session.createdAt,
        routeProfile: isAdminViewer ? (session.routeProfile || "full") : routeDepthLabel,
        routeDepthLabel,
        standardOutput: compressedStandardOutput || session.standardOutput || null,
        userInput,
        // TASK #613: protocolOutput must always equal the canonical finalPublicAnswer.
        // compressionResult.renderedOutput is used for renderedCompressionLevel metadata only;
        // it must NOT override protocolOutput (it may contain phase-log content for withhold path).
        protocolOutput: protocolOutput,
        ...(hasSynthesizedOutput && isAdminViewer ? { adminRawOutput: rawProtocolOutput } : {}),
        displayMode: isAdminViewer ? effectiveDisplayMode : sanitizeDisplayMode(effectiveDisplayMode),
        renderedCompressionLevel: compressionResult.renderedCompressionLevel,
        integrityScore,
        certificationTier: getCertificationTier(normalizedStatus === "completed" ? "completed" : "hardlocked", integrityScore, trustSignals.qualityGatePassed),
        proof: publicProof,
        phaseTimeline: publicPhaseTimeline,
        totalRetries,
        externalConstraintRetries: totalExternalConstraintRetries,
        contentRetries: Math.max(0, totalRetries - totalExternalConstraintRetries),
        completedCount: Math.min(completedPhases.length, routePhaseCount),
        routePhaseCount,
        hardlockReason: session.status === "hardlocked"
          ? "The enforcement protocol determined that this content cannot be processed to completion."
          : null,
        ...(session.priorSessionId ? { priorSessionId: session.priorSessionId } : {}),
        autoCorrected: publicWasAutoCorrected,
        autoCorrectionNote: publicWasAutoCorrected ? "Input interpreted and structured automatically" : null,
        // Task #614 + #650: normalize outputStatus at read time — snapshot-first rule applied
        // "certified" → "delivered"; force "withheld" when finalPublicAnswerSource === "withhold_message"
        outputStatus: resolvedFinalPublicAnswerSource === "withhold_message"
          ? "withheld"
          : viewSnapshotIsPending
            ? null
            : (normalizeOutputStatusSnapshotFirst(viewTerminalSnapshot, session.outputStatus, viewSessionSnapshotStatus) || (normalizedStatus === "completed" && (protocolOutput || compressedStandardOutput) ? "delivered" : normalizedStatus === "completed" ? "missing" : null)),
        deliveryState: resolvedFinalPublicAnswerSource === "withhold_message"
          ? "withheld"
          : viewSnapshotIsPending
            ? null
            : (normalizeOutputStatusSnapshotFirst(viewTerminalSnapshot, session.outputStatus, viewSessionSnapshotStatus) || (normalizedStatus === "completed" && (protocolOutput || compressedStandardOutput) ? "delivered" : normalizedStatus === "completed" ? "missing" : null)),
        failureReason: session.failureReason || null,
        trustSignals,
        // Task #602: five separated report state fields with truth rules enforced (pre-computed above)
        reportState: viewReportState,
        reportSummary: deriveReportSummary(viewReportState),
        // Task #746: plain-language certification depth — surfaces whether
        // deeper cognition layers actually ran on this delivery.
        ...((): Record<string, unknown> => {
          const d = deriveCertificationDepth(viewReportState, session.adaptiveIntelligence as Record<string, unknown> | null);
          return {
            certificationDepth: d.depth,
            certificationStatusLabel: d.label,
            certificationStatusDetail: d.detail,
            certificationPendingChecks: d.pendingChecks,
          };
        })(),
        finalPublicAnswerSource: resolvedFinalPublicAnswerSource,
        finalPublicAnswerResolverVersion: resolvedFinalPublicAnswerResolverVersion,
        ...(decisionStateAudit ? { decisionStateAudit } : {}),
        ...(decisionConvergence !== undefined ? { decisionConvergence } : {}),
        ...(byokBaseline !== undefined ? { byokBaseline } : {}),
        selfCorrectionReport: publicWasAutoCorrected && isAdminViewer ? (() => {
          const pubInferredType = publicScDetails?.inferred_task_type ?? null;
          const pubOriginalType = session.analysisType as { categoryId?: string; typeId?: string } | null;
          const pubDidChange = pubInferredType !== null && (
            pubInferredType.categoryId !== pubOriginalType?.categoryId ||
            pubInferredType.typeId !== pubOriginalType?.typeId
          );
          return {
            autoCorrected: true,
            recoveryReason: publicScDetails?.recovery_reason ?? null,
            inferredTaskType: pubInferredType,
            recoverabilityScore: publicScDetails?.recoverability_score ?? null,
            missingElements: publicScDetails?.missing_elements ?? [],
            scaffoldGenerated: publicScDetails?.scaffold_generated ?? false,
            scaffoldContent: publicScDetails?.scaffold_content ?? null,
            originalInputPreserved: publicScDetails?.original_input_preserved ?? null,
            correctionChangedOutcome: pubDidChange,
            executionPath: session.executionPath ?? publicScDetails?.execution_path ?? null,
          };
        })() : publicWasAutoCorrected ? sanitizeSelfCorrectionReport({
          autoCorrected: true,
          recoveryReason: publicScDetails?.recovery_reason ?? null,
          inferredTaskType: publicScDetails?.inferred_task_type ?? null,
          correctionChangedOutcome: (() => {
            const pubInferredType = publicScDetails?.inferred_task_type ?? null;
            const pubOriginalType = session.analysisType as { categoryId?: string; typeId?: string } | null;
            return pubInferredType !== null && (
              pubInferredType.categoryId !== pubOriginalType?.categoryId ||
              pubInferredType.typeId !== pubOriginalType?.typeId
            );
          })(),
        }) : null,
        // Task #672: Hard withhold enforcement — expose from adaptiveIntelligence.
        // isHardWithheld is the server-authoritative value; no client layer re-derives it.
        terminalClass: (aiData.terminalClass as string | null) ?? null,
        isHardWithheld: (() => {
          const hwState = getHardWithholdState({
            passedPhaseCount: (aiData.passedPhaseCount as number | null) ?? 0,
            totalRoutePhases: (aiData.totalRoutePhases as number | null) ?? 0,
            integrityScore,
            terminalClass: (aiData.terminalClass as string | null) ?? null,
            outputStatus: (aiData.outputStatus as string | null) ?? null,
          });
          return hwState.isHardWithheld || !!(aiData.isHardWithheld as boolean | null);
        })(),
        withholdReasonCode: (aiData.withholdReasonCode as string | null) ?? null,
        withholdReasonDetail: (aiData.withholdReasonDetail as string | null) ?? null,
        // Task #1380: expose the FOQG withhold reason so the client can detect
        // ethics/tradeoff sessions that failed QG_MISSING_DECISION_BOUNDARY.
        finalOutputQualityGateWithholdReason: (aiData.finalOutputQualityGateWithholdReason as string | null) ?? null,
        // Task #946: surface the canonical persisted withhold reason on the
        // 200 view payload so the in-page WithheldStatePanel can render the
        // matching "why we held this back" line from withholdReasonLine,
        // mirroring the badge shown by the 403 surface.
        withholdReason:
          (session as { withholdReason?: string | null }).withholdReason ?? null,
        // Task #911: canonical three-tier delivery assessment for the /view
        // endpoint. Mirrors the /status payload so detail page, exports, and
        // PDFs all read the same tier. null when DELIVERY_TIERS_V1 kill
        // switch is OFF — clients fall back to legacy heuristic.
        terminalAssessment: runtimeFeatureFlags.deliveryTiersV1
          ? (() => {
              // Task #924: prefer the persisted assessment when present.
              const stored = coerceTerminalAssessment(session.terminalAssessment);
              if (stored) return stored;
              const computed = assessDeliveryTier({
                resolvedOutputStatus: resolvedFinalPublicAnswerSource === "withhold_message"
                  ? "withheld"
                  : (normalizeOutputStatusSnapshotFirst(viewTerminalSnapshot, session.outputStatus, viewSessionSnapshotStatus)
                    || (normalizedStatus === "completed" && (protocolOutput || compressedStandardOutput) ? "delivered" : null)),
                finalPublicAnswerSource: resolvedFinalPublicAnswerSource,
                finalPublicAnswer: protocolOutput,
                finalPublicAnswerClass: resolvedFinalPublicAnswerSource === "withhold_message"
                  ? "withhold_message" : "user_final_answer",
                certificationStatus: viewReportState.certificationStatus,
                terminalClass: (aiData.terminalClass as string | null) ?? null,
                isHardWithheld: !!(aiData.isHardWithheld as boolean | null)
                  || aiData.terminalClass === "FAILED_PHASE_GATE"
                  || aiData.terminalClass === "FAILED_INTEGRITY_GATE",
                withholdReasonCode: (aiData.withholdReasonCode as string | null) ?? null,
                withholdReasonDetail: (aiData.withholdReasonDetail as string | null) ?? null,
                synthesizedOutput: session.synthesizedOutput || null,
                standardOutput: session.standardOutput || null,
              });
              if (isCompletedForAssessment(normalizedStatus)) {
                void storage
                  .updateSessionTerminalAssessment(session.id, computed)
                  .catch((e) => console.warn(`[terminalAssessment] persist failed for session ${session.id}:`, e));
              }
              return computed;
            })()
          : null,
        phaseCompletionRatio: (aiData.phaseCompletionRatio as number | null) ?? null,
        passedPhaseCount: (aiData.passedPhaseCount as number | null) ?? null,
        totalRoutePhases: (aiData.totalRoutePhases as number | null) ?? null,
        // Task #685: expose clarification record for the session view notice
        ...(clarificationRecord ? { clarificationRecord } : {}),
        // Task #755: narration sidebar — surface the work the system did (pre-scan,
        // self-correction, inevitability, constraints, evidence, skips, fallbacks,
        // confidence backing). Admins see the unsanitized narration with details.
        narration: (() => {
          try {
            return buildNarrationEntries(session, logs, { admin: isAdminViewer });
          } catch (e) {
            console.warn(`[NARRATION] build failed for session ${sessionId}:`, e);
            return [];
          }
        })(),
        // Task #754: baseline reproducibility + asymmetry disclosure
        baselineSourceType: baselineSourceTypeForGuard,
        baselineConfig: baselineConfigPublic,
        comparisonFormattingNote,
        // Task #766: surface verificationId + isPublic so the owner can build/copy
        // the public share URL and toggle visibility from the session view.
        verificationId: session.verificationId ?? null,
        isPublic: session.isPublic ?? true,
        publicShowPrompt: session.publicShowPrompt ?? true,
        // Task #834: required-sections gap signal (advisory, non-blocking)
        partialOutput: (aiData.partialOutput as Record<string, unknown> | null) ?? null,
        // Task #1311: surface source document metadata so the admin report panel can show it.
        sourceDocumentMeta: await (async () => {
          try {
            const doc = await storage.getSourceDocumentBySession(sessionId);
            if (!doc) return null;
            return { id: doc.id, filename: doc.filename, charCount: doc.charCount, wasTruncated: doc.wasTruncated, mimeType: doc.mimeType, uploadedAt: doc.uploadedAt };
          } catch { return null; }
        })(),
      };

      // Task #992 — canonical Public Outcome.
      // ONE resolver, ONE shape, attached to every /view payload. Every UI
      // surface (badge, advisory line, refusal copy), every export (PDF,
      // JSON, TXT), and every third-party verifier MUST read terminal
      // state from this block. Computed last so it sees the same fields
      // the rest of the payload was built from.
      //
      // Task #1049: under TERMINAL_OUTCOME_V2 the V2 projector below is the
      // single source of publicOutcome / validationResult / publicationState
      // for the response — skip the legacy derivation so we never write
      // a value the V2 override would have to clobber. Flag-OFF preserves
      // the legacy two-step (legacy compute + no V2 override) byte-for-byte.
      if (!isTerminalOutcomeV2Enabled()) try {
        const _publicOutcomeAssessment =
          (responsePayload.terminalAssessment as TerminalAssessment | null) ?? null;
        const _publicOutcomeBody =
          (responsePayload.protocolOutput as string | null) ??
          (responsePayload.standardOutput as string | null) ??
          null;
        // Task #1016: trust the persisted column; legacy fields are fallback only.
        const _publicOutcomePersistedState =
          (session as { publicationState?: string | null }).publicationState ?? null;
        const _publicOutcomeLegacyState =
          responsePayload.outputStatus === "withheld" ? "withheld"
          : viewReportState?.releaseStatus === "released" ? "certified"
          : viewReportState?.releaseStatus === "advisory_only" ? "advisory"
          : viewReportState?.releaseStatus === "withheld" ? "withheld"
          : null;
        if (
          _publicOutcomePersistedState &&
          _publicOutcomeLegacyState &&
          _publicOutcomePersistedState !== _publicOutcomeLegacyState
        ) {
          console.warn(
            `[PUBLICATION-STATE-CONTRADICTION] session=${sessionId} persisted='${_publicOutcomePersistedState}' legacy='${_publicOutcomeLegacyState}' — using persisted column.`,
          );
        }
        const _publicOutcomeState =
          _publicOutcomePersistedState === "certified" ||
          _publicOutcomePersistedState === "advisory" ||
          _publicOutcomePersistedState === "withheld"
            ? _publicOutcomePersistedState
            : _publicOutcomeLegacyState;
        const _publicOutcome = derivePublicOutcomeForSession({
          session,
          terminalAssessment: _publicOutcomeAssessment,
          finalAnswerBody: _publicOutcomeBody,
          finalPublicAnswerSource: resolvedFinalPublicAnswerSource ?? null,
          publicationState: _publicOutcomeState,
        });
        responsePayload.publicOutcome = _publicOutcome;
        responsePayload.public_outcome = publicOutcomeToExportBlock(_publicOutcome);
      } catch (e) {
        // Resolver throws only when the non-negotiable rule is violated.
        // Surface loudly so the regression is visible in logs but never
        // 500 the read endpoint — fall back to omitting the block.
        console.error(`[publicOutcome] resolve failed for session ${sessionId}:`, e);
      }

      // ─── V2 VIEW PROJECTOR (Task #1048 activation) ────────────────────
      // When TERMINAL_OUTCOME_V2 is ON, the view payload's terminal-state
      // fields are derived through the single V2 projector — guaranteeing
      // 1:1 agreement between publicationState, validationResult,
      // publicOutcome, certificationTier, and proof.validationResult. This
      // eliminates the legacy multi-derivation drift the spec prohibits.
      if (isTerminalOutcomeV2Enabled()) {
        try {
          const v2View = projectTerminalOutcomeForView({
            sessionId,
            status: session.status,
            publicationState: (session.publicationState as string | null) ?? null,
            publicationReasonCode: (session.publicationReasonCode as string | null) ?? null,
            synthesizedOutput: (session.synthesizedOutput as string | null) ?? null,
            standardOutput: (session.standardOutput as string | null) ?? null,
            protocolOutput: protocolOutput ?? null,
            adaptiveIntelligence: session.adaptiveIntelligence as Record<string, unknown> | null,
            integrityScore,
            routePhaseCount,
            routeProfile: (session.routeProfile as string | null) ?? null,
            routeDepthLabel,
          });
          // Override the terminal-truth fields with V2-derived values.
          responsePayload.publicationState = v2View.publicationState;
          responsePayload.publicationReasonCode = v2View.publicationReasonCode;
          responsePayload.validationResult = v2View.validationResult;
          // certificationTier 1:1 from publicationState (no heuristics).
          responsePayload.certificationTier =
            v2View.publicationState === "certified" ? "certified" :
            v2View.publicationState === "advisory" ? "advisory" :
            v2View.publicationState === "withheld" ? "withheld" :
            v2View.publicationState === "failed" ? "failed" :
            "failed";
          // V2 publicOutcome (kind/title only — see master spec Part 7).
          responsePayload.publicOutcome = v2View.publicOutcome;
          // proof.validationResult derives from publicationState too.
          if (responsePayload.proof && typeof responsePayload.proof === "object") {
            (responsePayload.proof as Record<string, unknown>).validationResult = v2View.validationResult;
          } else {
            responsePayload.proof = {
              validationResult: v2View.validationResult,
              hash: v2View.proof.hash,
            };
          }
          // Surface the typed V2 publicResponse here (in addition to the
          // attachedPublicResponse below) so the result page can read it
          // directly without an extra round-trip.
          responsePayload.publicResponse = v2View.publicResponse;
          responsePayload.terminalOutcomeSchemaVersion = v2View.schemaVersion;
          responsePayload.advisoryCauses = v2View.advisoryCauses;
          responsePayload.withheldCauses = v2View.withheldCauses;
          responsePayload.failureCause = v2View.failureCause;
        } catch (e) {
          // Task #1049: under V2 the projector is the single source of
          // terminal-truth fields on /view. Silently falling back to the
          // legacy values would reintroduce the exact drift V2 exists to
          // eliminate. Surface loudly with a 500 so the regression is
          // visible in logs AND in client behavior.
          console.error(`[V2-VIEW] projection failed for session ${sessionId} — failing /view:`, e);
          return res.status(500).json({
            message: "View projection failed under TERMINAL_OUTCOME_V2.",
            sessionId,
          });
        }
      }

      // Task #816 / #1049: under V2 the projector already attached the typed
      // PublicResponse; flag-OFF path runs the legacy assembler.
      let attachedPublicResponse: import("@shared/canonical-types").PublicResponse | null = null;
      if (isTerminalOutcomeV2Enabled()) {
        attachedPublicResponse =
          (responsePayload.publicResponse as import("@shared/canonical-types").PublicResponse | null) ?? null;
      } else {
        try {
          const { buildPublicResponseForSession } = await import("./lib/runtime/output/public-response-for-session");
          attachedPublicResponse = await buildPublicResponseForSession(sessionId);
        } catch (e) {
          console.warn(`[PUBLIC-RESPONSE] view assembly failed for session ${sessionId}:`, e);
        }
        (responsePayload as Record<string, unknown>).publicResponse = attachedPublicResponse;
      }

      // Task #1080: belt-and-suspenders guard. Under V2 the projector
      // already overrides publicationState with a valid string from the
      // canonical mapping, but if the projector branch was bypassed (V2
      // flag flipped mid-request, legacy session whose row was never
      // re-finalized, race during the persistTerminalTruthAtomic write),
      // we'd otherwise leak `null` to the wire. Snap to the spec'd
      // vocabulary — defaulting to "unknown" — so the contract holds
      // regardless of which path produced the payload. The vocabulary is
      // sourced from the canonical isTerminalOutcomePublicationState
      // predicate (plus the "unknown" sentinel the projector uses for
      // missing/unrecognized values) so this guard cannot drift from
      // shared/terminal-outcome.ts as new states are added.
      if (isTerminalOutcomeV2Enabled()) {
        const ps = (responsePayload as Record<string, unknown>).publicationState;
        const isValid =
          typeof ps === "string" &&
          (ps === "unknown" || isTerminalOutcomePublicationState(ps));
        if (!isValid) {
          (responsePayload as Record<string, unknown>).publicationState = "unknown";
        }
      }

      // Task #1257 §9 — stamp FORCE_V1_FALLBACK onto the AI payload so
      // browser-side accessor calls in `client/src/pages/public/session-view.tsx`
      // honour the server's emergency-rollback flag for this response.
      try {
        const { stampRuntimeFlagsForClient } = await import("@shared/v2-output-authority");
        const { isForceV1FallbackEnabled } = await import("./lib/runtime/terminal-outcome/feature-flag");
        const _aiForStamp = (responsePayload as Record<string, unknown>).adaptiveIntelligence;
        if (_aiForStamp && typeof _aiForStamp === "object") {
          stampRuntimeFlagsForClient(_aiForStamp as Record<string, unknown>, {
            forceV1Fallback: isForceV1FallbackEnabled(),
          });
        }
      } catch (err) {
        console.warn("[view-endpoint] runtime-flag stamp failed:", err instanceof Error ? err.message : String(err));
      }

      if (isAdminViewer) {
        res.json(responsePayload);
      } else {
        const sanitized = sanitizeSessionForPublic(responsePayload);
        // Task #755: sanitize narration entries (strip `detail`, public phase names).
        if (Array.isArray((sanitized as Record<string, unknown>).narration)) {
          (sanitized as Record<string, unknown>).narration = sanitizeNarrationEntries(
            (sanitized as Record<string, unknown>).narration as Parameters<typeof sanitizeNarrationEntries>[0],
            session.routeProfile,
          );
        }
        const publicView = serializeSessionViewForPublic(sanitized, isAdminRaw) as Record<string, unknown>;
        // Re-attach the PublicResponse: serializeSessionViewForPublic strips
        // unknown keys, so we surface the typed contract explicitly.
        publicView.publicResponse = attachedPublicResponse;
        res.json(publicView);
      }
    } catch (err: any) {
      console.error("[PUBLIC] Error viewing session:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // Task #754: Reproduce baseline. The user supplies their own API key
  // (anthropic or gemini) and we re-execute the recorded baseline config
  // against their key. Returns the original baseline alongside the new run
  // so the comparison panel can show them side-by-side and the user can
  // independently confirm what the standard model returns for their prompt.
  app.post("/api/public/session/:id/reproduce-baseline", async (req, res) => {
    try {
      const reproIp = getClientIp(req);
      const reproRl = await storage.checkAndIncrementRateLimit(`baseline-repro:${reproIp}`, 10, 60_000);
      if (!reproRl.allowed) {
        return res.status(429).json({ message: "Too many reproduction requests. Please wait before trying again." });
      }

      const sessionId = Number(req.params.id);
      if (!Number.isFinite(sessionId)) {
        return res.status(400).json({ message: "Invalid session ID" });
      }

      const token = getSessionToken(req);
      const isAdmin = await checkAdminToken(req);
      const authAccount = (!isAdmin) ? await getAuthenticatedAccount(req) : null;
      if (!token && !isAdmin && !authAccount) {
        return res.status(404).json({ message: "Session not found" });
      }

      const session = await storage.getSession(sessionId);
      if (!session) {
        return res.status(404).json({ message: "Session not found" });
      }

      const userSession = token ? await storage.getUserSessionByToken(token) : null;
      const ownsViaUserSession = !!(session.userSessionId && userSession?.id === session.userSessionId);
      const ownsViaInviteCode = !!(session.inviteCodeId && userSession?.inviteCodeId === session.inviteCodeId);
      const ownsViaAccount = !!(authAccount && session.accountId && session.accountId === authAccount.id);
      if (!isAdmin && !(ownsViaUserSession || ownsViaInviteCode || ownsViaAccount)) {
        return res.status(404).json({ message: "Session not found" });
      }

      // Task #754 strict replay: the recorded baseline config is the source of
      // truth. The user only supplies a BYOK API key — provider, model, and
      // maxTokens are forced from session.baselineRequest. We refuse to
      // reproduce against a different provider so the side-by-side comparison
      // is a true apples-to-apples replay.
      const apiKey = (req.body?.apiKey as string | undefined)?.trim();
      if (!apiKey || apiKey.length < 8) {
        return res.status(400).json({ message: "A valid BYOK apiKey is required" });
      }

      const recordedBaseline = (session.baselineRequest as Record<string, unknown> | null) || null;
      if (!recordedBaseline) {
        return res.status(409).json({ message: "Session has no recorded baseline config — cannot reproduce." });
      }
      const recordedProvider = String(recordedBaseline.provider ?? "");
      const recordedModel = typeof recordedBaseline.model === "string" ? recordedBaseline.model : "";
      const recordedMaxTokens = typeof recordedBaseline.maxTokens === "number" ? recordedBaseline.maxTokens : 8192;
      if (recordedProvider !== "anthropic" && recordedProvider !== "gemini" && recordedProvider !== "openai") {
        return res.status(409).json({
          message: `Reproduction is supported for anthropic, gemini, and openai baselines. This session's baseline ran on '${recordedProvider}'.`,
          recordedProvider,
        });
      }
      if (!recordedModel) {
        return res.status(409).json({ message: "Recorded baseline is missing a model — cannot reproduce." });
      }
      // Task #754: refuse to "reproduce" a multimodal baseline as a text-only call.
      // We only have the recorded text from session_input audit log; replaying without
      // the original image would be a different call shape and would falsely report
      // "configsMatch=YES". Until image replay is supported, block hasImage=true.
      if (recordedBaseline.hasImage === true) {
        return res.status(409).json({
          message: "Reproduction is not supported for image-based baselines yet — replaying as text-only would not be the same call.",
          quarantineReason: "multimodal_replay_unsupported",
          recordedHasImage: true,
        });
      }

      const inputLog = (await storage.getAuditLogs(sessionId)).find(l => l.action === "session_input");
      const userInput = inputLog?.prompt || "";
      if (!userInput) {
        return res.status(409).json({ message: "Session has no recorded input — cannot reproduce baseline." });
      }
      // Caller-side prompt-hash gate: ensure the input we are about to replay
      // is byte-for-byte the one that produced the recorded baseline.
      const { createHash } = await import("crypto");
      const livePromptHash = createHash("sha256").update(userInput).digest("hex");
      if (typeof recordedBaseline.promptHash === "string" && recordedBaseline.promptHash !== livePromptHash) {
        return res.status(409).json({ message: "Recorded prompt hash no longer matches stored input — refusing to reproduce." });
      }

      const { runByokBaseline } = await import("./lib/runtime/byok-sidecar");
      const reproduction = await runByokBaseline({
        provider: recordedProvider,
        apiKey,
        userInput,
        replayConfig: {
          provider: recordedProvider,
          model: recordedModel,
          temperature: "provider_default",
          maxTokens: recordedMaxTokens,
          systemPromptHash: typeof recordedBaseline.systemPromptHash === "string" ? recordedBaseline.systemPromptHash : "",
          promptHash: typeof recordedBaseline.promptHash === "string" ? recordedBaseline.promptHash : livePromptHash,
          hasImage: !!recordedBaseline.hasImage,
          messageCount: typeof recordedBaseline.messageCount === "number" ? recordedBaseline.messageCount : 1,
        },
      });

      // Strict full-config match: every reproducibility-relevant field must
      // line up. Anything less is reported as configsMatch=false so the user
      // is never told "same config" when it isn't.
      const repro = reproduction.baselineConfig;
      const configMismatchFields: string[] = [];
      if (repro.provider !== recordedProvider) configMismatchFields.push("provider");
      if (repro.model !== recordedModel) configMismatchFields.push("model");
      if (repro.maxTokens !== recordedMaxTokens) configMismatchFields.push("maxTokens");
      if (recordedBaseline.systemPromptHash && repro.systemPromptHash !== recordedBaseline.systemPromptHash) configMismatchFields.push("systemPromptHash");
      if (recordedBaseline.promptHash && repro.promptHash !== recordedBaseline.promptHash) configMismatchFields.push("promptHash");
      if (recordedBaseline.temperature && repro.temperature !== recordedBaseline.temperature) configMismatchFields.push("temperature");
      const configsMatch = configMismatchFields.length === 0;
      const promptHashesMatch = repro.promptHash === recordedBaseline.promptHash;

      // Audit reproduction request (without the key)
      storage.createAuditLog({
        sessionId,
        action: "baseline_reproduction_run",
        details: {
          reproProvider: recordedProvider,
          reproStatus: reproduction.status,
          reproModel: repro.model,
          reproPromptHash: repro.promptHash,
          originalBaselineConfig: recordedBaseline,
          originalBaselineSourceType: session.baselineSourceType ?? null,
          configsMatch,
          configMismatchFields,
          timestamp: Date.now(),
        },
      }).catch(err => console.warn(`[BASELINE-REPRO] audit log failed for session ${sessionId}:`, (err instanceof Error ? err.message : String(err))));

      const original = {
        baselineConfig: recordedBaseline,
        baselineSourceType: session.baselineSourceType ?? null,
        standardOutput: session.standardOutput || null,
      };
      const reproduced = {
        status: reproduction.status,
        provider: reproduction.provider,
        baselineConfig: repro,
        rawText: reproduction.rawText,
        error: reproduction.error,
        createdAt: reproduction.createdAt,
      };

      return res.json({
        sessionId,
        configsMatch,
        configMismatchFields,
        promptHashesMatch,
        original,
        reproduced,
      });
    } catch (err: any) {
      console.error("[BASELINE-REPRO] Error reproducing baseline:", err);
      return res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/public/sessions/:id/certificate", async (req, res) => {
    try {
      const certIp = getClientIp(req);
      const certRl = await storage.checkAndIncrementRateLimit(`cert-dl:${certIp}`, 10, 60_000);
      if (!certRl.allowed) {
        return res.status(429).json({ message: "Too many requests. Please wait before trying again." });
      }

      const token = getSessionToken(req);
      const isAdmin = await checkAdminToken(req);
      if (!token && !isAdmin) {
        return res.status(404).json({ message: "Session not found" });
      }

      const sessionId = Number(req.params.id);
      if (isNaN(sessionId)) return res.status(400).json({ message: "Invalid session ID" });

      const session = await storage.getSession(sessionId);
      if (!session) {
        return res.status(404).json({ message: "Session not found" });
      }

      const userSession = token ? await storage.getUserSessionByToken(token) : null;
      const certOwnsSession =
        !!(session.userSessionId && userSession?.id === session.userSessionId)
        || !!(session.inviteCodeId && userSession?.inviteCodeId === session.inviteCodeId);

      if (!isAdmin && !certOwnsSession) {
        return res.status(404).json({ message: "Session not found" });
      }

      let decisionCert = await storage.getDecisionCertificateBySession(sessionId);
      if (!decisionCert && session.status === "completed") {
        const certResult = await generateDecisionCertificate(sessionId);
        decisionCert = certResult.certificate ?? undefined;
      }

      if (decisionCert) {
        const certHtml = isAdmin ? renderCertificateHtml(decisionCert) : renderCertificateHtmlPublic(decisionCert);
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        res.setHeader("Content-Disposition", `attachment; filename="decision-certificate-${sessionId}.html"`);
        return res.send(certHtml);
      }

      const baseUrl = process.env.REPLIT_DEV_DOMAIN
        ? `https://${process.env.REPLIT_DEV_DOMAIN}`
        : process.env.REPL_SLUG && process.env.REPL_OWNER
          ? `https://${process.env.REPL_SLUG}.${process.env.REPL_OWNER}.repl.co`
          : `${req.protocol || "https"}://${req.get("host") || "localhost"}`;

      const { html } = await generateProofCertificate(sessionId, baseUrl);

      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="proof-certificate-${sessionId}.html"`);
      res.send(html);
    } catch (err: any) {
      console.error("[PUBLIC] Error generating proof certificate:", err);
      const msg = (err instanceof Error ? err.message : "") || "";
      if (msg.includes("not found")) {
        return res.status(404).json({ message: "Session not found" });
      }
      if (msg.includes("only available for completed")) {
        return res.status(403).json({ message: "Certificate is only available for completed sessions" });
      }
      logApiError(req, err, "proof-certificate");
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // GET /verify/:verificationId — extracted to server/routers/verify.ts (#758)

  // ── Task #766: Public shareable verify URLs ──────────────────────────────────
  // GET /api/public/v/:verificationId — payload for the public /v/{id} page.
  // Requires session.isPublic === true and the session to be in a viewable
  // terminal state. Returns sanitized comparison + proof + baseline reproduce
  // config. Identity-bearing fields are never included.
  app.get("/api/public/v/:verificationId", async (req, res) => {
    try {
      const shareIp = getClientIp(req);
      const shareRl = await storage.checkAndIncrementRateLimit(`pub-share-v:${shareIp}`, 30, 60_000);
      if (!shareRl.allowed) {
        return res.status(429).json({ message: "Too many requests. Please wait before trying again." });
      }

      const { verificationId } = req.params;
      if (!verificationId || verificationId.length < 10 || verificationId.length > 128) {
        return res.status(400).json({ message: "Invalid verification ID" });
      }

      const matchedSession = await storage.getSessionByVerificationId(verificationId);
      const isViewable = matchedSession && (
        matchedSession.status === "completed" || matchedSession.status === "completed_with_errors"
      );
      if (!matchedSession || !isViewable) {
        return res.status(404).json({ message: "Not found" });
      }
      if (matchedSession.isPublic === false) {
        // Owner-controlled gate: do not reveal anything about private sessions.
        return res.status(404).json({ message: "Not found" });
      }

      const sessionId = matchedSession.id;
      const phaseExecutionsList = await storage.getPhaseExecutions(sessionId);
      const passedPhases = phaseExecutionsList.filter(pe => pe.status === "passed");
      const sessionPhaseRoute = matchedSession.phaseRoute || [];
      const totalRetries = phaseExecutionsList.reduce((s, p) => s + (p.retries ?? 0), 0);
      const externalConstraintRetries = phaseExecutionsList.reduce((s, p) => s + (p.externalConstraintRetries ?? 0), 0);
      const routePhaseCount = sessionPhaseRoute.length;
      const completedCount = passedPhases.length;

      const aiData = (matchedSession.adaptiveIntelligence as Record<string, unknown> | null) || {};
      // Task #1255 §4: V2-first canonical read for the public verification share.
      const finalPublicAnswerNative = getCanonicalFinalAnswer(aiData);

      const auditLogsList = await storage.getAuditLogs(sessionId);
      const inputLog = auditLogsList.find(l => l.action === "session_input");
      const userInputRaw = inputLog?.prompt || "";
      // Task #766 privacy gate: when the owner has hidden the prompt
      // (publicShowPrompt === false) we never expose it on the public payload
      // even though the session itself is publicly viewable.
      const allowPrompt = matchedSession.publicShowPrompt !== false;
      const userInput = (userInputRaw && allowPrompt)
        ? (sanitizeProtocolOutput(userInputRaw) || "").slice(0, 4000)
        : null;

      // Task #1193 — protocol-answer extraction contract for the public
      // verification-share payload. Source precedence (must match the
      // /api/public/session/:id/view route exactly so the two surfaces
      // expose the same answer for the same session):
      //   1. native `finalPublicAnswer` persisted on adaptiveIntelligence
      //   2. V2 terminal-outcome envelope `finalAnswer`
      //   3. `synthesizedOutput` passthrough (gate-approved synth body)
      //   4. legacy resolver — but with `standardOutput: null` so the
      //      legacy backfill cannot promote the raw baseline as the
      //      protocol answer (the previous regression).
      // The raw baseline (`matchedSession.standardOutput`) is exposed
      // separately on the payload as `standardOutput` for explicit
      // comparison rendering, which is wrapped in the canonical
      // unvalidated-baseline warning on the public viewer.
      const v2OnVerifyShare = isTerminalOutcomeV2Enabled();
      let protocolOutput: string | null;
      if (finalPublicAnswerNative) {
        // Task #1257 §7 — canonical accessor returned the V2/V1 body.
        protocolOutput = finalPublicAnswerNative;
      } else if (v2OnVerifyShare && hasV2TerminalOutcome(aiData)) {
        // Task #1257 §7 — V2 envelope present with null/empty finalAnswer
        // is a V2-AUTHORITATIVE withhold. Do not fall back to synth body.
        protocolOutput = null;
      } else if (v2OnVerifyShare) {
        // No V2 envelope at all → pre-V2 legacy session. Synth
        // passthrough only (per #1193 contract — never promote the
        // unvalidated baseline).
        protocolOutput = matchedSession.synthesizedOutput || null;
      } else {
        const legacyResolved = resolveFinalPublicAnswerV2({
          sessionId,
          synthesizedOutput: matchedSession.synthesizedOutput || null,
          publicDecisionOutput: typeof aiData.publicDecisionOutput === "string"
            ? (aiData.publicDecisionOutput as string)
            : null,
          // #1193 — DO NOT pass standardOutput here. The legacy resolver
          // would otherwise treat the raw baseline as a viable
          // protocol-answer source on rows whose synth never persisted,
          // re-introducing the public-share P0 this contract closes.
          standardOutput: null,
          userInput: userInputRaw.slice(0, 2000),
          routeProfile: typeof aiData.routeProfile === "string"
            ? (aiData.routeProfile as string)
            : (matchedSession.routeProfile as string | null) || null,
          isLegacyContext: true,
        });
        protocolOutput = legacyResolved.finalPublicAnswer || null;
      }
      if (protocolOutput) protocolOutput = sanitizeProtocolOutput(protocolOutput);

      let standardOutput: string | null = matchedSession.standardOutput || null;
      if (standardOutput) standardOutput = sanitizeProtocolOutput(standardOutput);

      // Proof chain — reuse the same builder as the protected session view.
      const phaseExecData = phaseExecutionsList.map(pe => ({
        phaseId: pe.phaseId,
        updatedAt: pe.updatedAt,
        status: pe.status,
        stepHash: pe.stepHash || null,
        stepHashTimestamp: pe.stepHashTimestamp || null,
        phaseInputHash: pe.phaseInputHash || null,
        phaseOutputHash: pe.phaseOutputHash || null,
        proofVersion: pe.proofVersion ?? null,
        providerUsed: pe.providerUsed || null,
      }));
      const completedPhaseNumbers = passedPhases
        .map(pe => { const m = pe.phaseId.match(/\d+/); return m ? parseInt(m[0], 10) : 0; })
        .filter(n => n > 0).sort((a, b) => a - b);
      const tier = inferTierFromPhaseCount(routePhaseCount);
      const proof = buildProof(
        sessionId,
        (matchedSession.provider || "").toUpperCase(),
        (matchedSession.status === "completed_with_errors" ? "completed" : matchedSession.status) as "running" | "completed" | "hardlocked",
        totalRetries,
        completedPhaseNumbers,
        userInputRaw,
        externalConstraintRetries,
        routePhaseCount,
        false,
        tier,
        phaseExecData,
        {
          protocolVersion: matchedSession.protocolVersion || "1.1",
          executionVersion: matchedSession.executionVersion || "governor-v1",
        },
        deriveAnswerQuality(aiData, computeIntegrityScore(
          (matchedSession.status === "completed_with_errors" ? "completed" : matchedSession.status) as "running" | "completed" | "hardlocked",
          totalRetries,
          completedCount,
          routePhaseCount,
          externalConstraintRetries,
          tier,
        )),
        (matchedSession as { publicationState?: string | null }).publicationState ?? null,
      );

      // Decision certificate hash (if available) — purely identifying, safe to expose.
      let certificateHash: string | null = null;
      try {
        const cert = await storage.getDecisionCertificateBySession(sessionId);
        if (cert?.certificateHash) certificateHash = cert.certificateHash;
      } catch { /* non-fatal */ }

      // Baseline reproduce-config — strip any provider keys; only keep
      // model, parameters, and the public input. The reproduce flow is BYOK
      // so the consumer supplies their own credentials.
      const baselineReq = (matchedSession.baselineRequest as Record<string, unknown> | null) || null;
      const reproduceBaseline: Record<string, unknown> | null = baselineReq ? {
        provider: matchedSession.provider || null,
        model: typeof baselineReq.model === "string" ? baselineReq.model : null,
        temperature: typeof baselineReq.temperature === "number" ? baselineReq.temperature : null,
        max_tokens: typeof baselineReq.max_tokens === "number" ? baselineReq.max_tokens : null,
        // Echo the public input as the baseline prompt so a consumer can paste
        // it into their own client. We never echo headers/keys, and respect
        // the publicShowPrompt gate (omitting input when prompt is private).
        input: allowPrompt ? userInput : null,
      } : null;

      // Task #972: Surface only explanations the admin has explicitly marked
      // public. Internal-only rows must never leak through this endpoint.
      let publicExplanation: { body: string; generatedAt: string | null } | null = null;
      try {
        const expl = await storage.getPublicExplanationForSession(sessionId);
        if (expl && expl.body) {
          publicExplanation = {
            body: sanitizeProtocolOutput(expl.body) || expl.body,
            generatedAt: expl.generatedAt ? new Date(expl.generatedAt).toISOString() : null,
          };
        }
      } catch (e) { /* non-fatal */ }

      const payload = {
        verificationId,
        runId: proof.runId,
        sessionId,
        status: matchedSession.status === "completed_with_errors" ? "completed" : matchedSession.status,
        provider: (matchedSession.provider || "").toUpperCase(),
        routeProfile: matchedSession.routeProfile || "full",
        createdAt: matchedSession.createdAt.toISOString(),
        userInput,
        standardOutput,
        protocolOutput,
        proof,
        certificateHash,
        reproduceBaseline,
        integrityScore: proof.integrityScore,
        validationResult: proof.validationResult,
        phasesCompleted: completedCount,
        phasesInRoute: routePhaseCount,
        publicExplanation,
      };

      const sanitized = sanitizeSessionForPublic(payload);
      // Cache for a short window so chat-app preview crawlers don't hammer us.
      res.setHeader("Cache-Control", "public, max-age=60");
      return res.json(sanitized);
    } catch (err: any) {
      console.error("[PUBLIC] /api/public/v error:", err);
      return res.status(500).json({ message: "Internal server error." });
    }
  });

  // GET /api/og/v/:verificationId.svg — generated Open Graph preview card.
  // Renders a minimal SVG with the verdict, run id, and integrity score so chat
  // apps that fetch og:image get a clean, branded preview. Privacy-gated the
  // same way as the public payload.
  app.get("/api/og/v/:verificationIdWithExt", async (req, res) => {
    try {
      const raw = req.params.verificationIdWithExt || "";
      const verificationId = raw.replace(/\.(svg)$/i, "");
      if (!verificationId || verificationId.length < 10 || verificationId.length > 128) {
        return res.status(404).send("");
      }
      const sess = await storage.getSessionByVerificationId(verificationId);
      const isViewable = !!sess && (sess.status === "completed" || sess.status === "completed_with_errors");
      if (!sess || !isViewable || sess.isPublic === false) {
        // Fall through to a generic neutral card so previews still render but
        // do not leak that the session exists.
        const generic = renderOgCardSvg({
          verdict: "RESONANCE",
          subtitle: "Verified protocol run",
          score: null,
          runId: null,
        });
        res.setHeader("Content-Type", "image/svg+xml; charset=utf-8");
        res.setHeader("Cache-Control", "public, max-age=300");
        return res.status(200).send(generic);
      }

      const aiData = (sess.adaptiveIntelligence as Record<string, unknown> | null) || {};
      const verdict = (typeof aiData.certificationStatusLabel === "string" && aiData.certificationStatusLabel)
        || (typeof aiData.deliveryState === "string" && aiData.deliveryState)
        || sess.status;
      const integrity = typeof aiData.integrityScore === "number" ? (aiData.integrityScore as number) : null;
      const runId = `RUN-${String(sess.id).padStart(5, "0")}`;
      const subtitle = (sess.provider || "").toUpperCase() + " · " + (sess.routeProfile || "full");

      const svg = renderOgCardSvg({ verdict: String(verdict), subtitle, score: integrity, runId });
      res.setHeader("Content-Type", "image/svg+xml; charset=utf-8");
      res.setHeader("Cache-Control", "public, max-age=300");
      return res.status(200).send(svg);
    } catch (err: any) {
      console.error("[PUBLIC] og card error:", err);
      return res.status(500).send("");
    }
  });

  // PATCH /api/public/sessions/:id/visibility — owner toggles per-session isPublic.
  app.patch("/api/public/sessions/:id/visibility", async (req, res) => {
    try {
      const sessionId = Number(req.params.id);
      if (!Number.isFinite(sessionId)) return res.status(400).json({ message: "Invalid session id" });

      const { isPublic, publicShowPrompt } = req.body || {};
      // Either field may be omitted; at least one must be a boolean.
      if (typeof isPublic !== "boolean" && typeof publicShowPrompt !== "boolean") {
        return res.status(400).json({ message: "isPublic or publicShowPrompt must be a boolean" });
      }

      const session = await storage.getSession(sessionId);
      if (!session) return res.status(404).json({ message: "Session not found" });

      const token = getSessionToken(req);
      const isAdminAcct = await checkAdminToken(req);
      const authAccount = !isAdminAcct ? await getAuthenticatedAccount(req) : null;
      const userSession = token ? await storage.getUserSessionByToken(token) : null;
      const ownsViaUserSession = !!(session.userSessionId && userSession?.id === session.userSessionId);
      const ownsViaInviteCode = !!(session.inviteCodeId && userSession?.inviteCodeId === session.inviteCodeId);
      const ownsViaAccount = !!(authAccount && session.accountId && session.accountId === authAccount.id);
      const allowed = isAdminAcct || ownsViaUserSession || ownsViaInviteCode || ownsViaAccount;
      if (!allowed) return res.status(404).json({ message: "Session not found" });

      if (typeof isPublic === "boolean") await storage.setSessionIsPublic(sessionId, isPublic);
      if (typeof publicShowPrompt === "boolean") await storage.setSessionPublicShowPrompt(sessionId, publicShowPrompt);
      await storage.createAuditLog({
        sessionId,
        action: "session_visibility_changed",
        details: {
          isPublic: typeof isPublic === "boolean" ? isPublic : undefined,
          publicShowPrompt: typeof publicShowPrompt === "boolean" ? publicShowPrompt : undefined,
          changedBy: isAdminAcct ? "admin" : authAccount?.id ? "account" : "user_session",
          at: Date.now(),
        },
      }).catch(() => { /* non-fatal */ });
      const updated = await storage.getSession(sessionId);
      return res.json({
        sessionId,
        isPublic: updated?.isPublic ?? null,
        publicShowPrompt: updated?.publicShowPrompt ?? null,
      });
    } catch (err: any) {
      console.error("[PUBLIC] visibility toggle error:", err);
      return res.status(500).json({ message: "Internal server error." });
    }
  });

  // GET/PATCH /api/public/account/visibility — account-wide default for new sessions.
  app.get("/api/public/account/visibility", async (req, res) => {
    try {
      const account = await getAuthenticatedAccount(req);
      if (!account) return res.status(401).json({ message: "Authentication required" });
      const defaultSessionPublic = await storage.getAccountDefaultSessionPublic(account.id);
      return res.json({ defaultSessionPublic });
    } catch (err: any) {
      console.error("[PUBLIC] account visibility get error:", err);
      return res.status(500).json({ message: "Internal server error." });
    }
  });

  app.patch("/api/public/account/visibility", async (req, res) => {
    try {
      const account = await getAuthenticatedAccount(req);
      if (!account) return res.status(401).json({ message: "Authentication required" });
      const { defaultSessionPublic } = req.body || {};
      if (typeof defaultSessionPublic !== "boolean") {
        return res.status(400).json({ message: "defaultSessionPublic must be a boolean" });
      }
      await storage.setAccountDefaultSessionPublic(account.id, defaultSessionPublic);
      return res.json({ defaultSessionPublic });
    } catch (err: any) {
      console.error("[PUBLIC] account visibility patch error:", err);
      return res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/certificates/verify/:certificateHash", async (req, res) => {
    try {
      const vIp = getClientIp(req);
      const vRl = await storage.checkAndIncrementRateLimit(`cert-verify:${vIp}`, 20, 60_000);
      if (!vRl.allowed) {
        return res.status(429).json({ message: "Too many requests. Please wait before trying again." });
      }

      const { certificateHash } = req.params;
      if (!certificateHash || certificateHash.length !== 64) {
        return res.status(400).json({ message: "Invalid certificate hash" });
      }

      const cert = await storage.getDecisionCertificateByHash(certificateHash);
      if (!cert) {
        return res.json({ verified: false, message: "Certificate not found" });
      }

      const integrityValid = verifyCertificateIntegrity(cert);

      // Task #816: surface the typed PublicResponse alongside the verify
      // payload so the verify page can render the new card without a
      // second authenticated round-trip. Returns null when
      // PUBLIC_RESPONSE_V2 is OFF — the legacy narration block remains
      // the source of truth in that case.
      let certVerifyPublicResponse: import("@shared/canonical-types").PublicResponse | null = null;
      try {
        const { buildPublicResponseForSession } = await import("./lib/runtime/output/public-response-for-session");
        certVerifyPublicResponse = await buildPublicResponseForSession(cert.sessionId);
      } catch (e) {
        console.warn(`[CERT-VERIFY] PublicResponse assembly failed for session ${cert.sessionId}:`, e);
      }

      return res.json({
        verified: integrityValid,
        sessionId: cert.sessionId,
        certificateHash: cert.certificateHash,
        generatedAt: new Date(cert.generatedAt).toISOString(),
        integrityStatus: integrityValid ? "INTACT" : "TAMPERED",
        narration: (cert.publicNarration as unknown[]) ?? [],
        publicResponse: certVerifyPublicResponse,
      });
    } catch (err: any) {
      console.error("[CERT-VERIFY] Error:", err);
      return res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/certificates/:sessionId", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const sessionId = Number(req.params.sessionId);
      if (isNaN(sessionId)) return res.status(400).json({ message: "Invalid session ID" });

      let cert = await storage.getDecisionCertificateBySession(sessionId);
      if (!cert) {
        const certResult = await generateDecisionCertificate(sessionId);
        cert = certResult.certificate ?? undefined;
      }
      if (!cert) {
        return res.status(404).json({ message: "No certificate available for this session" });
      }

      const integrityValid = verifyCertificateIntegrity(cert);

      // Task #816: surface the typed PublicResponse on the certificate JSON
      // so admin tooling and downstream renderers see the new path output
      // without re-issuing a second request. Null when the flag is OFF.
      let certPublicResponse: import("@shared/canonical-types").PublicResponse | null = null;
      try {
        const { buildPublicResponseForSession } = await import("./lib/runtime/output/public-response-for-session");
        certPublicResponse = await buildPublicResponseForSession(sessionId);
      } catch (e) {
        console.warn(`[CERT-JSON] PublicResponse assembly failed for session ${sessionId}:`, e);
      }

      return res.json({ ...cert, integrityValid, publicResponse: certPublicResponse });
    } catch (err: any) {
      console.error("[CERT-JSON] Error:", err);
      return res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/certificates/:sessionId/html", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const sessionId = Number(req.params.sessionId);
      if (isNaN(sessionId)) return res.status(400).json({ message: "Invalid session ID" });

      let cert = await storage.getDecisionCertificateBySession(sessionId);
      if (!cert) {
        const certResult = await generateDecisionCertificate(sessionId);
        cert = certResult.certificate ?? undefined;
      }
      if (!cert) {
        return res.status(404).json({ message: "No certificate available for this session" });
      }

      const certHtml = renderCertificateHtml(cert);
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      return res.send(certHtml);
    } catch (err: any) {
      console.error("[CERT-HTML] Error:", err);
      return res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/admin/certificates", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const limit = Math.min(Number(req.query.limit) || 50, 200);
      const offset = Number(req.query.offset) || 0;
      const search = (req.query.search as string || "").trim();
      const sort = (req.query.sort as string) === "oldest" ? "oldest" : "newest";

      let certs = await storage.listDecisionCertificates(limit + 50, offset);

      if (sort === "oldest") {
        certs = certs.reverse();
      }

      const enriched = await Promise.all(certs.map(async (cert) => {
        let questionSummary = "";
        try {
          const logs = await storage.getAuditLogs(cert.sessionId);
          const inputLog = logs.find(l => l.action === "session_input");
          const rawInput = inputLog?.prompt || "";
          questionSummary = rawInput.length > 120 ? rawInput.slice(0, 120) + "..." : rawInput;
        } catch (e) { console.warn("[routes] Certificate question summary lookup failed:", e); }
        return {
          id: cert.id,
          sessionId: cert.sessionId,
          certificateHash: cert.certificateHash,
          questionSummary,
          generatedAt: new Date(cert.generatedAt).toISOString(),
          integrityValid: verifyCertificateIntegrity(cert),
        };
      }));

      let filtered = enriched;
      if (search) {
        const lowerSearch = search.toLowerCase();
        filtered = enriched.filter(c =>
          String(c.sessionId).includes(search) ||
          c.certificateHash.includes(search) ||
          c.questionSummary.toLowerCase().includes(lowerSearch)
        );
      }

      const page = filtered.slice(0, limit);

      return res.json({ certificates: page, count: page.length, total: filtered.length, limit, offset });
    } catch (err: any) {
      console.error("[ADMIN-CERTS] Error:", err);
      return res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/public/session/:id/synthesized-report", async (req, res) => {
    try {
      const viewIp = getClientIp(req);
      const viewRl = await storage.checkAndIncrementRateLimit(`synth-view:${viewIp}`, 15, 60_000);
      if (!viewRl.allowed) {
        return res.status(429).json({ message: "Too many requests." });
      }

      const token = getSessionToken(req);
      const isAdmin = await checkAdminToken(req);
      if (!token && !isAdmin) {
        return res.status(404).json({ message: "Session not found" });
      }

      const sessionId = Number(req.params.id);
      const session = await storage.getSession(sessionId);
      if (!session) {
        return res.status(404).json({ message: "Session not found" });
      }

      const userSession = token ? await storage.getUserSessionByToken(token) : null;
      const synthOwnsSession =
        !!(session.userSessionId && userSession?.id === session.userSessionId)
        || !!(session.inviteCodeId && userSession?.inviteCodeId === session.inviteCodeId);
      if (!isAdmin && !synthOwnsSession) {
        return res.status(404).json({ message: "Session not found" });
      }

      if (session.status !== "completed" && session.status !== "hardlocked" && session.status !== "hardlocked_reviewable" && session.status !== "knowledge_gap") {
        return res.status(403).json({ message: "Session is still in progress" });
      }

      const [logs, executions, protocol, bundleRecord, symbolExtractionRows, execSummary] = await Promise.all([
        storage.getAuditLogs(sessionId),
        storage.getPhaseExecutions(sessionId),
        storage.getProtocols().then(p => p[0]),
        storage.getOutputBundleBySession(sessionId),
        storage.getSymbolExtractionsBySession(sessionId),
        storage.getExecutiveSummary(sessionId),
      ]);

      const inputLog = logs.find(l => l.action === "session_input");
      const userInput = inputLog?.prompt ?? null;
      const firstLogTime = logs.length > 0 ? Math.min(...logs.map(l => new Date(l.createdAt).getTime())) : null;
      const lastLogTime = logs.length > 0 ? Math.max(...logs.map(l => new Date(l.createdAt).getTime())) : null;
      const runtimeDurationMs = firstLogTime && lastLogTime ? lastLogTime - firstLogTime : null;

      const { buildStructuredReport } = await import("./lib/full-report-generator");
      const reportInput = {
        session,
        protocolName: protocol?.name ?? "Unknown",
        protocolVersion: protocol?.version ?? "unknown",
        auditLogs: logs,
        phaseExecutions: executions,
        outputBundle: (bundleRecord?.bundle as OutputBundle) ?? null,
        symbolExtractions: symbolExtractionRows,
        executiveSummary: execSummary ?? null,
        userInput,
        runtimeDurationMs,
      };

      const structured = buildStructuredReport(reportInput);

      const sections: Array<{ title: string; content: string }> = [];

      if (session.synthesizedOutput) {
        const synthText = session.synthesizedOutput;
        const synthSections = synthText.split(/^## /m).filter((s: string) => s.trim());
        for (const sec of synthSections) {
          const nlIdx = sec.indexOf("\n");
          const title = nlIdx >= 0 ? sec.slice(0, nlIdx).trim() : sec.trim();
          const content = nlIdx >= 0 ? sec.slice(nlIdx + 1).trim() : "";
          if (title && content) {
            sections.push({ title, content });
          }
        }
      } else {
        if (structured.executiveSummary) {
          const es = structured.executiveSummary;
          let content = es.summaryText || "";
          if (es.keyFindings?.length) {
            content += "\n\n" + es.keyFindings.map((f: string) => `• ${f}`).join("\n");
          }
          sections.push({ title: "Final Conclusion", content });
        }

        const corePhases = structured.phases.filter(p => p.output && p.status === "passed");
        const observationPhases = corePhases.filter(p => ["phase_1", "phase_2", "phase_3", "psych_1", "psych_2", "psych_3"].includes(p.phaseId));
        const integrityPhases = corePhases.filter(p => ["phase_19", "phase_20", "phase_21", "phase_22"].includes(p.phaseId));
        const residualPhases = corePhases.filter(p => ["phase_23"].includes(p.phaseId));
        const analyticalPhases = corePhases.filter(p =>
          !observationPhases.includes(p) && !integrityPhases.includes(p) && !residualPhases.includes(p) && p.phaseId !== "phase_24"
        );

        if (observationPhases.length > 0) {
          const combined = observationPhases.map(p => {
            const lines = (p.output || "").split("\n").filter(l => l.trim().length > 10).slice(0, 8);
            return lines.join("\n");
          }).join("\n\n");
          if (combined.trim()) sections.push({ title: "Core Findings", content: combined });
        }

        if (analyticalPhases.length > 0) {
          const combined = analyticalPhases.map(p => {
            const lines = (p.output || "").split("\n").filter(l => l.trim().length > 10).slice(0, 6);
            return lines.join("\n");
          }).join("\n\n");
          if (combined.trim()) sections.push({ title: "Key Supporting Reasoning", content: combined });
        }

        if (integrityPhases.length > 0) {
          const combined = integrityPhases.map(p => {
            const lines = (p.output || "").split("\n").filter(l => l.trim().length > 10).slice(0, 6);
            return lines.join("\n");
          }).join("\n\n");
          if (combined.trim()) sections.push({ title: "Contradictions & Integrity Findings", content: combined });
        }

        if (residualPhases.length > 0) {
          const combined = residualPhases.map(p => {
            const lines = (p.output || "").split("\n").filter(l => l.trim().length > 10).slice(0, 6);
            return lines.join("\n");
          }).join("\n\n");
          if (combined.trim()) sections.push({ title: "Residual Uncertainty", content: combined });
        }

        const finalPhase = corePhases.find(p => p.phaseId === "phase_24" || p.phaseId === "psych_10");
        if (finalPhase?.output) {
          const lines = (finalPhase.output).split("\n").filter(l => l.trim().length > 10).slice(0, 10);
          if (lines.length > 0) sections.push({ title: "Final Determination", content: lines.join("\n") });
        }

        if (structured.executiveSummary?.recommendations?.length) {
          sections.push({
            title: "Recommendations",
            content: structured.executiveSummary.recommendations.map((r: string) => `• ${r}`).join("\n"),
          });
        }
      }

      const phaseCount = structured.header.phaseCount;
      const routeProfile = structured.header.routeProfile;
      const runtimeDuration = structured.header.runtimeDuration;

      const reportResponse = {
        sections,
        metadata: {
          phaseCount,
          routeProfile,
          runtimeDuration,
          status: structured.header.status,
          executionMode: structured.header.executionMode,
          riskLevel: structured.executiveSummary?.riskLevel ?? null,
        },
      };
      res.json(isAdmin ? reportResponse : serializeReportForPublic(reportResponse));
    } catch (err: any) {
      console.error("[PUBLIC] Synthesized report error:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/public/session/:id/objective-scores", async (req, res) => {
    try {
      const viewIp = getClientIp(req);
      const viewRl = await storage.checkAndIncrementRateLimit(`pub-scores:${viewIp}`, 10, 60_000);
      if (!viewRl.allowed) {
        return res.status(429).json({ message: "Too many requests." });
      }

      const token = getSessionToken(req);
      const isAdmin = await checkAdminToken(req);
      if (!token && !isAdmin) {
        return res.status(404).json({ message: "Session not found" });
      }

      const sessionId = Number(req.params.id);
      if (isNaN(sessionId)) return res.status(400).json({ message: "Invalid session ID" });

      const session = await storage.getSession(sessionId);
      if (!session) return res.status(404).json({ message: "Session not found" });

      const userSession = token ? await storage.getUserSessionByToken(token) : null;
      const scoresOwnsSession =
        !!(session.userSessionId && userSession?.id === session.userSessionId)
        || !!(session.inviteCodeId && userSession?.inviteCodeId === session.inviteCodeId);
      if (!isAdmin && !scoresOwnsSession) {
        return res.status(404).json({ message: "Session not found" });
      }

      if (session.status !== "completed") {
        return res.status(400).json({ message: "Session must be completed for scoring" });
      }

      // Canonical scoring source: publicDecisionOutput for both admin and non-admin on this endpoint.
      // Admin raw-phase-log scoring is available only via the ?internal=true flag on
      // /api/sessions/:id/objective-scores. This endpoint always measures user-visible output.
      if (session.objectiveScores) {
        const cached = session.objectiveScores;
        if (cached.verdict && cached.baseline?.outcome && cached.protocol?.outcome && cached.decisiveFactors && cached.scoringSource !== "internal") {
          return res.json(isAdmin ? cached : serializeObjectiveScoresForPublic(cached));
        }
      }

      const logs = await storage.getAuditLogs(sessionId);
      const inputLog = logs.find(l => l.action === "session_input");
      const input = inputLog?.prompt || "";
      const pubScoringAiData = (session.adaptiveIntelligence as Record<string, any>) || {};
      const pubScoringHasPublicDecision = !!(pubScoringAiData.publicDecisionOutput && typeof pubScoringAiData.publicDecisionOutput === "string" && pubScoringAiData.publicDecisionOutput.length > 30);
      let protocolOutput: string;
      if (pubScoringHasPublicDecision) {
        // Both admin and non-admin use the same canonical product-truth source.
        protocolOutput = pubScoringAiData.publicDecisionOutput;
      } else {
        // Non-decision session: first phase_passed log output for both.
        const passedLogs = logs.filter(l => l.action === "phase_passed" && l.output);
        protocolOutput = passedLogs[0]?.output || "";
      }
      const standardOutput = session.standardOutput || sessionStore.get(sessionId)?.output || "";

      if (!protocolOutput || !standardOutput) {
        return res.status(400).json({ message: "Both outputs required for scoring" });
      }

      const scores = await computeObjectiveScores(input, standardOutput, protocolOutput);
      const taggedPubScores = { ...scores, scoringSource: "product" as const };
      await storage.updateSessionObjectiveScores(sessionId, taggedPubScores);
      res.json(isAdmin ? taggedPubScores : serializeObjectiveScoresForPublic(taggedPubScores));
    } catch (err: any) {
      console.error("[PUBLIC] Error computing public objective scores:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.post("/api/public/session/:id/ai-summary", async (req, res) => {
    try {
      const viewIp = getClientIp(req);
      const viewRl = await storage.checkAndIncrementRateLimit(`pub-summary:${viewIp}`, 5, 60_000);
      if (!viewRl.allowed) {
        return res.status(429).json({ message: "Too many requests." });
      }

      const token = getSessionToken(req);
      const isAdmin = await checkAdminToken(req);
      if (!token && !isAdmin) {
        return res.status(404).json({ message: "Session not found" });
      }

      const sessionId = Number(req.params.id);
      if (isNaN(sessionId)) return res.status(404).json({ message: "Session not found" });

      const session = await storage.getSession(sessionId);
      if (!session) return res.status(404).json({ message: "Session not found" });

      const userSession = token ? await storage.getUserSessionByToken(token) : null;
      const pubSummaryOwnsSession =
        !!(session.userSessionId && userSession?.id === session.userSessionId)
        || !!(session.inviteCodeId && userSession?.inviteCodeId === session.inviteCodeId);
      if (!isAdmin && !pubSummaryOwnsSession) {
        return res.status(404).json({ message: "Session not found" });
      }

      if (session.status !== "completed" && session.status !== "hardlocked" && session.status !== "hardlocked_reviewable" && session.status !== "knowledge_gap") {
        return res.status(400).json({ message: "Session not yet complete" });
      }

      const cached = sessionStore.get(sessionId);
      const standardOutput = cached?.output || session.standardOutput || "";
      const logs = await storage.getAuditLogs(sessionId);
      const pubSummaryAiData = (session.adaptiveIntelligence as Record<string, any>) || {};
      const pubSummaryHasPublicDecision = !!(pubSummaryAiData.publicDecisionOutput && typeof pubSummaryAiData.publicDecisionOutput === "string" && pubSummaryAiData.publicDecisionOutput.length > 30);
      let protocolOutput: string;
      if (!isAdmin && pubSummaryHasPublicDecision) {
        protocolOutput = pubSummaryAiData.publicDecisionOutput.slice(0, 8000);
      } else if (!isAdmin) {
        protocolOutput = "";
      } else {
        const passedLogs = logs.filter(l => l.action === "phase_passed" && l.output);
        const lastPassedLog = passedLogs[0];
        protocolOutput = lastPassedLog?.output?.slice(0, 8000) || "";
      }
      const inputLog = logs.find(l => l.action === "session_input");
      const userInput = inputLog?.prompt?.slice(0, 2000) || "";

      const summaryResult = await callModel({
        provider: "openai",
        model: "gpt-4o-mini",
        maxTokens: 2000,
        messages: [
          { role: "system", content: `You are a balanced content analysis summarizer. Given the user's original input, a standard AI response, and a protocol-validated response, produce a fair, structured comparison. Return ONLY valid JSON with this exact structure:
{
  "standard": {
    "pros": ["strength 1", "strength 2", ...],
    "cons": ["weakness 1", "weakness 2", ...],
    "score": <number 1-10>
  },
  "protocol": {
    "pros": ["strength 1", "strength 2", ...],
    "cons": ["weakness 1", "weakness 2", ...],
    "score": <number 1-10>
  },
  "verdict": "A brief sentence explaining the overall comparison and trade-offs."
}
Rules:
- Each pros/cons array should have 2-4 items
- Be genuinely balanced. Both responses have real strengths and weaknesses
- Scores should reflect actual quality, not always favor one side
- Focus on content quality, accuracy, depth, clarity, and practical utility
- Do not mention internal systems, protocols, phases, or technical architecture
- No markdown, no explanation, just the JSON object` },
          { role: "user", content: `ORIGINAL INPUT:\n${userInput}\n\nSTANDARD RESPONSE (excerpt):\n${standardOutput.slice(0, 4000)}\n\nPROTOCOL-VALIDATED RESPONSE (excerpt):\n${protocolOutput.slice(0, 4000)}\n\nProduce a balanced structured comparison of these outputs.` },
        ],
      });

      let analysis;
      try {
        const rawOutput = typeof summaryResult.output === "string" ? summaryResult.output : "";
        analysis = JSON.parse(rawOutput.replace(/```json\n?|```/g, "").trim());
      } catch (e) {
        console.warn("[routes] Analysis JSON parse failed:", e);
        analysis = null;
      }

      if (analysis && analysis.standard && analysis.protocol && analysis.verdict) {
        const pubSummaryResponse = { structured: true, analysis, sessionId };
        res.json(isAdmin ? pubSummaryResponse : serializeAiSummaryForPublic(pubSummaryResponse));
      } else {
        const summary = typeof summaryResult.output === "string" ? summaryResult.output : "";
        const pubSummaryResponse = { summary, sessionId };
        res.json(isAdmin ? pubSummaryResponse : serializeAiSummaryForPublic(pubSummaryResponse));
      }
    } catch (err: any) {
      console.error("[PUBLIC] Error generating public AI summary:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/public/session/:id/proof-payload", async (req, res) => {
    try {
      const viewIp = getClientIp(req);
      const viewRl = await storage.checkAndIncrementRateLimit(`pub-proof:${viewIp}`, 15, 60_000);
      if (!viewRl.allowed) {
        return res.status(429).json({ message: "Too many requests." });
      }

      const sessionId = Number(req.params.id);
      if (isNaN(sessionId)) return res.status(400).json({ message: "Invalid session ID" });

      const session = await storage.getSession(sessionId);
      if (!session) return res.status(404).json({ message: "Session not found" });

      if (session.status !== "completed" && session.status !== "hardlocked" && session.status !== "hardlocked_reviewable" && session.status !== "knowledge_gap") {
        return res.status(403).json({ message: "Session is still in progress" });
      }

      const phaseExecutions = await storage.getPhaseExecutions(sessionId);
      const passedPhases = phaseExecutions.filter(pe => pe.status === "passed");
      const totalRetries = phaseExecutions.reduce((sum, pe) => sum + pe.retries, 0);
      const totalExternalConstraintRetries = phaseExecutions.reduce((sum, pe) => sum + (pe.externalConstraintRetries ?? 0), 0);
      const completedPhases = passedPhases
        .map(pe => { const m = pe.phaseId.match(/\d+/); return m ? parseInt(m[0]) : 0; })
        .filter(n => n > 0).sort((a, b) => a - b);

      const logs = await storage.getAuditLogs(sessionId);
      const storedInput = logs.find(l => l.action === "session_input")?.prompt || "";
      const scLog = logs.find(l => l.action === "self_correction");
      const scDetails = scLog?.details as SelfCorrectionAuditDetails | undefined;
      const wasAutoCorrected = scDetails?.auto_corrected === true;

      const sessionPhaseRoute = session.phaseRoute || ALL_PHASE_IDS;
      const routePhaseCount = sessionPhaseRoute.length;

      const routeSelectionLog = logs.find(l => l.action === "route_selection");
      const routeSelectionDetails = routeSelectionLog?.details as Record<string, unknown> | null;
      const tier: ComplexityTier = (routeSelectionDetails?.complexityTier as ComplexityTier) || inferTierFromPhaseCount(routePhaseCount);

      const normalizedStatus = (session.status === "hardlocked_reviewable" ? "hardlocked" : session.status) as "completed" | "hardlocked";
      const proofIntegrityScore = computeIntegrityScore(normalizedStatus, totalRetries, completedPhases.length, routePhaseCount, totalExternalConstraintRetries, tier);
      const proofPayloadAI = (session.adaptiveIntelligence as Record<string, unknown>) || null;
      const proofPayloadQuality = deriveAnswerQuality(proofPayloadAI, proofIntegrityScore);
      const proof = buildProof(sessionId, session.provider, normalizedStatus, totalRetries, completedPhases, storedInput, totalExternalConstraintRetries, routePhaseCount, wasAutoCorrected, tier, phaseExecutions, undefined, proofPayloadQuality, (session as { publicationState?: string | null }).publicationState ?? null);

      const { inputHash, executionHash, provider: _p, ...safeProof } = proof;

      res.json(serializeProofPayloadForPublic({
        sessionId,
        status: session.status,
        proof: safeProof,
      }));
    } catch (err: any) {
      console.error("[PUBLIC] Error fetching proof payload:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/admin/sessions/:id/synthesized-report", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const sessionId = Number(req.params.id);
      const session = await storage.getSession(sessionId);
      if (!session) return res.status(404).json({ message: "Session not found" });

      const [logs, executions, protocol, bundleRecord, symbolExtractionRows, execSummary] = await Promise.all([
        storage.getAuditLogs(sessionId),
        storage.getPhaseExecutions(sessionId),
        storage.getProtocols().then(p => p[0]),
        storage.getOutputBundleBySession(sessionId),
        storage.getSymbolExtractionsBySession(sessionId),
        storage.getExecutiveSummary(sessionId),
      ]);

      const inputLog = logs.find(l => l.action === "session_input");
      const userInput = inputLog?.prompt ?? null;
      const firstLogTime = logs.length > 0 ? Math.min(...logs.map(l => new Date(l.createdAt).getTime())) : null;
      const lastLogTime = logs.length > 0 ? Math.max(...logs.map(l => new Date(l.createdAt).getTime())) : null;
      const runtimeDurationMs = firstLogTime && lastLogTime ? lastLogTime - firstLogTime : null;

      const { buildStructuredReport } = await import("./lib/full-report-generator");
      const reportInput = {
        session,
        protocolName: protocol?.name ?? "Unknown",
        protocolVersion: protocol?.version ?? "unknown",
        auditLogs: logs,
        phaseExecutions: executions,
        outputBundle: (bundleRecord?.bundle as OutputBundle) ?? null,
        symbolExtractions: symbolExtractionRows,
        executiveSummary: execSummary ?? null,
        userInput,
        runtimeDurationMs,
      };

      const structured = buildStructuredReport(reportInput);

      const sections: Array<{ title: string; content: string }> = [];

      if (session.synthesizedOutput) {
        const synthText = session.synthesizedOutput;
        const synthSections = synthText.split(/^## /m).filter((s: string) => s.trim());
        for (const sec of synthSections) {
          const nlIdx = sec.indexOf("\n");
          const title = nlIdx >= 0 ? sec.slice(0, nlIdx).trim() : sec.trim();
          const content = nlIdx >= 0 ? sec.slice(nlIdx + 1).trim() : "";
          if (title && content) {
            sections.push({ title, content });
          }
        }
      } else {
        if (structured.executiveSummary) {
          const es = structured.executiveSummary;
          let content = es.summaryText || "";
          if (es.keyFindings?.length) {
            content += "\n\n" + es.keyFindings.map((f: string) => `• ${f}`).join("\n");
          }
          sections.push({ title: "Final Conclusion", content });
        }

        const corePhases = structured.phases.filter(p => p.output && p.status === "passed");
        const observationPhases = corePhases.filter(p => ["phase_1", "phase_2", "phase_3", "psych_1", "psych_2", "psych_3"].includes(p.phaseId));
        const integrityPhases = corePhases.filter(p => ["phase_19", "phase_20", "phase_21", "phase_22"].includes(p.phaseId));
        const residualPhases = corePhases.filter(p => ["phase_23"].includes(p.phaseId));
        const analyticalPhases = corePhases.filter(p =>
          !observationPhases.includes(p) && !integrityPhases.includes(p) && !residualPhases.includes(p) && p.phaseId !== "phase_24"
        );

        if (observationPhases.length > 0) {
          const combined = observationPhases.map(p => {
            const lines = (p.output || "").split("\n").filter(l => l.trim().length > 10).slice(0, 8);
            return lines.join("\n");
          }).join("\n\n");
          if (combined.trim()) sections.push({ title: "Core Findings", content: combined });
        }

        if (analyticalPhases.length > 0) {
          const combined = analyticalPhases.map(p => {
            const lines = (p.output || "").split("\n").filter(l => l.trim().length > 10).slice(0, 6);
            return lines.join("\n");
          }).join("\n\n");
          if (combined.trim()) sections.push({ title: "Key Supporting Reasoning", content: combined });
        }

        if (integrityPhases.length > 0) {
          const combined = integrityPhases.map(p => {
            const lines = (p.output || "").split("\n").filter(l => l.trim().length > 10).slice(0, 6);
            return lines.join("\n");
          }).join("\n\n");
          if (combined.trim()) sections.push({ title: "Contradictions & Integrity Findings", content: combined });
        }

        if (residualPhases.length > 0) {
          const combined = residualPhases.map(p => {
            const lines = (p.output || "").split("\n").filter(l => l.trim().length > 10).slice(0, 6);
            return lines.join("\n");
          }).join("\n\n");
          if (combined.trim()) sections.push({ title: "Residual Uncertainty", content: combined });
        }

        const finalPhase = corePhases.find(p => p.phaseId === "phase_24" || p.phaseId === "psych_10");
        if (finalPhase?.output) {
          const lines = (finalPhase.output).split("\n").filter(l => l.trim().length > 10).slice(0, 10);
          if (lines.length > 0) sections.push({ title: "Final Determination", content: lines.join("\n") });
        }

        if (structured.executiveSummary?.recommendations?.length) {
          sections.push({
            title: "Recommendations",
            content: structured.executiveSummary.recommendations.map((r: string) => `• ${r}`).join("\n"),
          });
        }
      }

      res.json({
        sections,
        metadata: {
          phaseCount: structured.header.phaseCount,
          routeProfile: structured.header.routeProfile,
          runtimeDuration: structured.header.runtimeDuration,
          status: structured.header.status,
          executionMode: structured.header.executionMode,
          riskLevel: structured.executiveSummary?.riskLevel ?? null,
        },
      });
    } catch (err: any) {
      console.error("[ADMIN] Synthesized report error:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.patch("/api/public/display-mode-preference", async (req, res) => {
    try {
      const token = getSessionToken(req);
      if (!token) return res.status(401).json({ message: "Session token required" });

      const userSession = await storage.getUserSessionByToken(token);
      if (!userSession) return res.status(401).json({ message: "Invalid session token" });

      const { displayMode } = req.body;
      if (!displayMode || !isValidDisplayMode(displayMode)) {
        return res.status(400).json({ message: "Invalid display mode. Must be one of: QUICK, STANDARD, DEEP" });
      }


      await storage.updateUserSessionDisplayModePreference(userSession.id, displayMode);
      res.json({ success: true, displayMode });
    } catch (err: any) {
      console.error("[PUBLIC] Error updating display mode:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // ── Patent Panel API ──────────────────────────────────────────────────────
  // GET    /api/admin/patent/files         — list key patent files with metadata
  // GET    /api/admin/patent/change-logs   — list all change log entries
  // POST   /api/admin/patent/change-logs   — create a change log entry
  // PATCH  /api/admin/patent/change-logs/:id — update (mark reviewed, etc.)
  // DELETE /api/admin/patent/change-logs/:id — delete an entry

  app.get("/api/admin/patent/files", requireAdminToken, async (_req, res) => {
    try {
      const fsModule = await import("fs");
      const pathModule = await import("path");

      const PATENT_FILES = [
        // ── Filed non-provisional application (19/675,458 — filed May 12, 2026) ──
        { path: "patent/non_provisional/NONPROVISIONAL_SPEC.docx",   label: "Non-Provisional Specification",  category: "Application", desc: "Filed utility application 19/675,458 — full technical specification" },
        { path: "patent/non_provisional/DRAWINGS_ALL_FIGS.pdf",       label: "All Figures (FIG. 1–22)",        category: "Application", desc: "System architecture, phase pipeline, CSE, hardlock state machine, proof chain" },
        { path: "patent/non_provisional/INVENTOR_DECLARATION.pdf",    label: "Inventor Declaration",           category: "Application", desc: "Signed PTO/AIA/08 — Russell DiLillo, sole inventor" },
        { path: "patent/non_provisional/MICRO_ENTITY_CERT.pdf",       label: "Micro-Entity Certification",     category: "Application", desc: "Signed PTO/SB/15A — micro-entity fee basis" },
        // ── Provisional application (priority basis for 19/675,458) ──
        { path: "patent/new_provisional/PROVISIONAL_SPEC_v2.md",      label: "Provisional Spec (Priority)",    category: "Provisional", desc: "Priority provisional — incorporated by reference in 19/675,458" },
        { path: "patent/new_provisional/PROVISIONAL_SPEC_v2.pdf",     label: "Provisional Spec PDF",           category: "Provisional", desc: "Print version of priority provisional" },
        // ── Claims & specification source ──
        { path: "patent/claims/01_independent_claims.md",             label: "Independent Claims",             category: "Claims",      desc: "Primary independent claims" },
        { path: "patent/specification/specification.md",               label: "Specification Source",           category: "Claims",      desc: "Full detailed description" },
        { path: "patent/continuation/CLAIMS.md",                       label: "Continuation Claims",            category: "Claims",      desc: "Continuation application claims" },
        // ── Reference ──
        { path: "patent/README.md",                                    label: "Patent Overview",                category: "Reference",   desc: "Patent portfolio overview and index" },
        { path: "patent/SELF_AUDIT.md",                                label: "Self-Audit",                     category: "Reference",   desc: "Internal patent readiness self-audit" },
      ];

      const files = PATENT_FILES.map(f => {
        const abs = pathModule.resolve(process.cwd(), f.path);
        let size = 0;
        let exists = false;
        let modifiedAt: string | null = null;
        try {
          const stat = fsModule.statSync(abs);
          size = stat.size;
          exists = true;
          modifiedAt = stat.mtime.toISOString();
        } catch { /* file not present */ }
        return { ...f, exists, size, modifiedAt };
      }).filter(f => f.exists);

      res.json({ files });
    } catch (err: any) {
      console.error("[PATENT] Error listing files:", err);
      res.status(500).json({ message: "Failed to list patent files." });
    }
  });

  app.get("/api/admin/patent/files/content", requireAdminToken, async (req, res) => {
    try {
      const { path: filePath } = req.query;
      if (!filePath || typeof filePath !== "string") {
        return res.status(400).json({ message: "path query param required." });
      }
      const pathModule = await import("path");
      const fsModule = await import("fs");
      const resolved = pathModule.resolve(process.cwd(), filePath);
      const cwd = process.cwd();
      if (!resolved.startsWith(pathModule.join(cwd, "patent"))) {
        return res.status(403).json({ message: "Access denied." });
      }
      if (!fsModule.existsSync(resolved)) {
        return res.status(404).json({ message: "File not found." });
      }
      const content = fsModule.readFileSync(resolved, "utf-8");
      const ext = pathModule.extname(resolved).toLowerCase();
      if (ext === ".pdf") {
        res.setHeader("Content-Type", "application/pdf");
        res.sendFile(resolved);
      } else {
        res.json({ content, path: filePath });
      }
    } catch (err: any) {
      console.error("[PATENT] Error reading file:", err);
      res.status(500).json({ message: "Failed to read file." });
    }
  });

  app.get("/api/admin/patent/change-logs", requireAdminToken, async (_req, res) => {
    try {
      const logs = await storage.getPatentChangeLogs();
      res.json({ logs });
    } catch (err: any) {
      console.error("[PATENT] Error fetching change logs:", err);
      res.status(500).json({ message: "Failed to fetch change logs." });
    }
  });

  app.post("/api/admin/patent/change-logs", requireAdminToken, async (req, res) => {
    try {
      const { insertPatentChangeLogSchema } = await import("@shared/schema");
      const parsed = insertPatentChangeLogSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Invalid data.", errors: parsed.error.errors });
      }
      const entry = await storage.createPatentChangeLog(parsed.data);
      res.status(201).json(entry);
    } catch (err: any) {
      console.error("[PATENT] Error creating change log:", err);
      res.status(500).json({ message: "Failed to create change log entry." });
    }
  });

  app.patch("/api/admin/patent/change-logs/:id", requireAdminToken, async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      if (isNaN(id)) return res.status(400).json({ message: "Invalid id." });
      const existing = await storage.getPatentChangeLog(id);
      if (!existing) return res.status(404).json({ message: "Entry not found." });
      const updates = req.body as Partial<import("@shared/schema").PatentChangeLog>;
      if (updates.reviewed === true && !updates.reviewedAt) {
        updates.reviewedAt = new Date();
      }
      const entry = await storage.updatePatentChangeLog(id, updates);
      res.json(entry);
    } catch (err: any) {
      console.error("[PATENT] Error updating change log:", err);
      res.status(500).json({ message: "Failed to update change log entry." });
    }
  });

  app.delete("/api/admin/patent/change-logs/:id", requireAdminToken, async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      if (isNaN(id)) return res.status(400).json({ message: "Invalid id." });
      const existing = await storage.getPatentChangeLog(id);
      if (!existing) return res.status(404).json({ message: "Entry not found." });
      await storage.deletePatentChangeLog(id);
      res.json({ success: true });
    } catch (err: any) {
      console.error("[PATENT] Error deleting change log:", err);
      res.status(500).json({ message: "Failed to delete change log entry." });
    }
  });

  // ─── Task #1527 — NDA Enforcement & Acceptance Audit System ────────────────

  // Task #1527 — NDA tier capability map.
  // Defines which capabilities each NDA access tier is authorized to use.
  // NDA tier capability map (server-side, authoritative).
  // "public" is "marketing only" — no platform runtime capabilities.
  // Unknown tiers default to deny-all for safety.
  const NDA_TIER_CAPS: Record<string, { allowComparison: boolean; allowUpload: boolean; allowAnalysis: boolean }> = {
    public:         { allowComparison: false, allowUpload: false, allowAnalysis: false },
    nda_demo:       { allowComparison: false, allowUpload: false, allowAnalysis: true  },
    pilot:          { allowComparison: true,  allowUpload: true,  allowAnalysis: true  },
    strategic:      { allowComparison: true,  allowUpload: true,  allowAnalysis: true  },
    acquisition_dd: { allowComparison: true,  allowUpload: true,  allowAnalysis: true  },
  };
  function getNdaTierCaps(tier: string | null): { allowComparison: boolean; allowUpload: boolean; allowAnalysis: boolean } {
    if (!tier) return { allowComparison: true, allowUpload: true, allowAnalysis: true };
    return NDA_TIER_CAPS[tier] ?? { allowComparison: false, allowUpload: false, allowAnalysis: false };
  }

  // HTML-escape helper — prevents XSS when interpolating user-controlled values into artifact HTML.
  function escapeHtml(raw: unknown): string {
    if (raw == null) return "";
    return String(raw)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  // Helper to build a legal artifact HTML receipt for a given acceptance event.
  function buildNdaArtifactHtml(event: import("@shared/schema").NdaAcceptanceEvent, version: import("@shared/schema").NdaVersion, invite: import("@shared/schema").InviteCode): string {
    const acceptedAt = new Date(event.acceptedAt).toISOString();
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>RESONANCE NDA Acceptance Receipt — ${escapeHtml(event.acceptanceEventId)}</title>
<style>
  body { font-family: 'Courier New', monospace; background: #0a0e14; color: #c8cdd6; margin: 0; padding: 2rem; }
  h1 { color: #00e5ff; font-size: 1.2rem; letter-spacing: 0.2em; text-transform: uppercase; }
  h2 { color: #a0b0c0; font-size: 0.9rem; letter-spacing: 0.15em; text-transform: uppercase; border-bottom: 1px solid #1e2d3d; padding-bottom: 0.5rem; margin-top: 2rem; }
  table { width: 100%; border-collapse: collapse; margin: 1rem 0; }
  td { padding: 0.4rem 0.6rem; border: 1px solid #1e2d3d; font-size: 0.8rem; vertical-align: top; }
  td:first-child { color: #6080a0; width: 30%; }
  .hash { font-size: 0.7rem; color: #4a6a8a; word-break: break-all; }
  .content { white-space: pre-wrap; font-size: 0.75rem; line-height: 1.6; background: #07090d; border: 1px solid #1e2d3d; padding: 1rem; margin: 1rem 0; max-height: 400px; overflow-y: auto; color: #9aabb8; }
  .seal { border: 2px solid #00e5ff; padding: 1rem; margin: 2rem 0; text-align: center; color: #00e5ff; font-size: 0.8rem; letter-spacing: 0.1em; }
  .warning { color: #f59e0b; font-size: 0.75rem; margin-top: 2rem; }
</style>
</head>
<body>
<h1>RESONANCE Platform — NDA Acceptance Receipt</h1>
<p style="font-size:0.8rem;color:#6080a0;">This document is a cryptographically verifiable record of NDA acceptance. It is generated for legal and compliance review purposes.</p>

<h2>Acceptance Metadata</h2>
<table>
  <tr><td>Acceptance Event ID</td><td>${escapeHtml(event.acceptanceEventId)}</td></tr>
  <tr><td>Accepted At (UTC)</td><td>${escapeHtml(acceptedAt)}</td></tr>
  <tr><td>Invite Code ID</td><td>${escapeHtml(event.inviteCodeId)}</td></tr>
  <tr><td>Invite Code</td><td>${escapeHtml(invite.code)}</td></tr>
  <tr><td>Invite Label</td><td>${escapeHtml(invite.label ?? "(none)")}</td></tr>
  <tr><td>User Session ID</td><td>${escapeHtml(event.userSessionId ?? "(none)")}</td></tr>
  <tr><td>Session ID</td><td>${escapeHtml(event.sessionId ?? "(none)")}</td></tr>
  <tr><td>IP Address</td><td>${escapeHtml(event.ipAddress ?? "(not recorded)")}</td></tr>
  <tr><td>User Agent</td><td style="word-break:break-all;">${escapeHtml(event.userAgent ?? "(not recorded)")}</td></tr>
  <tr><td>Access Tier Granted</td><td>${escapeHtml(event.accessTierGranted ?? "(none)")}</td></tr>
  <tr><td>Confirmation Text</td><td>${escapeHtml(event.confirmationText ?? "(not recorded)")}</td></tr>
</table>

<h2>Agreement Version</h2>
<table>
  <tr><td>NDA Version ID</td><td>${escapeHtml(version.id)}</td></tr>
  <tr><td>Agreement ID</td><td>${escapeHtml(version.agreementId)}</td></tr>
  <tr><td>Version Number</td><td>${escapeHtml(version.versionNumber)}</td></tr>
  <tr><td>Effective Date</td><td>${escapeHtml(new Date(version.effectiveDate).toISOString())}</td></tr>
  <tr><td>Created At</td><td>${escapeHtml(new Date(version.createdAt).toISOString())}</td></tr>
  <tr><td>Revoked</td><td>${version.isRevoked ? "YES &mdash; " + escapeHtml(version.revokedReason ?? "no reason given") : "No"}</td></tr>
</table>

<h2>Cryptographic Integrity</h2>
<table>
  <tr><td>Agreement Hash (SHA-256)</td><td class="hash">${escapeHtml(event.agreementHash)}</td></tr>
  <tr><td>Snapshot Hash (SHA-256)</td><td class="hash">${escapeHtml(event.snapshotHash)}</td></tr>
  <tr><td>Acceptance Hash (SHA-256)</td><td class="hash">${escapeHtml(event.acceptanceHash)}</td></tr>
  <tr><td>Integrity Hash (HMAC-SHA-256 / keyed)</td><td class="hash">${escapeHtml(event.integrityHash)}</td></tr>
</table>

<h2>Agreement Text (Snapshot at Acceptance Time)</h2>
<div class="content">${escapeHtml(version.contentText)}</div>

<div class="seal">
  RESONANCE RUNTIME ENGINE<br/>
  NDA ACCEPTANCE VERIFIED — ACCEPTANCE EVENT ID: ${escapeHtml(event.acceptanceEventId)}<br/>
  Generated: ${escapeHtml(new Date().toISOString())}<br/>
  This document constitutes an immutable evidentiary record of binding NDA acceptance.
</div>

<p class="warning">
  LEGAL NOTICE: This receipt is an automatically generated audit artifact and does not constitute legal advice.
  All acceptance records are stored immutably and may not be altered after creation.
  For evidentiary purposes, verify all hash values against the platform audit log.
  Content hash verification: SHA-256(content_text) should equal the Agreement Hash above.
</p>
</body>
</html>`;
  }

  // --- PUBLIC: Fetch NDA text for a given invite code ---
  app.get("/api/public/nda/:code", async (req, res) => {
    try {
      const code = req.params.code?.trim().toUpperCase();
      if (!code) return res.status(400).json({ message: "Invite code required." });

      const invite = await storage.getInviteCodeByCode(code);
      if (!invite) return res.status(404).json({ message: "Invite code not found." });
      if (!invite.ndaRequired || !invite.ndaVersionId) {
        return res.json({ required: false });
      }

      const version = await storage.getNdaVersion(invite.ndaVersionId);
      if (!version || version.isRevoked) {
        return res.status(410).json({ message: "NDA version is no longer active." });
      }

      const token = getSessionToken(req);
      let alreadyAccepted = false;
      if (token) {
        const userSession = await storage.getUserSessionByToken(token);
        if (userSession) {
          const check = await storage.checkNdaAcceptance(invite.id, userSession.id);
          alreadyAccepted = check.accepted;
        }
      }

      res.json({
        required: true,
        inviteCodeId: invite.id,
        ndaVersionId: version.id,
        versionNumber: version.versionNumber,
        contentText: version.contentText,
        contentHash: version.contentHash,
        effectiveDate: version.effectiveDate,
        accessTier: invite.ndaAccessTier,
        alreadyAccepted,
      });
    } catch (err: any) {
      console.error("[NDA] Error fetching NDA:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // --- PUBLIC: Accept NDA ---
  app.post("/api/public/nda/accept", async (req, res) => {
    try {
      const token = getSessionToken(req);
      if (!token) return res.status(401).json({ message: "Session required." });

      const userSession = await storage.getUserSessionByToken(token);
      if (!userSession) return res.status(401).json({ message: "Invalid session." });

      const { ndaVersionId, inviteCodeId, confirmationText } = req.body;
      if (!ndaVersionId || !inviteCodeId) {
        return res.status(400).json({ message: "ndaVersionId and inviteCodeId are required." });
      }

      // Verify the invite exists and requires this version
      const invite = await storage.getInviteCodeById(inviteCodeId);
      if (!invite) return res.status(404).json({ message: "Invite not found." });
      if (!invite.ndaRequired || invite.ndaVersionId !== ndaVersionId) {
        return res.status(400).json({ message: "NDA version mismatch." });
      }
      if (userSession.inviteCodeId !== invite.id) {
        return res.status(403).json({ message: "Session does not match invite code." });
      }

      // Check if already accepted
      const existing = await storage.checkNdaAcceptance(invite.id, userSession.id);
      if (existing.accepted) {
        return res.json({ success: true, alreadyAccepted: true });
      }

      // Fetch the version
      const version = await storage.getNdaVersion(ndaVersionId);
      if (!version || version.isRevoked) {
        return res.status(410).json({ message: "NDA version is revoked." });
      }

      // Validate confirmation text
      if (!confirmationText || typeof confirmationText !== "string" || confirmationText.trim().toUpperCase() !== "I AGREE") {
        return res.status(400).json({ message: "You must type 'I AGREE' to accept the agreement." });
      }

      // Compute cryptographic fields
      const acceptanceEventId = randomUUID();
      const acceptedAt = new Date();
      const ipAddress = getClientIp(req);
      const userAgent = req.headers["user-agent"] ?? null;

      const agreementHash = version.contentHash;
      const snapshotHash = createHash("sha256").update(version.contentText).digest("hex");
      const acceptanceHash = createHash("sha256")
        .update(`${acceptanceEventId}:${agreementHash}:${acceptedAt.toISOString()}`)
        .digest("hex");
      const ndaHmacSecret = process.env.NDA_HMAC_SECRET;
      if (!ndaHmacSecret) {
        console.error("[NDA] NDA_HMAC_SECRET environment variable is not set — acceptance cannot be recorded with integrity guarantee.");
        return res.status(503).json({ error: "NDA_CONFIG_ERROR", message: "NDA acceptance is temporarily unavailable. Please contact support." });
      }
      const integrityHash = createHmac("sha256", ndaHmacSecret)
        .update(`${acceptanceHash}:${agreementHash}:${inviteCodeId}`)
        .digest("hex");

      const event = await storage.createNdaAcceptanceEvent({
        acceptanceEventId,
        ndaVersionId,
        inviteCodeId,
        userSessionId: userSession.id,
        sessionId: null,
        agreementHash,
        snapshotHash,
        acceptanceHash,
        integrityHash,
        ipAddress,
        userAgent,
        acceptedAt,
        confirmationText: confirmationText.trim(),
        accessTierGranted: invite.ndaAccessTier ?? "nda_demo",
      });

      res.json({
        success: true,
        acceptanceEventId: event.acceptanceEventId,
        acceptedAt: event.acceptedAt,
        accessTier: event.accessTierGranted,
      });
    } catch (err: any) {
      console.error("[NDA] Error recording NDA acceptance:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // --- ADMIN: List NDA agreements ---
  app.get("/api/admin/nda/agreements", async (req, res) => {
    if (!await requireAdminToken(req, res)) return;
    try {
      const agreements = await storage.listNdaAgreements();
      res.json({ agreements });
    } catch (err: any) {
      console.error("[NDA] Error listing agreements:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // --- ADMIN: Create NDA agreement ---
  app.post("/api/admin/nda/agreements", async (req, res) => {
    if (!await requireAdminToken(req, res)) return;
    try {
      const { name, description, isActive } = req.body;
      if (!name || typeof name !== "string") {
        return res.status(400).json({ message: "Agreement name is required." });
      }
      const agreement = await storage.createNdaAgreement({
        name: name.trim(),
        description: description ?? null,
        isActive: isActive !== false,
      });
      res.json({ agreement });
    } catch (err: any) {
      console.error("[NDA] Error creating agreement:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // --- ADMIN: Set agreement active/inactive ---
  app.patch("/api/admin/nda/agreements/:id/active", async (req, res) => {
    if (!await requireAdminToken(req, res)) return;
    try {
      const id = parseInt(req.params.id, 10);
      const { isActive } = req.body;
      if (typeof isActive !== "boolean") return res.status(400).json({ message: "isActive must be boolean." });
      const agreement = await storage.setNdaAgreementActive(id, isActive);
      res.json({ agreement });
    } catch (err: any) {
      console.error("[NDA] Error updating agreement:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // --- ADMIN: List NDA versions (optionally filtered by agreement) ---
  app.get("/api/admin/nda/versions", async (req, res) => {
    if (!await requireAdminToken(req, res)) return;
    try {
      const agreementId = req.query.agreementId ? parseInt(req.query.agreementId as string, 10) : undefined;
      const versions = await storage.listNdaVersions(agreementId);
      // Attach acceptance counts
      const withCounts = await Promise.all(versions.map(async (v) => ({
        ...v,
        acceptanceCount: await storage.getNdaVersionAcceptanceCount(v.id),
      })));
      res.json({ versions: withCounts });
    } catch (err: any) {
      console.error("[NDA] Error listing versions:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // --- ADMIN: Create NDA version ---
  app.post("/api/admin/nda/versions", async (req, res) => {
    if (!await requireAdminToken(req, res)) return;
    try {
      const { agreementId, contentText, versionNumber } = req.body;
      if (!agreementId || !contentText || typeof contentText !== "string") {
        return res.status(400).json({ message: "agreementId and contentText are required." });
      }
      const agreement = await storage.getNdaAgreement(agreementId);
      if (!agreement) return res.status(404).json({ message: "Agreement not found." });

      // Hash is computed from the exact persisted bytes (trimmed), ensuring hash-text parity.
      const trimmedContent = contentText.trim();
      const contentHash = createHash("sha256").update(trimmedContent).digest("hex");
      const version = await storage.createNdaVersion({
        agreementId,
        versionNumber: versionNumber ?? 1,
        contentText: trimmedContent,
        contentHash,
        effectiveDate: new Date(),
      });
      res.json({ version });
    } catch (err: any) {
      console.error("[NDA] Error creating version:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // --- ADMIN: Get the default NDA template text ---
  app.get("/api/admin/nda/template", async (req, res) => {
    if (!await requireAdminToken(req, res)) return;
    try {
      const { buildDefaultNdaText } = await import("./lib/nda/default-template");
      const effectiveDate = new Date().toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
      res.json({ template: buildDefaultNdaText(effectiveDate) });
    } catch (err: any) {
      console.error("[NDA] Error fetching template:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // --- ADMIN: Revoke NDA version ---
  app.post("/api/admin/nda/versions/:id/revoke", async (req, res) => {
    if (!await requireAdminToken(req, res)) return;
    try {
      const id = parseInt(req.params.id, 10);
      const { reason } = req.body;
      if (!reason || typeof reason !== "string") {
        return res.status(400).json({ message: "Revocation reason is required." });
      }
      const version = await storage.revokeNdaVersion(id, reason.trim());
      res.json({ version });
    } catch (err: any) {
      console.error("[NDA] Error revoking version:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // --- ADMIN: Attach/update NDA on invite code ---
  app.put("/api/admin/invites/:id/nda", async (req, res) => {
    if (!await requireAdminToken(req, res)) return;
    try {
      const id = parseInt(req.params.id, 10);
      const { ndaRequired, ndaVersionId, ndaAccessTier, ndaBlockBeforeAccess } = req.body;
      // Server validation: ndaRequired=true requires a valid, non-revoked ndaVersionId
      const isRequired = ndaRequired === true;
      if (isRequired) {
        if (!ndaVersionId || typeof ndaVersionId !== "number") {
          return res.status(400).json({ message: "ndaVersionId is required when ndaRequired is true." });
        }
        const version = await storage.getNdaVersion(ndaVersionId);
        if (!version) {
          return res.status(400).json({ message: "NDA version not found." });
        }
        if (version.isRevoked) {
          return res.status(400).json({ message: "Cannot bind a revoked NDA version. Select an active version." });
        }
      }
      const updated = await storage.updateInviteCodeNda(id, {
        ndaRequired: isRequired,
        ndaVersionId: isRequired ? (ndaVersionId ?? null) : null,
        ndaAccessTier: ndaAccessTier ?? "nda_demo",
        ndaBlockBeforeAccess: ndaBlockBeforeAccess !== false,
      });
      res.json({ invite: updated });
    } catch (err: any) {
      console.error("[NDA] Error updating invite NDA:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // --- ADMIN: List acceptance events ---
  app.get("/api/admin/nda/acceptances", async (req, res) => {
    if (!await requireAdminToken(req, res)) return;
    try {
      const inviteCodeId = req.query.inviteCodeId ? parseInt(req.query.inviteCodeId as string, 10) : undefined;
      const ndaVersionId = req.query.ndaVersionId ? parseInt(req.query.ndaVersionId as string, 10) : undefined;
      const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : 200;
      const events = await storage.listNdaAcceptanceEvents({ inviteCodeId, ndaVersionId, limit });
      res.json({ events });
    } catch (err: any) {
      console.error("[NDA] Error listing acceptances:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // --- ADMIN: Export acceptance log as CSV ---
  app.get("/api/admin/nda/acceptances/export", async (req, res) => {
    if (!await requireAdminToken(req, res)) return;
    try {
      const events = await storage.listNdaAcceptanceEvents({ limit: 10000 });
      const header = [
        "acceptance_event_id", "nda_version_id", "invite_code_id", "user_session_id",
        "session_id", "accepted_at", "ip_address", "user_agent",
        "agreement_hash", "snapshot_hash", "acceptance_hash", "integrity_hash",
        "access_tier_granted", "confirmation_text"
      ].join(",");
      // RFC 4180 CSV escaping: wrap any field containing commas, newlines, double-quotes,
      // or leading formula characters (=, +, -, @) in double-quotes, and escape internal
      // double-quotes by doubling them. This prevents CSV injection and parse errors.
      const csvField = (v: string | number | null | undefined): string => {
        const s = String(v ?? "");
        const needsQuote = /[",\n\r=+\-@]/.test(s) || s.startsWith(" ");
        return needsQuote ? `"${s.replace(/"/g, '""')}"` : s;
      };
      const rows = events.map(e => [
        csvField(e.acceptanceEventId), csvField(e.ndaVersionId), csvField(e.inviteCodeId), csvField(e.userSessionId ?? ""),
        csvField(e.sessionId ?? ""), csvField(new Date(e.acceptedAt).toISOString()), csvField(e.ipAddress ?? ""), csvField(e.userAgent ?? ""),
        csvField(e.agreementHash), csvField(e.snapshotHash), csvField(e.acceptanceHash), csvField(e.integrityHash),
        csvField(e.accessTierGranted ?? ""), csvField(e.confirmationText ?? ""),
      ].join(","));
      const csv = [header, ...rows].join("\n");
      res.setHeader("Content-Type", "text/csv");
      res.setHeader("Content-Disposition", `attachment; filename="nda-acceptances-${Date.now()}.csv"`);
      res.send(csv);
    } catch (err: any) {
      console.error("[NDA] Error exporting acceptances:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // --- ADMIN: Download legal artifact for a specific acceptance event ---
  app.get("/api/admin/nda/acceptances/:id/artifact", async (req, res) => {
    if (!await requireAdminToken(req, res)) return;
    try {
      const id = parseInt(req.params.id, 10);
      const event = await storage.getNdaAcceptanceEventById(id);
      if (!event) return res.status(404).json({ message: "Acceptance event not found." });

      const version = await storage.getNdaVersion(event.ndaVersionId);
      if (!version) return res.status(404).json({ message: "NDA version not found." });

      const invite = await storage.getInviteCodeById(event.inviteCodeId);
      if (!invite) return res.status(404).json({ message: "Invite code not found." });

      const html = buildNdaArtifactHtml(event, version, invite);
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="nda-artifact-${event.acceptanceEventId}.html"`);
      res.send(html);
    } catch (err: any) {
      console.error("[NDA] Error generating artifact:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // --- ADMIN: Get acceptance check for a specific invite/session (for debugging) ---
  app.get("/api/admin/nda/check", async (req, res) => {
    if (!await requireAdminToken(req, res)) return;
    try {
      const inviteCodeId = req.query.inviteCodeId ? parseInt(req.query.inviteCodeId as string, 10) : undefined;
      const userSessionId = req.query.userSessionId ? parseInt(req.query.userSessionId as string, 10) : undefined;
      if (!inviteCodeId || !userSessionId) {
        return res.status(400).json({ message: "inviteCodeId and userSessionId are required." });
      }
      const check = await storage.checkNdaAcceptance(inviteCodeId, userSessionId);
      res.json(check);
    } catch (err: any) {
      console.error("[NDA] Error checking acceptance:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // Inject NDA gating into the public run endpoint.
  // The actual gate is checked inside the POST /api/public/run handler below via
  // the checkNdaGate helper which short-circuits if NDA is not satisfied.

  // GET  /api/system/status     — extracted to server/routers/system-health.ts (#758)
  // POST /v1/webhooks/paypal    — extracted to server/routers/webhooks.ts (#758)

  registerV1Routes(app, requireAdminToken);

  // GET /api/validation/*  — extracted to server/routers/evolution.ts

  app.use((err: Error, req: import("express").Request, res: import("express").Response, next: import("express").NextFunction) => {
    publicErrorNormalization(err, req, res, next);
  });

  verifyPaypalConfiguration().catch(err => console.error("[paypal] Configuration verification failed:", err));

  return httpServer;
}
